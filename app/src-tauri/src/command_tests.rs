//! The `#[tauri::command]` wrappers, driven through Tauri's mock runtime (no window, no webview) against the
//! built-in simulated pedal. The logic behind each is tested directly in `tests.rs`; these check that the wrappers
//! pass their arguments on and reach the shared state.

use super::*;
use serde_json::json;
use std::future::Future;
use std::sync::atomic::AtomicU32;
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};

static APP_NUMBER: AtomicU32 = AtomicU32::new(0);

/// An app on the mock runtime with the same managed state as `run()`. Its identifier is unique, so the folders
/// it resolves (app data) never collide between tests or with the real app.
pub(crate) fn mock_app() -> tauri::App<MockRuntime> {
    let mut ctx = mock_context(noop_assets());
    ctx.config_mut().identifier = format!(
        "test.stompstation.{}.{}",
        std::process::id(),
        APP_NUMBER.fetch_add(1, Ordering::SeqCst)
    );
    mock_builder()
        .manage(Units::default())
        .manage(TunerPoll::default())
        .manage(bridge::BridgeState::default())
        .manage(tone3000::Tone3000State::default())
        .build(ctx)
        .expect("mock app")
}

pub(crate) fn run<F: Future>(f: F) -> F::Output {
    tauri::async_runtime::block_on(f)
}

fn connected() -> tauri::App<MockRuntime> {
    let app = mock_app();
    let snap = run(connect("sim".into(), None, None, app.handle().clone())).unwrap();
    assert_eq!(snap.source, "sim");
    app
}

#[test]
fn commands_report_not_connected_before_a_session_exists() {
    let app = mock_app();
    let h = || app.handle().clone();
    assert_eq!(run(refresh(None, h())).unwrap_err(), "not connected");
    assert!(run(refresh_paths(vec![], None, h())).is_err());
    assert!(run(select_preset("x".into(), None, h())).is_err());
    assert!(run(save_preset(None, h())).is_err());
    assert!(run(wifi_state(None, h())).is_err());
    let e = run(connect("nope".into(), None, None, h())).err().unwrap();
    assert!(e.contains("unknown source"));
    // setting the lock and disconnecting with no session are harmless
    run(set_editing(false, None, None, h())).unwrap();
    run(disconnect(None, h())).unwrap();
}

#[test]
fn the_device_commands_reach_the_session() {
    let app = connected();
    let h = || app.handle().clone();
    assert!(run(refresh(None, h())).is_ok());
    let paths = vec!["root\\app\\amp\\low".to_string()];
    assert!(run(refresh_paths(paths, None, h())).is_ok());
    let ch = run(select_preset("Arena Rock Stereo - CR".into(), None, h())).unwrap();
    assert!(ch.iter().any(|c| c.path == "root\\app\\router"));
    let moved = {
        let st = crate::session::default_state(app.handle());
        let g = st.0.lock().unwrap();
        stomp_core::Chain::from_tree(&g.as_ref().unwrap().tree)
            .unwrap()
            .moved(8, 4)
            .unwrap()
    };
    assert!(run(set_chain(moved.to_value(), None, h())).is_ok());
    run(save_preset(None, h())).unwrap();
    assert!(run(move_preset(0, 1, None, h())).is_ok());
    assert!(run(swap_presets(0, 1, None, h())).is_ok());
    assert!(run(store_preset("Mine".into(), None, None, None, h())).is_ok());
    assert!(run(store_preset(
        "Blank".into(),
        Some(50),
        Some(true),
        None,
        h()
    ))
    .is_ok());
    assert!(run(rename_preset(50, "Renamed".into(), None, h())).is_ok());
    assert!(run(delete_preset(50, None, h())).is_ok());
    assert!(run(select_model(
        "root\\app\\amp\\model".into(),
        "CR - Cali".into(),
        None,
        h()
    ))
    .is_ok());
    let ctl = "root\\app\\output\\pst\\ctl1";
    assert!(run(assign_knob(
        ctl.into(),
        "root\\app\\gate\\threshold".into(),
        None,
        h()
    ))
    .is_ok());
    assert!(run(assign_controller(
        ctl.into(),
        1,
        40,
        "root\\app\\reverb\\mix".into(),
        0.0,
        100.0,
        None,
        h()
    ))
    .is_ok());
    let r = run(send_midi("pc".into(), 1, 1, 0, None, h())).unwrap();
    assert!(r.note.starts_with("switched"));
    let w = run(write_value(
        "root\\app\\gate\\on_off".into(),
        json!("ON"),
        None,
        h(),
    ))
    .unwrap();
    assert_eq!(w[0].path, "root\\app\\gate\\on_off");
    let many = run(write_values(
        vec![
            WriteItem {
                path: "root\\app\\gate\\on_off".into(),
                value: json!("OFF"),
            },
            WriteItem {
                path: "root\\sys\\key".into(),
                value: json!("x"),
            },
            WriteItem {
                path: "root\\app\\delay\\fdbk".into(),
                value: json!(12.0),
            },
        ],
        None,
        h(),
    ))
    .unwrap();
    assert!(many[0].change.is_some() && many[2].change.is_some());
    assert!(many[1].change.is_none() && many[1].error.is_some());
    assert_eq!(
        run(join_wifi("Home".into(), "correct horse".into(), None, h())).unwrap(),
        "CONNECTED"
    );
    assert!(run(wifi_state(None, h())).is_ok());
    assert!(run(wifi_network(None, h())).is_ok());
    assert!(!run(has_lock_password(None, h())).unwrap());
    assert!(run(set_lock_password(Some("throwaway".into()), None, None, h())).unwrap());
    assert!(run(has_lock_password(None, h())).unwrap());
    assert!(!run(set_lock_password(None, None, None, h())).unwrap());
    assert_eq!(run(pedal_lock_state(None, h())).unwrap(), "unknown");

    // the lock turns every editing command off, and disconnecting drops the session
    run(set_editing(false, None, None, h())).unwrap();
    assert_eq!(
        run(save_preset(None, h())).unwrap_err(),
        "editing is not enabled"
    );
    // ...except Live's amp capture by CC, block taps and effect templates
    let amp = "root\\app\\amp\\model";
    let c = run(select_live_amp(amp.into(), "CR - Cali".into(), None, h())).unwrap();
    assert!(c.iter().any(|c| c.path == amp));
    let w = run(write_live_block(
        "root\\app\\gate\\on_off".into(),
        json!("ON"),
        None,
        h(),
    ))
    .unwrap();
    assert_eq!(w[0].value, json!("ON"));
    let gate = "root\\app\\gate".to_string();
    let on = (format!("{gate}\\on_off"), json!("OFF"));
    let r = run(recall_live_effect(gate, vec![], vec![on], None, h())).unwrap();
    assert_eq!(r.changes[0].value, json!("OFF"));
    assert_eq!(r.error, None);
    run(disconnect(None, h())).unwrap();
    assert_eq!(run(refresh(None, h())).unwrap_err(), "not connected");
}

