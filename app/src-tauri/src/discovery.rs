//! Finding pedals for the start screen (USB ports, the local network, Bluetooth).

use super::*;

/// A pedal the start screen found, with how to connect to it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub(crate) struct Discovered {
    /// `usb`, `ble` or `wifi`: the `source` to pass to `connect`.
    pub(crate) source: String,
    pub(crate) name: String,
    /// The port path (`usb`) or `ip:port` (`wifi`) to pass as `address`; none for Bluetooth.
    pub(crate) address: Option<String>,
    /// Signal strength in dBm where the scan reports one (Bluetooth only); none otherwise.
    pub(crate) signal: Option<i16>,
    /// The unit's key ([`stomp_core::net::unit_key`]) when the scan learned it (Wi-Fi), for its nickname.
    pub(crate) key: Option<String>,
}

/// How long the network and Bluetooth scans listen.
pub(crate) const SCAN_WAIT: Duration = Duration::from_secs(3);

/// How long the network scan may listen while no pedal has answered: three times [`SCAN_WAIT`] (9 s), unless a
/// USB port was found or the app was told not to wait (`patient` false: the last unit connected has no Wi-Fi).
pub(crate) fn network_scan_longest(usb_found: bool, patient: bool) -> Duration {
    if usb_found || !patient {
        SCAN_WAIT
    } else {
        SCAN_WAIT * 3
    }
}

/// How long the last Wi-Fi address may take to answer when it is tried directly.
pub(crate) const DIRECT_CONNECT: Duration = Duration::from_millis(1500);
pub(crate) const DIRECT_REPLY: Duration = Duration::from_millis(1500);

/// Pedals on the network: the ones announcing themselves over mDNS (listening for `wait`, up to
/// `longest` while none answers), plus the last address that connected, asked directly at the same
/// time. If neither finds one and `sweep` is set, the local network is swept on the ports pedals have
/// been heard on (none known, no sweep).
// coverage: needs a real network; the parts (`discover_done`, `probe`, `sweep_targets`, `WifiMemory`) are tested.
pub(crate) fn find_wifi(
    memory: &WifiMemory,
    wait: Duration,
    longest: Duration,
    sweep: bool,
) -> Vec<stomp_core::net::Found> {
    use stomp_core::net::{probe, Probe};
    let last = memory.last.clone();
    let direct = std::thread::spawn(move || {
        let addr = last?.parse::<std::net::SocketAddr>().ok()?;
        match probe(addr, DIRECT_CONNECT, DIRECT_REPLY) {
            Probe::Pedal(f) => Some(f),
            Probe::Closed => {
                stomp_core::diag::log(
                    "wifi",
                    "the last address that worked did not answer (refused or no reply: the pedal is off, off Wi-Fi or at a new address)",
                );
                None
            }
            Probe::Other => {
                stomp_core::diag::log(
                    "wifi",
                    "the last address that worked answered, but not as a pedal (another device has that address now)",
                );
                None
            }
        }
    });
    let mut found = stomp_core::net::discover_up_to(wait, longest).unwrap_or_default();
    if let Some(f) = direct.join().ok().flatten() {
        if !found.iter().any(|g| g.address == f.address) {
            stomp_core::diag::log("wifi", "the last address answered as a pedal");
            found.push(f);
        }
    }
    if found.is_empty() && sweep && !memory.ports.is_empty() {
        found = stomp_core::net::sweep(&memory.ports);
    }
    found
}

/// Look for pedals on USB ports and the local network at once, and over Bluetooth when asked. A transport
/// that is unavailable (no adapter, no network) just contributes nothing.
// coverage: what the scans find needs real hardware or network announcements; `discovered` puts it together and is tested.
pub(crate) fn scan_devices(bluetooth: bool, memory: &WifiMemory, patient: bool) -> Vec<Discovered> {
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    let ports = stomp_core::serial::find_ports().unwrap_or_default();
    // every USB serial port, matched or not, so a unit the app misses on USB shows up in a user's log
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    if stomp_core::diag::enabled() {
        for line in stomp_core::serial::usb_port_report() {
            stomp_core::diag::log("scan", line);
        }
    }
    #[cfg(any(target_os = "ios", target_os = "android"))]
    let ports = Vec::new();
    // With nothing on USB, the network scan listens longer for a slow pedal (up to 9 s; Bluetooth waits up to 6 s);
    // with a pedal plugged in, it does not hold up the list. A failure is in the diagnostics log.
    let longest = network_scan_longest(!ports.is_empty(), patient);
    if !patient && ports.is_empty() {
        stomp_core::diag::log(
            "scan",
            "network scan kept short: the last unit connected has no Wi-Fi settings",
        );
    }
    // Sweeping the network is a fallback for when nothing is plugged in either.
    let sweep = ports.is_empty();
    let memory = memory.clone();
    let wifi = std::thread::spawn(move || find_wifi(&memory, SCAN_WAIT, longest, sweep));
    // Bluetooth is only scanned on request: the first scan makes macOS ask for permission.
    let ble = bluetooth
        .then(|| std::thread::spawn(|| stomp_core::ble::scan_found(SCAN_WAIT).unwrap_or_default()))
        .map(|h| h.join().unwrap_or_default())
        .unwrap_or_default();
    let wifi = wifi.join().unwrap_or_default();
    stomp_core::diag::log(
        "scan",
        format!(
            "bluetooth {}: {} usb port(s), {} on the network, {} over bluetooth",
            if bluetooth { "on" } else { "off" },
            ports.len(),
            wifi.len(),
            ble.len()
        ),
    );
    discovered(ports, wifi, ble)
}

