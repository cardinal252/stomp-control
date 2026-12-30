//! The device session: the open transport and tree, how a connection is made and ended, reading values back, and the
//! helpers every command uses.

use super::*;

pub(crate) const SIM_TREE: &str = include_str!("../../../tests/fixtures/pro_tree.txt");

pub(crate) type Boxed = Box<dyn Transport + Send>;

pub(crate) struct Session {
    pub(crate) client: Client<Boxed>,
    pub(crate) tree: Tree,
    /// "usb", "ble", "wifi" or "sim". Unconfirmed protocol features are sim-only.
    pub(crate) source: String,
    /// Mirrors the UI's "Enable editing" lock; every write command refuses while it is off.
    pub(crate) editing: bool,
    /// The lock is on because Live mode is open, not because the user closed the padlock: the MIDI bridge still writes
    /// (`write_bridge_in`), and nothing else does.
    pub(crate) live: bool,
    /// Set when a request timed out or hit an I/O error ([`note_link`]): the link is probably dead, so cleanup and
    /// the MIDI bridge must not try to write to it (that would block until the transport times out). A reply the
    /// pedal refused leaves it unset.
    pub(crate) broken: bool,
}

/// The open session, and a generation that changes on every connect start, publish and disconnect.
/// A command remembers the generation it was submitted under and is refused if it has changed by the
/// time it gets the device lock, so it can never run on a different connection. Both are shared so a
/// disconnect can finish its cleanup on another thread when a request is holding the lock.
#[derive(Default, Clone)]
pub(crate) struct AppState(
    pub(crate) std::sync::Arc<Mutex<Option<Session>>>,
    pub(crate) std::sync::Arc<AtomicU64>,
    /// Which physical pedal the session is on ([`link_of`]), so no two units open the same one.
    pub(crate) std::sync::Arc<Mutex<Option<String>>>,
);

/// The unit a command acts on when it names none: the first (and, until the screen can add another, only) pedal.
pub(crate) const DEFAULT_UNIT: &str = "a";
/// How many pedals can be open at once.
pub(crate) const MAX_UNITS: usize = 8;

/// One [`AppState`] per connected pedal, keyed by a short unit id the screen chooses (`a`, `b`, ...). Each unit
/// has its own lock and generation, so a slow or stuck pedal never holds up another. The default unit always
/// exists; others are made the first time a command names them.
pub(crate) struct Units(Mutex<std::collections::BTreeMap<String, AppState>>);

impl Default for Units {
    fn default() -> Self {
        Self::from(AppState::default())
    }
}

impl From<AppState> for Units {
    /// Units whose default unit is `state` (tests hand in a state with a session already open).
    fn from(state: AppState) -> Self {
        Self(Mutex::new([(DEFAULT_UNIT.to_string(), state)].into()))
    }
}

