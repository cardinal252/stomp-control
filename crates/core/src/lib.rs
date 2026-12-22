//! Core library for the StompStation PRO control app.
//!
//! Wire protocol (verified against hardware, see `docs/protocol.md`):
//! requests and responses are text; lines are separated by `\r\n` and a frame
//! ends with a single NUL byte. Paths use `\` separators (`root\app\preset`).

#[cfg(feature = "ble")]
pub mod ble;
pub mod bridge;
pub mod bridge_queue;
pub mod chain;
pub mod client;
pub mod device_auth;
pub mod diag;
pub mod error;
pub mod firmware;
pub mod frame;
pub mod irfile;
pub mod midi_in;
pub mod namfile;
pub mod net;
pub mod node;
pub mod policy;
pub mod progress;
pub mod secrets;
#[cfg(feature = "serial")]
pub mod serial;
pub mod sim;
pub mod tuner;
pub mod unit_diag;

pub use bridge::{
    is_action_target, parse_cc, rule_value, rule_value_at, valid_action, validate_rule, ActionRule,
    ActionTrigger, BridgeRule, ProgramRule, Trigger, ACTIONS,
};
pub use chain::Chain;
pub use client::{Client, ControllerLink, DeviceInfo, MidiMessage, Transport};
pub use error::{Error, Result};
pub use midi_in::{Cc14, MidiEvent, MidiParser};
pub use node::{is_protected_path, Kind, Node, Tree};
pub use policy::{hardware_write_allowed, WriteKind};
pub use sim::SimDevice;