#[test]
fn the_tuner_poll_starts_emits_and_stops_through_the_commands() {
    let app = connected();
    let h = app.handle().clone();
    let before = app.state::<TunerPoll>().0.load(Ordering::SeqCst);
    run(start_tuner(None, h.clone(), app.state::<TunerPoll>())).unwrap();
    assert_eq!(
        app.state::<TunerPoll>().0.load(Ordering::SeqCst),
        before + 1
    );
    std::thread::sleep(Duration::from_millis(150));
    run(stop_tuner(app.state::<TunerPoll>())).unwrap();
    assert_eq!(
        app.state::<TunerPoll>().0.load(Ordering::SeqCst),
        before + 2
    );
    run(disconnect(None, h)).unwrap();
}

#[test]
fn scanning_through_the_command_works_without_bluetooth() {
    let app = mock_app();
    let found = run(scan(false, app.handle().clone(), None)).unwrap();
    assert!(found.iter().all(|d| d.source != "ble"));
    // the start screen's address box reads the remembered address (a string, empty when none)
    let _ = wifi_last_address(app.handle().clone());
}

/// A stand-in for the Save dialog that answers `answer` (one closure type, so one instantiation of `save_with`).
fn dialog_says(
    answer: Result<Option<std::path::PathBuf>, String>,
) -> impl FnOnce(String) -> std::future::Ready<Result<Option<std::path::PathBuf>, String>> {
    move |_| std::future::ready(answer)
}

#[test]
fn exports_are_checked_before_a_dialog_and_written_where_it_chose() {
    assert_eq!(export_request("a/b.json", "{}").unwrap(), "a_b.json");
    assert!(export_request("   ", "{}").is_err());
    let big = "x".repeat(MAX_EXPORT_BYTES + 1);
    assert!(export_request("a.json", &big)
        .unwrap_err()
        .contains("too large"));

    // the command refuses a bad request before it asks for a place to save
    let app = mock_app();
    let e = run(save_export(app.handle().clone(), "..".into(), "{}".into())).unwrap_err();
    assert!(e.contains("usable file name"));
    assert!(run(save_export(app.handle().clone(), "a.json".into(), big)).is_err());

    // the dialog is asked only for a good request, with the cleaned name, and its answer is what gets written
    let tmp = tempfile::tempdir().unwrap();
    let to = tmp.path().join("chosen.json");
    let said = run(save_with(
        "a/b.json",
        "{}",
        dialog_says(Ok(Some(to.clone()))),
    ))
    .unwrap();
    assert_eq!(said, Some(to.display().to_string()));
    assert_eq!(std::fs::read_to_string(&to).unwrap(), "{}");
    assert_eq!(
        run(save_with("a.json", "{}", dialog_says(Ok(None)))).unwrap(),
        None
    );
    assert!(run(save_with("..", "{}", dialog_says(Ok(None)))).is_err());
    assert!(run(save_with("a.json", "{}", dialog_says(Err("boom".into())))).is_err());
    assert_eq!(write_chosen(None, "{}").unwrap(), None);
    let path = tmp.path().join("out.json");
    let said = write_chosen(Some(path.clone()), "{\"a\":1}")
        .unwrap()
        .unwrap();
    assert_eq!(said, path.display().to_string());
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "{\"a\":1}");
    assert!(write_chosen(Some(tmp.path().join("no/such/dir.json")), "{}").is_err());
    assert!(create_unique(&tmp.path().join("no/such/dir"), "a.json", b"x").is_err());
}

