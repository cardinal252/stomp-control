//! What the app remembers about finding the pedal on the network: the last Wi-Fi address that
//! connected, and the ports pedals have been heard on. Kept in `wifi.json` in the app's data folder
//! on this device; never sent anywhere. With it the start screen can try the last address straight
//! away and, when announcements do not get through, sweep the local network on those ports.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use stomp_core::net::SWEEP_PORTS;

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq, Eq)]
pub(crate) struct WifiMemory {
    /// `ip:port` of the last Wi-Fi connection that worked.
    #[serde(default)]
    pub(crate) last: Option<String>,
    /// Ports pedals have been heard on, most recent first.
    #[serde(default)]
    pub(crate) ports: Vec<u16>,
}

/// The port of an `ip:port` (or `[v6]:port`) address, if it has a usable one.
pub(crate) fn port_of(address: &str) -> Option<u16> {
    let (_, port) = address.trim().rsplit_once(':')?;
    port.parse::<u16>().ok().filter(|&p| p != 0)
}

impl WifiMemory {
    /// Read the file; anything missing or unreadable is an empty memory.
    pub(crate) fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub(crate) fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_string(self).map_err(std::io::Error::other)?;
        std::fs::write(path, json)
    }

    /// Note the port of an address a pedal was found or connected on. Says whether anything changed.
    pub(crate) fn learn(&mut self, address: &str) -> bool {
        let Some(port) = port_of(address) else {
            return false;
        };
        if self.ports.first() == Some(&port) {
            return false;
        }
        self.ports.retain(|&p| p != port);
        self.ports.insert(0, port);
        self.ports.truncate(SWEEP_PORTS);
        true
    }

    /// Note a Wi-Fi connection that worked. Says whether anything changed.
    pub(crate) fn remember(&mut self, address: &str) -> bool {
        let address = address.trim();
        let learned = self.learn(address);
        if port_of(address).is_none() || self.last.as_deref() == Some(address) {
            return learned;
        }
        self.last = Some(address.to_string());
        true
    }
}

/// Where the memory is kept: `wifi.json` in the app's data folder.
pub(crate) fn memory_path<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Option<PathBuf> {
    use tauri::Manager;
    app.path().app_data_dir().ok().map(|d| d.join("wifi.json"))
}

/// Load, change and save the memory in one step; a save that fails only costs the memory.
pub(crate) fn update_memory<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    change: impl FnOnce(&mut WifiMemory) -> bool,
) {
    let Some(path) = memory_path(app) else {
        return;
    };
    let mut m = WifiMemory::load(&path);
    if change(&mut m) {
        if let Err(e) = m.save(&path) {
            stomp_core::diag::log("wifi", format!("could not save the Wi-Fi memory: {e}"));
        }
    }
}

pub(crate) fn load_memory<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> WifiMemory {
    memory_path(app)
        .map(|p| WifiMemory::load(&p))
        .unwrap_or_default()
}

/// The last Wi-Fi address that connected, for the start screen's address box (empty when none).
#[tauri::command]
pub fn wifi_last_address<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> String {
    load_memory(&app).last.unwrap_or_default()
}
