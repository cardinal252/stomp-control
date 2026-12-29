//! MIDI bridge rules: what a control change from a MIDI source should do to a parameter. No I/O here: the
//! desktop app listens on an OS MIDI port and writes the result with the ordinary checked write, so a bridged change
//! is a live change of the working preset exactly like moving a slider (never stored unless the user saves).
//! This is not the pedal's own controller mapping (`Client::assign_controller`), which works without a computer but
//! is limited to 6 CCs with 3 links each; a bridge rule can point any CC at any parameter.

use crate::error::{Error, Result};
use crate::midi_in::MidiEvent;
use crate::node::{is_protected_path, Kind, Tree};
use crate::policy::{is_controller_path, TUNER_ON};
use serde_json::{json, Value};

/// What a rule listens for. Each one reads out as a position from 0.0 to 1.0 along its own range.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trigger {
    /// Control change 0-127; the value (0-127) is the position.
    Cc(u8),
    /// A 14-bit controller 0-31, sent as CC n (high 7 bits) then CC n+32 (low 7 bits); the position is the 14-bit
    /// value out of 16383. Needs the caller to join the pair (see `midi_in::Cc14`) and use [`BridgeRule::fraction_cc14`].
    Cc14(u8),
    /// A note 0-127: the velocity (0-127) while it is held, and 0 when it is released. A switch flips at halfway, so
    /// a note on its own turns one on only at a velocity of 64 or more unless the rule's range is narrowed.
    Note(u8),
    PitchBend,
    ChannelPressure,
}

/// One mapping: `trigger` (on `channel` 1-16, or any channel) drives `target` over `min..max` percent of the
/// parameter's travel (min above max inverts it). The travel follows the parameter's own response curve, like the
/// app's sliders, so 50 percent is the middle of the knob and not always the middle of the numbers.
#[derive(Debug, Clone, PartialEq)]
pub struct BridgeRule {
    pub channel: Option<u8>,
    pub trigger: Trigger,
    pub target: String,
    pub min: f64,
    pub max: f64,
    /// Each press (see [`BridgeRule::pressed`]) flips the target between `min` and `max` instead of following the
    /// position. For footswitches; only a CC or a note can be a press.
    pub toggle: bool,
}

/// A program change that selects a preset instead of moving a parameter. `preset` is the position in the pedal's
/// preset list; whether it exists is checked where the list is known, not here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProgramRule {
    pub channel: Option<u8>,
    pub program: u8,
    pub preset: usize,
}

impl ProgramRule {
    pub fn matches(&self, ev: &MidiEvent) -> bool {
        matches!(ev, MidiEvent::ProgramChange { channel, program }
            if *program == self.program && self.channel.is_none_or(|c| c == *channel))
    }

    pub fn validate(&self) -> Result<()> {
        if self.program > 127 || self.channel.is_some_and(|c| !(1..=16).contains(&c)) {
            return Err(Error::Rejected(
                "the program must be 0 to 127 and the channel 1 to 16".into(),
            ));
        }
        Ok(())
    }
}

/// What an action rule listens for: a press, not a position.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActionTrigger {
    /// Control change 0-127 at a value of 64 or more (a footswitch's press; its release at 0 does nothing).
    /// Every such message fires, so a controller that sends 127 on every press works, and so does a latching one
    /// set to send 127 each time.
    Cc(u8),
    /// A note 0-127 played (note on with a velocity above 0).
    Note(u8),
    /// A program change 0-127.
    Program(u8),
    /// Any program change; the program number travels with the action (song N+1 for program N).
    AnyProgram,
    /// Control change 0-127 whose value is a choice, not a press (`model:amp`): fires at 1 to
    /// [`MODEL_PICK_MAX`]. 0 is a footswitch's release and does nothing.
    Pick(u8),
}

/// An app action (a setlist step) a MIDI message runs instead of moving a parameter. The bridge only says that
/// it fired; the app, which owns the setlists, carries it out by choosing a preset the ordinary way.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActionRule {
    pub channel: Option<u8>,
    pub trigger: ActionTrigger,
    /// One of [`ACTIONS`], `setlist:song=N` (N 1-200), `setlist:list=N` (N 1-50), or an effect template to recall
    /// (`effect:<id>@<block path>`).
    pub action: String,
}