#[test]
fn a_phone_save_moves_on_when_a_folder_cannot_be_made() {
    // The iPad's "Downloads" is a folder the app may not create; a file where a folder should be does the same here.
    let tmp = tempfile::tempdir().unwrap();
    let blocked = tmp.path().join("blocked");
    std::fs::write(&blocked, b"not a folder").unwrap();
    let docs = tmp.path().join("Documents");
    let path =
        save_into_first(&[blocked.join("Downloads"), docs.clone()], "r.json", b"{}").unwrap();
    assert_eq!(path, docs.join("r.json"));
    assert_eq!(std::fs::read(&path).unwrap(), b"{}");
    assert!(save_into_first(&[blocked.join("Downloads")], "r.json", b"{}").is_err());
    assert!(save_into_first(&[], "r.json", b"{}").is_err());
}

#[test]
fn the_start_screen_list_has_usb_then_the_network_then_bluetooth() {
    let found = stomp_core::net::Found {
        name: "StompStation".into(),
        key: Some("k1".into()),
        address: "192.168.1.20:5555".into(),
    };
    let list = discovered(
        vec!["/dev/ttyACM0".into()],
        vec![found],
        vec![stomp_core::net::BleFound {
            name: "StompStation".into(),
            rssi: Some(-64),
        }],
    );
    let signals: Vec<_> = list.iter().map(|d| d.signal).collect();
    assert_eq!(signals, [None, None, Some(-64)]);
    // only the network entry knows its unit's key (for a nickname)
    let keys: Vec<_> = list.iter().map(|d| d.key.as_deref()).collect();
    assert_eq!(keys, [None, Some("k1"), None]);
    let seen: Vec<_> = list
        .iter()
        .map(|d| (d.source.as_str(), d.name.as_str(), d.address.as_deref()))
        .collect();
    assert_eq!(
        seen,
        [
            ("usb", "StompStation", Some("/dev/ttyACM0")),
            ("wifi", "StompStation", Some("192.168.1.20:5555")),
            ("ble", "StompStation", None),
        ]
    );
    assert!(discovered(vec![], vec![], vec![]).is_empty());
}

#[cfg(desktop)]
#[test]
fn a_dialog_answer_becomes_a_path_or_nothing() {
    use tauri_plugin_dialog::FilePath;
    let (tx, rx) = std::sync::mpsc::channel();
    tx.send(Some(FilePath::Path("/tmp/x.json".into()))).unwrap();
    assert_eq!(
        run(picked(rx)).unwrap(),
        Some(std::path::PathBuf::from("/tmp/x.json"))
    );
    let (tx, rx) = std::sync::mpsc::channel();
    tx.send(None).unwrap();
    assert_eq!(run(picked(rx)).unwrap(), None);
    // a dialog that went away without answering is an error, not a hang
    let (tx, rx) = std::sync::mpsc::channel::<Option<FilePath>>();
    drop(tx);
    assert!(run(picked(rx)).is_err());
}

#[test]
fn a_file_name_without_an_extension_gets_numbered_and_the_search_gives_up() {
    let tmp = tempfile::tempdir().unwrap();
    let a = create_unique(tmp.path(), "backup", b"1").unwrap();
    let b = create_unique(tmp.path(), "backup", b"2").unwrap();
    assert_eq!(a.file_name().unwrap().to_str().unwrap(), "backup");
    assert_eq!(b.file_name().unwrap().to_str().unwrap(), "backup (2)");
    for n in 3..1000 {
        std::fs::write(tmp.path().join(format!("backup ({n})")), b"x").unwrap();
    }
    assert!(create_unique(tmp.path(), "backup", b"3")
        .unwrap_err()
        .contains("Too many"));
}

