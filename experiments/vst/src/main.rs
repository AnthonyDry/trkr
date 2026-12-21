// One native instance per tracker track. Only protocol replies go to stdout.
#[cfg(target_os = "macos")]
mod au;
#[cfg(target_os = "macos")]
mod editor;
mod protocol;
mod vst3;
use clack_extensions::{
    audio_ports::{AudioPortInfoBuffer, PluginAudioPorts},
    note_ports::{NoteDialects, NotePortInfoBuffer, PluginNotePorts},
    params::{ParamInfoBuffer, ParamInfoFlags, PluginParams},
};
use clack_host::{events::event_types::*, prelude::*};
use protocol::{Block, Reply};
use std::{
    env,
    error::Error,
    io,
    sync::atomic::{AtomicBool, Ordering},
};

const MAX: usize = 4096;
type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Default)]
struct Host {
    callback: AtomicBool,
    restart: AtomicBool,
}

impl SharedHandler<'_> for Host {
    fn request_restart(&self) {
        self.restart.store(true, Ordering::Release);
    }
    fn request_process(&self) {} // The tracker drives processing.
    fn request_callback(&self) {
        self.callback.store(true, Ordering::Release);
    }
}

impl HostHandlers for Host {
    type Shared<'a> = Host;
    type MainThread<'a> = ();
    type AudioProcessor<'a> = ();
}

fn check_ports(instance: &mut PluginInstance<Host>) -> Result<usize> {
    let handle = instance.plugin_handle();
    let audio = handle
        .get_extension::<PluginAudioPorts>()
        .ok_or("no audio ports")?;
    if audio.count(&handle, true) != 0 || audio.count(&handle, false) != 1 {
        return Err("expected a synth with no audio inputs and one output port".into());
    }
    let channels = audio
        .get(&handle, 0, false, &mut AudioPortInfoBuffer::new())
        .ok_or("missing output")?
        .channel_count;
    if !matches!(channels, 1 | 2) {
        return Err("expected mono or stereo output".into());
    }
    let notes = handle
        .get_extension::<PluginNotePorts>()
        .ok_or("no note ports")?;
    if notes.count(&handle, true) == 0
        || !notes
            .get(&handle, 0, true, &mut NotePortInfoBuffer::new())
            .is_some_and(|p| p.supported_dialects.contains(NoteDialects::CLAP))
    {
        return Err("expected CLAP notes on input port 0".into());
    }
    Ok(channels as usize)
}

struct Control {
    id: ClapId,
    name: String,
    min: f64,
    max: f64,
    default: f64,
    stepped: bool,
}

fn controls(instance: &mut PluginInstance<Host>) -> Vec<Control> {
    let handle = instance.plugin_handle();
    let Some(params) = handle.get_extension::<PluginParams>() else {
        return vec![];
    };
    let mut buf = ParamInfoBuffer::new();
    (0..params.count(&handle).min(65536))
        .filter_map(|index| {
            let p = params.get_info(&handle, index, &mut buf)?;
            if p.flags
                .intersects(ParamInfoFlags::IS_HIDDEN | ParamInfoFlags::IS_READONLY)
                || !p.min_value.is_finite()
                || !p.max_value.is_finite()
                || !p.default_value.is_finite()
                || p.min_value >= p.max_value
            {
                return None;
            }
            Some(Control {
                id: p.id,
                name: String::from_utf8_lossy(p.name).into_owned(),
                min: p.min_value,
                max: p.max_value,
                default: p.default_value,
                stepped: p.flags.contains(ParamInfoFlags::IS_STEPPED),
            })
        })
        .take(8)
        .collect()
}

fn scan(entry: &PluginEntry, info: &HostInfo) -> Result<()> {
    use serde_json::json;
    let factory = entry.get_plugin_factory().ok_or("missing CLAP factory")?;
    let mut instruments = vec![];
    for d in factory.plugin_descriptors() {
        let (Some(id), Some(name)) = (d.id(), d.name()) else {
            continue;
        };
        if !d.features().any(|f| f.to_bytes() == b"instrument") {
            continue;
        }
        let Ok(mut instance) =
            PluginInstance::<Host>::new(|_| Host::default(), |_| (), entry, id, info)
        else {
            continue;
        };
        if check_ports(&mut instance).is_err() {
            continue;
        }
        let params: Vec<_> = controls(&mut instance).iter().map(|p| json!({
            "kind":"number", "id": format!("p{}", p.id.get()), "name":p.name,
            "min":0,"max":100,"default": ((p.default-p.min)/(p.max-p.min)*100.0).round().clamp(0.0,100.0) as u8
        })).collect();
        instruments.push(json!({"id":id.to_string_lossy(), "name":name.to_string_lossy(),
            "vendor":d.vendor().unwrap_or_default().to_string_lossy(),"format":"CLAP","params":params}));
    }
    println!("{}", json!(instruments));
    Ok(())
}