/// The largest value `model:amp` listens for: 1-60 are slots, 61 is the next capture and 62 the previous one.
pub const MODEL_PICK_MAX: u8 = 62;

/// The actions with no number. `setlist:programSong` listens to any program change (see [`ActionTrigger::AnyProgram`]).
pub const ACTIONS: &[&str] = &[
    "setlist:next",
    "setlist:prev",
    "setlist:first",
    "setlist:last",
    "setlist:nextList",
    "setlist:prevList",
    "setlist:programSong",
    "view:live",
    "view:main",
    "view:liveToggle",
    "view:tuner",
    "view:notes",
    "view:next",
    "view:chainGrid",
    "view:chainFaces",
    "view:chainToggle",
    "view:facesPrev",
    "view:facesNext",
    "view:zoomIn",
    "view:zoomOut",
    "model:amp",
];

/// Whether a rule's target names an action (a setlist step, a change of screen such as `view:live`, or `model:amp`)
/// rather than a parameter path. Screen actions only change what the app shows: nothing is written to the pedal for
/// them. `model:amp` chooses the amp's capture, which the app does with its ordinary checked model select, and
/// `effect:…` recalls an effect template, which the app does with its ordinary checked writes.
pub fn is_action_target(target: &str) -> bool {
    ["setlist:", "view:", "model:", "effect:"]
        .iter()
        .any(|p| target.starts_with(p))
}

/// Whether `action` is one the app knows: a name in [`ACTIONS`], or a song (1-200) or setlist (1-50) by number.
pub fn valid_action(action: &str) -> bool {
    let numbered = |prefix: &str, max: u16| {
        action
            .strip_prefix(prefix)
            .and_then(|n| n.parse::<u16>().ok())
            .is_some_and(|n| (1..=max).contains(&n))
    };
    ACTIONS.contains(&action)
        || numbered("setlist:song=", 200)
        || numbered("setlist:list=", 50)
        || valid_effect_action(action)
}

/// `effect:<id>@root\app\<block>`: recall the app's effect template `id` onto that block. Only the shape is checked:
/// the app owns the templates and checks that the template exists and suits the block.
fn valid_effect_action(action: &str) -> bool {
    let word = |s: &str, extra: char| {
        (1..=64).contains(&s.len())
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == extra)
    };
    action
        .strip_prefix("effect:")
        .and_then(|r| r.split_once('@'))
        .is_some_and(|(id, path)| {
            word(id, '-')
                && path
                    .strip_prefix("root\\app\\")
                    .is_some_and(|block| word(block, '_'))
        })
}

impl ActionRule {
    /// The value carried with the action when this event fires it (the CC value, the velocity or the program),
    /// or `None` when it does not.
    pub fn fires(&self, ev: &MidiEvent) -> Option<u8> {
        let (channel, value) = match (self.trigger, ev) {
            (ActionTrigger::Cc(n), MidiEvent::ControlChange { channel, cc, value })
                if *cc == n && *value >= 64 =>
            {
                (*channel, *value)
            }
            (
                ActionTrigger::Note(n),
                MidiEvent::NoteOn {
                    channel,
                    note,
                    velocity,
                },
            ) if *note == n && *velocity > 0 => (*channel, *velocity),
            (ActionTrigger::Program(n), MidiEvent::ProgramChange { channel, program })
                if *program == n =>
            {
                (*channel, *program)
            }
            (ActionTrigger::AnyProgram, MidiEvent::ProgramChange { channel, program }) => {
                (*channel, *program)
            }
            (ActionTrigger::Pick(n), MidiEvent::ControlChange { channel, cc, value })
                if *cc == n && (1..=MODEL_PICK_MAX).contains(value) =>
            {
                (*channel, *value)
            }
            _ => return None,
        };
        self.channel.is_none_or(|c| c == channel).then_some(value)
    }

    pub fn validate(&self) -> Result<()> {
        let number_ok = match self.trigger {
            ActionTrigger::Cc(n)
            | ActionTrigger::Note(n)
            | ActionTrigger::Program(n)
            | ActionTrigger::Pick(n) => n <= 127,
            ActionTrigger::AnyProgram => true,
        };
        if !number_ok || self.channel.is_some_and(|c| !(1..=16).contains(&c)) {
            return Err(Error::Rejected(format!(
                "{}: the number must be 0 to 127 and the channel 1 to 16",
                self.action
            )));
        }
        if !valid_action(&self.action) {
            return Err(Error::Rejected(format!(
                "{}: not an action this app knows",
                self.action
            )));
        }
        Ok(())
    }
}

