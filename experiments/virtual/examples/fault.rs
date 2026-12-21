// A stand-in helper for the silent live test. Only the first note of
// track one fails, so a replacement must handle the next note normally.
use std::io::{self, Read, Write};
use std::{env, process, thread, time::Duration};

fn main() -> io::Result<()> {
    let mut request = [0; 8];
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut blocks = 0;
    while input.read_exact(&mut request).is_ok() {
        let frames = u16::from_le_bytes([request[0], request[1]]) as u32;
        if request[3] == 69 {
            blocks += 1;
            if blocks == 50 {
                if env::var("TRKR_FAULT").as_deref() == Ok("hang") {
                    thread::sleep(Duration::from_secs(30));
                }
                process::exit(42);
            }
        }
        output.write_all(b"TRK1")?;
        output.write_all(&frames.to_le_bytes())?;
        output.write_all(&0.25_f32.to_le_bytes().repeat(frames as usize * 2))?;
        output.flush()?;
    }
    Ok(())
}