fn run() -> Result<()> {
    let arg = env::args().nth(1).ok_or("missing sample rate")?;
    if arg == "--edit" {
        #[cfg(target_os = "macos")]
        editor::init();
        #[cfg(not(target_os = "macos"))]
        return Err("Native editor requires macOS".into());
    }
    if env::var("TRKR_PLUGIN_FORMAT").as_deref() == Ok("AU") {
        #[cfg(target_os = "macos")]
        return au::run(&arg);
        #[cfg(not(target_os = "macos"))]
        return Err("Audio Units require macOS".into());
    }
    let path = env::var("TRKR_PLUGIN_PATH").or_else(|_| env::var("TRKR_CLAP_PATH"))?;
    if !std::path::Path::new(&path).is_absolute() {
        return Err("expected an absolute plugin path".into());
    }
    if env::var("TRKR_PLUGIN_FORMAT").as_deref() == Ok("VST3") {
        return vst3::run(path.as_ref(), &arg);
    }
    // SAFETY: Only operator-configured libraries are loaded, never a song path.
    let entry = unsafe { PluginEntry::load(path)? };
    let info = HostInfo::new(
        "trkr",
        "termtrkr",
        "https://github.com/AnthonyDry/trkr",
        "0.0.0",
    )?;
    if arg == "--scan" {
        return scan(&entry, &info);
    }
    let rate: u32 = if arg == "--edit" { 44100 } else { arg.parse()? };
    if rate == 0 {
        return Err("expected a positive sample rate".into());
    }
    let id = env::var("TRKR_PLUGIN_ID").or_else(|_| env::var("TRKR_CLAP_ID"))?;
    let factory = entry.get_plugin_factory().ok_or("missing CLAP factory")?;
    let descriptor = factory
        .plugin_descriptors()
        .find(|d| d.id().is_some_and(|i| i.to_bytes() == id.as_bytes()))
        .ok_or_else(|| format!("CLAP instrument {id} not found"))?;
    let mut instance = PluginInstance::<Host>::new(
        |_| Host::default(),
        |_| (),
        &entry,
        descriptor.id().ok_or("missing plugin id")?,
        &info,
    )?;
    let channels = check_ports(&mut instance)?;
    let state = protocol::restore()?;
    let controls = if state.is_empty() {
        controls(&mut instance)
    } else {
        let handle = instance.plugin_handle();
        handle
            .get_extension::<clack_extensions::state::PluginState>()
            .ok_or("CLAP state unsupported")?
            .load(&handle, &mut state.as_slice())?;
        vec![]
    };
    #[cfg(target_os = "macos")]
    if arg == "--edit" {
        return editor::clap(&mut instance, &controls);
    }
    let processor = instance.activate(
        |_, _| (),
        PluginAudioConfiguration {
            sample_rate: rate.into(),
            min_frames_count: 1,
            max_frames_count: MAX as u32,
        },
    )?;
    let mut processor = processor
        .start_processing()
        .map_err(|_| "cannot start processing")?;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut ports = AudioPorts::with_capacity(channels, 1);
    let mut samples = [[0.0f32; MAX]; 2];
    let mut events = EventBuffer::new();
    let mut replies = EventBuffer::new();
    let mut reply = Reply::new();
    let mut time = 0;
    let mut playing = None;
    while let Some(block) = Block::read(&mut input)? {
        let Block {
            frames,
            key,
            action,
            bend,
            ..
        } = block;
        if instance.access_shared_handler(|host| host.restart.load(Ordering::Acquire)) {
            return Err("plugin requested an unsupported restart".into());
        }
        if instance.access_shared_handler(|host| host.callback.swap(false, Ordering::AcqRel)) {
            instance.call_on_main_thread_callback();
        }
        events.clear();
        replies.clear();
        let target = Pckn::new(0u16, 0u16, key as u16, 0u32);
        match action {
            0 => (),
            1 | 3 => {
                // A new voice cuts the previous note and any release on this track.
                // Some synths keep voices across reset, so explicitly release the old key too.
                if let Some(previous) = playing.replace(target) {
                    events.push(&NoteOffEvent::new(0, previous, 0.0));
                }
                processor.reset();
                // Restore defaults too when two slots share one synth.
                for p in &controls {
                    let value = block
                        .parameter(p.id.get())
                        .map(|v| p.min + (p.max - p.min) * v)
                        .unwrap_or(p.default);
                    let value = if p.stepped { value.round() } else { value };
                    events.push(&ParamValueEvent::new(0, p.id, Pckn::match_all(), value));
                }
                events.push(&NoteOnEvent::new(0, target, 1.0));
            }
            2 => {
                if let Some(previous) = playing.take() {
                    events.push(&NoteOffEvent::new(0, previous, 0.0));
                }
            }
            _ => return Err("invalid action".into()),
        }
        events.push(&NoteExpressionEvent::new(
            0,
            target,
            NoteExpressionType::Tuning,
            bend,
        ));
        let mut buffers = ports.with_output_buffers([AudioPortBuffer {
            latency: 0,
            channels: AudioPortBufferType::f32_output_only(samples[..channels].iter_mut().map(
                |s| {
                    s[..frames].fill(0.0);
                    &mut s[..frames]
                },
            )),
        }]);
        let status = processor.process(
            &InputAudioBuffers::empty(),
            &mut buffers,
            &InputEvents::from_buffer(&events),
            &mut OutputEvents::from_buffer(&mut replies),
            Some(time),
            None,
        )?;
        time += frames as u64;
        reply.write(
            &mut output,
            &samples[0][..frames],
            &samples[channels - 1][..frames],
            status == ProcessStatus::Sleep,
        )?;
    }
    instance.deactivate(processor.stop_processing());
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("trkr-plughost: {error}");
        std::process::exit(1);
    }
}