/// A control change from raw MIDI bytes: `(channel 1-16, cc, value)`. Anything else (notes, program changes, clock,
/// running status, a short message) is `None`.
pub fn parse_cc(msg: &[u8]) -> Option<(u8, u8, u8)> {
    match msg {
        [s, cc, v] if s & 0xF0 == 0xB0 && *cc < 128 && *v < 128 => Some(((s & 0x0F) + 1, *cc, *v)),
        _ => None,
    }
}

impl BridgeRule {
    /// A control change rule, the only kind the bridge had at first.
    pub fn cc(channel: Option<u8>, cc: u8, target: &str, min: f64, max: f64) -> Self {
        BridgeRule {
            channel,
            trigger: Trigger::Cc(cc),
            target: target.into(),
            min,
            max,
            toggle: false,
        }
    }

    /// The channel of a press this toggle rule answers to, or `None` for anything else. A press is a CC at 64 or more, or a note played. The release does
    /// nothing, and every press counts, so a switch that sends 127 each time works (the same as [`ActionRule`]).
    pub fn pressed(&self, ev: &MidiEvent) -> Option<u8> {
        if !self.toggle || self.fraction(ev).is_none() {
            return None;
        }
        match ev {
            MidiEvent::ControlChange { channel, value, .. } if *value >= 64 => Some(*channel),
            MidiEvent::NoteOn {
                channel, velocity, ..
            } if *velocity > 0 => Some(*channel),
            _ => None,
        }
    }

    fn on_channel(&self, channel: u8) -> bool {
        self.channel.is_none_or(|c| c == channel)
    }

    /// Where along its range this event puts the rule (0.0 to 1.0), or `None` when it is not for this rule.
    /// A 14-bit controller never matches here: it is not an event on the wire (use [`Self::fraction_cc14`]).
    pub fn fraction(&self, ev: &MidiEvent) -> Option<f64> {
        let (channel, x) = match (self.trigger, ev) {
            (Trigger::Cc(n), MidiEvent::ControlChange { channel, cc, value }) if *cc == n => {
                (*channel, f64::from(*value) / 127.0)
            }
            (
                Trigger::Note(n),
                MidiEvent::NoteOn {
                    channel,
                    note,
                    velocity,
                },
            ) if *note == n => (*channel, f64::from(*velocity) / 127.0),
            (Trigger::Note(n), MidiEvent::NoteOff { channel, note, .. }) if *note == n => {
                (*channel, 0.0)
            }
            (Trigger::PitchBend, MidiEvent::PitchBend { channel, value }) => {
                (*channel, f64::from(*value) / 16383.0)
            }
            (Trigger::ChannelPressure, MidiEvent::ChannelPressure { channel, pressure }) => {
                (*channel, f64::from(*pressure) / 127.0)
            }
            _ => return None,
        };
        self.on_channel(channel).then_some(x.clamp(0.0, 1.0))
    }

    /// The same for a joined 14-bit controller (`controller` 0-31, `value` 0-16383).
    pub fn fraction_cc14(&self, channel: u8, controller: u8, value: u16) -> Option<f64> {
        (self.trigger == Trigger::Cc14(controller) && self.on_channel(channel))
            .then(|| (f64::from(value) / 16383.0).clamp(0.0, 1.0))
    }
}

