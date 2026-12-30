//! The MIDI bridge: listens on every OS MIDI input port (except those the user switched off) and turns control changes into ordinary checked parameter
//! writes, so any CC can drive any parameter (the pedal's own controllers are limited to 6 CCs with 3 links each).
//!
//! Preset safety: a bridged change is a live change of the working preset, exactly like a slider. Nothing here saves,
//! nothing is re-applied after a preset change (a value is written only when a CC arrives), and pending values are
//! dropped when the app switches preset. Writes go through `write_bridge_in`, so the hardware write policy and the
//! editing lock apply as for any other write, except that the lock Live mode puts on does not stop them.
//!
//! Buffering: incoming CCs only queue the latest value per parameter; the worker flushes the queue every
//! `FLUSH_EVERY` and sends everything that changed in one message where the connection allows it (`write_bridge_in`).
//!
//! Several controllers: every port feeds the same queue and rules are matched on channel and CC only, so controllers
//! are told apart by their MIDI channel (a merged or chained port works the same way). Two controllers on the same
//! channel and CC cannot be separated, and a message does not say which port it came from.

use crate::session::Session;
use crate::{valid_unit, write_bridge_in, AppState, Units, ValueChange, DEFAULT_UNIT};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use stomp_core::bridge_queue::FiredAction;
use stomp_core::bridge_queue::{BridgeOut, BridgeTarget, Shared as CoreShared};
use stomp_core::MidiParser;
use stomp_core::{
    is_action_target, validate_rule, ActionRule, ActionTrigger, BridgeRule, MidiEvent, Trigger,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// The shortest gap between two rounds of writes (the sliders send at most one write per 40 ms): a fast knob sweep
/// sends many CCs, only the latest per parameter matters, and a slower link is not flooded.
const FLUSH_EVERY: Duration = Duration::from_millis(40);
/// How long the worker sleeps with nothing to do before it checks whether it was stopped.
const IDLE_CHECK: Duration = Duration::from_millis(250);
/// A problem (not connected, editing locked) is reported at most this often.
const ERROR_EVERY: Duration = Duration::from_secs(1);
/// How often a running bridge looks for MIDI inputs that appeared, went or came back (a controller switched off and on,
/// a Bluetooth link that dropped), so the bridge never needs a second Start.
const WATCH_EVERY: Duration = Duration::from_secs(2);

#[derive(Deserialize, Debug, Clone)]
pub struct RuleDto {
    pub channel: Option<u8>,
    /// The CC number, or the note or 14-bit controller number for those kinds (unused for pitch bend and pressure).
    #[serde(default, alias = "number")]
    pub cc: u8,
    /// What the rule listens for: `cc` (the default, and what older screens send), `cc14`, `note`, `pitchbend`,
    /// `pressure`, or `program` (actions only).
    #[serde(default)]
    pub kind: Option<String>,
    pub target: String,
    pub min: f64,
    pub max: f64,
    /// A press flips the parameter between `min` and `max` (a CC or a note; ignored for an action).
    #[serde(default)]
    pub toggle: bool,
    /// The pedal the rule acts on (`a`, `b`, ...); none means the default unit.
    #[serde(default)]
    pub unit: Option<String>,
}

impl TryFrom<RuleDto> for BridgeRule {
    type Error = String;

    fn try_from(r: RuleDto) -> Result<Self, String> {
        let trigger = match r.kind.as_deref() {
            None | Some("cc") => Trigger::Cc(r.cc),
            Some("cc14") => Trigger::Cc14(r.cc),
            Some("note") => Trigger::Note(r.cc),
            Some("pitchbend") => Trigger::PitchBend,
            Some("pressure") => Trigger::ChannelPressure,
            Some("program") => {
                return Err(format!(
                    "{}: a program change can only run an action (a setlist step or a screen)",
                    r.target
                ))
            }
            Some(other) => return Err(format!("unknown rule kind {other:?}")),
        };
        Ok(BridgeRule {
            channel: r.channel,
            trigger,
            target: r.target,
            min: r.min,
            max: r.max,
            toggle: r.toggle,
        })
    }
}

impl TryFrom<RuleDto> for ActionRule {
    type Error = String;

    /// A rule whose target is an action (`setlist:…`): a press, a note or a program change runs it.
    fn try_from(r: RuleDto) -> Result<Self, String> {
        let trigger = match (r.target.as_str(), r.kind.as_deref()) {
            ("setlist:programSong", _) => ActionTrigger::AnyProgram,
            // the CC's value says which capture, so it is not a press and nothing else can carry it
            ("model:amp", None | Some("cc")) => ActionTrigger::Pick(r.cc),
            ("model:amp", Some(other)) => {
                return Err(format!(
                    "{}: choosing a capture listens for a CC, not {other:?}",
                    r.target
                ))
            }
            (_, None | Some("cc")) => ActionTrigger::Cc(r.cc),
            (_, Some("note")) => ActionTrigger::Note(r.cc),
            (_, Some("program")) => ActionTrigger::Program(r.cc),
            (_, Some(other)) => {
                return Err(format!(
                    "{}: an action listens for a CC, a note or a program change, not {other:?}",
                    r.target
                ))
            }
        };
        let a = ActionRule {
            channel: r.channel,
            trigger,
            action: r.target,
        };
        a.validate().map_err(|e| e.to_string())?;
        Ok(a)
    }
}

/// The screen's rules, split into parameter rules and action rules (an action is a target such as `setlist:next`).
type Rules = (Vec<BridgeRule>, Vec<ActionRule>);

fn rules_from(dtos: Vec<RuleDto>) -> Result<Rules, String> {
    let mut params = Vec::new();
    let mut actions = Vec::new();
    for d in dtos {
        if is_action_target(&d.target) {
            actions.push(ActionRule::try_from(d)?);
        } else {
            params.push(BridgeRule::try_from(d)?);
        }
    }
    Ok((params, actions))
}

/// The screen's rules grouped by the unit they act on. The default unit is always there (with no rules if none
/// name it): it is the one that reports what arrives, for the monitor and Learn.
fn rules_by_unit(dtos: Vec<RuleDto>) -> Result<BTreeMap<String, Rules>, String> {
    let mut groups: BTreeMap<String, Vec<RuleDto>> = BTreeMap::new();
    groups.entry(DEFAULT_UNIT.to_string()).or_default();
    for d in dtos {
        let unit = d.unit.clone().unwrap_or_else(|| DEFAULT_UNIT.to_string());
        if !valid_unit(&unit) {
            return Err(format!("{}: unknown pedal {unit:?}", d.target));
        }
        groups.entry(unit).or_default().push(d);
    }
    groups
        .into_iter()
        .map(|(unit, dtos)| Ok((unit, rules_from(dtos)?)))
        .collect()
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct MidiSeen {
    pub channel: u8,
    pub cc: u8,
    pub value: u8,
}

/// An action for the screen to run, with the value that came with it (the program number for `setlist:programSong`)
/// The screen gets it with the unit whose rule fired it (see [`forward`]).
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct ActionSeen {
    pub action: String,
    pub value: u8,
}

pub enum Out {
    Changes(Vec<ValueChange>),
    Seen(MidiSeen),
    Actions(Vec<ActionSeen>),
    Error(String),
}

/// The queue itself lives in the core crate (so a program on the pedal can use it too); this adds the app's
/// types around it: the session as the thing written to, and the screen's own `Out`.
#[derive(Default)]
pub struct Shared {
    inner: CoreShared,
}

/// The session, locked for one flush: the tree rules are checked against and the place a batch is written.
struct Locked<'a>(std::sync::MutexGuard<'a, Option<Session>>);

impl BridgeTarget for Locked<'_> {
    type Change = ValueChange;

    fn tree(&self) -> Result<&stomp_core::Tree, String> {
        match self.0.as_ref() {
            None => Err("not connected".to_string()),
            // A link that already failed is not tried again: every attempt would block until the transport
            // times out, with the session locked for everything else.
            Some(s) if s.broken => Err("the pedal is not responding".to_string()),
            Some(s) => Ok(&s.tree),
        }
    }

    fn write(&mut self, batch: &[(String, Value)]) -> Vec<Result<ValueChange, String>> {
        write_bridge_in(self.0.as_mut(), batch)
    }
}

impl Shared {
    pub fn set_rules(&self, rules: Vec<BridgeRule>) {
        self.inner.set_rules(rules);
    }

    pub fn set_actions(&self, actions: Vec<ActionRule>) {
        self.inner.set_actions(actions);
    }

    /// Sleep until a CC arrives (or `timeout` passes, or [`Shared::wake_up`]); false when it timed out idle.
    pub fn wait_for_work(&self, timeout: Duration) -> bool {
        self.inner.wait_for_work(timeout)
    }

    /// Wake the worker now (the bridge was stopped or replaced).
    pub fn wake_up(&self) {
        self.inner.wake_up();
    }

    /// Called for every event read from a port; cheap, takes no session lock.
    pub fn on_event(&self, ev: &MidiEvent) {
        self.inner.on_event(ev);
    }

