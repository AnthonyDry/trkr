// AudioToolbox owns the component registry. Only instantiate the selected ID.
use crate::{Block, MAX, Reply, Result};
use serde_json::json;
use std::{
    env,
    ffi::{CStr, c_char, c_void},
    io, ptr,
};

type Handle = *mut c_void;

#[repr(C)]
#[derive(Clone, Copy)]
struct Control {
    id: u32,
    min: f32,
    max: f32,
    initial: f32,
    name: [c_char; 256],
}

unsafe extern "C" {
    fn next_unit(previous: Handle, subtype: &mut u32, maker: &mut u32, name: *mut c_char)
    -> Handle;
    fn open_unit(component: Handle, unit: &mut Handle, rate: f64, frames: u32) -> i32;
    fn unit_editor(unit: Handle) -> bool;
    fn restore_unit(unit: Handle, data: *const u8, size: u32) -> i32;
    fn save_unit(unit: Handle) -> Handle;
    fn CFDataGetBytePtr(data: Handle) -> *const u8;
    fn CFDataGetLength(data: Handle) -> isize;
    fn CFRelease(data: Handle);
    fn close_unit(unit: Handle);
    fn unit_controls(unit: Handle, controls: *mut Control, capacity: u32) -> u32;
    fn render_unit(unit: Handle, frame: f64, frames: u32, left: *mut f32, right: *mut f32) -> i32;
    fn MusicDeviceMIDIEvent(unit: Handle, status: u32, a: u32, b: u32, offset: u32) -> i32;
    fn AudioUnitSetParameter(
        unit: Handle,
        id: u32,
        scope: u32,
        element: u32,
        value: f32,
        offset: u32,
    ) -> i32;
}

fn check(code: i32) -> Result<()> {
    if code != 0 {
        return Err(format!("Audio Unit error {code}").into());
    }
    Ok(())
}

fn label(name: &[c_char; 256]) -> String {
    // Both C name buffers are zero-filled before copying a bounded name.
    unsafe { CStr::from_ptr(name.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

struct Unit(Handle);
impl Drop for Unit {
    fn drop(&mut self) {
        unsafe { close_unit(self.0) }
    }
}
impl Unit {
    fn midi(&self, status: u32, a: u32, b: u32) -> Result<()> {
        check(unsafe { MusicDeviceMIDIEvent(self.0, status, a, b, 0) })
    }
}

pub fn run(arg: &str) -> Result<()> {
    let list = arg == "--list";
    let id = if list {
        String::new()
    } else {
        env::var("TRKR_PLUGIN_ID")?
    };
    let mut ids = Vec::new();
    let mut component = ptr::null_mut();
    let title = loop {
        let (mut subtype, mut maker, mut name) = (0, 0, [0; 256]);
        component = unsafe { next_unit(component, &mut subtype, &mut maker, name.as_mut_ptr()) };
        if component.is_null() {
            if list {
                println!("{}", json!(ids));
                return Ok(());
            }
            return Err("Audio Unit not registered or requires asynchronous loading".into());
        }
        let key = format!("au:aumu:{subtype:08x}:{maker:08x}");
        if list {
            ids.push(key)
        } else if key == id {
            break label(&name);
        }
    };
    let rate = if matches!(arg, "--scan" | "--edit") {
        44100
    } else {
        arg.parse::<u32>()?
    };
    if rate == 0 {
        return Err("expected a positive sample rate".into());
    }
    let mut handle = ptr::null_mut();
    check(unsafe { open_unit(component, &mut handle, rate.into(), MAX as u32) })?;
    let unit = Unit(handle);
    let mut controls = [Control {
        id: 0,
        min: 0.,
        max: 0.,
        initial: 0.,
        name: [0; 256],
    }; 8];
    let count = unsafe { unit_controls(handle, controls.as_mut_ptr(), controls.len() as u32) };
    let controls = &controls[..count as usize];
    if arg == "--scan" {
        let (vendor, name) = title.split_once(':').unwrap_or(("", &title));
        let params:Vec<_>=controls.iter().map(|p|{
            let default=((p.initial-p.min)/(p.max-p.min)).clamp(0.,1.);
            json!({"id":format!("p{}",p.id),"name":label(&p.name),"kind":"number","min":0,"max":100,"default":(default*100.).round() as u8})
        }).collect();
        println!(
            "{}",
            json!([{"id":id,"name":name.trim(),"vendor":vendor.trim(),"format":"AU","params":params}])
        );
        return Ok(());
    }
    let state = crate::protocol::restore()?;
    let controls = if state.is_empty() {
        controls
    } else {
        check(unsafe { restore_unit(handle, state.as_ptr(), state.len() as u32) })?;
        &[]
    };
    if arg == "--edit" {
        for p in controls {
            if let Some(v) = crate::editor::legacy(p.id) {
                check(unsafe {
                    AudioUnitSetParameter(handle, p.id, 0, 0, p.min + (p.max - p.min) * v as f32, 0)
                })?;
            }
        }
        if !unsafe { unit_editor(handle) } {
            return Err("This Audio Unit has no native Cocoa editor".into());
        }
        // save_unit returns an owned CFData. Borrow its bytes only until release.
        unsafe {
            let data = save_unit(handle);
            if data.is_null() {
                return Err("AU state unavailable".into());
            }
            let result = crate::protocol::save(std::slice::from_raw_parts(
                CFDataGetBytePtr(data),
                CFDataGetLength(data) as usize,
            ));
            CFRelease(data);
            return result;
        }
    }
    let (mut input, mut output) = (io::stdin().lock(), io::stdout().lock());
    let mut reply = Reply::new();
    let (mut left, mut right) = ([0f32; MAX], [0f32; MAX]);
    let mut playing = None;
    let mut frame = 0.;
    let mut quiet = 0u32;
    let mut wheel = 8192;
    while let Some(block) = Block::read(&mut input)? {
        if block.action != 0 {
            if let Some(key) = playing.take() {
                unit.midi(0x80, key, 0)?
            }
            if block.action != 2 {
                for p in controls {
                    let value = block
                        .parameter(p.id)
                        .map_or(p.initial, |v| p.min + (p.max - p.min) * v as f32);
                    check(unsafe { AudioUnitSetParameter(handle, p.id, 0, 0, value, 0) })?;
                }
                playing = Some(block.key.into());
                unit.midi(0x90, block.key.into(), 127)?;
            }
        }
        let bend = (8192. + block.bend * 4096.).round().clamp(0., 16383.) as u32;
        if playing.is_some() && bend != wheel {
            unit.midi(0xe0, bend & 127, bend >> 7)?;
            wheel = bend;
        }
        let n = block.frames;
        let (l, r) = (&mut left[..n], &mut right[..n]);
        l.fill(0.);
        r.fill(0.);
        // render_unit receives two non-overlapping buffers of exactly n frames.
        check(unsafe { render_unit(handle, frame, n as u32, l.as_mut_ptr(), r.as_mut_ptr()) })?;
        frame += n as f64;
        if playing.is_none() && l.iter().chain(r.iter()).all(|s| *s == 0.) {
            quiet = quiet.saturating_add(n as u32)
        } else {
            quiet = 0
        }
        reply.write(&mut output, l, r, quiet >= rate / 4)?;
    }
    Ok(())
}