/// The start screen's list: USB ports first, then pedals on the network, then Bluetooth ones.
pub(crate) fn discovered(
    ports: Vec<String>,
    wifi: Vec<stomp_core::net::Found>,
    ble: Vec<stomp_core::net::BleFound>,
) -> Vec<Discovered> {
    // A USB port does not say which unit is on it (PRO, Core, AMP Station...): the name comes after connecting.
    let usb = ports.into_iter().map(|port| Discovered {
        source: "usb".into(),
        name: "StompStation".into(),
        address: Some(port),
        signal: None,
        key: None,
    });
    let net = wifi.into_iter().map(|f| Discovered {
        source: "wifi".into(),
        name: f.name,
        address: Some(f.address),
        signal: None,
        key: f.key,
    });
    let bt = ble.into_iter().map(|f| Discovered {
        source: "ble".into(),
        name: f.name,
        address: None,
        signal: f.rssi,
        key: None,
    });
    usb.chain(net).chain(bt).collect()
}

/// Should the start screen look over Bluetooth on its own? Yes in release builds on desktop and
/// iOS (the bundle carries the usage string, the system asks once). Debug builds are often
/// launched from another app (an IDE, Claude) whose permissions macOS checks instead, and an
/// unlisted Bluetooth request aborts the process, so they wait for the button. Android asks
/// for the permission when the button is pressed, so there it is yes once Bluetooth can be used
/// (`bluetooth::prepare`). `STOMPSTATION_BLUETOOTH=0|1` overrides.
pub(crate) fn bluetooth_default_for(env: Option<&str>, release: bool) -> bool {
    match env {
        Some("1") => true,
        Some("0") => false,
        _ => release,
    }
}

#[tauri::command]
pub async fn bluetooth_default<R: Runtime>(app: AppHandle<R>) -> bool {
    if cfg!(target_os = "android") {
        return bluetooth::prepare(&app, false).await == bluetooth::Readiness::Ready;
    }
    bluetooth_default_here()
}

/// [`bluetooth_default`] on desktop and iOS.
pub(crate) fn bluetooth_default_here() -> bool {
    bluetooth_default_for(
        std::env::var("STOMPSTATION_BLUETOOTH").ok().as_deref(),
        !cfg!(debug_assertions),
    )
}

/// The `connect` sources this build can open: no USB serial on iOS and Android.
pub(crate) fn available_sources_for(mobile: bool) -> Vec<&'static str> {
    let mut v = Vec::new();
    if !mobile {
        v.push("usb");
    }
    v.extend(["ble", "wifi", "sim"]);
    v
}

#[tauri::command]
pub fn available_sources() -> Vec<&'static str> {
    available_sources_for(cfg!(any(target_os = "ios", target_os = "android")))
}

/// Find the pedals that are available right now, for the start screen. The ports of pedals found on
/// the network are remembered for later sweeps.
#[tauri::command]
pub async fn scan<R: Runtime>(
    bluetooth: bool,
    app: AppHandle<R>,
    patient: Option<bool>,
) -> Result<Vec<Discovered>, String> {
    blocking(move || {
        let found = scan_devices(bluetooth, &load_memory(&app), patient.unwrap_or(true));
        update_memory(&app, |m| {
            // Learn every port (no short cut: each address is noted).
            let mut changed = false;
            for a in found
                .iter()
                .filter(|d| d.source == "wifi")
                .filter_map(|d| d.address.as_deref())
            {
                changed |= m.learn(a);
            }
            changed
        });
        Ok(found)
    })
    .await
}
