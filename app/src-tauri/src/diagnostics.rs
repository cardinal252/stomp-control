//! Diagnostics commands: switch the opt-in log (see `stomp_core::diag`) on or off and hand it to the UI to
//! copy or save. Off by default; `STOMPSTATION_DIAG=1` turns it on from launch.

use super::*;
use stomp_core::diag;

/// What the report says about the app and where it runs. No device details.
pub(crate) fn report_header() -> String {
    format!(
        "Stomp Control {} ({}, {} {})\nbluetooth scan on open: {}",
        env!("CARGO_PKG_VERSION"),
        if cfg!(debug_assertions) {
            "debug"
        } else {
            "release"
        },
        std::env::consts::OS,
        std::env::consts::ARCH,
        bluetooth_default(),
    )
}

/// Turn diagnostics on at launch when `STOMPSTATION_DIAG=1`.
pub(crate) fn init_from_env(value: Option<&str>) {
    if value == Some("1") {
        diag::set_enabled(true);
    }
}

/// After a connect: the unit's name and firmware, lines it sent that could not be read, and how its tree differs
/// from the PRO's (structure only, see `stomp_core::unit_diag`). Nothing is built while diagnostics is off.
pub(crate) fn log_unit(tree: &stomp_core::node::Tree) {
    if !diag::enabled() {
        return;
    }
    let Ok(pro) = stomp_core::node::Tree::from_browse(crate::session::SIM_TREE) else {
        return;
    };
    for line in stomp_core::unit_diag::describe(tree, &pro) {
        diag::log("unit", line);
    }
}

#[tauri::command]
pub fn diagnostics_set(on: bool) {
    diag::set_enabled(on);
    if on {
        diag::log("app", report_header().replace('\n', "; "));
    }
}

#[tauri::command]
pub fn diagnostics_enabled() -> bool {
    diag::enabled()
}

#[tauri::command]
pub fn diagnostics_report() -> String {
    diag::report(&report_header())
}

#[tauri::command]
pub fn diagnostics_clear() {
    diag::clear();
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// The log is process-wide, so tests that switch it must not overlap (shared with other modules' tests).
    pub(crate) static LOG_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn the_header_names_the_app_and_nothing_about_the_pedal() {
        let h = report_header();
        assert!(h.starts_with("Stomp Control "));
        assert!(h.contains(std::env::consts::OS));
    }

    #[test]
    fn only_one_turns_it_on_from_the_environment() {
        let _g = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        init_from_env(Some("0"));
        init_from_env(None);
        assert!(!diag::enabled());
        init_from_env(Some("1"));
        assert!(diag::enabled());
        diagnostics_clear();
        diag::set_enabled(false);
    }

    #[test]
    fn the_commands_switch_the_log_and_hand_it_over_with_the_header() {
        let _g = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        diagnostics_set(true);
        assert!(diagnostics_enabled());
        let on = diagnostics_report();
        assert!(on.contains("Stomp Control "), "{on}");
        assert!(on.contains("bluetooth scan on open"), "{on}");
        // the header goes in as one line of the log, not several
        assert!(on.contains("; bluetooth scan on open"), "{on}");
        diagnostics_clear();
        diagnostics_set(false);
        assert!(!diagnostics_enabled());
        // what was recorded can still be saved after switching off, and clearing empties it
        let off = diagnostics_report();
        assert!(off.starts_with("Stomp Control "), "{off}");
        assert!(!off.contains("; bluetooth scan on open"), "{off}");
    }

    #[test]
    fn a_scan_logs_the_usb_ports_and_a_short_network_wait() {
        let _g = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        diagnostics_set(true);
        let _ = crate::discovery::scan_devices(
            false,
            &crate::wifi_memory::WifiMemory::default(),
            false,
        );
        let log = diagnostics_report();
        diagnostics_clear();
        diagnostics_set(false);
        assert!(log.contains("scan  serial ports: "), "{log}");
        // with a pedal on USB the wait is short anyway, and nothing is said about it
        assert!(
            log.contains("network scan kept short") || log.contains("recognised as a pedal"),
            "{log}"
        );
    }

    #[test]
    fn a_connect_logs_the_unit_and_how_it_differs_from_the_pro() {
        let _g = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        diagnostics_set(true);
        let _ = crate::session::open_session("sim", None).expect("sim opens");
        let log = diagnostics_report();
        diagnostics_clear();
        diagnostics_set(false);
        assert!(
            log.contains("unit  unit: name StompStation PRO, firmware "),
            "{log}"
        );
        // the simulator is the PRO's own tree: nothing differs
        assert!(
            log.contains("0 node(s) only on this unit, 0 PRO node(s) missing"),
            "{log}"
        );
        assert!(!log.contains("only here:"), "{log}");
    }
}

#[cfg(test)]
mod source_tests {
    use crate::discovery::available_sources_for;

    #[test]
    fn mobile_builds_do_not_offer_what_they_cannot_open() {
        assert_eq!(
            available_sources_for(false, false),
            ["usb", "ble", "wifi", "sim"]
        );
        assert_eq!(available_sources_for(true, false), ["ble", "wifi", "sim"]); // iOS
        assert_eq!(available_sources_for(true, true), ["wifi", "sim"]); // Android
    }
}
