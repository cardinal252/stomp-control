//! Tauri shell: owns the device session and exposes read-only commands to the UI.
//! All protocol logic lives in `stomp-core`; this file is glue.

#[cfg(target_os = "android")]
mod android_midi;
mod bluetooth;
mod bluetooth_midi;
mod bridge;
mod device;
mod diagnostics;
mod discovery;
mod export;
mod firmware;
mod meters;
mod session;
mod tone3000;
mod tuner;
mod unit_report;
mod updater;
mod wifi_memory;

use device::*;
use diagnostics::*;
use discovery::*;
use export::*;
use session::*;
use tuner::*;
use unit_report::unit_report_data;
use wifi_memory::*;

use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use stomp_core::ble::BleTransport;
use stomp_core::net::TcpTransport;
use stomp_core::policy::{TUNER_ON, TUNER_REF};
use stomp_core::secrets::{is_id_path, is_secret_path, mask_id};
#[cfg(not(any(target_os = "ios", target_os = "android")))]
use stomp_core::serial::SerialTransport;
use stomp_core::tuner::note_from_freq;
use stomp_core::{
    hardware_write_allowed, Client, MidiMessage, SimDevice, Transport, Tree, WriteKind,
};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_from_env(std::env::var("STOMPSTATION_DIAG").ok().as_deref());
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_dialog::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(android_midi::plugin())
        .plugin(tone3000::android::plugin());
    builder
        .plugin(bluetooth::plugin())
        .manage(Units::default())
        .manage(TunerPoll::default())
        .manage(bridge::BridgeState::default())
        .manage(tone3000::Tone3000State::default())
        .manage(updater::UpdateState::default())
        .manage(firmware::FirmwareState::default())
        .on_page_load(|webview, payload| {
            // A (re)load throws away the page's tuner and bridge listeners: stop the poll thread and the MIDI
            // bridge they fed, so nothing keeps writing to the pedal with no screen to show it.
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                let app = webview.app_handle();
                app.state::<TunerPoll>().0.fetch_add(1, Ordering::SeqCst);
                let _ = bridge::stop_in(&app.state::<bridge::BridgeState>());
            }
        })
        .on_window_event(|window, event| {
            // Closing or quitting: stop polling and make sure the tuner is off.
            if matches!(
                event,
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
            ) {
                let app = window.app_handle();
                app.state::<TunerPoll>().0.fetch_add(1, Ordering::SeqCst);
                // Never wait for the device lock on the window thread: a stuck request would freeze the close.
                for state in app.state::<Units>().all() {
                    let _ = disconnect_in(&state);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            connect,
            diagnostics_set,
            diagnostics_enabled,
            diagnostics_report,
            diagnostics_clear,
            unit_report_data,
            scan,
            bluetooth_default,
            available_sources,
            save_export,
            refresh,
            refresh_paths,
            start_tuner,
            stop_tuner,
            write_value,
            write_values,
            write_live_block,
            recall_live_effect,
            join_wifi,
            wifi_state,
            wifi_network,
            wifi_last_address,
            set_lock_password,
            unlock_pedal,
            has_lock_password,
            pedal_lock_state,
            set_editing,
            select_preset,
            select_model,
            select_live_amp,
            set_chain,
            save_preset,
            move_preset,
            swap_presets,
            store_preset,
            delete_preset,
            rename_preset,
            upload_ir,
            upload_model,
            rename_model,
            delete_model,
            move_model,
            download_model,
            assign_knob,
            assign_controller,
            bluetooth::bluetooth_prepare,
            bluetooth_midi::bluetooth_midi_kind,
            bluetooth_midi::bluetooth_midi_open,
            bluetooth_midi::bluetooth_midi_scan,
            bluetooth_midi::bluetooth_midi_known,
            bluetooth_midi::bluetooth_midi_connect,
            bluetooth_midi::bluetooth_midi_disconnect,
            bridge::bridge_ports,
            bridge::bridge_start,
            bridge::bridge_set_rules,
            bridge::bridge_stop,
            tone3000::tone3000_status,
            tone3000::tone3000_sign_in,
            tone3000::tone3000_cancel_sign_in,
            tone3000::tone3000_sign_out,
            tone3000::tone3000_tones,
            tone3000::tone3000_tone,
            tone3000::tone3000_download,
            tone3000::tone3000_library,
            tone3000::tone3000_library_delete,
            tone3000::tone3000_library_move,
            tone3000::tone3000_library_import,
            tone3000::tone3000_open_library,
            tone3000::tone3000_open_url,
            firmware::firmware_check,
            firmware::firmware_open_page,
            firmware::firmware_choose_file,
            firmware::firmware_install,
            firmware::firmware_clear,
            meters::read_meters,
            updater::update_check,
            updater::update_download,
            updater::update_install,
            send_midi,
            disconnect
        ])
        .run(tauri::generate_context!())
        .expect("error while running Stomp Control");
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod command_tests;

#[cfg(test)]
mod live_recall_tests;

#[cfg(test)]
mod lifecycle_proof_tests;