    /// One whole MIDI message with no state kept between calls (a port that hands over whole messages and a
    /// connection that has no running status to carry; a live connection uses its own `MidiParser`).
    #[cfg(test)]
    pub fn on_message(&self, msg: &[u8]) {
        for ev in MidiParser::new().feed_all(msg) {
            self.on_event(&ev);
        }
    }

    /// Drop what has not been written yet (the app switched preset: those values belonged to the old sound).
    pub fn clear(&self) {
        self.inner.clear();
    }

    /// Write what is pending and report it. A rule is checked against the live tree again at write time.
    pub fn flush(&self, state: &AppState, emit: &mut dyn FnMut(Out)) {
        let Ok(guard) = state.0.lock() else {
            return;
        };
        self.inner.flush(&mut Locked(guard), &mut |o| match o {
            BridgeOut::Changes(c) => emit(Out::Changes(c)),
            BridgeOut::Seen(s) => emit(Out::Seen(MidiSeen {
                channel: s.channel,
                cc: s.cc,
                value: s.value,
            })),
            BridgeOut::Actions(a) => emit(Out::Actions(
                a.into_iter()
                    .map(|FiredAction { action, value }| ActionSeen { action, value })
                    .collect(),
            )),
            BridgeOut::Error(e) => emit(Out::Error(e)),
        });
    }
}

/// Check each rule against the connected pedal's tree (when there is one) so the screen can say what is wrong.
pub fn check_rules(state: &AppState, rules: &[BridgeRule]) -> Result<(), String> {
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    let Some(s) = guard.as_ref() else {
        return Ok(());
    };
    rules
        .iter()
        .try_for_each(|r| validate_rule(&s.tree, r).map_err(|e| e.to_string()))
}

/// One unit's part of the bridge: its rules and queue, and the pedal it writes to. Each unit has its own worker, so
/// a slow or missing pedal never holds up another.
#[derive(Clone)]
struct Lane {
    unit: String,
    state: AppState,
    shared: Arc<Shared>,
}

/// Every unit's lane. Each MIDI event goes to all of them; a lane only queues what its own rules match.
#[derive(Default)]
pub struct Lanes(Mutex<Vec<Lane>>);

impl Lanes {
    fn list(&self) -> Vec<Lane> {
        self.0.lock().map(|l| l.clone()).unwrap_or_default()
    }

    /// The queue of `unit`, if it has a lane.
    #[cfg(test)]
    fn shared(&self, unit: &str) -> Option<Arc<Shared>> {
        self.list()
            .into_iter()
            .find(|l| l.unit == unit)
            .map(|l| l.shared)
    }
}

/// Where a MIDI input hands what it reads.
pub trait EventSink: Send + Sync + 'static {
    fn on_event(&self, ev: &MidiEvent);
}

impl EventSink for Shared {
    fn on_event(&self, ev: &MidiEvent) {
        Shared::on_event(self, ev);
    }
}

impl EventSink for Lanes {
    /// Cheap: a short lock to walk the lanes, and no session lock.
    fn on_event(&self, ev: &MidiEvent) {
        if let Ok(lanes) = self.0.lock() {
            for l in lanes.iter() {
                l.shared.on_event(ev);
            }
        }
    }
}

#[cfg(test)]
impl Lanes {
    fn on_message(&self, msg: &[u8]) {
        for ev in MidiParser::new().feed_all(msg) {
            EventSink::on_event(self, &ev);
        }
    }
}

pub struct BridgeState {
    lanes: Arc<Lanes>,
    generation: Arc<AtomicU64>,
    conn: Mutex<Vec<Conn>>,
    /// Between Start and Stop, even while every input is gone (a controller switched off).
    active: AtomicBool,
    /// The ports switched off at Start, and the system's input list when the open ones were opened.
    exclude: Mutex<Vec<String>>,
    names: Mutex<Vec<String>>,
}

impl Default for BridgeState {
    fn default() -> Self {
        BridgeState {
            lanes: Arc::new(Lanes::default()),
            generation: Arc::new(AtomicU64::new(0)),
            conn: Mutex::new(Vec::new()),
            active: AtomicBool::new(false),
            exclude: Mutex::new(Vec::new()),
            names: Mutex::new(Vec::new()),
        }
    }
}

impl BridgeState {
    /// `unit` switched preset itself: forget values that were waiting for its old preset.
    pub fn clear_pending(&self, unit: Option<&str>) {
        let unit = unit.unwrap_or(DEFAULT_UNIT);
        for l in self.lanes.list().into_iter().filter(|l| l.unit == unit) {
            l.shared.clear();
        }
    }

    /// Whether the bridge is running (started and not stopped, whether or not an input is open right now).
    fn running(&self) -> bool {
        self.active.load(Ordering::SeqCst)
    }
}

/// Check every unit's rules against its pedal, before anything changes.
fn check_all(units: &Units, rules: &BTreeMap<String, Rules>) -> Result<(), String> {
    for (unit, (params, _)) in rules {
        let state = units.slot(Some(unit))?;
        check_rules(&state, params).map_err(|e| {
            if unit == DEFAULT_UNIT {
                e
            } else {
                format!("pedal {unit}: {e}")
            }
        })?;
    }
    Ok(())
}

/// Give every lane its rules (a unit no rule names any more keeps its lane, with none) and return the lanes that
/// are new, which need a worker if the bridge is running.
fn install(
    units: &Units,
    b: &BridgeState,
    rules: BTreeMap<String, Rules>,
) -> Result<Vec<Lane>, String> {
    let mut lanes = b.lanes.0.lock().map_err(|e| e.to_string())?;
    let mut rules = rules;
    let mut new = Vec::new();
    for l in lanes.iter() {
        let (params, actions) = rules.remove(&l.unit).unwrap_or_default();
        l.shared.set_rules(params);
        l.shared.set_actions(actions);
    }
    for (unit, (params, actions)) in rules {
        let shared = Arc::new(Shared::default());
        shared.set_rules(params);
        shared.set_actions(actions);
        let lane = Lane {
            state: units.slot(Some(&unit))?,
            unit,
            shared,
        };
        lanes.push(lane.clone());
        new.push(lane);
    }
    Ok(new)
}

/// An open input (dropping it closes it). Boxed so tests can stand in for a real MIDI connection.
type Conn = Box<dyn std::any::Any + Send>;

#[cfg(not(target_os = "android"))]
fn input_names() -> Result<Vec<String>, String> {
    let m = midir::MidiInput::new("stompstation-control").map_err(|e| e.to_string())?;
    Ok(m.ports()
        .iter()
        .map(|p| m.port_name(p).unwrap_or_default())
        .collect())
}

/// An open `midir` input. Closed by hand: on Windows (WinRT) dropping midir's connection does not stop it, and an input
/// that is opened again would be heard twice.
#[cfg(not(target_os = "android"))]
struct Listening(Option<midir::MidiInputConnection<()>>);

#[cfg(not(target_os = "android"))]
impl Drop for Listening {
    fn drop(&mut self) {
        if let Some(c) = self.0.take() {
            c.close();
        }
    }
}

/// Open the port at `index` of the current list, provided it still has this `name` (the list can change between
/// listing and opening). Two identical controllers share a name, so ports are opened by position.
#[cfg(not(target_os = "android"))]
fn connect_at<S: EventSink>(index: usize, name: &str, sink: Arc<S>) -> Result<Conn, String> {
    let mut m = midir::MidiInput::new("stompstation-control").map_err(|e| e.to_string())?;
    // Clock and active sensing are of no use to a rule; everything else, System Exclusive included, is read.
    m.ignore(midir::Ignore::TimeAndActiveSense);
    let p = m
        .ports()
        .into_iter()
        .nth(index)
        .filter(|p| m.port_name(p).is_ok_and(|n| n == name))
        .ok_or_else(|| format!("MIDI input {name:?} not found"))?;
    // Each port has its own parser: running status belongs to one cable, not to the merged stream.
    let mut parser = MidiParser::new();
    m.connect(
        &p,
        "bridge",
        move |_, msg, _| {
            for ev in parser.feed_all(msg) {
                sink.on_event(&ev);
            }
        },
        (),
    )
    .map(|c| Box::new(Listening(Some(c))) as Conn)
    .map_err(|e| e.to_string())
}

/// Open the first port with this name (tests).
#[cfg(all(test, not(target_os = "android")))]
fn connect<S: EventSink>(port: &str, sink: Arc<S>) -> Result<Conn, String> {
    let index = input_names()?
        .iter()
        .position(|n| n == port)
        .ok_or_else(|| format!("MIDI input {port:?} not found"))?;
    connect_at(index, port, sink)
}

#[cfg(target_os = "android")]
use crate::android_midi::input_names;

/// The same through Android's own MIDI service (`android_midi.rs`).
#[cfg(target_os = "android")]
fn connect_at<S: EventSink>(index: usize, name: &str, sink: Arc<S>) -> Result<Conn, String> {
    let mut parser = MidiParser::new();
    crate::android_midi::open(index, name, move |bytes| {
        for ev in parser.feed_all(bytes) {
            sink.on_event(&ev);
        }
    })
    .map(|c| Box::new(c) as Conn)
}

