// macOS runs this process on its main thread, separate from playback.
use crate::{Control, Host, Result, protocol};
use clack_extensions::{
    gui::{GuiApiType, GuiConfiguration, PluginGui, Window},
    params::PluginParams,
    state::PluginState,
};
use clack_host::{events::event_types::ParamValueEvent, prelude::*};
use std::{ffi::c_void, sync::atomic::Ordering};

unsafe extern "C" {
    fn editor_init();
    fn editor_parent(width: i32, height: i32) -> *mut c_void;
    fn editor_show();
    fn editor_tick() -> bool;
    fn editor_resize(width: i32, height: i32);
}
pub fn init() {
    unsafe { editor_init() }
}

pub fn legacy(id: u32) -> Option<f64> {
    let values: serde_json::Value =
        serde_json::from_str(&std::env::var("TRKR_LEGACY").ok()?).ok()?;
    Some(values[format!("p{id}")].as_f64()?.clamp(0., 100.) / 100.)
}

pub fn vst(plugin: &mut vst3_host::Plugin, channels: usize) -> Result<()> {
    if !plugin.has_editor() {
        return Err("This VST3 has no native editor".into());
    }
    let (w, h) = plugin.get_editor_size().unwrap_or((800, 500));
    // The host retains the NSView until after close_editor.
    let parent = unsafe { vst3_host::WindowHandle::from_nsview(editor_parent(w, h)) };
    let mut buffers = vst3_host::audio::AudioBuffers::new(0, channels, 128, 44100.);
    plugin.start_processing()?;
    plugin.open_editor(parent)?;
    unsafe { editor_show() };
    loop {
        let visible = unsafe { editor_tick() };
        // Deliver controller edits to the processor before requesting its state.
        buffers.clear();
        plugin.process_audio(&mut buffers)?;
        if !visible {
            break;
        }
        if let Some((w, h)) = plugin.take_editor_resize_request() {
            unsafe { editor_resize(w, h) }
        }
    }
    plugin.close_editor()?;
    plugin.stop_processing()?;
    protocol::save(&plugin.save_state()?)
}

pub fn clap(instance: &mut PluginInstance<Host>, controls: &[Control]) -> Result<()> {
    let handle = instance.plugin_handle();
    let gui = handle
        .get_extension::<PluginGui>()
        .ok_or("This CLAP synth has no native editor")?;
    let state = handle
        .get_extension::<PluginState>()
        .ok_or("CLAP synth cannot save its state")?;
    let params = handle.get_extension::<PluginParams>();
    let mut events = EventBuffer::new();
    for p in controls {
        if let Some(v) = legacy(p.id.get()) {
            let v = p.min + (p.max - p.min) * v;
            events.push(&ParamValueEvent::new(
                0,
                p.id,
                Pckn::match_all(),
                if p.stepped { v.round() } else { v },
            ));
        }
    }
    let mut replies = EventBuffer::new();
    let mut flush = |instance: &mut PluginInstance<Host>| {
        if let Some(params) = &params {
            replies.clear();
            params.flush(
                &mut instance.inactive_plugin_handle().unwrap(),
                &InputEvents::from_buffer(&events),
                &mut OutputEvents::from_buffer(&mut replies),
            );
            events.clear();
        }
    };
    flush(instance);
    let handle = instance.plugin_handle();
    gui.create(
        &handle,
        GuiConfiguration {
            api_type: GuiApiType::COCOA,
            is_floating: false,
        },
    )?;
    let result = (|| -> Result<()> {
        let handle = instance.plugin_handle();
        let size = gui.get_size(&handle).ok_or("CLAP editor has no size")?;
        // The parent view lives until after gui.destroy.
        unsafe {
            gui.set_parent(
                &handle,
                Window::from_cocoa_nsview(editor_parent(size.width as i32, size.height as i32)),
            )?
        };
        gui.show(&handle)?;
        unsafe { editor_show() };
        loop {
            let visible = unsafe { editor_tick() };
            if instance.access_shared_handler(|host| host.callback.swap(false, Ordering::AcqRel)) {
                instance.call_on_main_thread_callback()
            }
            flush(instance);
            if !visible {
                break;
            }
        }
        gui.hide(&instance.plugin_handle())?;
        Ok(())
    })();
    gui.destroy(&instance.plugin_handle());
    result?;
    let mut data = Vec::new();
    state.save(&instance.plugin_handle(), &mut data)?;
    protocol::save(&data)
}
