// One request covers a block or the part of it before the next tracker tick.
use crate::{MAX, Result};
use std::io::{BufRead, Write};

pub struct Block {
    pub frames: usize,
    pub action: u8,
    pub key: u8,
    pub bend: f64,
    values: [u8; 40],
    count: usize,
}

impl Block {
    pub fn read(input: &mut impl BufRead) -> Result<Option<Self>> {
        if input.fill_buf()?.is_empty() {
            return Ok(None);
        }
        let mut request = [0; 8];
        input.read_exact(&mut request)?;
        let [lo, hi, action, key, a, b, c, d] = request;
        let frames = u16::from_le_bytes([lo, hi]) as usize;
        let bend = f32::from_le_bytes([a, b, c, d]) as f64;
        if !(1..=MAX).contains(&frames) || key > 127 || action > 3 || !bend.is_finite() {
            return Err("invalid block request".into());
        }
        let mut values = [0; 40];
        let mut count = 0;
        if action == 3 {
            let mut size = [0];
            input.read_exact(&mut size)?;
            count = size[0] as usize;
            if count > 8 {
                return Err("too many controls".into());
            }
            input.read_exact(&mut values[..count * 5])?;
        }
        Ok(Some(Self {
            frames,
            action,
            key,
            bend,
            values,
            count,
        }))
    }

    pub fn parameter(&self, id: u32) -> Option<f64> {
        self.values[..self.count * 5]
            .chunks_exact(5)
            .find(|pair| pair[..4] == id.to_le_bytes())
            .map(|pair| f64::from(pair[4].min(100)) / 100.0)
    }
}

pub struct Reply(Vec<u8>);

impl Reply {
    pub fn new() -> Self {
        Self(Vec::with_capacity(8 + 8 * MAX))
    }

    pub fn write(
        &mut self,
        output: &mut impl Write,
        left: &[f32],
        right: &[f32],
        sleep: bool,
    ) -> Result<()> {
        let bytes = &mut self.0;
        bytes.clear();
        // Reject plugin logging on stdout instead of treating it as samples.
        bytes.extend(if sleep { b"SLP1" } else { b"TRK1" });
        bytes.extend((left.len() as u32).to_le_bytes());
        for sample in left.iter().chain(right) {
            if !sample.is_finite() {
                return Err("non-finite plugin output".into());
            }
            bytes.extend(sample.to_le_bytes());
        }
        output.write_all(bytes)?;
        output.flush()?;
        Ok(())
    }
}

const STATE_LIMIT: usize = 32 * 1024 * 1024;

pub fn restore() -> Result<Vec<u8>> {
    use std::io::Read;
    let size = std::env::var("TRKR_STATE_SIZE").unwrap_or_default();
    if size.is_empty() {
        return Ok(Vec::new());
    }
    let size = size.parse::<usize>()?;
    if size > STATE_LIMIT {
        return Err("plugin state too large".into());
    }
    let mut data = vec![0; size];
    std::io::stdin().read_exact(&mut data)?;
    Ok(data)
}

#[cfg(target_os = "macos")]
pub fn save(data: &[u8]) -> Result<()> {
    if data.is_empty() || data.len() > STATE_LIMIT {
        return Err("invalid plugin state size".into());
    }
    let mut out = std::io::stdout().lock();
    out.write_all(b"TRKS")?;
    out.write_all(&(data.len() as u32).to_le_bytes())?;
    out.write_all(data)?;
    out.flush()?;
    Ok(())
}