/// Turn what `unit`'s flush produced into events for the screen. Changes and actions say which unit they belong
/// to; only the default unit reports what arrived (every lane sees the same messages). Problems are throttled to
/// one per `ERROR_EVERY`, and another unit's say which pedal.
fn forward(
    o: Out,
    unit: &str,
    last_error: &mut Option<Instant>,
    emit: &mut dyn FnMut(&'static str, Value),
) {
    match o {
        Out::Changes(c) => emit(
            "bridge-change",
            serde_json::json!({ "unit": unit, "changes": c }),
        ),
        Out::Seen(s) => {
            if unit == DEFAULT_UNIT {
                emit(
                    "bridge-midi",
                    serde_json::to_value(s).unwrap_or(Value::Null),
                )
            }
        }
        Out::Actions(a) => emit(
            "bridge-action",
            Value::Array(
                a.into_iter()
                    .map(|a| serde_json::json!({ "action": a.action, "value": a.value, "unit": unit }))
                    .collect(),
            ),
        ),
        Out::Error(e) => {
            if last_error.is_none_or(|t| t.elapsed() >= ERROR_EVERY) {
                *last_error = Some(Instant::now());
                let e = if unit == DEFAULT_UNIT {
                    e
                } else {
                    format!("Pedal {unit}: {e}")
                };
                emit("bridge-error", Value::String(e));
            }
        }
    }
}

/// The worker of one lane: sleeps until its queue has work, then writes it to the lane's pedal.
fn spawn_worker<R: Runtime>(app: AppHandle<R>, lane: Lane, generation: Arc<AtomicU64>, mine: u64) {
    std::thread::spawn(move || {
        let mut last_error: Option<Instant> = None;
        let Lane {
            unit,
            state,
            shared,
        } = lane;
        while generation.load(Ordering::SeqCst) == mine {
            // Asleep until a CC arrives; the timeout only lets a stopped worker notice and leave.
            if !shared.wait_for_work(IDLE_CHECK) {
                continue;
            }
            if generation.load(Ordering::SeqCst) != mine {
                break;
            }
            std::thread::sleep(FLUSH_EVERY); // let a sweep gather: only its latest value is written
            shared.flush(&state, &mut |o| {
                forward(o, &unit, &mut last_error, &mut |name, v| {
                    let _ = app.emit(name, v);
                })
            });
        }
    });
}

/// What `start_in` did: the generation for the workers, and the ports that could not be opened.
struct Started {
    generation: u64,
    skipped: Vec<String>,
}

/// The inputs a running bridge has open after it looked again, and those that would not open (sent to the screen as
/// `bridge-inputs`).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub(crate) struct Inputs {
    open: Vec<String>,
    skipped: Vec<String>,
}

/// Open every port in `names` that is not in `exclude`, by position. Returns the connections, what opened, what did
/// not, and the last error.
fn open_ports(
    names: &[String],
    exclude: &[String],
    lanes: &Arc<Lanes>,
    connect: &impl Fn(usize, &str, Arc<Lanes>) -> Result<Conn, String>,
) -> (Vec<Conn>, Inputs, String) {
    let mut conns = Vec::new();
    let mut inputs = Inputs {
        open: Vec::new(),
        skipped: Vec::new(),
    };
    let mut last_error = String::new();
    for (i, name) in names.iter().enumerate() {
        if exclude.contains(name) {
            continue;
        }
        match connect(i, name, lanes.clone()) {
            Ok(c) => {
                conns.push(c);
                inputs.open.push(name.clone());
            }
            Err(e) => {
                last_error = e;
                inputs.skipped.push(name.clone());
            }
        }
    }
    (conns, inputs, last_error)
}

/// Replace the running bridge: check the rules, stop the old connections, install the rules and open every input
/// port whose name is not in `exclude`. A port that fails to open is skipped and reported; with none open it is an
/// error and nothing is left running. The caller starts a worker for every lane.
fn start_in(
    units: &Units,
    b: &BridgeState,
    exclude: &[String],
    rules: BTreeMap<String, Rules>,
    list: impl FnOnce() -> Result<Vec<String>, String>,
    connect: impl Fn(usize, &str, Arc<Lanes>) -> Result<Conn, String>,
) -> Result<Started, String> {
    check_all(units, &rules)?;
    b.generation.fetch_add(1, Ordering::SeqCst);
    wake_all(b); // the old workers leave now rather than at their next check
    b.conn.lock().map_err(|e| e.to_string())?.clear();
    b.active.store(false, Ordering::SeqCst);
    install(units, b, rules)?;
    let names = list()?;
    let (conns, inputs, last_error) = open_ports(&names, exclude, &b.lanes, &connect);
    if conns.is_empty() {
        return Err(if inputs.skipped.is_empty() {
            "No MIDI input to listen on".into()
        } else {
            last_error
        });
    }
    *b.conn.lock().map_err(|e| e.to_string())? = conns;
    *b.exclude.lock().map_err(|e| e.to_string())? = exclude.to_vec();
    *b.names.lock().map_err(|e| e.to_string())? = names;
    b.active.store(true, Ordering::SeqCst);
    Ok(Started {
        generation: b.generation.fetch_add(1, Ordering::SeqCst) + 1,
        skipped: inputs.skipped,
    })
}

/// Look at the system's MIDI inputs again while the bridge runs. When the list changed since the inputs were opened
/// (one appeared, went or came back), close them all and open the current ones, so a controller switched off and on
/// is heard again without a second Start. Returns what is open now, or `None` when nothing changed or the bridge is
/// stopped. Every input is reopened (not only the new one) because ports are opened by position and a port that went
/// away moves the others.
fn refresh_in(
    b: &BridgeState,
    list: impl FnOnce() -> Result<Vec<String>, String>,
    connect: impl Fn(usize, &str, Arc<Lanes>) -> Result<Conn, String>,
) -> Result<Option<Inputs>, String> {
    if !b.running() {
        return Ok(None);
    }
    let names = list()?;
    let mut known = b.names.lock().map_err(|e| e.to_string())?;
    if *known == names {
        return Ok(None);
    }
    let exclude = b.exclude.lock().map_err(|e| e.to_string())?.clone();
    let mut conn = b.conn.lock().map_err(|e| e.to_string())?;
    conn.clear(); // close before reopening, so no message is heard twice
    let (conns, inputs, _) = open_ports(&names, &exclude, &b.lanes, &connect);
    *conn = conns;
    *known = names;
    Ok(Some(inputs))
}

/// While generation `mine` runs, look for changed MIDI inputs every `WATCH_EVERY` and tell the screen what is open.
fn spawn_watcher<R: Runtime>(app: AppHandle<R>, generation: Arc<AtomicU64>, mine: u64) {
    // coverage: a timer thread around `refresh_in`, which the tests drive directly.
    std::thread::spawn(move || {
        let step = IDLE_CHECK.min(WATCH_EVERY);
        let mut waited = Duration::ZERO;
        while generation.load(Ordering::SeqCst) == mine {
            std::thread::sleep(step);
            waited += step;
            if waited < WATCH_EVERY {
                continue;
            }
            waited = Duration::ZERO;
            let b = app.state::<BridgeState>();
            if generation.load(Ordering::SeqCst) != mine {
                break;
            }
            match refresh_in(&b, input_names, connect_at) {
                Ok(Some(inputs)) => {
                    let _ = app.emit("bridge-inputs", inputs);
                }
                Ok(None) => {}
                Err(e) => {
                    let _ = app.emit("bridge-error", Value::String(e));
                }
            }
        }
    });
}

/// Replace the rules; returns the lanes that are new and need a worker (none when the bridge is stopped).
fn set_rules_in(
    units: &Units,
    b: &BridgeState,
    rules: BTreeMap<String, Rules>,
) -> Result<Vec<Lane>, String> {
    check_all(units, &rules)?;
    let new = install(units, b, rules)?;
    Ok(if b.running() { new } else { Vec::new() })
}

fn wake_all(b: &BridgeState) {
    for l in b.lanes.list() {
        l.shared.wake_up();
    }
}

pub(crate) fn stop_in(b: &BridgeState) -> Result<(), String> {
    b.active.store(false, Ordering::SeqCst);
    b.generation.fetch_add(1, Ordering::SeqCst);
    wake_all(b);
    b.conn.lock().map_err(|e| e.to_string())?.clear();
    for l in b.lanes.list() {
        l.shared.clear();
    }
    Ok(())
}

#[tauri::command]
pub async fn bridge_ports() -> Result<Vec<String>, String> {
    // coverage: async command wrapper; `input_names` is called by a test.
    tauri::async_runtime::spawn_blocking(input_names)
        .await
        .map_err(|e| e.to_string())?
}

