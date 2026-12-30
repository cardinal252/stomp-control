//! TONE3000's pages in a browser tab over the app on Android (`WebPagePlugin.kt`).
//!
//! The sign-in comes back through the app's own link (`APP_REDIRECT`), not the loopback listener of the other systems:
//! Android may suspend an app while a browser is in front, and the link brings it back.

// coverage: Android only; needs a device or an emulator (docs/android.md). What the link says is read in `callback.rs`.

use super::PageEvent;
use serde_json::{json, Value};
use std::sync::mpsc::Sender;
use std::sync::OnceLock;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::plugin::TauriPlugin;
use tauri::Runtime;

type Run = Box<dyn Fn(&str, Value) -> Result<(), String> + Send + Sync>;
static RUN: OnceLock<Run> = OnceLock::new();

pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("webpage")
        .setup(|_app, api| {
            match api.register_android_plugin("app.stompcontrol.desktop", "WebPagePlugin") {
                Ok(h) => {
                    let _ = RUN.set(Box::new(move |command, args| {
                        h.run_mobile_plugin::<Value>(command, args)
                            .map(drop)
                            .map_err(|e| e.to_string())
                    }));
                }
                Err(e) => stomp_core::diag::log("tone3000", format!("no web page plugin: {e}")),
            }
            Ok(())
        })
        .build()
}

fn run(command: &str, args: Value) -> Result<(), String> {
    RUN.get().ok_or("Web pages cannot be opened here.")?(command, args)
}

/// Show a page. Blocks until the browser was asked, so do not call it on the main thread.
pub(super) fn show(url: &str) -> Result<(), String> {
    run("open", json!({ "url": url }))
}

/// Show the sign-in page; `tx` hears the app's link being opened, or the tab being closed.
pub(super) fn sign_in(url: &str, tx: Sender<PageEvent>) -> Result<(), String> {
    let channel = Channel::<Value>::new(move |body| {
        if let InvokeResponseBody::Json(text) = body {
            let v: Value = serde_json::from_str(&text).unwrap_or_default();
            let _ = tx.send(match v["url"].as_str() {
                Some(u) => PageEvent::Link(u.into()),
                None => PageEvent::Closed,
            });
        }
        Ok(())
    });
    run("open", json!({ "url": url, "channel": channel }))
}

/// Stop listening for the link.
pub(super) fn done() {
    let _ = run("forget", json!({}));
}
