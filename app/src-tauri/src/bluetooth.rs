//! Getting Bluetooth ready before a scan or a connect.
//!
//! Only Android needs it: the permission is asked for at run time, btleplug's Java half has to be started from a
//! thread that sees the app's classes, and a scan with Bluetooth (or, up to Android 11, Location) switched off just
//! finds nothing. `BluetoothPlugin.kt` does the asking. Elsewhere the system asks by itself on the first scan.

use serde::{Deserialize, Serialize};
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Runtime};

/// Whether Bluetooth can be used now, and if not, what the user has to do. The screen has the words for each.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Readiness {
    Ready,
    /// The permission was refused, now or earlier.
    Denied,
    /// Bluetooth is switched off.
    Off,
    /// Android 11 and older: a scan finds nothing while Location is switched off.
    LocationOff,
    /// The device has no Bluetooth LE.
    Missing,
    /// btleplug's Java half did not start (the reason is in the diagnostics log).
    Failed,
}

/// Check that Bluetooth can be used, asking for the permission first when `ask` is set.
#[tauri::command]
pub async fn bluetooth_prepare<R: Runtime>(
    ask: bool,
    app: AppHandle<R>,
) -> Result<Readiness, String> {
    Ok(prepare(&app, ask).await)
}

#[cfg(not(target_os = "android"))]
pub(crate) async fn prepare<R: Runtime>(_app: &AppHandle<R>, _ask: bool) -> Readiness {
    Readiness::Ready
}

#[cfg(target_os = "android")]
pub(crate) use android::prepare;

pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("bluetooth")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            android::register(_app, _api);
            Ok(())
        })
        .build()
}

// coverage: Android only; needs a device or an emulator (docs/android.md).
#[cfg(target_os = "android")]
mod android {
    use super::Readiness;
    use jni::objects::JObject;
    use jni::sys::jboolean;
    use jni::EnvUnowned;
    use tauri::plugin::{PluginApi, PluginHandle};
    use tauri::{AppHandle, Manager, Runtime};

    struct Handle<R: Runtime>(PluginHandle<R>);

    #[derive(serde::Serialize)]
    struct Args {
        ask: bool,
    }

    #[derive(serde::Deserialize)]
    struct Reply {
        state: Readiness,
    }

    /// A failure leaves the app without Bluetooth, not without a window.
    pub fn register<R: Runtime>(app: &AppHandle<R>, api: PluginApi<R, ()>) {
        match api.register_android_plugin("app.stompcontrol.desktop", "BluetoothPlugin") {
            Ok(h) => {
                app.manage(Handle(h));
            }
            Err(e) => stomp_core::diag::log("ble", format!("no Bluetooth plugin: {e}")),
        }
    }

    pub async fn prepare<R: Runtime>(app: &AppHandle<R>, ask: bool) -> Readiness {
        let Some(handle) = app.try_state::<Handle<R>>().map(|h| h.0.clone()) else {
            return Readiness::Failed;
        };
        let state = match handle
            .run_mobile_plugin_async::<Reply>("prepare", Args { ask })
            .await
        {
            Ok(r) => r.state,
            Err(e) => {
                stomp_core::diag::log("ble", format!("bluetooth check failed: {e}"));
                Readiness::Failed
            }
        };
        stomp_core::diag::log("ble", format!("bluetooth is {state:?}"));
        state
    }

    /// `BluetoothPlugin.start()`: hand btleplug the Java VM. Called on the main thread, whose class loader is the app's.
    #[no_mangle]
    pub extern "system" fn Java_app_stompcontrol_desktop_BluetoothPlugin_start<'local>(
        mut env: EnvUnowned<'local>,
        _this: JObject<'local>,
    ) -> jboolean {
        env.with_env(|env| -> jni::errors::Result<jboolean> {
            Ok(match stomp_core::ble::start_android(env) {
                Ok(()) => true,
                Err(e) => {
                    stomp_core::diag::log("ble", format!("btleplug did not start: {e}"));
                    env.exception_clear();
                    false
                }
            })
        })
        .resolve::<jni::errors::LogErrorAndDefault>()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_screen_and_the_kotlin_side_use_the_same_words() {
        for (state, word) in [
            (Readiness::Ready, "ready"),
            (Readiness::Denied, "denied"),
            (Readiness::Off, "off"),
            (Readiness::LocationOff, "location-off"),
            (Readiness::Missing, "missing"),
            (Readiness::Failed, "failed"),
        ] {
            assert_eq!(serde_json::to_value(state).unwrap(), word);
            assert_eq!(
                serde_json::from_value::<Readiness>(word.into()).unwrap(),
                state
            );
        }
        let kotlin = include_str!(
            "../gen/android/app/src/main/java/app/stompcontrol/desktop/BluetoothPlugin.kt"
        );
        for word in [
            "ready",
            "denied",
            "off",
            "location-off",
            "missing",
            "failed",
        ] {
            assert!(kotlin.contains(&format!("\"{word}\"")), "{word}");
        }
    }

    #[test]
    fn only_android_has_anything_to_prepare() {
        let app = tauri::test::mock_app();
        let state = tauri::async_runtime::block_on(bluetooth_prepare(true, app.handle().clone()));
        assert_eq!(state.unwrap(), Readiness::Ready);
    }
}