/// Start listening on every MIDI input except those named in `exclude`, with these rules (replacing any running
/// bridge). Each rule acts on its own unit's pedal. Returns the names of ports that could not be opened.
#[tauri::command]
pub async fn bridge_start<R: Runtime>(
    exclude: Vec<String>,
    rules: Vec<RuleDto>,
    app: AppHandle<R>,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let rules = rules_by_unit(rules)?;
        let b = app.state::<BridgeState>();
        let started = start_in(
            &app.state::<Units>(),
            &b,
            &exclude,
            rules,
            input_names,
            connect_at,
        )?;
        for lane in b.lanes.list() {
            spawn_worker(app.clone(), lane, b.generation.clone(), started.generation);
        }
        spawn_watcher(app.clone(), b.generation.clone(), started.generation);
        Ok(started.skipped)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Replace the rules of a running (or stopped) bridge. A unit named for the first time gets its worker here.
#[tauri::command]
pub async fn bridge_set_rules<R: Runtime>(
    rules: Vec<RuleDto>,
    app: AppHandle<R>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let rules = rules_by_unit(rules)?;
        let b = app.state::<BridgeState>();
        let generation = b.generation.load(Ordering::SeqCst);
        for lane in set_rules_in(&app.state::<Units>(), &b, rules)? {
            spawn_worker(app.clone(), lane, b.generation.clone(), generation);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn bridge_stop<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || stop_in(&app.state::<BridgeState>()))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{write_many_in, Session};
    use serde_json::{json, Value};
    use stomp_core::{Client, SimDevice};

    fn state(editing: bool) -> AppState {
        let mut client: Client<crate::Boxed> = Client::new(Box::new(
            SimDevice::from_browse(include_str!("../../../tests/fixtures/pro_tree.txt")).unwrap(),
        ));
        let tree = client.browse("root").unwrap();
        AppState::from(Mutex::new(Some(Session {
            client,
            tree,
            source: "sim".into(),
            editing,
            live: false,
            broken: false,
        })))
    }

    fn rule(cc: u8, target: &str, min: f64, max: f64) -> BridgeRule {
        BridgeRule::cc(Some(1), cc, target, min, max)
    }

    /// Rules for the default unit only.
    fn one(params: Vec<BridgeRule>, actions: Vec<ActionRule>) -> BTreeMap<String, Rules> {
        [(DEFAULT_UNIT.to_string(), (params, actions))].into()
    }

    fn run(shared: &Shared, st: &AppState) -> Vec<Out> {
        let mut out = Vec::new();
        shared.flush(st, &mut |o| out.push(o));
        out
    }

    fn value(st: &AppState, path: &str) -> Value {
        st.0.lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .tree
            .get(path)
            .unwrap()
            .value
            .clone()
    }

    #[test]
    fn a_cc_writes_its_parameter_and_only_the_latest_value_per_parameter_is_sent() {
        let (shared, st) = (Shared::default(), state(true));
        shared.set_rules(vec![
            rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0),
            rule(41, "root\\app\\gate\\on_off", 0.0, 100.0),
        ]);
        for v in [10u8, 50, 127] {
            shared.on_message(&[0xB0, 40, v]); // a fast sweep
        }
        shared.on_message(&[0xB0, 41, 127]);
        shared.on_message(&[0xB1, 40, 0]); // another channel: not ours
        shared.on_message(&[0xC0, 3]); // not a control change
        let out = run(&shared, &st);
        let seen: Vec<_> = out
            .iter()
            .filter_map(|o| {
                if let Out::Seen(s) = o {
                    Some(s.clone())
                } else {
                    None
                }
            })
            .collect();
        assert_eq!(
            seen,
            vec![MidiSeen {
                channel: 2,
                cc: 40,
                value: 0
            }]
        ); // the latest message, for the monitor
        let Some(Out::Changes(c)) = out.iter().find(|o| matches!(o, Out::Changes(_))) else {
            panic!("no changes")
        };
        assert_eq!(c.len(), 2);
        assert_eq!(value(&st, "root\\app\\delay\\fdbk").as_f64(), Some(100.0));
        assert_eq!(value(&st, "root\\app\\gate\\on_off"), json!("ON"));
        assert!(
            run(&shared, &st).is_empty(),
            "nothing is written again until another CC arrives"
        );
    }

    #[test]
    fn nothing_is_written_while_editing_is_locked_and_the_reason_is_reported() {
        let (shared, st) = (Shared::default(), state(false));
        shared.set_rules(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        let before = value(&st, "root\\app\\delay\\fdbk");
        shared.on_message(&[0xB0, 40, 127]);
        let out = run(&shared, &st);
        assert!(out
            .iter()
            .any(|o| matches!(o, Out::Error(e) if e.contains("editing"))));
        assert_eq!(value(&st, "root\\app\\delay\\fdbk"), before);
    }

    #[test]
    fn live_mode_locks_the_screen_but_not_the_bridge() {
        const GATE: &str = "root\\app\\gate\\on_off";
        const FDBK: &str = "root\\app\\delay\\fdbk";
        let (shared, st) = (Shared::default(), state(true));
        let lock =
            |on, live| crate::set_editing_in(st.0.lock().unwrap().as_mut(), on, live).unwrap();
        let errors = |out: &[Out]| out.iter().any(|o| matches!(o, Out::Error(_)));
        let toggle = BridgeRule {
            toggle: true,
            ..rule(41, GATE, 0.0, 100.0)
        };
        shared.set_rules(vec![toggle, rule(40, FDBK, 0.0, 100.0)]);
        lock(false, true);
        // a footswitch flips the block each time it is pressed, one write at a time
        let mut was = value(&st, GATE);
        for _ in 0..2 {
            shared.on_message(&[0xB0, 41, 127]);
            assert!(!errors(&run(&shared, &st)));
            shared.on_message(&[0xB0, 41, 0]);
            run(&shared, &st);
            assert_ne!(value(&st, GATE), was);
            was = value(&st, GATE);
        }
        // and several at once, in one frame
        shared.on_message(&[0xB0, 41, 127]);
        shared.on_message(&[0xB0, 40, 127]);
        assert!(!errors(&run(&shared, &st)));
        assert_ne!(value(&st, GATE), was);
        assert_eq!(value(&st, FDBK).as_f64(), Some(100.0));
        // everything else is still locked
        let item = [(FDBK.to_string(), json!(1.0))];
        assert!(write_many_in(st.0.lock().unwrap().as_mut(), &item)[0].is_err());
        // the padlock closed in the editor stops the bridge as before
        lock(false, false);
        shared.on_message(&[0xB0, 40, 0]);
        assert!(errors(&run(&shared, &st)));
        assert_eq!(value(&st, FDBK).as_f64(), Some(100.0));
    }

    /// A pedal that answers every request with the same reply.
    struct Canned(&'static str);
    impl stomp_core::Transport for Canned {
        fn request(&mut self, _: &[String]) -> stomp_core::Result<String> {
            Ok(self.0.into())
        }
    }

    #[test]
    fn a_block_switched_on_the_pedal_during_a_bridge_write_still_reaches_the_screen() {
        let (shared, st) = (Shared::default(), state(true));
        st.0.lock().unwrap().as_mut().unwrap().client = Client::new(Box::new(Canned(
            "root\\app\\delay\\fdbk:{\"value\":100.0}\r\nroot\\app\\gate\\on_off:{\"value\":\"ON\"}",
        )));
        shared.set_rules(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        shared.on_message(&[0xB0, 40, 127]);
        let out = run(&shared, &st);
        let Some(Out::Changes(c)) = out.iter().find(|o| matches!(o, Out::Changes(_))) else {
            panic!("no changes")
        };
        assert!(c
            .iter()
            .any(|c| c.path == "root\\app\\gate\\on_off" && c.value == json!("ON")));
    }

    #[test]
    fn switching_preset_drops_waiting_values_and_changed_rules_start_clean() {
        let (shared, st) = (Shared::default(), state(true));
        shared.set_rules(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        let before = value(&st, "root\\app\\delay\\fdbk");
        shared.on_message(&[0xB0, 40, 127]);
        shared.clear(); // what the app does when it switches preset itself
        assert!(!run(&shared, &st)
            .iter()
            .any(|o| matches!(o, Out::Changes(_))));
        assert_eq!(value(&st, "root\\app\\delay\\fdbk"), before);
        shared.on_message(&[0xB0, 40, 127]);
        shared.set_rules(vec![]); // replacing the rules also drops what was waiting
        assert!(!run(&shared, &st)
            .iter()
            .any(|o| matches!(o, Out::Changes(_))));
    }

    #[test]
    fn rules_are_checked_against_the_pedal_and_a_bad_one_never_writes() {
        let st = state(true);
        assert!(check_rules(&st, &[rule(40, "root\\app\\reverb\\mix", 0.0, 100.0)]).is_ok());
        for bad in [
            rule(40, "root\\sys\\key", 0.0, 100.0),
            rule(40, "root\\app\\router", 0.0, 100.0),
            rule(40, "root\\app\\output\\pst\\ctl1\\src", 0.0, 100.0),
        ] {
            assert!(
                check_rules(&st, std::slice::from_ref(&bad)).is_err(),
                "{}",
                bad.target
            );
        }
        // a rule that became invalid after it was set is refused at write time
        let shared = Shared::default();
        shared.set_rules(vec![rule(40, "root\\sys\\key", 0.0, 100.0)]);
        shared.on_message(&[0xB0, 40, 127]);
        assert!(run(&shared, &st).iter().any(|o| matches!(o, Out::Error(_))));
        assert!(AppState::from(Mutex::new(None)).0.lock().unwrap().is_none());
    }

    /// A session on the simulator (reporting itself as `source`) that counts the frames sent to it.
    fn counted_state(source: &str) -> (AppState, Arc<std::sync::atomic::AtomicUsize>) {
        struct Counting(SimDevice, Arc<std::sync::atomic::AtomicUsize>);
        impl stomp_core::Transport for Counting {
            fn request(&mut self, lines: &[String]) -> stomp_core::Result<String> {
                self.1.fetch_add(1, Ordering::SeqCst);
                self.0.request(lines)
            }
        }
        let n = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let sim =
            SimDevice::from_browse(include_str!("../../../tests/fixtures/pro_tree.txt")).unwrap();
        let mut client: Client<crate::Boxed> = Client::new(Box::new(Counting(sim, n.clone())));
        let tree = client.browse("root").unwrap();
        n.store(0, Ordering::SeqCst);
        let st = AppState::from(Mutex::new(Some(Session {
            client,
            tree,
            source: source.into(),
            editing: true,
            live: false,
            broken: false,
        })));
        (st, n)
    }

    fn sweep(shared: &Shared) {
        shared.set_rules(vec![
            rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0),
            rule(41, "root\\app\\gate\\on_off", 0.0, 100.0),
            rule(42, "root\\app\\reverb\\mix", 0.0, 100.0),
        ]);
        for v in [10u8, 60, 127] {
            for cc in [40u8, 41, 42] {
                shared.on_message(&[0xB0, cc, v]);
            }
        }
    }

    #[test]
    fn a_sweep_over_several_parameters_is_one_message_to_the_simulator() {
        let (st, frames) = counted_state("sim");
        let shared = Shared::default();
        sweep(&shared);
        let out = run(&shared, &st);
        let Some(Out::Changes(c)) = out.iter().find(|o| matches!(o, Out::Changes(_))) else {
            panic!("no changes")
        };
        assert_eq!(c.len(), 3);
        assert_eq!(frames.load(Ordering::SeqCst), 1, "all three in one frame");
        assert_eq!(value(&st, "root\\app\\delay\\fdbk").as_f64(), Some(100.0));
        assert_eq!(value(&st, "root\\app\\gate\\on_off"), json!("ON"));
        assert_eq!(value(&st, "root\\app\\reverb\\mix").as_f64(), Some(1.0));
    }

    #[test]
    fn on_a_pedal_the_same_sweep_is_also_one_message_and_a_one_item_flush_is_a_plain_write() {
        let (st, frames) = counted_state("usb");
        let shared = Shared::default();
        sweep(&shared);
        let out = run(&shared, &st);
        let changes: usize = out
            .iter()
            .map(|o| if let Out::Changes(c) = o { c.len() } else { 0 })
            .sum();
        assert_eq!(changes, 3);
        assert_eq!(frames.load(Ordering::SeqCst), 1, "one frame for the sweep");
        shared.on_message(&[0xB0, 40, 0]);
        run(&shared, &st);
        assert_eq!(frames.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn re_reading_several_parameters_is_one_message_and_reports_only_what_changed() {
        let (st, frames) = counted_state("usb");
        let paths: Vec<String> = [
            "root\\app\\delay\\fdbk",
            "root\\app\\reverb\\mix",
            "root\\app\\gate\\on_off",
            "root\\app\\delay\\mix",
        ]
        .map(String::from)
        .to_vec();
        let mut g = st.0.lock().unwrap();
        assert!(crate::refresh_paths_in(g.as_mut(), &paths)
            .unwrap()
            .is_empty());
        assert_eq!(frames.load(Ordering::SeqCst), 1, "four dials, one frame");
        // the pedal's knob moved: a write behind the session's back, then the re-read finds it
        g.as_mut()
            .unwrap()
            .client
            .write_unchecked(&paths[1], &json!(0.9))
            .unwrap();
        let before = frames.load(Ordering::SeqCst);
        let c = crate::refresh_paths_in(g.as_mut(), &paths).unwrap();
        assert_eq!(frames.load(Ordering::SeqCst), before + 1);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].path, paths[1]);
        // anything outside root\app is still refused
        assert!(crate::refresh_paths_in(g.as_mut(), &["root\\sys\\key".into()]).is_err());
    }

    #[test]
    fn one_refused_parameter_in_a_batch_does_not_stop_the_others() {
        let (st, _) = counted_state("sim");
        let shared = Shared::default();
        shared.set_rules(vec![
            rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0),
            rule(41, "root\\sys\\key", 0.0, 100.0), // became invalid after it was set
        ]);
        shared.on_message(&[0xB0, 40, 127]);
        shared.on_message(&[0xB0, 41, 127]);
        let out = run(&shared, &st);
        assert!(out
            .iter()
            .any(|o| matches!(o, Out::Changes(c) if c.len() == 1)));
        assert!(out.iter().any(|o| matches!(o, Out::Error(_))));
        assert_eq!(value(&st, "root\\app\\delay\\fdbk").as_f64(), Some(100.0));
    }

    #[test]
    fn write_many_reports_each_item_and_respects_the_editing_lock() {
        let (st, _) = counted_state("sim");
        let items = vec![
            ("root\\app\\delay\\fdbk".to_string(), json!(20.0)),
            ("root\\app\\reverb\\mix".to_string(), json!(0.25)),
        ];
        let mut g = st.0.lock().unwrap();
        g.as_mut().unwrap().editing = false;
        let r = write_many_in(g.as_mut(), &items);
        assert!(r
            .iter()
            .all(|x| matches!(x, Err(e) if e.contains("editing"))));
        g.as_mut().unwrap().editing = true;
        let r = write_many_in(g.as_mut(), &items);
        assert!(r.iter().all(Result::is_ok));
        assert!(write_many_in(None, &items)
            .iter()
            .all(|x| matches!(x, Err(e) if e == "not connected")));
    }

    // ---- the worker thread and the commands, on Tauri's mock runtime ----

    use crate::command_tests::{mock_app, run as block_on};
    use std::sync::mpsc;
    use std::time::Duration;
    use tauri::Listener;

    /// Start a worker for a fresh generation and report the events it emits as `(name, payload)`.
    fn watch_worker(
        app: &tauri::App<tauri::test::MockRuntime>,
        rules: Vec<BridgeRule>,
    ) -> (mpsc::Receiver<(&'static str, String)>, u64) {
        let (tx, rx) = mpsc::channel();
        for name in ["bridge-change", "bridge-error", "bridge-midi"] {
            let tx = tx.clone();
            app.listen(name, move |e| {
                let _ = tx.send((name, e.payload().to_string()));
            });
        }
        let b = app.state::<BridgeState>();
        install(&app.state::<Units>(), &b, one(rules, vec![])).unwrap();
        let mine = b.generation.fetch_add(1, Ordering::SeqCst) + 1;
        for lane in b.lanes.list() {
            spawn_worker(app.handle().clone(), lane, b.generation.clone(), mine);
        }
        (rx, mine)
    }

    /// The payload of the next `want` event; `bridge-midi` (what the monitor shows) comes along with the others.
    fn next(rx: &mpsc::Receiver<(&'static str, String)>, want: &str) -> String {
        loop {
            let (name, payload) = rx.recv_timeout(Duration::from_secs(5)).unwrap();
            if name == want {
                return payload;
            }
        }
    }

    #[test]
    fn the_worker_turns_a_cc_into_a_write_and_tells_the_screen() {
        let app = mock_app();
        block_on(crate::connect(
            "sim".into(),
            None,
            None,
            app.handle().clone(),
        ))
        .unwrap();
        let (rx, _) = watch_worker(&app, vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        let b = app.state::<BridgeState>();
        b.lanes.on_message(&[0xB0, 40, 127]);
        let payload = next(&rx, "bridge-change");
        assert!(payload.contains("delay"), "{payload}");
        // the write reached the session's tree
        let st = crate::session::default_state(app.handle());
        assert_eq!(value(&st, "root\\app\\delay\\fdbk"), json!(100.0));
        // stopping bumps the generation: the worker leaves and a later CC is not written by it
        stop_in(&b).unwrap();
    }

    #[test]
    fn the_worker_reports_a_missing_pedal_once_per_second_not_per_message() {
        let app = mock_app();
        let (rx, _) = watch_worker(&app, vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        let b = app.state::<BridgeState>();
        b.lanes.on_message(&[0xB0, 40, 10]);
        let payload = next(&rx, "bridge-error");
        assert!(payload.contains("not connected"), "{payload}");
        b.lanes.on_message(&[0xB0, 40, 20]);
        b.lanes.on_message(&[0xB0, 40, 30]);
        std::thread::sleep(Duration::from_millis(400));
        assert!(
            !rx.try_iter().any(|(n, _)| n == "bridge-error"),
            "a repeat inside ERROR_EVERY is held back"
        );
        stop_in(&b).unwrap();
    }

    #[test]
    fn a_stopped_worker_leaves_without_writing() {
        let app = mock_app();
        block_on(crate::connect(
            "sim".into(),
            None,
            None,
            app.handle().clone(),
        ))
        .unwrap();
        let (rx, _) = watch_worker(&app, vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        let b = app.state::<BridgeState>();
        let before = value(
            &crate::session::default_state(app.handle()),
            "root\\app\\delay\\fdbk",
        );
        b.generation.fetch_add(1, Ordering::SeqCst); // another start took over
        wake_all(&b);
        b.lanes.on_message(&[0xB0, 40, 127]);
        std::thread::sleep(Duration::from_millis(600));
        assert!(!rx.try_iter().any(|(n, _)| n == "bridge-change"));
        assert_eq!(
            value(
                &crate::session::default_state(app.handle()),
                "root\\app\\delay\\fdbk"
            ),
            before
        );
    }

    #[test]
    fn the_commands_check_rules_first_and_report_what_cannot_be_listened_to() {
        let app = mock_app();
        let h = || app.handle().clone();
        let dto = |target: &str| RuleDto {
            channel: None,
            cc: 40,
            kind: None,
            target: target.into(),
            min: 0.0,
            max: 100.0,
            toggle: false,
            unit: None,
        };
        // no pedal yet: rules are accepted, and stopping a bridge that never ran is harmless
        block_on(bridge_set_rules(vec![dto("root\\app\\delay\\fdbk")], h())).unwrap();
        block_on(bridge_stop(h())).unwrap();
        // with a pedal, a rule aimed at something the bridge must never write is refused, running or not
        block_on(crate::connect("sim".into(), None, None, h())).unwrap();
        let e = block_on(bridge_set_rules(vec![dto("root\\sys\\key")], h())).unwrap_err();
        assert!(!e.is_empty());
        block_on(bridge_set_rules(vec![dto("root\\app\\delay\\fdbk")], h())).unwrap();
        assert!(block_on(bridge_start(vec![], vec![dto("root\\sys\\key")], h())).is_err());
        // excluding every port that exists leaves nothing to listen on, whatever MIDI this machine has
        if let Ok(all) = block_on(bridge_ports()) {
            let e = block_on(bridge_start(all.clone(), vec![], h())).unwrap_err();
            assert_eq!(e, "No MIDI input to listen on");
        }
        block_on(bridge_stop(h())).unwrap();
    }

    // ---- the pure parts of the commands, and the rest of the flush paths ----

    #[test]
    fn rules_from_the_screen_keep_every_field() {
        let r = BridgeRule::try_from(RuleDto {
            channel: Some(3),
            cc: 7,
            kind: None,
            target: "root\\x".into(),
            min: 1.0,
            max: 9.0,
            toggle: false,
            unit: None,
        })
        .unwrap();
        assert_eq!(
            (r.channel, r.trigger, r.target.as_str()),
            (Some(3), Trigger::Cc(7), "root\\x")
        );
        assert_eq!((r.min, r.max), (1.0, 9.0));
        let dto: RuleDto = serde_json::from_value(
            json!({"channel": null, "cc": 1, "target": "t", "min": 0, "max": 1}),
        )
        .unwrap();
        assert!(dto.channel.is_none());
        assert!(dto.kind.is_none());
        assert!(
            !dto.toggle,
            "a screen that sends no toggle means follow the control"
        );
        let dto: RuleDto = serde_json::from_value(
            json!({"channel": null, "cc": 1, "target": "t", "min": 0, "max": 1, "toggle": true}),
        )
        .unwrap();
        assert!(BridgeRule::try_from(dto).unwrap().toggle);
    }

    #[test]
    fn a_rule_from_the_screen_can_name_what_it_listens_for() {
        let from = |v: Value| BridgeRule::try_from(serde_json::from_value::<RuleDto>(v).unwrap());
        let kind = |k: &str| {
            from(json!({"channel": 2, "number": 9, "kind": k, "target": "t", "min": 0, "max": 100}))
                .map(|r| r.trigger)
        };
        assert_eq!(kind("cc"), Ok(Trigger::Cc(9)));
        assert_eq!(kind("cc14"), Ok(Trigger::Cc14(9)));
        assert_eq!(kind("note"), Ok(Trigger::Note(9)));
        assert_eq!(kind("pitchbend"), Ok(Trigger::PitchBend));
        assert_eq!(kind("pressure"), Ok(Trigger::ChannelPressure));
        assert!(kind("sysex").is_err());
        // a screen that sends no kind still means a control change
        assert_eq!(
            from(json!({"channel": null, "cc": 5, "target": "t", "min": 0, "max": 1}))
                .unwrap()
                .trigger,
            Trigger::Cc(5)
        );
        assert!(rules_from(vec![]).unwrap().0.is_empty());
    }

    #[test]
    fn setlist_targets_become_action_rules_and_bad_ones_are_refused() {
        let dto = |v: Value| serde_json::from_value::<RuleDto>(v).unwrap();
        let (params, actions) = rules_from(vec![
            dto(json!({"channel": 1, "cc": 80, "target": "setlist:next", "min": 0, "max": 100})),
            dto(json!({"channel": null, "cc": 3, "kind": "program", "target": "setlist:song=4", "min": 0, "max": 100})),
            dto(json!({"channel": 2, "cc": 0, "kind": "note", "target": "setlist:programSong", "min": 0, "max": 100})),
            dto(json!({"channel": null, "cc": 60, "kind": "note", "target": "setlist:prev", "min": 0, "max": 100})),
            dto(json!({"channel": null, "cc": 30, "target": "model:amp", "min": 0, "max": 100})),
            dto(json!({"channel": 4, "cc": 9, "kind": "program", "target": "effect:abc1@root\\app\\delay", "min": 0, "max": 100})),
            dto(json!({"channel": null, "cc": 7, "target": "root\\app\\reverb\\mix", "min": 0, "max": 100})),
        ])
        .unwrap();
        assert_eq!(params.len(), 1);
        let got: Vec<_> = actions
            .iter()
            .map(|a| (a.channel, a.trigger, a.action.as_str()))
            .collect();
        assert_eq!(
            got,
            vec![
                (Some(1), ActionTrigger::Cc(80), "setlist:next"),
                (None, ActionTrigger::Program(3), "setlist:song=4"),
                // song by program listens to every program change, whatever the screen chose
                (Some(2), ActionTrigger::AnyProgram, "setlist:programSong"),
                (None, ActionTrigger::Note(60), "setlist:prev"),
                (None, ActionTrigger::Pick(30), "model:amp"),
                (
                    Some(4),
                    ActionTrigger::Program(9),
                    "effect:abc1@root\\app\\delay"
                ),
            ]
        );
        for bad in [
            json!({"channel": null, "cc": 1, "target": "setlist:dance", "min": 0, "max": 100}),
            json!({"channel": null, "cc": 1, "kind": "pitchbend", "target": "setlist:next", "min": 0, "max": 100}),
            json!({"channel": null, "cc": 1, "kind": "note", "target": "model:amp", "min": 0, "max": 100}),
            json!({"channel": 17, "cc": 1, "target": "setlist:next", "min": 0, "max": 100}),
            json!({"channel": null, "cc": 1, "target": "effect:abc1", "min": 0, "max": 100}),
            json!({"channel": null, "cc": 1, "kind": "pressure", "target": "effect:abc1@root\\app\\delay", "min": 0, "max": 100}),
            json!({"channel": null, "cc": 1, "kind": "program", "target": "root\\app\\reverb\\mix", "min": 0, "max": 100}),
        ] {
            assert!(rules_from(vec![dto(bad.clone())]).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_worker_reports_actions_without_a_pedal() {
        let app = mock_app();
        let (tx, rx) = mpsc::channel();
        app.listen("bridge-action", move |e| {
            let _ = tx.send(e.payload().to_string());
        });
        let b = app.state::<BridgeState>();
        let actions = vec![ActionRule {
            channel: None,
            trigger: ActionTrigger::AnyProgram,
            action: "setlist:programSong".into(),
        }];
        install(&app.state::<Units>(), &b, one(vec![], actions)).unwrap();
        let mine = b.generation.fetch_add(1, Ordering::SeqCst) + 1;
        for lane in b.lanes.list() {
            spawn_worker(app.handle().clone(), lane, b.generation.clone(), mine);
        }
        b.lanes.on_message(&[0xC0, 6]);
        let payload: Value =
            serde_json::from_str(&rx.recv_timeout(Duration::from_secs(5)).unwrap()).unwrap();
        assert_eq!(
            payload,
            json!([{"action": "setlist:programSong", "value": 6, "unit": "a"}])
        );
        stop_in(&b).unwrap();
    }

    #[test]
    fn notes_and_pitch_bend_from_a_port_reach_their_rules_and_running_status_is_per_connection() {
        let shared = Shared::default();
        shared.set_rules(vec![
            BridgeRule {
                channel: None,
                trigger: Trigger::PitchBend,
                target: "root\\app\\reverb\\mix".into(),
                min: 0.0,
                max: 100.0,
                toggle: false,
            },
            BridgeRule {
                channel: None,
                trigger: Trigger::Note(60),
                target: "root\\app\\delay\\fdbk".into(),
                min: 0.0,
                max: 100.0,
                toggle: false,
            },
        ]);
        let st = state(true);
        // one connection's bytes arrive in slices, with running status for the second note
        let mut parser = MidiParser::new();
        for chunk in [&[0xE0u8, 0x7F][..], &[0x7F, 0x90, 60], &[127]] {
            for ev in parser.feed_all(chunk) {
                shared.on_event(&ev);
            }
        }
        let out = run(&shared, &st);
        assert!(out
            .iter()
            .any(|o| matches!(o, Out::Changes(c) if c.len() == 2)));
    }

    #[test]
    fn without_a_pedal_rules_pass_and_a_waiting_cc_reports_not_connected() {
        let none = AppState::from(Mutex::new(None));
        assert!(check_rules(&none, &[rule(1, "root\\anything", 0.0, 1.0)]).is_ok());
        let shared = Shared::default();
        shared.set_rules(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        shared.on_message(&[0xB0, 40, 1]);
        let out = run(&shared, &none);
        assert!(out
            .iter()
            .any(|o| matches!(o, Out::Error(e) if e == "not connected")));
    }

    #[test]
    fn events_for_the_screen_are_named_and_errors_are_throttled() {
        let mut got: Vec<(&'static str, Value)> = Vec::new();
        let mut last = None;
        let mut emit = |n: &'static str, v: Value| got.push((n, v));
        forward(
            Out::Seen(MidiSeen {
                channel: 1,
                cc: 2,
                value: 3,
            }),
            "a",
            &mut last,
            &mut emit,
        );
        forward(Out::Changes(vec![]), "a", &mut last, &mut emit);
        forward(
            Out::Actions(vec![ActionSeen {
                action: "setlist:next".into(),
                value: 127,
            }]),
            "a",
            &mut last,
            &mut emit,
        );
        forward(Out::Error("first".into()), "a", &mut last, &mut emit);
        forward(Out::Error("second".into()), "a", &mut last, &mut emit); // within a second: dropped
        last = Some(Instant::now() - ERROR_EVERY - Duration::from_millis(1));
        forward(Out::Error("third".into()), "a", &mut last, &mut emit);
        let names: Vec<_> = got.iter().map(|g| g.0).collect();
        assert_eq!(
            names,
            [
                "bridge-midi",
                "bridge-change",
                "bridge-action",
                "bridge-error",
                "bridge-error"
            ]
        );
        assert_eq!(got[0].1, json!({"channel": 1, "cc": 2, "value": 3}));
        assert_eq!(
            got[2].1,
            json!([{"action": "setlist:next", "value": 127, "unit": "a"}])
        );
        assert_eq!(
            (got[3].1.as_str(), got[4].1.as_str()),
            (Some("first"), Some("third"))
        );
    }

    #[test]
    fn start_installs_the_rules_and_a_failed_connection_leaves_nothing_running() {
        let st = state(true);
        let units = Units::from(st.clone());
        let b = BridgeState::default();
        let good = || one(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)], vec![]);
        // a bad rule is refused before anything changes
        let bad = one(vec![rule(40, "root\\sys\\key", 0.0, 100.0)], vec![]);
        let g0 = b.generation.load(Ordering::SeqCst);
        let names = || Ok(vec!["nope".to_string()]);
        let none: [String; 0] = [];
        assert!(start_in(
            &units,
            &b,
            &none,
            bad,
            names,
            |_, _, _| Err("unused".into())
        )
        .is_err());
        assert_eq!(b.generation.load(Ordering::SeqCst), g0);
        // a port that cannot be opened: the old connections are gone and the error is passed on
        let e = start_in(&units, &b, &none, good(), names, |_, p, _| {
            Err(format!("{p} not found"))
        })
        .err()
        .unwrap();
        assert_eq!(e, "nope not found");
        assert_eq!(b.generation.load(Ordering::SeqCst), g0 + 1);
        // the rules were installed, so a CC that arrives is queued
        let a = b.lanes.shared(DEFAULT_UNIT).unwrap();
        b.lanes.on_message(&[0xB0, 40, 127]);
        assert!(run(&a, &st).iter().any(|o| matches!(o, Out::Changes(_))));
        // changing rules while stopped: nothing new to start
        assert!(set_rules_in(&units, &b, good()).unwrap().is_empty());
        let key = one(vec![rule(1, "root\\sys\\key", 0.0, 1.0)], vec![]);
        assert!(set_rules_in(&units, &b, key).is_err());
        // stopping drops what waits and invalidates the worker
        b.lanes.on_message(&[0xB0, 40, 1]);
        stop_in(&b).unwrap();
        assert!(run(&a, &st).iter().all(|o| !matches!(o, Out::Changes(_))));
        assert_eq!(b.generation.load(Ordering::SeqCst), g0 + 2);
        b.clear_pending(None);
    }

    #[test]
    fn rules_are_grouped_by_unit_and_the_default_unit_is_always_there() {
        let dto = |v: Value| serde_json::from_value::<RuleDto>(v).unwrap();
        let fdbk = json!({"channel": 1, "cc": 40, "target": "root\\app\\delay\\fdbk", "min": 0, "max": 100});
        let mut on_b = fdbk.clone();
        on_b["unit"] = json!("b");
        let g = rules_by_unit(vec![dto(on_b.clone())]).unwrap();
        assert_eq!(g.keys().collect::<Vec<_>>(), ["a", "b"]);
        assert!(g["a"].0.is_empty());
        assert_eq!(g["b"].0.len(), 1);
        // no unit means the default one
        let g = rules_by_unit(vec![dto(fdbk.clone())]).unwrap();
        assert_eq!((g.len(), g["a"].0.len()), (1, 1));
        let mut bad = fdbk;
        bad["unit"] = json!("../x");
        assert!(rules_by_unit(vec![dto(bad)])
            .unwrap_err()
            .contains("unknown pedal"));
    }

    #[test]
    fn one_message_moves_each_units_own_parameter_on_its_own_pedal() {
        const FDBK: &str = "root\\app\\delay\\fdbk";
        const MIX: &str = "root\\app\\reverb\\mix";
        let (sa, sb) = (state(true), state(true));
        let units = Units::from(sa.clone());
        let b = BridgeState::default();
        // pedal b is a separate session of its own
        *units.slot(Some("b")).unwrap().0.lock().unwrap() = sb.0.lock().unwrap().take();
        let sb = units.slot(Some("b")).unwrap();
        let (fdbk_b, mix_a) = (value(&sb, FDBK), value(&sa, MIX));
        let rules: BTreeMap<String, Rules> = [
            ("a".to_string(), (vec![rule(40, FDBK, 0.0, 100.0)], vec![])),
            ("b".to_string(), (vec![rule(40, MIX, 0.0, 100.0)], vec![])),
        ]
        .into();
        start_in(
            &units,
            &b,
            &[],
            rules,
            || Ok(vec!["P".into()]),
            |_, _, _| Ok(Box::new(()) as Conn),
        )
        .unwrap();
        b.lanes.on_message(&[0xB0, 40, 127]);
        let la = b.lanes.list().into_iter().find(|l| l.unit == "a").unwrap();
        let lb = b.lanes.list().into_iter().find(|l| l.unit == "b").unwrap();
        assert!(run(&la.shared, &la.state)
            .iter()
            .any(|o| matches!(o, Out::Changes(_))));
        assert!(run(&lb.shared, &lb.state)
            .iter()
            .any(|o| matches!(o, Out::Changes(_))));
        assert_eq!(value(&sa, FDBK), json!(100.0));
        assert_eq!(value(&sa, MIX), mix_a, "a's rule only touches pedal a");
        assert_eq!(value(&sb, MIX), json!(1.0));
        assert_eq!(value(&sb, FDBK), fdbk_b, "b's rule only touches pedal b");
        // a preset change on b drops only b's waiting values
        b.lanes.on_message(&[0xB0, 40, 0]);
        b.clear_pending(Some("b"));
        assert!(run(&lb.shared, &lb.state)
            .iter()
            .all(|o| !matches!(o, Out::Changes(_))));
        assert!(run(&la.shared, &la.state)
            .iter()
            .any(|o| matches!(o, Out::Changes(_))));
        // a unit named for the first time while running needs a worker; a known one does not
        let more: BTreeMap<String, Rules> = [("c".to_string(), (vec![], vec![]))].into();
        let new = set_rules_in(&units, &b, more).unwrap();
        assert_eq!(
            new.iter().map(|l| l.unit.as_str()).collect::<Vec<_>>(),
            ["c"]
        );
        assert!(set_rules_in(&units, &b, one(vec![], vec![]))
            .unwrap()
            .is_empty());
        stop_in(&b).unwrap();
    }

    #[test]
    fn a_rule_for_another_unit_is_checked_against_that_pedal() {
        let units = Units::from(state(true));
        let b = BridgeState::default();
        *units.slot(Some("b")).unwrap().0.lock().unwrap() = state(true).0.lock().unwrap().take();
        let key: BTreeMap<String, Rules> = [(
            "b".to_string(),
            (vec![rule(1, "root\\sys\\key", 0.0, 1.0)], vec![]),
        )]
        .into();
        assert!(set_rules_in(&units, &b, key)
            .err()
            .unwrap()
            .starts_with("pedal b: "));
    }

    #[test]
    fn another_units_events_say_which_pedal_and_only_the_default_reports_midi() {
        let mut got: Vec<(&'static str, Value)> = Vec::new();
        let mut last = None;
        let mut emit = |n: &'static str, v: Value| got.push((n, v));
        let seen = || {
            Out::Seen(MidiSeen {
                channel: 1,
                cc: 2,
                value: 3,
            })
        };
        forward(seen(), "b", &mut last, &mut emit);
        forward(Out::Changes(vec![]), "b", &mut last, &mut emit);
        forward(
            Out::Error("not connected".into()),
            "b",
            &mut last,
            &mut emit,
        );
        forward(seen(), "a", &mut last, &mut emit);
        let names: Vec<_> = got.iter().map(|g| g.0).collect();
        assert_eq!(names, ["bridge-change", "bridge-error", "bridge-midi"]);
        assert_eq!(got[0].1, json!({"unit": "b", "changes": []}));
        assert_eq!(got[1].1, json!("Pedal b: not connected"));
    }

    #[test]
    fn every_port_is_opened_except_the_excluded_ones_and_a_failing_port_is_skipped() {
        let units = Units::from(state(true));
        let b = BridgeState::default();
        let rules = || one(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)], vec![]);
        let names = || {
            Ok(vec![
                "A".into(),
                "B".into(),
                "B".into(),
                "C".into(),
                "D".into(),
            ])
        };
        let opened = std::cell::RefCell::new(Vec::new());
        let open = |i: usize, n: &str, _: Arc<Lanes>| {
            if n == "D" {
                return Err("busy".to_string());
            }
            opened.borrow_mut().push((i, n.to_string()));
            Ok(Box::new(()) as Conn)
        };
        let r = start_in(&units, &b, &["C".to_string()], rules(), names, open).unwrap();
        // identical names are opened by position; the excluded name is left out; the busy one is reported
        assert_eq!(
            *opened.borrow(),
            vec![(0, "A".into()), (1, "B".into()), (2, "B".into())]
        );
        assert_eq!(r.skipped, vec!["D".to_string()]);
        assert_eq!(b.conn.lock().unwrap().len(), 3);
        stop_in(&b).unwrap();
        assert!(b.conn.lock().unwrap().is_empty());
        // everything excluded: nothing to listen on
        let e = start_in(
            &units,
            &b,
            &["A".into()],
            rules(),
            || Ok(vec!["A".into()]),
            |_, _, _| Err("x".into()),
        )
        .err()
        .unwrap();
        assert_eq!(e, "No MIDI input to listen on");
    }

    #[test]
    fn a_controller_that_goes_and_comes_back_is_reopened_while_the_bridge_runs() {
        let units = Units::from(state(true));
        let b = BridgeState::default();
        let rules = one(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)], vec![]);
        let list = |n: &[&str]| -> Result<Vec<String>, String> {
            Ok(n.iter().map(|s| s.to_string()).collect())
        };
        let opened = std::cell::RefCell::new(Vec::new());
        let open = |i: usize, n: &str, _: Arc<Lanes>| {
            opened.borrow_mut().push((i, n.to_string()));
            Ok(Box::new(()) as Conn)
        };
        // stopped: nothing is looked at
        assert_eq!(
            refresh_in(&b, || panic!("listed while stopped"), open),
            Ok(None)
        );
        start_in(
            &units,
            &b,
            &["Off".to_string()],
            rules,
            || list(&["Helix", "WIDI", "Off"]),
            open,
        )
        .unwrap();
        opened.borrow_mut().clear();
        // unchanged: nothing is reopened
        assert_eq!(
            refresh_in(&b, || list(&["Helix", "WIDI", "Off"]), open),
            Ok(None)
        );
        assert!(opened.borrow().is_empty());
        // the Helix is switched off: the WIDI is reopened at its new position, and the bridge keeps running
        let r = refresh_in(&b, || list(&["WIDI", "Off"]), open)
            .unwrap()
            .unwrap();
        assert_eq!(
            r,
            Inputs {
                open: vec!["WIDI".into()],
                skipped: vec![]
            }
        );
        assert_eq!(*opened.borrow(), vec![(0, "WIDI".into())]);
        // every input gone: still running, nothing open
        let r = refresh_in(&b, || list(&[]), open).unwrap().unwrap();
        assert!(r.open.is_empty() && b.running() && b.conn.lock().unwrap().is_empty());
        // the Helix comes back: heard again without a second Start; the port switched off stays shut
        opened.borrow_mut().clear();
        let r = refresh_in(&b, || list(&["Helix", "Off"]), open)
            .unwrap()
            .unwrap();
        assert_eq!(r.open, vec!["Helix".to_string()]);
        assert_eq!(*opened.borrow(), vec![(0, "Helix".into())]);
        assert_eq!(b.conn.lock().unwrap().len(), 1);
        // a port that will not open is reported, and an error listing is passed on
        let r = refresh_in(
            &b,
            || list(&["Helix", "Busy"]),
            |_, n: &str, _: Arc<Lanes>| {
                if n == "Busy" {
                    Err("busy".to_string())
                } else {
                    Ok(Box::new(()) as Conn)
                }
            },
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            r,
            Inputs {
                open: vec!["Helix".into()],
                skipped: vec!["Busy".into()]
            }
        );
        assert!(refresh_in(&b, || Err("no MIDI".into()), open).is_err());
        // stopped: no longer running, and nothing is reopened
        stop_in(&b).unwrap();
        assert!(!b.running());
        assert_eq!(refresh_in(&b, || list(&["Helix"]), open), Ok(None));
    }

    /// Listing inputs needs a MIDI service, which a headless machine may not have: either answer is fine, and a
    /// port that does not exist is never connected.
    #[cfg(not(target_os = "android"))]
    #[test]
    fn listing_ports_works_and_an_unknown_port_is_not_connected() {
        let _ = input_names();
        let r = connect("no such port (test)", Arc::new(Shared::default()));
        assert!(r.is_err());
    }

    #[test]
    fn a_dead_link_is_not_written_to_and_an_unchanged_value_is_not_sent() {
        let (shared, st) = (Shared::default(), state(true));
        shared.set_rules(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        shared.on_message(&[0xB0, 40, 127]);
        assert_eq!(
            run(&shared, &st)
                .iter()
                .filter(|o| matches!(o, Out::Changes(_)))
                .count(),
            1
        );
        // the same CC again: the pedal already has that value, so nothing goes out
        shared.on_message(&[0xB0, 40, 127]);
        assert!(run(&shared, &st).iter().all(|o| matches!(o, Out::Seen(_))));
        // a link that failed is reported once and never tried again
        st.0.lock().unwrap().as_mut().unwrap().broken = true;
        shared.on_message(&[0xB0, 40, 0]);
        let out = run(&shared, &st);
        assert!(out
            .iter()
            .any(|o| matches!(o, Out::Error(e) if e.contains("not responding"))));
        assert!(!out.iter().any(|o| matches!(o, Out::Changes(_))));
        assert_ne!(value(&st, "root\\app\\delay\\fdbk").as_f64(), Some(0.0));
    }

    #[test]
    fn the_worker_sleeps_until_a_cc_arrives_and_can_be_woken_to_leave() {
        let shared = Arc::new(Shared::default());
        shared.set_rules(vec![rule(40, "root\\app\\delay\\fdbk", 0.0, 100.0)]);
        assert!(
            !shared.wait_for_work(Duration::from_millis(20)),
            "idle: times out"
        );
        let s2 = shared.clone();
        let t = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(30));
            s2.on_message(&[0xB0, 99, 1]); // not a rule's CC: still wakes, for the monitor
        });
        assert!(shared.wait_for_work(Duration::from_secs(5)));
        t.join().unwrap();
        assert!(
            !shared.wait_for_work(Duration::from_millis(10)),
            "the wake-up was used up"
        );
        shared.wake_up();
        assert!(shared.wait_for_work(Duration::from_millis(10)));
    }

    include!("bridge_hw_tests.rs");
}
