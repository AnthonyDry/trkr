// vst3-host is built without its device backend. trkr owns the audio clock.
use crate::{Block, MAX, Reply, Result};
use serde_json::json;
use std::{env, io, path::Path};
use vst3_host::{
    Plugin, Vst3Host,
    audio::AudioBuffers,
    list_plugin_classes,
    midi::{MidiChannel, MidiEvent, NoteExpressionType},
    parameters::Parameter,
};

fn channels(plugin: &Plugin) -> Result<usize> {
    let layout = plugin.audio_bus_layout()?;
    let count = layout.outputs.first().map_or(0, |bus| bus.channel_count);
    if !plugin.info().has_midi_input || !matches!(count, 1 | 2) {
        return Err("expected a VST3 instrument with note input and mono or stereo output".into());
    }
    Ok(count)
}

// VST3 ParameterInfo::kIsHidden.
const HIDDEN: u32 = 1 << 4;

fn controls(plugin: &Plugin) -> Result<Vec<Parameter>> {
    Ok(plugin
        .get_parameters()?
        .into_iter()
        .filter(|p| {
            !p.is_read_only && !p.is_bypass && p.flags & HIDDEN == 0 && p.default.is_finite()
        })
        .take(8)
        .collect())
}

fn scan(path: &Path) -> Result<()> {
    let factory = list_plugin_classes(path)?;
    let mut host = Vst3Host::new()?;
    let mut entries = Vec::new();
    for class in factory.classes {
        if class.category != "Audio Module Class"
            || (!class.sub_categories.is_empty()
                && !class
                    .sub_categories
                    .iter()
                    .any(|s| s == "Instrument" || s == "Synth"))
        {
            continue;
        }
        let Ok(plugin) = host.load_plugin_class(path, &class.class_id) else {
            continue;
        };
        if channels(&plugin).is_err() {
            continue;
        }
        let params: Vec<_> = controls(&plugin)?
            .iter()
            .map(|p| {
                json!({
                    "kind":"number","id":format!("p{}",p.id),"name":p.name,
                    "min":0,"max":100,"default":(p.default.clamp(0.,1.)*100.).round() as u8
                })
            })
            .collect();
        let vendor = if class.vendor.is_empty() {
            &factory.factory.vendor
        } else {
            &class.vendor
        };
        entries.push(
            json!({"format":"VST3","id":format!("vst3:{}",class.class_id),
            "name":class.name,"vendor":vendor,"params":params}),
        );
    }
    println!("{}", json!(entries));
    Ok(())
}

pub fn run(path: &Path, arg: &str) -> Result<()> {
    if arg == "--scan" {
        return scan(path);
    }
    let rate = if arg == "--edit" {
        44100
    } else {
        arg.parse::<u32>()?
    };
    if rate == 0 {
        return Err("expected a positive sample rate".into());
    }
    let id = env::var("TRKR_PLUGIN_ID")?;
    let class = id.strip_prefix("vst3:").ok_or("missing VST3 class ID")?;
    let mut host = Vst3Host::builder()
        .sample_rate(rate.into())
        .block_size(MAX)
        .build()?;
    let mut plugin = host.load_plugin_class(path, class)?;
    let channels = channels(&plugin)?;
    let state = crate::protocol::restore()?;
    let params = if state.is_empty() {
        controls(&plugin)?
    } else {
        plugin.load_state(&state)?;
        vec![]
    };
    #[cfg(target_os = "macos")]
    if arg == "--edit" {
        for p in &params {
            if let Some(v) = crate::editor::legacy(p.id) {
                plugin.set_parameter(p.id, v)?
            }
        }
        return crate::editor::vst(&mut plugin, channels);
    }
    let tuning = plugin
        .note_expressions()
        .is_ok_and(|list| list.iter().any(|e| e.kind == NoteExpressionType::Tuning));
    let mut buffers = AudioBuffers::new(0, channels, MAX, rate.into());
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut reply = Reply::new();
    let mut playing = None;
    let mut last_bend = 0.;
    plugin.start_processing()?;
    // Keep rendering a release even for synths that report zero tail length.
    let tail = plugin.tail_samples().max(rate / 4);
    let mut quiet = 0u32;
    while let Some(block) = Block::read(&mut input)? {
        if block.action != 0 {
            if let Some(note) = playing.take() {
                plugin.note_off(note)?;
            }
            if block.action != 2 {
                for p in &params {
                    let mut value = block.parameter(p.id).unwrap_or(p.default);
                    if p.step_count > 0 {
                        let steps = f64::from(p.step_count);
                        value = (value * steps).round() / steps;
                    }
                    plugin.set_parameter(p.id, value)?;
                }
                playing = Some(plugin.note_on(MidiChannel::Ch1, block.key, 127)?);
                if tuning {
                    last_bend = 0.;
                }
            }
        }
        if let Some(note) = playing
            && block.bend != last_bend
        {
            if tuning {
                // Map one octave either side of the per-note center.
                plugin.send_note_expression(
                    note,
                    NoteExpressionType::Tuning,
                    (0.5 + block.bend / 24.).clamp(0., 1.),
                )?;
            } else {
                // Conventional MIDI pitch wheel range is +/- two semitones.
                let value = (8192. + block.bend * 4096.).round().clamp(0., 16383.) as u16;
                plugin.send_midi_event(MidiEvent::PitchBend {
                    channel: MidiChannel::Ch1,
                    value,
                })?;
            }
            last_bend = block.bend;
        }
        // Actual channel lengths determine the frame count in vst3-host.
        buffers.block_size = block.frames;
        for channel in &mut buffers.outputs {
            channel.resize(block.frames, 0.);
        }
        buffers.clear();
        plugin.process_audio(&mut buffers)?;
        if playing.is_none() && buffers.outputs.iter().flatten().all(|s| *s == 0.) {
            quiet = quiet.saturating_add(block.frames as u32);
        } else {
            quiet = 0;
        }
        reply.write(
            &mut output,
            &buffers.outputs[0],
            &buffers.outputs[channels - 1],
            tail != u32::MAX && quiet >= tail,
        )?;
    }
    plugin.stop_processing()?;
    Ok(())
}
