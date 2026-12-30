//! MIDI input on Android, for the MIDI bridge. `midir` has no Android backend, so `MidiPlugin.kt` lists and opens the
//! inputs through Android's MIDI service and sends the raw bytes here; `bridge.rs` does the rest as on other systems.
//!
//! USB controllers are listed as soon as they are plugged in. A Bluetooth MIDI controller is listed only while some
//! app has it connected, which `scan` and `connect` do here (the commands are in `bluetooth_midi.rs`).

// coverage: Android only; needs a device or an emulator (docs/android.md).

use crate::bluetooth_midi::Controller;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::plugin::TauriPlugin;
use tauri::Runtime;

type Run = Box<dyn Fn(&str, Value) -> Result<Value, String> + Send + Sync>;
/// Calls a command of `MidiPlugin.kt` and waits for its answer (never from the main thread, which answers).
static RUN: OnceLock<Run> = OnceLock::new();

pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("midi")
        .setup(|_app, api| {
            // A failure leaves the app without MIDI, not without a window.
            match api.register_android_plugin("app.stompcontrol.desktop", "MidiPlugin") {
                Ok(h) => {
                    let _ = RUN.set(Box::new(move |command, args| {
                        h.run_mobile_plugin::<Value>(command, args)
                            .map_err(|e| e.to_string())
                    }));
                }
                Err(e) => stomp_core::diag::log("midi", format!("no MIDI plugin: {e}")),
            }
            Ok(())
        })
        .build()
}

fn run(command: &str, args: Value) -> Result<Value, String> {
    RUN.get().ok_or("MIDI input is not available")?(command, args)
}

/// The names of the MIDI inputs, in a stable order.
pub fn input_names() -> Result<Vec<String>, String> {
    let v = run("inputs", json!({}))?;
    serde_json::from_value(v["names"].clone()).map_err(|e| e.to_string())
}

async fn run_async(command: &'static str, args: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || run(command, args))
        .await
        .map_err(|e| e.to_string())?
}

/// The Bluetooth MIDI controllers heard in a few seconds, and those connected already.
pub async fn scan() -> Result<Vec<Controller>, String> {
    stomp_core::ble::wait_for_scan_start().await;
    let v = run_async("scan", json!({})).await?;
    let found: Vec<Controller> =
        serde_json::from_value(v["controllers"].clone()).map_err(|e| e.to_string())?;
    stomp_core::diag::log("midi", format!("{} Bluetooth controller(s)", found.len()));
    Ok(found)
}

/// The controllers connected before; the plugin reconnects them by itself.
pub async fn known() -> Result<Vec<Controller>, String> {
    let v = run_async("known", json!({})).await?;
    serde_json::from_value(v["controllers"].clone()).map_err(|e| e.to_string())
}

pub async fn connect(address: String) -> Result<(), String> {
    let done = run_async("connect", json!({ "id": address })).await;
    stomp_core::diag::log(
        "midi",
        match &done {
            Ok(_) => "Bluetooth controller connected".into(),
            Err(e) => format!("Bluetooth controller: {e}"),
        },
    );
    done.map(drop)
}

pub async fn disconnect(address: String) -> Result<(), String> {
    run_async("disconnect", json!({ "id": address }))
        .await
        .map(drop)
}

type Receiver = Box<dyn FnMut(&[u8]) + Send>;

/// An open input; dropping it closes it.
pub struct Input {
    id: u32,
    receiver: Arc<Mutex<Option<Receiver>>>,
}

impl Drop for Input {
    fn drop(&mut self) {
        // Deaf from here on, so an input opened again is not heard twice while Android closes this one.
        *self.receiver.lock().unwrap_or_else(|e| e.into_inner()) = None;
        // Inputs are also dropped on the main thread (a page load), which must not wait for its own answer.
        let id = self.id;
        std::thread::spawn(move || {
            let _ = run("close", json!({ "id": id }));
        });
    }
}

/// Open the input at `index` of the current list, provided it still has this `name`.
pub fn open(
    index: usize,
    name: &str,
    receive: impl FnMut(&[u8]) + Send + 'static,
) -> Result<Input, String> {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let input = Input {
        id: NEXT.fetch_add(1, Ordering::Relaxed),
        receiver: Arc::new(Mutex::new(Some(Box::new(receive)))),
    };
    let receiver = input.receiver.clone();
    let channel = Channel::<Value>::new(move |body| {
        if let InvokeResponseBody::Json(text) = body {
            if let Ok(bytes) = serde_json::from_str::<Vec<u8>>(&text) {
                if let Some(f) = &mut *receiver.lock().unwrap_or_else(|e| e.into_inner()) {
                    f(&bytes);
                }
            }
        }
        Ok(())
    });
    run(
        "open",
        json!({ "id": input.id, "index": index, "name": name, "channel": channel }),
    )?;
    Ok(input)
}