/// Whether a rule may be used with this tree: a known, writable float or enum under `root\app` (or the global
/// tuner on/off switch), never a controller, the router or the preset node; a real CC; a 0-100 percent range.
pub fn validate_rule(tree: &Tree, r: &BridgeRule) -> Result<()> {
    let bad = |why: &str| Err(Error::Rejected(format!("{}: {why}", r.target)));
    let number_ok = match r.trigger {
        Trigger::Cc(n) | Trigger::Note(n) => n <= 127,
        Trigger::Cc14(n) => n <= 31,
        Trigger::PitchBend | Trigger::ChannelPressure => true,
    };
    if !number_ok || r.channel.is_some_and(|c| !(1..=16).contains(&c)) {
        return Err(Error::Rejected(
            "the number must be 0 to 127 (a 14-bit controller 0 to 31) and the channel 1 to 16"
                .into(),
        ));
    }
    if ![r.min, r.max]
        .iter()
        .all(|x| x.is_finite() && (0.0..=100.0).contains(x))
    {
        return Err(Error::Rejected(
            "the range goes from 0 to 100 percent".into(),
        ));
    }
    if r.toggle && !matches!(r.trigger, Trigger::Cc(_) | Trigger::Note(_)) {
        return Err(Error::Rejected(
            "only a CC or a note can toggle a parameter".into(),
        ));
    }
    let t = r.target.as_str();
    let app_param = t.starts_with("root\\app\\")
        && !t.starts_with("root\\app\\router")
        && !t.starts_with("root\\app\\preset");
    if !(app_param || t == TUNER_ON) || is_controller_path(t) || is_protected_path(t) {
        return bad("not a parameter the bridge may change");
    }
    match tree.get(t) {
        Some(n)
            if !n.is_read_only() && matches!(n.kind, Kind::Float { .. } | Kind::Enum { .. }) =>
        {
            Ok(())
        }
        Some(_) => bad("not a writable parameter"),
        None => bad("unknown parameter"),
    }
}

/// How far along its range (0.0 to 1.0) a parameter is at `pos` of its knob's travel: the same curve as the app's
/// sliders (`valueFromPos` in `app/src/lib/model.ts`). `shape` 0.5 is linear. The knob's `inv` flag is left out on
/// purpose: it only turns the slider round, and a rule's 0 percent has always been the lowest value.
fn curved(pos: f64, shape: f64) -> f64 {
    if (shape - 0.5).abs() > 0.01 && shape > 0.0 && shape < 1.0 {
        pos.powf(shape.ln() / 0.5f64.ln())
    } else {
        pos
    }
}

/// Which end a press should send a toggle rule to, judged by what the parameter holds now: 0.0 (its `min`) when it
/// is nearer its `max`, else 1.0. `None` when the rule cannot tell: not usable on this tree, or both ends the same.
pub fn toggle_end(tree: &Tree, r: &BridgeRule) -> Option<f64> {
    let (lo, hi) = (
        rule_value_at(tree, r, 0.0).ok()?,
        rule_value_at(tree, r, 1.0).ok()?,
    );
    if lo == hi {
        return None;
    }
    let now = &tree.get(&r.target)?.value;
    let at_max = match (now.as_f64(), lo.as_f64(), hi.as_f64()) {
        (Some(now), Some(lo), Some(hi)) => (now - hi).abs() < (now - lo).abs(),
        _ => *now == hi,
    };
    Some(if at_max { 0.0 } else { 1.0 })
}

/// The value to write for CC `value` (0-127): a float over its knob's travel, an ON/OFF switch at halfway, any other enum
/// spread evenly over its options.
pub fn rule_value(tree: &Tree, r: &BridgeRule, value: u8) -> Result<Value> {
    rule_value_at(tree, r, f64::from(value.min(127)) / 127.0)
}

