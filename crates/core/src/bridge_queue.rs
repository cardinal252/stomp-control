//! The bridge's queue: MIDI events in, rule matching, latest value per parameter, one batch out. No I/O and no
//! clock: whoever owns the MIDI port calls [`Shared::on_event`], and a worker calls [`Shared::flush`] about every
//! 40 ms with something that can read the tree and write a batch ([`BridgeTarget`]). The desktop app implements the
//! target over its session; a program running on the pedal could implement it over a local connection.
//!
//! Only the latest value per parameter is kept, so a fast sweep costs one write per flush however many events
//! arrive, and a rule is checked against the live tree again at write time.

use crate::bridge::{rule_value_at, ActionRule, BridgeRule};
use crate::midi_in::{Cc14, MidiEvent};
use crate::node::Tree;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

/// The latest control change seen, for a screen's monitor and Learn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeenCc {
    pub channel: u8,
    pub cc: u8,
    pub value: u8,
}

/// An action rule that fired: its action and the value that came with it (the CC value, velocity or program).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FiredAction {
    pub action: String,
    pub value: u8,
}

/// The most actions kept between two flushes; a flood beyond that (a stuck controller) is dropped.
const MAX_FIRED: usize = 32;

/// What a flush reports. `C` is whatever the target returns for a written value.
#[derive(Debug)]
pub enum BridgeOut<C> {
    Changes(Vec<C>),
    Seen(SeenCc),
    /// Every action that fired since the last flush, in order (presses are not collapsed like values are).
    Actions(Vec<FiredAction>),
    Error(String),
}

/// Where a flush reads the tree and sends its writes.
pub trait BridgeTarget {
    type Change;
    /// The tree rules are worked out against, or why nothing can be written now (not connected, link dead).
    fn tree(&self) -> Result<&Tree, String>;
    /// Send one batch, one result per item in order. The target applies its own checks (editing lock and so on).
    fn write(&mut self, batch: &[(String, Value)]) -> Vec<Result<Self::Change, String>>;
}

/// A queued value: the rule that produced it and the position along its range (0.0 to 1.0).
type Queued = (Arc<BridgeRule>, f64);

/// A rule with its target shared, so queuing an event costs two reference counts and no allocation.
struct Rule {
    rule: Arc<BridgeRule>,
    target: Arc<str>,
}

#[derive(Default)]
pub struct Shared {
    rules: Mutex<Vec<Rule>>,
    actions: Mutex<Vec<ActionRule>>,
    /// Actions fired and not reported yet, oldest first.
    fired: Mutex<Vec<FiredAction>>,
    /// The latest value per target waiting to be written, with the rule that produced it.
    pending: Mutex<HashMap<Arc<str>, Queued>>,
    seen: Mutex<Option<SeenCc>>,
    /// Pairs up the halves of 14-bit controllers.
    joiner: Mutex<Cc14>,
    /// Set when something arrives; the worker sleeps on it instead of waking up on a timer.
    work: Mutex<bool>,
    wake: Condvar,
}

impl Shared {
    pub fn set_rules(&self, rules: Vec<BridgeRule>) {
        if let Ok(mut r) = self.rules.lock() {
            *r = rules
                .into_iter()
                .map(|rule| Rule {
                    target: Arc::from(rule.target.as_str()),
                    rule: Arc::new(rule),
                })
                .collect();
        }
        self.clear();
    }

    /// Replace the action rules; actions fired under the old ones and not reported yet are dropped.
    pub fn set_actions(&self, actions: Vec<ActionRule>) {
        if let Ok(mut a) = self.actions.lock() {
            *a = actions;
        }
        if let Ok(mut f) = self.fired.lock() {
            f.clear();
        }
    }

    /// Sleep until an event arrives (or `timeout` passes, or [`Shared::wake_up`]); false when it timed out idle.
    pub fn wait_for_work(&self, timeout: Duration) -> bool {
        let Ok(mut work) = self.work.lock() else {
            return false;
        };
        if !*work {
            work = match self.wake.wait_timeout_while(work, timeout, |w| !*w) {
                Ok((w, _)) => w,
                Err(_) => return false,
            };
        }
        std::mem::take(&mut *work)
    }