/// A unit id is 1-8 lowercase letters, digits or `-`: it names a slot, never a path or a device.
pub(crate) fn valid_unit(id: &str) -> bool {
    (1..=8).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

impl Units {
    /// The state of `unit` (the default unit when `None`), made if it is new.
    pub(crate) fn slot(&self, unit: Option<&str>) -> Result<AppState, String> {
        let id = unit.unwrap_or(DEFAULT_UNIT);
        if !valid_unit(id) {
            return Err("unknown unit".to_string());
        }
        let mut units = self.0.lock().map_err(err)?;
        if let Some(s) = units.get(id) {
            return Ok(s.clone());
        }
        if units.len() >= MAX_UNITS {
            return Err(format!("at most {MAX_UNITS} pedals can be open at once"));
        }
        Ok(units.entry(id.to_string()).or_default().clone())
    }

    /// The default unit's state (the bridge and the tuner act on it until they learn about units).
    pub(crate) fn default_slot(&self) -> AppState {
        self.slot(None).unwrap_or_default()
    }

    /// Every other unit's state, with its id.
    pub(crate) fn others(&self, unit: &str) -> Vec<(String, AppState)> {
        self.0
            .lock()
            .map(|u| {
                u.iter()
                    .filter(|(id, _)| id.as_str() != unit)
                    .map(|(id, s)| (id.clone(), s.clone()))
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Every unit's state, for closing them all.
    pub(crate) fn all(&self) -> Vec<AppState> {
        self.0
            .lock()
            .map(|u| u.values().cloned().collect())
            .unwrap_or_default()
    }
}

/// The state of `unit` in a running app.
pub(crate) fn unit_state<R: Runtime>(
    app: &AppHandle<R>,
    unit: Option<&str>,
) -> Result<AppState, String> {
    app.state::<Units>().slot(unit)
}

/// The default unit's state in a running app.
pub(crate) fn default_state<R: Runtime>(app: &AppHandle<R>) -> AppState {
    app.state::<Units>().default_slot()
}

impl From<Mutex<Option<Session>>> for AppState {
    fn from(slot: Mutex<Option<Session>>) -> Self {
        Self(
            std::sync::Arc::new(slot),
            std::sync::Arc::default(),
            std::sync::Arc::default(),
        )
    }
}

#[derive(Serialize, Debug)]
pub(crate) struct NodeDto {
    pub(crate) path: String,
    pub(crate) meta: Value,
}

#[derive(Serialize)]
pub(crate) struct Snapshot {
    pub(crate) source: String,
    pub(crate) name: String,
    pub(crate) version: String,
    /// The unit's key ([`stomp_core::net::unit_key`] of its id), for its nickname; never the id.
    pub(crate) key: Option<String>,
    pub(crate) nodes: Vec<NodeDto>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub(crate) struct ValueChange {
    pub(crate) path: String,
    pub(crate) value: Value,
}

pub(crate) fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Run blocking device work off the async runtime (serial/BLE calls can take seconds).
pub(crate) async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(err)?
}

/// Run `f` on a blocking thread with `unit`'s session (if any) locked; `None` is the default unit.
pub(crate) async fn with_session<R: Runtime, T: Send + 'static>(
    app: AppHandle<R>,
    unit: Option<String>,
    f: impl FnOnce(Option<&mut Session>) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let state = unit_state(&app, unit.as_deref())?;
    // The ticket is taken here, before the command waits for a thread and then for the device lock.
    let ticket = state.1.load(Ordering::SeqCst);
    blocking(move || with_ticket(&state, ticket, f)).await
}

#[cfg(test)]
pub(crate) fn with_state<T>(
    state: &AppState,
    f: impl FnOnce(Option<&mut Session>) -> Result<T, String>,
) -> Result<T, String> {
    with_ticket(state, state.1.load(Ordering::SeqCst), f)
}

/// Run `f` on the session, unless the connection changed since `ticket` was taken.
pub(crate) fn with_ticket<T>(
    state: &AppState,
    ticket: u64,
    f: impl FnOnce(Option<&mut Session>) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(err)?;
    if state.1.load(Ordering::SeqCst) != ticket {
        return Err("the connection changed; try again".to_string());
    }
    f(guard.as_mut())
}

/// Switch the pedal's tuner off (if on) and drop the session, releasing the connection.
pub(crate) fn close_session(mut old: Option<Session>) {
    tuner_off_in(old.as_mut());
}

/// How long to look for the pedal on the network before suggesting a manual address.
pub(crate) const DISCOVERY_WAIT: Duration = Duration::from_secs(5);

/// The address to use for Wi-Fi: the one the user typed, else the first pedal found on the network
/// (announcing itself, at the last address that worked, or by a sweep on known ports).
pub(crate) fn wifi_address(address: Option<&str>, memory: &WifiMemory) -> Result<String, String> {
    // coverage: finding needs a real network; `wifi_address_with`, `first_pedal` and the parts of `find_wifi` are tested.
    wifi_address_with(address, memory, |m| {
        find_wifi(m, DISCOVERY_WAIT, DISCOVERY_WAIT, true)
    })
}

/// [`wifi_address`] with the network search passed in. The start screen fills in the remembered address,
/// so that one is checked first: when the pedal has moved (a new DHCP address), it does not answer as a
/// pedal and the search runs instead of a connect that can only fail. An address the user typed is used as is.
pub(crate) fn wifi_address_with(
    address: Option<&str>,
    memory: &WifiMemory,
    find: impl FnOnce(&WifiMemory) -> Vec<stomp_core::net::Found>,
) -> Result<String, String> {
    if let Some(a) = address.map(str::trim).filter(|a| !a.is_empty()) {
        let remembered = memory.last.as_deref().map(str::trim) == Some(a);
        if !remembered || last_address_answers(a) {
            return Ok(a.to_string());
        }
        stomp_core::diag::log(
            "wifi",
            "the remembered address did not answer as a pedal: looking on the network",
        );
    }
    stomp_core::progress::stage("Looking for the pedal on the network");
    first_pedal(find(memory))
}

/// Whether the remembered `ip:port` answers as a pedal (read-only, see `stomp_core::net::probe`).
fn last_address_answers(address: &str) -> bool {
    address.parse::<std::net::SocketAddr>().is_ok_and(|addr| {
        matches!(
            stomp_core::net::probe(addr, DIRECT_CONNECT, DIRECT_REPLY),
            stomp_core::net::Probe::Pedal(_)
        )
    })
}

pub(crate) fn first_pedal(found: Vec<stomp_core::net::Found>) -> Result<String, String> {
    found.into_iter().next().map(|f| f.address).ok_or_else(|| {
        "No pedal found on this network. Check that it is on the same Wi-Fi, or enter its address (like 192.168.1.20:5555)."
            .to_string()
    })
}

/// The physical pedal a connection reaches: the USB port, `ble` (Bluetooth opens the first pedal it finds, so one
/// unit at a time), or the Wi-Fi `host:port`. The simulator has none: any number of units can use it.
pub(crate) fn link_of(source: &str, address: Option<&str>) -> Option<String> {
    let a = address.map(str::trim).filter(|a| !a.is_empty());
    match (source, a) {
        ("sim", _) => None,
        ("ble", _) => Some("ble".to_string()),
        (s, Some(a)) => Some(format!("{s}:{a}")),
        (s, None) => Some(s.to_string()),
    }
}

/// The unit that already holds `link`, if any other does (a live session on the same pedal).
pub(crate) fn held_by(units: &Units, unit: &str, link: &str) -> Option<String> {
    units.others(unit).into_iter().find_map(|(id, st)| {
        let open = st.0.lock().is_ok_and(|s| s.is_some());
        let same = st.2.lock().is_ok_and(|l| l.as_deref() == Some(link));
        (open && same).then_some(id)
    })
}

/// Refuse a pedal another unit already has open. For USB with no port given, the first StompStation port no other
/// unit holds is chosen (`ports` lists them in order), so a second pedal is found on its own.
pub(crate) fn claim_link(
    units: &Units,
    unit: &str,
    source: &str,
    address: Option<&str>,
    ports: impl FnOnce() -> Vec<String>,
) -> Result<(Option<String>, Option<String>), String> {
    let mut address = address.map(str::to_string);
    if source == "usb" && address.as_deref().is_none_or(|a| a.trim().is_empty()) {
        let ports = ports();
        let free = ports
            .iter()
            .find(|p| held_by(units, unit, &format!("usb:{p}")).is_none());
        match free {
            Some(p) => address = Some(p.clone()),
            None if !ports.is_empty() => {
                return Err("Every pedal on USB is already open as another pedal.".to_string())
            }
            None => {} // none found: the connect reports that itself
        }
    }
    let link = link_of(source, address.as_deref());
    if let Some(l) = &link {
        if let Some(other) = held_by(units, unit, l) {
            return Err(if l == "ble" {
                format!("Pedal {other} is using Bluetooth: only one pedal can connect over Bluetooth at a time.")
            } else {
                format!("That pedal is already open as pedal {other}.")
            });
        }
    }
    Ok((address, link))
}

/// The USB serial ports that look like a StompStation, in the order the first-port connect would try them.
fn usb_ports() -> Vec<String> {
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    return stomp_core::serial::find_ports().unwrap_or_default();
    #[cfg(any(target_os = "ios", target_os = "android"))]
    Vec::new()
}

// The `#[tauri::command]` wrappers are generic over the runtime and tested on Tauri's mock runtime
// (`command_tests.rs`); only `run`, `start_tuner`'s real window events and the OS dialogs need a live app.
pub(crate) fn connect_blocking<R: Runtime>(
    app: &AppHandle<R>,
    unit: Option<&str>,
    source: &str,
    address: Option<&str>,
) -> Result<Snapshot, String> {
    // Tell the screen which step the connect is on, and that bytes are arriving (`connect-progress` events).
    // Byte counts are throttled: a Bluetooth reply is hundreds of notifications.
    let events = app.clone();
    let last_bytes = Mutex::new(Instant::now() - Duration::from_secs(1));
    // Removed when this function returns, whichever way (an early `?` used to leave it installed, and every later
    // reply then reported bytes to the screen as if a connect were running).
    let _progress = stomp_core::progress::install(std::sync::Arc::new(move |p| match p {
        stomp_core::progress::Progress::Stage(s) => {
            let _ = events.emit("connect-progress", serde_json::json!({ "stage": s }));
        }
        stomp_core::progress::Progress::Linking => {
            let _ = events.emit("connect-progress", serde_json::json!({ "linking": true }));
        }
        stomp_core::progress::Progress::Bytes(n) => {
            if let Ok(mut t) = last_bytes.lock() {
                if t.elapsed() >= Duration::from_millis(150) {
                    *t = Instant::now();
                    let _ = events.emit("connect-progress", serde_json::json!({ "bytes": n }));
                }
            }
        }
    }));
    let state = unit_state(app, unit)?;
    let id = unit.unwrap_or(DEFAULT_UNIT);
    let (address, _) = claim_link(&app.state::<Units>(), id, source, address, usb_ports)?;
    let address = address.as_deref();
    // Wi-Fi: find the pedal first (typed address, announcement, last address, sweep), so the address
    // that worked can be remembered for next time.
    let resolved = if source == "wifi" {
        Some(wifi_address(address, &load_memory(app))?)
    } else {
        address.map(str::to_string)
    };
    // Wi-Fi may have found the pedal on its own: it must not be one another unit has open.
    let link = link_of(source, resolved.as_deref());
    if let Some(other) = link
        .as_deref()
        .and_then(|l| held_by(&app.state::<Units>(), id, l))
    {
        return Err(format!(
            "That pedal is already open as pedal {other}. Enter the other pedal's address."
        ));
    }
    let result = connect_in(
        &state,
        &app.state::<TunerPoll>(),
        source,
        resolved.as_deref(),
    );
    if let Ok(mut l) = state.2.lock() {
        *l = result.as_ref().ok().and(link);
    }
    if let (true, Ok(_), Some(a)) = (source == "wifi", &result, &resolved) {
        update_memory(app, |m| m.remember(a));
    }
    result
}

pub(crate) fn connect_in(
    state: &AppState,
    poll: &TunerPoll,
    source: &str,
    address: Option<&str>,
) -> Result<Snapshot, String> {
    connect_with(state, poll, || open_session(source, address))
}

/// Injection seam for lifecycle tests; production uses [`open_session`].
pub(crate) fn connect_with(
    state: &AppState,
    poll: &TunerPoll,
    open: impl FnOnce() -> Result<(Session, Snapshot), String>,
) -> Result<Snapshot, String> {
    // Release any previous session first: the pedal (BLE) accepts only one connection.
    poll.0.fetch_add(1, Ordering::SeqCst);
    let mine = state.1.fetch_add(1, Ordering::SeqCst) + 1;
    let old = state.0.lock().map_err(err)?.take();
    close_session(old);

    let (session, snapshot) = open().inspect_err(|e| {
        stomp_core::diag::log("conn", format!("connect failed: {e}"));
    })?;
    let mut slot = state.0.lock().map_err(err)?;
    // A disconnect (or another connect) during the open changed the generation: the user no longer wants
    // this connection. Drop it without any cleanup writes.
    if state
        .1
        .compare_exchange(mine, mine + 1, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        // Say so: a log once showed two Bluetooth connects closing 1 ms after they finished, with no reason given.
        stomp_core::diag::log(
            "conn",
            "connected, but dropped: a disconnect or another connect came while it was opening",
        );
        return Err("the connection was cancelled".to_string());
    }
    *slot = Some(session);
    Ok(snapshot)
}

/// Open the transport for `source` (`usb`, `ble`, `wifi` or `sim`); nothing is sent yet.
pub(crate) fn open_transport(source: &str, address: Option<&str>) -> Result<Boxed, String> {
    let transport: Boxed = match source {
        // coverage: needs a real USB StompStation
        #[cfg(not(any(target_os = "ios", target_os = "android")))]
        "usb" => match address.map(str::trim).filter(|a| !a.is_empty()) {
            Some(port) => Box::new(SerialTransport::open(port).map_err(err)?),
            None => Box::new(SerialTransport::open_first().map_err(err)?),
        },
        #[cfg(any(target_os = "ios", target_os = "android"))]
        "usb" => return Err("USB serial is not available on this platform".into()),
        // coverage: needs a real Bluetooth adapter and pedal
        "ble" => Box::new(BleTransport::connect_first().map_err(err)?),
        // `connect_blocking` has already found the pedal when no address was typed.
        "wifi" => Box::new(
            TcpTransport::connect(&wifi_address(address, &WifiMemory::default())?).map_err(err)?,
        ),
        "sim" => Box::new(SimDevice::from_browse(SIM_TREE).map_err(err)?.with_signal()),
        other => return Err(format!("unknown source: {other}")),
    };
    Ok(transport)
}

/// Open the transport for `source`, read the device info and tree, and build the session plus the
/// snapshot the UI gets.
pub(crate) fn open_session(
    source: &str,
    address: Option<&str>,
) -> Result<(Session, Snapshot), String> {
    use stomp_core::diag;
    diag::log(
        "conn",
        format!(
            "connect over {source}{}",
            if address.is_some_and(|a| !a.trim().is_empty()) {
                " (address given)"
            } else {
                ""
            }
        ),
    );
    let opened = std::time::Instant::now();
    let transport = open_transport(source, address)?;
    diag::log(
        "conn",
        format!("transport open after {} ms", opened.elapsed().as_millis()),
    );
    let label = match source {
        "usb" => "usb",
        "ble" => "ble",
        "wifi" => "wifi",
        _ => "sim",
    };
    let mut client = Client::new(Box::new(diag::Logged::new(transport, label)) as Boxed);
    stomp_core::progress::stage("Reading the pedal's name and firmware");
    let info = client.info().map_err(|e| {
        diag::log("conn", format!("reading device info failed: {e}"));
        err(e)
    })?;
    stomp_core::progress::stage("Receiving the pedal's settings");
    let tree = client.browse("root").map_err(|e| {
        diag::log("conn", format!("reading the tree failed: {e}"));
        err(e)
    })?;
    diag::log(
        "conn",
        format!(
            "connected: firmware {}, {} nodes, {} skipped, {} ms in all",
            info.version,
            tree.iter().count(),
            tree.skipped().len(),
            opened.elapsed().as_millis()
        ),
    );
    crate::diagnostics::log_unit(&tree);
    let nodes = snapshot_nodes(&tree);
    Ok((
        Session {
            client,
            tree,
            source: source.to_string(),
            editing: true,
            live: false,
            broken: false,
        },
        Snapshot {
            source: source.to_string(),
            key: stomp_core::net::unit_key(&info.id),
            name: info.name,
            version: info.version,
            nodes,
        },
    ))
}

/// The node list for the UI, with secrets stripped and the id masked. Names, version, arch and
/// author are kept.
pub(crate) fn snapshot_nodes(tree: &Tree) -> Vec<NodeDto> {
    tree.iter()
        .map(|n| {
            let mut meta = n.meta.clone();
            let new = if is_secret_path(&n.path) {
                Some(Value::String(String::new()))
            } else if is_id_path(&n.path) {
                Some(Value::String(mask_id(n.value.as_str().unwrap_or(""))))
            } else {
                None
            };
            if let (Some(v), Some(m)) = (new, meta.as_object_mut()) {
                // `def` repeats the value on these nodes, so it is replaced too.
                for k in ["value", "def"] {
                    if m.contains_key(k) {
                        m.insert(k.into(), v.clone());
                    }
                }
            }
            NodeDto {
                path: n.path.clone(),
                meta,
            }
        })
        .collect()
}

/// Sets the flag back to false when dropped.
pub(crate) struct ClearOnDrop<'a>(pub(crate) &'a AtomicBool);

impl Drop for ClearOnDrop<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Runs `f` unless another connect is in progress; the flag is cleared afterwards, even if `f` panics,
/// so later connects are not refused for good.
pub(crate) fn connect_guarded<T>(
    flag: &AtomicBool,
    f: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    if flag.swap(true, Ordering::SeqCst) {
        return Err("already connecting".to_string());
    }
    let _clear = ClearOnDrop(flag);
    f()
}

/// Connect to the pedal over USB (`usb`), Bluetooth LE (`ble`), Wi-Fi (`wifi`, optionally at
/// `address` as `host:port`, else discovered) or to the built-in simulator (`sim`), as `unit` (the default
/// unit when `None`). For USB, `address` is the serial port, so two pedals can be told apart.
#[tauri::command]
pub async fn connect<R: Runtime>(
    source: String,
    address: Option<String>,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Snapshot, String> {
    blocking(move || {
        // One connect at a time, for every unit: two racing would fight over the same USB/BLE connection.
        connect_guarded(&app.state::<TunerPoll>().1, || {
            connect_blocking(&app, unit.as_deref(), &source, address.as_deref())
        })
    })
    .await
}

pub(crate) fn refresh_in(session: Option<&mut Session>) -> Result<Vec<ValueChange>, String> {
    let s = session.ok_or("not connected")?;
    match s.client.refresh_changes(&mut s.tree, "root\\app") {
        Ok(c) => Ok(changes(c)),
        Err(e) => Err(note_link(s, e)),
    }
}

/// Re-read the live values under `root\app` and return only what changed.
#[tauri::command]
pub async fn refresh<R: Runtime>(
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, refresh_in).await
}

/// Re-read a handful of parameters, or `root\\app` itself for whatever changed on the pedal (Live mode). Read-only,
/// limited to `root\\app`, and never more than one message.
pub(crate) fn refresh_paths_in(
    session: Option<&mut Session>,
    paths: &[String],
) -> Result<Vec<ValueChange>, String> {
    let s = session.ok_or("not connected")?;
    let in_app = |p: &String| {
        let p = p.to_ascii_lowercase();
        p == "root\\app" || p.starts_with("root\\app\\")
    };
    if paths.len() > stomp_core::client::MAX_BATCH || !paths.iter().all(in_app) {
        return Err("only a few root\\app parameters can be re-read this way".into());
    }
    // one frame for all of them (Live mode reads about five times a second)
    match s.client.refresh_paths_changes(&mut s.tree, paths) {
        Ok(c) => Ok(changes(c)),
        Err(e) => Err(note_link(s, e)),
    }
}

#[tauri::command]
pub async fn refresh_paths<R: Runtime>(
    paths: Vec<String>,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| refresh_paths_in(s, &paths)).await
}

/// A timeout or I/O error means the link is probably dead: remember it so cleanup does not block on it.
pub(crate) fn note_link(s: &mut Session, e: stomp_core::Error) -> String {
    if matches!(e, stomp_core::Error::Timeout | stomp_core::Error::Io(_)) {
        s.broken = true;
    }
    err(e)
}

pub(crate) fn require_editing(s: &Session) -> Result<(), String> {
    if s.editing {
        Ok(())
    } else {
        Err("editing is not enabled".into())
    }
}

/// The lock as the MIDI bridge sees it: Live mode does not stop it (a footswitch is what Live is for), a padlock the
/// user closed in the editor does.
pub(crate) fn require_editing_or_live(s: &Session) -> Result<(), String> {
    if s.live {
        Ok(())
    } else {
        require_editing(s)
    }
}

pub(crate) fn changes(list: Vec<(String, Value)>) -> Vec<ValueChange> {
    list.into_iter()
        .map(|(path, value)| ValueChange { path, value })
        .collect()
}

pub(crate) fn editable(session: Option<&mut Session>) -> Result<&mut Session, String> {
    let s = session.ok_or("not connected")?;
    require_editing(s)?;
    Ok(s)
}

#[tauri::command]
pub async fn set_editing<R: Runtime>(
    on: bool,
    live: Option<bool>,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<(), String> {
    let live = live.unwrap_or(false);
    with_session(app, unit, move |s| set_editing_in(s, on, live)).await
}

/// `live`: the lock goes on for Live mode. Every other change of the lock clears it.
pub(crate) fn set_editing_in(
    session: Option<&mut Session>,
    on: bool,
    live: bool,
) -> Result<(), String> {
    if let Some(s) = session {
        s.editing = on;
        s.live = live && !on;
    }
    Ok(())
}

#[tauri::command]
pub async fn disconnect<R: Runtime>(unit: Option<String>, app: AppHandle<R>) -> Result<(), String> {
    let state = unit_state(&app, unit.as_deref())?;
    app.state::<TunerPoll>().0.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut l) = state.2.lock() {
        *l = None;
    }
    blocking(move || disconnect_in(&state)).await
}

/// End the session without waiting for a request that holds the device lock: the generation changes at
/// once (so a connect in progress is cancelled and queued commands are refused), and if the lock is busy
/// the session is closed on another thread as soon as the request lets go.
pub(crate) fn disconnect_in(state: &AppState) -> Result<(), String> {
    let mine = state.1.fetch_add(1, Ordering::SeqCst) + 1;
    match state.0.try_lock() {
        Ok(mut slot) => {
            let old = slot.take();
            drop(slot);
            close_session(old); // skips the tuner-off write when the link is known to be dead
            Ok(())
        }
        Err(std::sync::TryLockError::WouldBlock) => {
            let (slot, generation) = (state.0.clone(), state.1.clone());
            std::thread::Builder::new()
                .name("stomp-disconnect".into())
                .spawn(move || {
                    let old = slot.lock().ok().and_then(|mut s| {
                        // A newer connect owns the slot now; it closes what it replaced itself.
                        (generation.load(Ordering::SeqCst) == mine)
                            .then(|| s.take())
                            .flatten()
                    });
                    close_session(old);
                })
                .map_err(err)?;
            Ok(())
        }
        Err(e) => Err(err(e)),
    }
}