/// The same for a position `x` from 0.0 to 1.0 along the trigger's range (what [`BridgeRule::fraction`] returns).
pub fn rule_value_at(tree: &Tree, r: &BridgeRule, x: f64) -> Result<Value> {
    validate_rule(tree, r)?;
    let frac = (r.min + (r.max - r.min) * x.clamp(0.0, 1.0)) / 100.0;
    match tree.get(&r.target).map(|n| &n.kind) {
        Some(Kind::Float {
            min, max, shape, ..
        }) => Ok(json!(min + (max - min) * curved(frac, *shape))),
        Some(Kind::Enum { options, .. })
            if options.iter().any(|o| o == "ON") && options.iter().any(|o| o == "OFF") =>
        {
            Ok(json!(if frac >= 0.5 { "ON" } else { "OFF" }))
        }
        Some(Kind::Enum { options, .. }) if !options.is_empty() => {
            let i = ((frac * options.len() as f64) as usize).min(options.len() - 1);
            Ok(json!(options[i]))
        }
        _ => Err(Error::Rejected(format!("{}: cannot be set", r.target))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FX: &str = include_str!("../../../tests/fixtures/pro_tree.txt");
    fn tree() -> Tree {
        Tree::from_browse(FX).unwrap()
    }
    fn rule(target: &str, min: f64, max: f64) -> BridgeRule {
        BridgeRule::cc(Some(1), 40, target, min, max)
    }

    #[test]
    fn only_control_changes_are_read_from_midi_bytes() {
        assert_eq!(parse_cc(&[0xB0, 40, 127]), Some((1, 40, 127)));
        assert_eq!(parse_cc(&[0xBF, 1, 0]), Some((16, 1, 0)));
        for other in [
            &[0xC0u8, 5][..],
            &[0x90, 60, 100],
            &[0xF8],
            &[0xB0, 40],
            &[0xB0, 200, 1],
            &[0xB0, 1, 200],
            &[],
        ] {
            assert_eq!(parse_cc(other), None, "{other:?}");
        }
    }

    #[test]
    fn a_rule_matches_its_cc_on_its_channel_or_on_any() {
        let cc = |channel, cc, value| MidiEvent::ControlChange { channel, cc, value };
        let mut r = rule("root\\app\\reverb\\mix", 0.0, 100.0);
        assert_eq!(r.fraction(&cc(1, 40, 127)), Some(1.0));
        assert_eq!(r.fraction(&cc(1, 40, 0)), Some(0.0));
        assert_eq!(r.fraction(&cc(2, 40, 127)), None);
        assert_eq!(r.fraction(&cc(1, 41, 127)), None);
        r.channel = None;
        assert_eq!(r.fraction(&cc(9, 40, 127)), Some(1.0));
    }

    #[test]
    fn notes_pitch_bend_pressure_and_14_bit_controllers_each_read_out_along_their_range() {
        let t = "root\\app\\reverb\\mix";
        let any = |trigger| BridgeRule {
            channel: None,
            trigger,
            target: t.into(),
            min: 0.0,
            max: 100.0,
            toggle: false,
        };
        let note = any(Trigger::Note(60));
        let on = |n, v| MidiEvent::NoteOn {
            channel: 3,
            note: n,
            velocity: v,
        };
        assert_eq!(note.fraction(&on(60, 127)), Some(1.0));
        assert_eq!(note.fraction(&on(61, 127)), None);
        assert_eq!(
            note.fraction(&MidiEvent::NoteOff {
                channel: 3,
                note: 60,
                velocity: 40
            }),
            Some(0.0)
        );
        let bend = any(Trigger::PitchBend);
        let pb = |value| MidiEvent::PitchBend { channel: 1, value };
        assert_eq!(
            (bend.fraction(&pb(0)), bend.fraction(&pb(16383))),
            (Some(0.0), Some(1.0))
        );
        assert!(bend
            .fraction(&pb(8192))
            .is_some_and(|x| (x - 0.5).abs() < 0.001));
        let press = any(Trigger::ChannelPressure);
        assert_eq!(
            press.fraction(&MidiEvent::ChannelPressure {
                channel: 1,
                pressure: 127
            }),
            Some(1.0)
        );
        assert_eq!(press.fraction(&on(60, 127)), None);
        let fine = any(Trigger::Cc14(1));
        assert_eq!(fine.fraction_cc14(1, 1, 16383), Some(1.0));
        assert_eq!(fine.fraction_cc14(1, 2, 16383), None);
        // a 14-bit rule is not an event on the wire, and a 7-bit rule is not a joined pair
        assert_eq!(
            fine.fraction(&MidiEvent::ControlChange {
                channel: 1,
                cc: 1,
                value: 127
            }),
            None
        );
        assert_eq!(rule(t, 0.0, 100.0).fraction_cc14(1, 1, 5), None);
    }

    #[test]
    fn a_position_along_the_range_gives_the_same_value_as_the_cc_value_it_stands_for() {
        let t = tree();
        let r = rule("root\\app\\delay\\fdbk", 20.0, 60.0);
        for v in [0u8, 1, 64, 127] {
            assert_eq!(
                rule_value(&t, &r, v).unwrap(),
                rule_value_at(&t, &r, f64::from(v) / 127.0).unwrap()
            );
        }
        // out of range positions are held at the ends
        assert_eq!(
            rule_value_at(&t, &r, 9.0).unwrap(),
            rule_value_at(&t, &r, 1.0).unwrap()
        );
    }

    #[test]
    fn a_program_rule_matches_its_program_on_its_channel_or_on_any() {
        let pc = |channel, program| MidiEvent::ProgramChange { channel, program };
        let mut r = ProgramRule {
            channel: Some(2),
            program: 5,
            preset: 7,
        };
        assert!(r.matches(&pc(2, 5)) && !r.matches(&pc(1, 5)) && !r.matches(&pc(2, 6)));
        assert!(!r.matches(&MidiEvent::ControlChange {
            channel: 2,
            cc: 5,
            value: 1
        }));
        r.channel = None;
        assert!(r.matches(&pc(9, 5)));
        assert!(r.validate().is_ok());
        assert!(ProgramRule {
            program: 128,
            ..r.clone()
        }
        .validate()
        .is_err());
        assert!(ProgramRule {
            channel: Some(0),
            ..r
        }
        .validate()
        .is_err());
    }

    #[test]
    fn floats_scale_over_the_percent_range_and_can_be_inverted() {
        let t = tree();
        let mix = "root\\app\\delay\\fdbk"; // 0..100
        let v = |r: &BridgeRule, x| rule_value(&t, r, x).unwrap().as_f64().unwrap();
        let full = rule(mix, 0.0, 100.0);
        assert_eq!((v(&full, 0), v(&full, 127)), (0.0, 100.0));
        let part = rule(mix, 20.0, 60.0);
        assert_eq!((v(&part, 0), v(&part, 127)), (20.0, 60.0));
        let inv = rule(mix, 100.0, 0.0);
        assert_eq!((v(&inv, 0), v(&inv, 127)), (100.0, 0.0));
        // a parameter with its own range (reverb mix is 0..1)
        assert_eq!(v(&rule("root\\app\\reverb\\mix", 0.0, 100.0), 127), 1.0);
    }

    #[test]
    fn floats_follow_the_knobs_own_curve_and_keep_their_ends_and_direction() {
        let t = tree();
        let at = |target: &str, min, max, x| {
            rule_value_at(&t, &rule(target, min, max), x)
                .unwrap()
                .as_f64()
                .unwrap()
        };
        // 1..200 ms with shape 0.1: the middle of the knob is a tenth of the way up, as on the app's slider
        let attack = "root\\app\\gate\\attack";
        assert_eq!(at(attack, 0.0, 100.0, 0.0), 1.0);
        assert_eq!(at(attack, 0.0, 100.0, 1.0), 200.0);
        assert!((at(attack, 0.0, 100.0, 0.5) - 20.9).abs() < 1e-6);
        // the rule's percentages are positions of the knob too
        assert!((at(attack, 0.0, 50.0, 1.0) - 20.9).abs() < 1e-6);
        // an inverted knob (900..20000 Hz, shape 0.2) is curved, but a higher CC still gives a higher value
        let hicut = "root\\app\\mod_pre\\tcfolder\\hicut";
        assert_eq!(at(hicut, 0.0, 100.0, 0.0), 900.0);
        assert_eq!(at(hicut, 0.0, 100.0, 1.0), 20000.0);
        assert!((at(hicut, 0.0, 100.0, 0.5) - 4720.0).abs() < 1e-6);
        // a linear one is unchanged
        assert!((at("root\\app\\delay\\fdbk", 20.0, 60.0, 0.5) - 40.0).abs() < 1e-9);
        // a shape that makes no sense is linear, never NaN
        for shape in [0.0, 1.0, -1.0, 2.0, f64::NAN] {
            assert_eq!(curved(0.3, shape), 0.3, "{shape}");
        }
    }

    #[test]
    fn a_toggle_rule_counts_presses_not_releases_and_only_a_cc_or_note_can_be_one() {
        let on = |trigger| BridgeRule {
            trigger,
            toggle: true,
            ..rule("root\\app\\reverb\\mix", 0.0, 100.0)
        };
        let cc = |channel, value| MidiEvent::ControlChange {
            channel,
            cc: 40,
            value,
        };
        let r = on(Trigger::Cc(40));
        assert!(r.pressed(&cc(1, 127)) == Some(1) && r.pressed(&cc(1, 64)) == Some(1));
        for ev in [cc(1, 63), cc(1, 0), cc(2, 127)] {
            assert_eq!(r.pressed(&ev), None);
        }
        assert_eq!(
            rule("root\\app\\reverb\\mix", 0.0, 100.0).pressed(&cc(1, 127)),
            None
        );
        let n = on(Trigger::Note(60));
        let note = |velocity| MidiEvent::NoteOn {
            channel: 1,
            note: 60,
            velocity,
        };
        assert!(n.pressed(&note(1)) == Some(1) && n.pressed(&note(0)).is_none());
        let t = tree();
        assert!(validate_rule(&t, &r).is_ok() && validate_rule(&t, &n).is_ok());
        for bad in [
            Trigger::PitchBend,
            Trigger::ChannelPressure,
            Trigger::Cc14(1),
        ] {
            assert!(validate_rule(&t, &on(bad)).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn switches_flip_at_halfway_and_other_enums_are_spread_over_their_options() {
        let t = tree();
        let sw = rule("root\\app\\gate\\on_off", 0.0, 100.0);
        assert_eq!(rule_value(&t, &sw, 63).unwrap(), "OFF");
        assert_eq!(rule_value(&t, &sw, 64).unwrap(), "ON");
        let mode = rule("root\\app\\reverb\\mode", 0.0, 100.0);
        let first = rule_value(&t, &mode, 0).unwrap();
        let last = rule_value(&t, &mode, 127).unwrap();
        assert_ne!(first, last);
        let Some(Kind::Enum { options, .. }) =
            t.get("root\\app\\reverb\\mode").map(|n| n.kind.clone())
        else {
            panic!()
        };
        assert_eq!(
            (first, last),
            (json!(options[0]), json!(options[options.len() - 1]))
        );
    }

    #[test]
    fn the_tuner_switch_is_a_global_target_on_at_127_off_at_0() {
        let t = tree();
        let r = rule(TUNER_ON, 0.0, 100.0);
        assert!(validate_rule(&t, &r).is_ok());
        assert_eq!(rule_value(&t, &r, 127).unwrap(), json!("ON"));
        assert_eq!(rule_value(&t, &r, 0).unwrap(), json!("OFF"));
        // a tree without the node (older firmware) refuses it instead of sending something else
        assert!(validate_rule(&Tree::default(), &r).is_err());
    }

    #[test]
    fn rules_that_could_do_harm_or_make_no_sense_are_refused() {
        let t = tree();
        for (r, why) in [
            (rule("root\\sys\\key", 0.0, 100.0), "sys"),
            (rule("root\\app\\router", 0.0, 100.0), "router"),
            (rule("root\\app\\preset", 0.0, 100.0), "preset"),
            (
                rule("root\\app\\output\\pst\\ctl1\\opt1_address", 0.0, 100.0),
                "controller",
            ),
            (
                rule("root\\settings\\tuner\\tuner\\ref", 0.0, 100.0),
                "outside the app tree",
            ),
            (
                rule("root\\settings\\tuner\\tuner\\lvl", 0.0, 100.0),
                "read-only tuner level",
            ),
            (rule("root\\app\\nope\\x", 0.0, 100.0), "unknown"),
            (rule("root\\app\\reverb", 0.0, 100.0), "a folder"),
            (rule("root\\app\\reverb\\mix", 0.0, 101.0), "range"),
            (rule("root\\app\\reverb\\mix", f64::NAN, 100.0), "nan"),
            (
                BridgeRule {
                    trigger: Trigger::Cc(128),
                    ..rule("root\\app\\reverb\\mix", 0.0, 100.0)
                },
                "cc",
            ),
            (
                BridgeRule {
                    trigger: Trigger::Cc14(32),
                    ..rule("root\\app\\reverb\\mix", 0.0, 100.0)
                },
                "14-bit controller",
            ),
            (
                BridgeRule {
                    trigger: Trigger::Note(200),
                    ..rule("root\\app\\reverb\\mix", 0.0, 100.0)
                },
                "note",
            ),
            (
                BridgeRule {
                    channel: Some(17),
                    ..rule("root\\app\\reverb\\mix", 0.0, 100.0)
                },
                "channel",
            ),
        ] {
            assert!(validate_rule(&t, &r).is_err(), "{why}");
            assert!(rule_value(&t, &r, 64).is_err(), "{why}");
        }
    }

    #[test]
    fn an_action_fires_on_a_press_a_note_or_its_program_on_its_channel() {
        let a = |channel, trigger| ActionRule {
            channel,
            trigger,
            action: "setlist:next".into(),
        };
        let cc = |channel, cc, value| MidiEvent::ControlChange { channel, cc, value };
        let r = a(Some(2), ActionTrigger::Cc(80));
        assert_eq!(r.fires(&cc(2, 80, 127)), Some(127));
        assert_eq!(r.fires(&cc(2, 80, 64)), Some(64));
        assert_eq!(r.fires(&cc(2, 80, 0)), None, "a release does nothing");
        assert_eq!(r.fires(&cc(3, 80, 127)), None, "another channel");
        assert_eq!(r.fires(&cc(2, 81, 127)), None);
        let p = a(Some(2), ActionTrigger::Pick(30));
        for v in [1, 60, 61, 62] {
            assert_eq!(p.fires(&cc(2, 30, v)), Some(v));
        }
        for v in [0, 63, 127] {
            assert_eq!(p.fires(&cc(2, 30, v)), None, "{v} picks nothing");
        }
        assert_eq!(p.fires(&cc(3, 30, 5)), None, "another channel");
        let n = a(None, ActionTrigger::Note(60));
        let on = |velocity| MidiEvent::NoteOn {
            channel: 9,
            note: 60,
            velocity,
        };
        assert_eq!(n.fires(&on(100)), Some(100));
        assert_eq!(n.fires(&on(0)), None, "velocity 0 is a release");
        let pc = |channel, program| MidiEvent::ProgramChange { channel, program };
        assert_eq!(a(None, ActionTrigger::Program(5)).fires(&pc(1, 5)), Some(5));
        assert_eq!(a(None, ActionTrigger::Program(5)).fires(&pc(1, 6)), None);
        assert_eq!(
            a(Some(1), ActionTrigger::AnyProgram).fires(&pc(1, 42)),
            Some(42)
        );
        assert_eq!(
            a(Some(1), ActionTrigger::AnyProgram).fires(&pc(2, 42)),
            None
        );
        assert_eq!(
            a(None, ActionTrigger::AnyProgram).fires(&cc(1, 0, 127)),
            None
        );
    }

    #[test]
    fn only_known_actions_and_real_numbers_are_accepted() {
        for ok in ACTIONS.iter().copied().chain([
            "setlist:song=1",
            "setlist:song=200",
            "setlist:list=50",
            "view:live",
            "view:next",
            "effect:mb1x2abc@root\\app\\delay2",
        ]) {
            assert!(valid_action(ok), "{ok}");
            assert!(is_action_target(ok));
        }
        for bad in [
            "",
            "setlist:",
            "setlist:song=0",
            "setlist:song=201",
            "setlist:list=51",
            "setlist:song=x",
            "setlist:song=-1",
            "view:",
            "view:settings",
            "view:live=1",
            "model:",
            "model:drive",
            "effect:",
            "effect:abc",
            "effect:@root\\app\\delay",
            "effect:abc@root\\app\\",
            "effect:abc@root\\settings\\wifi",
            "effect:abc@root\\app\\delay\\mix",
            "effect:a b@root\\app\\delay",
            "root\\app\\reverb\\mix",
        ] {
            assert!(!valid_action(bad), "{bad}");
        }
        assert!(!is_action_target("root\\app\\reverb\\mix"));
        let r = |channel, trigger, action: &str| ActionRule {
            channel,
            trigger,
            action: action.into(),
        };
        assert!(r(Some(16), ActionTrigger::Program(127), "setlist:first")
            .validate()
            .is_ok());
        assert!(r(Some(17), ActionTrigger::Cc(1), "setlist:first")
            .validate()
            .is_err());
        assert!(r(None, ActionTrigger::Note(128), "setlist:first")
            .validate()
            .is_err());
        assert!(r(None, ActionTrigger::Cc(1), "setlist:dance")
            .validate()
            .is_err());
    }
}