    /// Wake the worker now (the bridge was stopped or replaced).
    pub fn wake_up(&self) {
        if let Ok(mut w) = self.work.lock() {
            *w = true;
        }
        self.wake.notify_all();
    }

    /// Called for every event from the port; cheap, takes no session lock.
    pub fn on_event(&self, ev: &MidiEvent) {
        let is_cc = matches!(ev, MidiEvent::ControlChange { .. });
        let joined = match ev {
            MidiEvent::ControlChange { channel, cc, value } => {
                if let Ok(mut s) = self.seen.lock() {
                    *s = Some(SeenCc {
                        channel: *channel,
                        cc: *cc,
                        value: *value,
                    });
                }
                self.joiner
                    .lock()
                    .ok()
                    .and_then(|mut j| j.feed(*channel, *cc, *value))
            }
            _ => None,
        };
        let (Ok(rules), Ok(mut pending)) = (self.rules.lock(), self.pending.lock()) else {
            return;
        };
        let mut queued = false;
        for r in rules.iter() {
            let x = r.rule.fraction(ev).or_else(|| {
                joined.and_then(|(channel, controller, value)| {
                    r.rule.fraction_cc14(channel, controller, value)
                })
            });
            if let Some(x) = x {
                pending.insert(r.target.clone(), (r.rule.clone(), x));
                queued = true;
            }
        }
        drop((rules, pending));
        if let (Ok(actions), Ok(mut fired)) = (self.actions.lock(), self.fired.lock()) {
            for a in actions.iter() {
                if let Some(value) = a.fires(ev) {
                    if fired.len() < MAX_FIRED {
                        fired.push(FiredAction {
                            action: a.action.clone(),
                            value,
                        });
                    }
                    queued = true;
                }
            }
        }
        if is_cc || queued {
            self.wake_up(); // also for a CC no rule uses: the monitor and Learn show it
        }
    }

    /// Drop what has not been written yet (the app switched preset: those values belonged to the old sound).
    pub fn clear(&self) {
        if let Ok(mut p) = self.pending.lock() {
            p.clear();
        }
    }

    /// Write what is pending and report it. A rule is checked against the live tree again at write time.
    pub fn flush<T: BridgeTarget>(
        &self,
        target: &mut T,
        emit: &mut dyn FnMut(BridgeOut<T::Change>),
    ) {
        if let Some(s) = self.seen.lock().ok().and_then(|mut s| s.take()) {
            emit(BridgeOut::Seen(s));
        }
        let fired: Vec<FiredAction> = self
            .fired
            .lock()
            .map(|mut f| std::mem::take(&mut *f))
            .unwrap_or_default();
        if !fired.is_empty() {
            emit(BridgeOut::Actions(fired));
        }
        let pending: Vec<(Arc<str>, Queued)> = match self.pending.lock() {
            Ok(mut p) if !p.is_empty() => p.drain().collect(),
            _ => return,
        };
        let mut problem = None;
        // Work out every value first, then send them all together: one message (and one wait for the pedal's
        // answer) for a whole sweep instead of one per parameter.
        let mut batch: Vec<(String, Value)> = Vec::new();
        for (path, (rule, x)) in pending {
            let value = target.tree().and_then(|tree| {
                rule_value_at(tree, &rule, x)
                    .map(|v| (same_value(tree, &path, &v), v))
                    .map_err(|e| e.to_string())
            });
            match value {
                // The pedal already has this value: nothing to send.
                Ok((true, _)) => {}
                Ok((false, value)) => batch.push((path.to_string(), value)),
                Err(e) => problem = Some(e),
            }
        }
        let mut done = Vec::new();
        if !batch.is_empty() {
            for r in target.write(&batch) {
                match r {
                    Ok(c) => done.push(c),
                    Err(e) => problem = Some(e),
                }
            }
        }
        if !done.is_empty() {
            emit(BridgeOut::Changes(done));
        }
        if let Some(e) = problem {
            emit(BridgeOut::Error(e));
        }
    }
}

