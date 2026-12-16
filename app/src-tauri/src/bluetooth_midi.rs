//! Bluetooth MIDI: connecting a BLE MIDI controller so that its port shows up in the MIDI bridge.
//!
//! On iPadOS a Bluetooth MIDI device is not connected in Settings › Bluetooth: an app has to show Apple's own
//! Bluetooth MIDI screen (`CABTMIDICentralViewController`, CoreAudioKit), which scans for devices, lists ones
//! connected before and connects them. A connected device is a CoreMIDI port for every app on the device, so the
//! bridge then finds it like any other input. On macOS the same is done in Audio MIDI Setup (Window › Show MIDI
//! Studio, then Bluetooth), which this opens. Windows, Linux and Android have no such screen here.

use serde::Serialize;
use tauri::Runtime;
#[cfg(target_os = "ios")]
use tauri::{Emitter, Manager};

/// The event sent when the iPad's Bluetooth MIDI screen is closed, so the screen can list ports again.
#[cfg_attr(not(target_os = "ios"), allow(dead_code))]
pub const CLOSED_EVENT: &str = "bluetooth-midi-closed";

/// What this platform offers for connecting a Bluetooth MIDI device.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Apple's Bluetooth MIDI screen, shown inside the app (iOS and iPadOS).
    Picker,
    /// The system's own tool, opened beside the app (Audio MIDI Setup on macOS).
    System,
    /// Nothing: pair the device in the operating system, if it can.
    None,
}

pub const fn kind() -> Kind {
    if cfg!(target_os = "ios") {
        Kind::Picker
    } else if cfg!(target_os = "macos") {
        Kind::System
    } else {
        Kind::None
    }
}

#[tauri::command]
pub fn bluetooth_midi_kind() -> Kind {
    kind()
}

/// Show the Bluetooth MIDI screen (iOS) or open Audio MIDI Setup (macOS).
#[tauri::command]
pub async fn bluetooth_midi_open<R: Runtime>(webview: tauri::Webview<R>) -> Result<(), String> {
    // coverage: platform UI; `kind` is covered by a test.
    open(webview)
}

#[cfg(target_os = "ios")]
fn open<R: Runtime>(webview: tauri::Webview<R>) -> Result<(), String> {
    // Each step is in the crash trail (`crate::trail`): if the system screen takes the app down, the next
    // diagnostics report says where.
    let class = crate::trail::around("bluetooth midi: load CoreAudioKit", || {
        ios::picker_class().ok_or("This device has no Bluetooth MIDI screen")
    })?;
    let app = webview.app_handle().clone();
    webview
        .with_webview(move |w| {
            let host = w.view_controller();
            crate::trail::begin("bluetooth midi: show screen");
            let shown = ios::present(host, class, move || {
                crate::trail::done("bluetooth midi: screen open", "closed with Done");
                let _ = app.emit(CLOSED_EVENT, ());
            });
            crate::trail::done("bluetooth midi: show screen", shown);
            if shown == "shown" {
                crate::trail::begin("bluetooth midi: screen open");
            }
        })
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
fn open<R: Runtime>(_webview: tauri::Webview<R>) -> Result<(), String> {
    // The screen lists the ports again when its window is back in front.
    std::process::Command::new("open")
        .args(["-b", "com.apple.audio.AudioMIDISetup"])
        .status()
        .map_err(|e| e.to_string())
        .and_then(|s| {
            if s.success() {
                Ok(())
            } else {
                Err("Could not open Audio MIDI Setup".into())
            }
        })
}

#[cfg(not(any(target_os = "ios", target_os = "macos")))]
fn open<R: Runtime>(_webview: tauri::Webview<R>) -> Result<(), String> {
    Err("Connect a Bluetooth MIDI device in your system's Bluetooth settings".into())
}

#[cfg(target_os = "ios")]
mod ios {
    use block2::RcBlock;
    use objc2::rc::{Retained, Weak};
    use objc2::runtime::AnyClass;
    use objc2::{msg_send, MainThreadMarker, MainThreadOnly};
    use objc2_ui_kit::{
        UIAction, UIBarButtonItem, UIBarButtonSystemItem, UIModalPresentationStyle,
        UINavigationController, UIViewController,
    };
    use std::ffi::c_void;
    use std::ptr::NonNull;

    extern "C" {
        fn dlopen(path: *const std::ffi::c_char, mode: i32) -> *mut c_void;
    }
    const RTLD_LAZY: i32 = 1;

    /// Apple's Bluetooth MIDI screen class. It lives in CoreAudioKit, which the Xcode project does not link, so the
    /// framework is loaded here (once; loading it again is a no-op).
    pub fn picker_class() -> Option<&'static AnyClass> {
        // SAFETY: a system framework path, loaded lazily; the handle is kept for the life of the app.
        // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
        unsafe {
            dlopen(
                c"/System/Library/Frameworks/CoreAudioKit.framework/CoreAudioKit".as_ptr(),
                RTLD_LAZY,
            )
        };
        AnyClass::get(c"CABTMIDICentralViewController")
    }

    /// Present Apple's Bluetooth MIDI screen in a sheet with a Done button over `host` (the window's root view
    /// controller). Runs on the main thread (`with_webview` calls it there). `on_close` runs when Done is tapped.
    /// Returns what happened, for the crash trail: "shown", or why not.
    pub fn present(
        host: *mut c_void,
        class: &AnyClass,
        on_close: impl Fn() + 'static,
    ) -> &'static str {
        let Some(mtm) = MainThreadMarker::new() else {
            return "not on the main thread";
        };
        let Some(host) = NonNull::new(host.cast::<UIViewController>()) else {
            return "no view controller";
        };
        // SAFETY: tauri hands over the window's live root view controller, used only on the main thread.
        let mut top: Retained<UIViewController> =
            // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
            unsafe { Retained::retain(host.as_ptr()) }.expect("non-null view controller");
        // Present over whatever is already up (a sheet of our own, say), never from a controller that is presenting.
        while let Some(next) = top.presentedViewController() {
            top = next;
        }
        // SAFETY: CABTMIDICentralViewController is a UITableViewController subclass; `new` returns a +1 object.
        // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
        let picker: Retained<UIViewController> = unsafe { msg_send![class, new] };
        let nav = UINavigationController::initWithRootViewController(
            UINavigationController::alloc(mtm),
            &picker,
        );
        nav.setModalPresentationStyle(UIModalPresentationStyle::FormSheet);
        // Only Done closes it, so the app always hears that it closed (a swipe down would not tell us).
        nav.setModalInPresentation(true);
        let weak = Weak::from_retained(&nav);
        let handler = RcBlock::new(move |_: NonNull<UIAction>| {
            if let Some(nav) = weak.load() {
                nav.dismissViewControllerAnimated_completion(true, None);
            }
            on_close();
        });
        // SAFETY: the block lives as long as the action that copies it.
        // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
        let action = unsafe { UIAction::actionWithHandler(RcBlock::as_ptr(&handler), mtm) };
        let done = UIBarButtonItem::initWithBarButtonSystemItem_primaryAction(
            UIBarButtonItem::alloc(mtm),
            UIBarButtonSystemItem::Done,
            Some(&action),
        );
        picker.navigationItem().setRightBarButtonItem(Some(&done));
        top.presentViewController_animated_completion(&nav, true, None);
        "shown"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_platform_names_what_it_offers() {
        let want = if cfg!(target_os = "ios") {
            "\"picker\""
        } else if cfg!(target_os = "macos") {
            "\"system\""
        } else {
            "\"none\""
        };
        assert_eq!(serde_json::to_string(&bluetooth_midi_kind()).unwrap(), want);
    }
}