#[test]
fn two_units_are_separate_pedals() {
    let app = mock_app();
    let h = || app.handle().clone();
    let b = || Some("b".to_string());
    run(connect("sim".into(), None, None, h())).unwrap();
    run(connect("sim".into(), None, b(), h())).unwrap();
    run(set_editing(false, None, None, h())).unwrap();
    run(set_editing(true, None, b(), h())).unwrap();
    let path = "root\\app\\delay\\fdbk";
    let read = |unit: Option<String>| {
        let st = app.state::<Units>().slot(unit.as_deref()).unwrap();
        let g = st.0.lock().unwrap();
        g.as_ref().unwrap().tree.get(path).unwrap().value.clone()
    };
    let before = read(None);
    let target = if before == json!(10.0) { 20.0 } else { 10.0 };
    run(write_value(path.into(), json!(target), b(), h())).unwrap();
    assert_eq!(read(b()), json!(target));
    assert_eq!(read(None), before, "a write to unit b left unit a alone");
    // editing is per unit: a is still locked
    let e = run(write_value(path.into(), json!(target), None, h())).unwrap_err();
    assert!(e.contains("editing"));
    // closing b leaves a connected
    run(disconnect(b(), h())).unwrap();
    assert_eq!(run(refresh(b(), h())).unwrap_err(), "not connected");
    assert!(run(refresh(None, h())).is_ok());
}

#[test]
fn unit_ids_are_checked_and_limited() {
    let units = Units::default();
    assert!(units.slot(None).is_ok());
    let a = units.slot(Some(DEFAULT_UNIT)).unwrap();
    assert!(std::sync::Arc::ptr_eq(&a.0, &units.slot(None).unwrap().0));
    for bad in ["", "A", "../x", "toolongname", "a b"] {
        assert!(units.slot(Some(bad)).is_err(), "{bad:?}");
    }
    for i in 1..MAX_UNITS {
        units
            .slot(Some(&((b'a' + i as u8) as char).to_string()))
            .unwrap();
    }
    assert!(units.slot(Some("z")).err().unwrap().contains("at most"));
    assert!(
        units.slot(Some("b")).is_ok(),
        "an existing unit is still found"
    );
    assert_eq!(units.all().len(), MAX_UNITS);
}

#[test]
fn a_pedal_open_as_one_unit_cannot_be_opened_as_another() {
    let app = mock_app();
    let h = || app.handle().clone();
    run(connect("sim".into(), None, None, h())).unwrap();
    let units = app.state::<Units>();
    let a = units.slot(None).unwrap();
    *a.2.lock().unwrap() = Some("usb:/dev/A".into());
    let ports = || vec!["/dev/A".to_string(), "/dev/B".to_string()];
    // USB with no port: the first one no other unit holds
    let (addr, link) = claim_link(&units, "b", "usb", None, ports).unwrap();
    assert_eq!(
        (addr.as_deref(), link.as_deref()),
        (Some("/dev/B"), Some("usb:/dev/B"))
    );
    let e = claim_link(&units, "b", "usb", None, || vec!["/dev/A".to_string()]).unwrap_err();
    assert!(e.contains("already open"), "{e}");
    let e = claim_link(&units, "b", "usb", Some("/dev/A"), Vec::new).unwrap_err();
    assert_eq!(e, "That pedal is already open as pedal a.");
    // the unit itself may reopen its own pedal (switching transport, reconnecting)
    assert!(claim_link(&units, "a", "usb", Some("/dev/A"), Vec::new).is_ok());
    // Bluetooth opens the first pedal it finds: one unit at a time
    *a.2.lock().unwrap() = Some("ble".into());
    assert!(claim_link(&units, "b", "ble", None, Vec::new)
        .unwrap_err()
        .contains("Bluetooth"));
    // the simulator has no link: any number of units
    assert_eq!(
        claim_link(&units, "b", "sim", None, Vec::new).unwrap(),
        (None, None)
    );
    // a closed unit holds nothing
    run(disconnect(None, h())).unwrap();
    assert!(a.2.lock().unwrap().is_none());
    assert!(claim_link(&units, "b", "ble", None, Vec::new).is_ok());
}

#[test]
fn up_to_max_units_simulated_pedals_can_be_open_at_once() {
    let app = mock_app();
    let h = || app.handle().clone();
    let ids: Vec<String> = (0..MAX_UNITS)
        .map(|i| ((b'a' + i as u8) as char).to_string())
        .collect();
    for id in &ids {
        run(connect("sim".into(), None, Some(id.clone()), h())).unwrap();
    }
    for id in &ids {
        assert!(run(refresh(Some(id.clone()), h())).is_ok(), "{id}");
    }
    let e = run(connect("sim".into(), None, Some("z".into()), h()))
        .err()
        .unwrap();
    assert!(e.contains("at most"), "{e}");
}