/// Is `value` what the tree already holds at `path`? Numbers compare as numbers (`1` and `1.0` are the same).
fn same_value(tree: &Tree, path: &str, value: &Value) -> bool {
    match (tree.get(path).map(|n| &n.value), value) {
        (Some(Value::Number(a)), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Some(have), want) => have == want,
        (None, _) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bridge::Trigger;

    const FX: &str = include_str!("../../../tests/fixtures/pro_tree.txt");
    const MIX: &str = "root\\app\\reverb\\mix"; // 0..1
    const FDBK: &str = "root\\app\\delay\\fdbk"; // 0..100

    struct Fake {
        tree: Option<Tree>,
        down: Option<String>,
        batches: Vec<Vec<(String, Value)>>,
    }
    impl Fake {
        fn new() -> Self {
            Fake {
                tree: Some(Tree::from_browse(FX).unwrap()),
                down: None,
                batches: vec![],
            }
        }
    }
    impl BridgeTarget for Fake {
        type Change = String;
        fn tree(&self) -> Result<&Tree, String> {
            if let Some(why) = &self.down {
                return Err(why.clone());
            }
            self.tree
                .as_ref()
                .ok_or_else(|| "not connected".to_string())
        }
        fn write(&mut self, batch: &[(String, Value)]) -> Vec<Result<String, String>> {
            self.batches.push(batch.to_vec());
            batch.iter().map(|(p, _)| Ok(p.clone())).collect()
        }
    }

    fn flush(s: &Shared, t: &mut Fake) -> Vec<BridgeOut<String>> {
        let mut out = vec![];
        s.flush(t, &mut |o| out.push(o));
        out
    }
    fn cc(channel: u8, cc: u8, value: u8) -> MidiEvent {
        MidiEvent::ControlChange { channel, cc, value }
    }
    fn rules(r: Vec<BridgeRule>) -> Shared {
        let s = Shared::default();
        s.set_rules(r);
        s
    }

    #[test]
    fn only_the_latest_value_per_parameter_is_written_and_a_sweep_is_one_batch() {
        let s = rules(vec![
            BridgeRule::cc(Some(1), 1, MIX, 0.0, 100.0),
            BridgeRule::cc(Some(1), 2, FDBK, 0.0, 100.0),
        ]);
        for v in [10, 50, 127] {
            s.on_event(&cc(1, 1, v));
        }
        s.on_event(&cc(1, 2, 127));
        let mut t = Fake::new();
        let out = flush(&s, &mut t);
        assert_eq!(t.batches.len(), 1);
        let b = &t.batches[0];
        assert_eq!(b.len(), 2);
        assert_eq!(b.iter().find(|(p, _)| p == MIX).unwrap().1, 1.0);
        assert!(out
            .iter()
            .any(|o| matches!(o, BridgeOut::Changes(c) if c.len() == 2)));
        // nothing pending any more
        assert!(flush(&s, &mut t).is_empty());
        assert_eq!(t.batches.len(), 1);
    }

    #[test]
    fn a_value_the_pedal_already_holds_is_not_sent() {
        let s = rules(vec![BridgeRule::cc(None, 1, MIX, 0.0, 100.0)]);
        let mut t = Fake::new();
        let have = t
            .tree
            .as_ref()
            .unwrap()
            .get(MIX)
            .unwrap()
            .value
            .as_f64()
            .unwrap();
        // CC 0 is the bottom of the range; only a pedal already at the bottom skips it
        s.on_event(&cc(1, 1, 0));
        flush(&s, &mut t);
        assert_eq!(t.batches.len(), usize::from(have != 0.0));
    }

    #[test]
    fn the_latest_cc_is_reported_once_and_other_cc_numbers_wake_the_worker_too() {
        let s = rules(vec![]);
        assert!(!s.wait_for_work(Duration::from_millis(1)));
        s.on_event(&cc(3, 99, 5));
        assert!(s.wait_for_work(Duration::from_millis(1)));
        let mut t = Fake::new();
        let out = flush(&s, &mut t);
        assert!(matches!(
            &out[..],
            [BridgeOut::Seen(SeenCc {
                channel: 3,
                cc: 99,
                value: 5
            })]
        ));
        assert!(flush(&s, &mut t).is_empty());
    }

    #[test]
    fn events_no_rule_uses_do_not_wake_the_worker_and_are_not_reported() {
        let s = rules(vec![BridgeRule::cc(None, 1, MIX, 0.0, 100.0)]);
        s.on_event(&MidiEvent::NoteOn {
            channel: 1,
            note: 60,
            velocity: 100,
        });
        s.on_event(&MidiEvent::Clock);
        assert!(!s.wait_for_work(Duration::from_millis(1)));
        assert!(flush(&s, &mut Fake::new()).is_empty());
    }

    #[test]
    fn notes_pitch_bend_and_14_bit_controllers_queue_through_their_rules() {
        let any = |trigger, target: &str| BridgeRule {
            channel: None,
            trigger,
            target: target.into(),
            min: 0.0,
            max: 100.0,
        };
        let s = rules(vec![
            any(Trigger::PitchBend, MIX),
            any(Trigger::Cc14(1), FDBK),
        ]);
        s.on_event(&MidiEvent::PitchBend {
            channel: 1,
            value: 16383,
        });
        // high half then low half of controller 1
        s.on_event(&cc(1, 1, 127));
        s.on_event(&cc(1, 33, 127));
        assert!(s.wait_for_work(Duration::from_millis(1)));
        let mut t = Fake::new();
        flush(&s, &mut t);
        let b = &t.batches[0];
        assert_eq!(b.iter().find(|(p, _)| p == MIX).unwrap().1, 1.0);
        assert_eq!(b.iter().find(|(p, _)| p == FDBK).unwrap().1, 100.0);
    }

    #[test]
    fn a_14_bit_high_half_still_counts_after_the_rules_change() {
        // MIDI sends the high half once and then only low halves while a knob moves finely, so the last high
        // half stays valid when the rules are replaced (the controller has not changed); resetting it would
        // drop every fine move until the knob crossed a coarse step.
        let any = |target: &str| BridgeRule {
            channel: None,
            trigger: Trigger::Cc14(1),
            target: target.into(),
            min: 0.0,
            max: 100.0,
        };
        let s = rules(vec![any(MIX)]);
        s.on_event(&cc(1, 1, 127));
        s.set_rules(vec![any(FDBK)]);
        s.on_event(&cc(1, 33, 127));
        assert!(s.wait_for_work(Duration::from_millis(1)));
        let mut t = Fake::new();
        flush(&s, &mut t);
        assert_eq!(
            t.batches[0],
            vec![(FDBK.to_string(), serde_json::json!(100.0))]
        );
    }

    #[test]
    fn a_target_that_cannot_be_written_is_reported_and_nothing_is_sent() {
        let s = rules(vec![BridgeRule::cc(None, 1, MIX, 0.0, 100.0)]);
        let mut t = Fake::new();
        t.down = Some("the pedal is not responding".into());
        s.on_event(&cc(1, 1, 127));
        let out = flush(&s, &mut t);
        assert!(t.batches.is_empty());
        assert!(out
            .iter()
            .any(|o| matches!(o, BridgeOut::Error(e) if e.contains("not responding"))));
        t.down = None;
        t.tree = None;
        s.on_event(&cc(1, 1, 127));
        assert!(flush(&s, &mut t)
            .iter()
            .any(|o| matches!(o, BridgeOut::Error(e) if e == "not connected")));
    }

    #[test]
    fn one_bad_rule_does_not_stop_the_others_and_new_rules_start_clean() {
        let s = rules(vec![
            BridgeRule::cc(None, 1, "root\\app\\nope\\x", 0.0, 100.0),
            BridgeRule::cc(None, 2, FDBK, 0.0, 100.0),
        ]);
        s.on_event(&cc(1, 1, 127));
        s.on_event(&cc(1, 2, 127));
        let mut t = Fake::new();
        let out = flush(&s, &mut t);
        assert_eq!(t.batches[0].len(), 1);
        assert!(out.iter().any(|o| matches!(o, BridgeOut::Error(_))));
        // waiting values belong to the old rules
        s.on_event(&cc(1, 2, 127));
        s.set_rules(vec![BridgeRule::cc(None, 2, FDBK, 0.0, 100.0)]);
        assert!(flush(&s, &mut t)
            .iter()
            .all(|o| !matches!(o, BridgeOut::Changes(_))));
        // and clear drops them too
        s.on_event(&cc(1, 2, 0));
        s.clear();
        let before = t.batches.len();
        flush(&s, &mut t);
        assert_eq!(t.batches.len(), before);
    }

    #[test]
    fn actions_are_reported_in_order_without_collapsing_presses_and_need_no_pedal() {
        use crate::bridge::ActionTrigger;
        let s = rules(vec![BridgeRule::cc(None, 1, MIX, 0.0, 100.0)]);
        s.set_actions(vec![
            ActionRule {
                channel: None,
                trigger: ActionTrigger::Cc(80),
                action: "setlist:next".into(),
            },
            ActionRule {
                channel: Some(1),
                trigger: ActionTrigger::AnyProgram,
                action: "setlist:programSong".into(),
            },
        ]);
        s.on_event(&cc(1, 80, 127));
        s.on_event(&cc(1, 80, 0)); // the release
        s.on_event(&cc(1, 80, 127));
        s.on_event(&MidiEvent::ProgramChange {
            channel: 1,
            program: 4,
        });
        s.on_event(&MidiEvent::ProgramChange {
            channel: 2,
            program: 9,
        });
        assert!(s.wait_for_work(Duration::from_millis(1)));
        let mut t = Fake::new();
        t.tree = None; // an action is the app's to run: no pedal needed to report it
        let out = flush(&s, &mut t);
        let fired: Vec<_> = out
            .iter()
            .filter_map(|o| match o {
                BridgeOut::Actions(a) => Some(a.clone()),
                _ => None,
            })
            .flatten()
            .map(|f| (f.action, f.value))
            .collect();
        assert_eq!(
            fired,
            vec![
                ("setlist:next".to_string(), 127),
                ("setlist:next".to_string(), 127),
                ("setlist:programSong".to_string(), 4),
            ]
        );
        assert!(t.batches.is_empty());
        assert!(!flush(&s, &mut t)
            .iter()
            .any(|o| matches!(o, BridgeOut::Actions(_))));
        // a program change alone (no CC, no parameter rule) still wakes the worker
        s.on_event(&MidiEvent::ProgramChange {
            channel: 1,
            program: 0,
        });
        assert!(s.wait_for_work(Duration::from_millis(1)));
        // new action rules drop what the old ones fired
        s.set_actions(vec![]);
        assert!(flush(&s, &mut t).is_empty());
    }

    #[test]
    fn a_flood_of_presses_is_capped() {
        use crate::bridge::ActionTrigger;
        let s = rules(vec![]);
        s.set_actions(vec![ActionRule {
            channel: None,
            trigger: ActionTrigger::Note(1),
            action: "setlist:next".into(),
        }]);
        for _ in 0..100 {
            s.on_event(&MidiEvent::NoteOn {
                channel: 1,
                note: 1,
                velocity: 1,
            });
        }
        let out = flush(&s, &mut Fake::new());
        assert!(matches!(&out[..], [BridgeOut::Actions(a)] if a.len() == MAX_FIRED));
    }
}
