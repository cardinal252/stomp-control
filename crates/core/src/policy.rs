//! Which writes may go to a real pedal (USB or Bluetooth).
//!
//! Most kinds were enabled after a controlled test on a pedal. Others were enabled on the project owner's decision
//! ahead of one (2026-12-28, for tester builds); docs/write-policy.md says which, and what is still refused:
//! installing firmware, MIDI test messages, Live knob assignment, effect templates in Live mode, Settings actions, and any write under `root\sys`
//! other than the Wi-Fi name and password (the lock password has a kind of its own).
//! One function decides, and the app, the UI mirror and the CLI all use it.

/// What a write does, for the purposes of the hardware gate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WriteKind {
    /// One parameter / enum / item value, by path.
    Value,
    /// The whole signal chain (`root\app\router`).
    Chain,
    /// Amp / drive / IR model select. Confirmed over USB 2026-12-09: `stompctl select-model` chose a model just uploaded
    /// to an empty amp slot, the pedal held and played it, and the previous model was put back.
    Model,
    /// Switching the active preset (a footswitch-like performance action).
    PresetSelect,
    /// Saving the active preset into its slot.
    PresetSave,
    /// Reordering presets (`dmove`; confirmed on the pedal over USB 2026-12-05, including moves and swaps
    /// into and out of empty slots).
    PresetMove,
    /// Save as: storing the current sound under a new name in the FIRST empty slot, which is where the pedal
    /// puts it. Confirmed on the pedal over USB 2026-12-05.
    PresetStore,
    /// Starting a preset from a blank sound (clear the chain and reset what is left to defaults, then store it), as
    /// VoidX's Clear Chain does. Built from writes the pedal already takes; confirmed on a pedal over USB 2026-12-05.
    PresetNew,
    /// Storing a new preset in a chosen empty slot (save as, then the app swaps it there with `dmove`; confirmed on the
    /// pedal over USB 2026-12-05).
    PresetStoreAt,
    /// Assigning a parameter to a Live knob (F1-F4) by writing a controller's link.
    KnobAssign,
    /// Deleting a stored preset, leaving its slot empty (a blank-record `dwrite`; confirmed on the pedal over USB 2026-12-05).
    PresetDelete,
    /// Pointing a MIDI CC at a parameter through one of the pedal's controllers (source, CC address, link target and range).
    /// Confirmed over USB 2026-12-06: the address and a link target were written, read back, survived fresh reads and were
    /// put back (`stompctl ctl-assign`). Only `Client::assign_controller` writes these; plain value writes stay refused.
    ControllerAssign,
    /// Sending a MIDI test message (program or control change) to the pedal.
    MidiSend,
    /// Putting a NAM model on the pedal (`dwrite` chunks into `root\\nam_amp` or `nam_drive`, writer in `namfile.rs`).
    /// Confirmed over USB 2026-12-09: `stompctl send-model` put four models in empty amp slots (one, then three back to
    /// back), the pedal listed them, and the user selected one and played it. Not tried over Wi-Fi or Bluetooth.
    ModelUpload,
    /// Putting an IR on the pedal (the same `dwrite` chunks into `root\\ir_list`). Confirmed over USB 2026-12-06: VoidX
    /// uploaded an IR and a model through the recording proxy, and `stompctl send-ir` put a 48 kHz IR in an empty slot,
    /// which the pedal then listed, with the neighbouring slots untouched.
    IrUpload,
    /// Renaming, deleting or reordering a model or IR already on the pedal (`dwrite` of a name or blank record, `dmove`).
    /// Captured from VoidX through the recording proxy 2026-12-09 on the amp list, and confirmed on a pedal over USB the
    /// same day on the amp, IR and drive lists.
    ModelEdit,
    /// Renaming a stored preset (`Client::rename_preset`: a `dwrite` of a name record, as for models). Confirmed on the
    /// pedal over USB 2026-12-28 on a throwaway preset, active and not: only its slot changed and its sound was the same.
    PresetRename,
    /// Installing firmware on a pedal in update mode (`Client::firmware_update_with`). The wire format was recorded from
    /// VoidX over USB 2026-12-08; our own sender has not been tried on a pedal, so it is simulator only until it has.
    FirmwareUpdate,
    /// Recalling an effect template onto one block while Live mode locks editing (the MIDI bridge's `effect:…`). The
    /// writes are ordinary ones; the way past the editing lock is what is untried on a pedal, so simulator only.
    LiveEffect,
    /// A Settings action (clear chain, load default, factory reset).
    Action,
    /// Several value writes in ONE frame (`Client::write_many_checked`, used by the MIDI bridge). Confirmed over USB
    /// 2026-12-07: the pedal answers one line per write, in order, and 2, 4, 8 and 16 writes in a frame took the time
    /// of one (about 21 ms), 17 took two frames; every value was put back (`stompctl latency-batch`).
    ValueBatch,
    /// Proving a locked pedal's password (`Client::unlock`): a token handshake, not a write to `root\sys\pwd`, so it
    /// cannot change the pedal's settings. Enabled on hardware by the project owner's decision (2026-12-22), to be
    /// confirmed by a controlled test on a real pedal. SETTING or removing the password is [`WriteKind::LockPassword`].
    /// Needs the reply's challenge, which Bluetooth does not report, so it only works over USB and Wi-Fi.
    Unlock,
    /// Setting, changing or removing the pedal's lock password. Enabled over USB and Wi-Fi by the project owner's
    /// decision (2026-12-28), untried on a pedal; the app also requires Development features. Refused over Bluetooth:
    /// that link reports no challenge, so the app could lock a pedal there and not unlock it.
    LockPassword,
}

/// The only `root\sys` nodes that may be written on a pedal: the Wi-Fi network name and password
/// (enabled 2026-12-05 after capturing VoidX's join and confirming `state` reads `CONNECTED`).
pub const WIFI_SSID: &str = "root\\sys\\wifi\\ssid";
pub const WIFI_PASSWORD: &str = "root\\sys\\wifi\\password";

/// The headphone output option (STEREO or MONO/L); enabled 2026-12-08 after a controlled USB write test.
pub const HEADPHONES: &str = "root\\settings\\misc\\headp";
/// The PRO's two input digital gains, pedal-wide settings; enabled 2026-12-28 after a controlled USB write test of each
/// (`stompctl input-gain-test`). An AMP Station keeps its own under `in1` and `in2`, untried and still refused.
pub const INPUT_GAINS: [&str; 2] = [
    "root\\settings\\input\\gain1",
    "root\\settings\\input\\gain2",
];
/// Pedal-wide settings enabled 2026-12-28 on the project owner's decision, none of them tried on a pedal: ground lift,
/// encoder direction, MIDI address, expression pedal calibration, and an AMP Station's input gains and pads.
pub const UNTRIED_SETTINGS: [&str; 9] = [
    "root\\settings\\misc\\lift",
    "root\\settings\\misc\\encoder",
    "root\\settings\\misc\\midi_a",
    "root\\settings\\ctrl\\tev",
    "root\\settings\\ctrl\\hlv",
    "root\\settings\\input\\in1\\gain1",
    "root\\settings\\input\\in1\\pad1",
    "root\\settings\\input\\in2\\gain2",
    "root\\settings\\input\\in2\\pad2",
];
pub const TUNER_ON: &str = "root\\settings\\tuner\\on_off";
pub const TUNER_REF: &str = "root\\settings\\tuner\\tuner\\ref";

/// The loaded preset's footswitch LED colour (`RRGGBB`), an ordinary value under `root\\app`. Confirmed on the pedal over
/// USB 2026-12-28: held, restored, and kept by a save.
pub const PRESET_COLOR: &str = "root\\app\\output\\pst\\color";

/// The lists firmware 2.5.3 added: Parametric NAM amps and drives, and VxAmp models.
pub const PNAM_AMP_LIST: &str = "root\\pnam_list";
pub const PNAM_DRIVE_LIST: &str = "root\\pnam_drive";
pub const VXAMP_LIST: &str = "root\\vxamp_list";

/// A global controller's source, learn switch or CC address (`root\\settings\\misc\\ctlN\\src`, `lrn`, `opt1_address`), as
/// Settings > Controllers edits them. Its links are written only by `Client::assign_controller`.
pub fn is_global_controller_setting(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    p.strip_prefix("root\\settings\\misc\\ctl")
        .and_then(|r| r.split_once('\\'))
        .is_some_and(|(n, leaf)| {
            !n.is_empty()
                && n.bytes().all(|b| b.is_ascii_digit())
                && matches!(leaf, "src" | "lrn" | "opt1_address")
        })
}

fn is_simulator(source: &str) -> bool {
    source == "sim"
}

/// A controller's link (`...\\ctlN\\lnkM`): where knob assignments are guessed to live.
pub fn is_controller_link(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    let mut it = p.rsplit('\\');
    matches!((it.next(), it.next()), (Some(l), Some(c))
        if l.starts_with("lnk") && c.starts_with("ctl"))
}

/// Anything inside a controller (`...\\ctlN\\src`, `...\\address`, `...\\lnkM\\lnk`, its range): the source, CC address and
/// link targets of the pedal's six controllers.
pub fn is_controller_path(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    let segs: Vec<&str> = p.split('\\').collect();
    segs.iter().rev().skip(1).any(|s| {
        s.strip_prefix("ctl")
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
    })
}

/// The target of a controller link: `...\\ctlN\\lnkM\\lnk` (holds a parameter path).
pub fn is_controller_target(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    let mut it = p.rsplit('\\');
    matches!((it.next(), it.next()), (Some("lnk"), Some(l)) if l.starts_with("lnk"))
        && is_controller_path(path)
}

fn under(path: &str, base: &str) -> bool {
    let p = path.to_ascii_lowercase();
    p == base || p.starts_with(&format!("{base}\\"))
}

/// `Ok` if a write of `kind` (to `path`, for `Value`) may be sent over `source`; otherwise the
/// reason, phrased for the user.
pub fn hardware_write_allowed(source: &str, kind: WriteKind, path: &str) -> Result<(), String> {
    if is_simulator(source) {
        return Ok(());
    }
    let refuse = |what: &str| {
        Err(format!(
            "{what} is only available in the simulator for now (not confirmed on the pedal yet)"
        ))
    };
    match kind {
        WriteKind::PresetSelect => Ok(()),
        WriteKind::Chain => Ok(()),
        WriteKind::Model => Ok(()),
        WriteKind::PresetSave => Ok(()),
        WriteKind::PresetMove => Ok(()),
        WriteKind::PresetStore => Ok(()),
        WriteKind::PresetStoreAt => Ok(()),
        WriteKind::PresetNew => Ok(()),
        WriteKind::KnobAssign => refuse("assigning knobs"),
        WriteKind::ControllerAssign => Ok(()),
        WriteKind::MidiSend => refuse("sending MIDI"),
        WriteKind::PresetDelete => Ok(()),
        WriteKind::IrUpload => Ok(()),
        WriteKind::ModelUpload => Ok(()),
        // Confirmed on the pedal over USB 2026-12-09 on the amp, IR and drive lists (throwaway models: rename, a one-slot
        // swap, a longer move and back, delete; every other slot unchanged, data byte-identical afterwards). The
        // parametric and VxAmp lists take the same requests and are untried (enabled 2026-12-28).
        WriteKind::ModelEdit => Ok(()),
        WriteKind::PresetRename => Ok(()),
        WriteKind::FirmwareUpdate => refuse("installing firmware"),
        WriteKind::LiveEffect => refuse("recalling effect templates in Live mode"),
        WriteKind::Action => refuse("settings actions"),
        WriteKind::ValueBatch => Ok(()),
        // A login, not a settings write (see the variant's note). Enabled 2026-12-22, pending a controlled
        // hardware test.
        WriteKind::Unlock => Ok(()),
        WriteKind::LockPassword if source == "ble" => Err(
            "the pedal password can only be changed over USB or Wi-Fi (the app cannot unlock a pedal over Bluetooth)"
                .into(),
        ),
        WriteKind::LockPassword => Ok(()),
        WriteKind::Value => {
            if path == TUNER_ON
                || path == TUNER_REF
                || path.eq_ignore_ascii_case(HEADPHONES)
                || INPUT_GAINS
                    .iter()
                    .chain(&UNTRIED_SETTINGS)
                    .any(|g| path.eq_ignore_ascii_case(g))
                || is_global_controller_setting(path)
            {
                Ok(())
            } else if is_controller_path(path) {
                refuse("assigning controllers")
            } else if under(path, "root\\app\\router") || under(path, "root\\app\\preset") {
                refuse("changing the chain or preset")
            } else if under(path, "root\\app")
                || path.eq_ignore_ascii_case(WIFI_SSID)
                || path.eq_ignore_ascii_case(WIFI_PASSWORD)
            {
                Ok(())
            } else if under(path, "root\\sys") {
                refuse("writing system values")
            } else if under(path, "root\\settings") {
                refuse("changing settings")
            } else {
                refuse("writing outside the effect blocks")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_simulator_allows_everything() {
        for k in [
            WriteKind::Chain,
            WriteKind::Model,
            WriteKind::PresetSave,
            WriteKind::PresetMove,
            WriteKind::PresetStore,
            WriteKind::PresetStoreAt,
            WriteKind::PresetNew,
            WriteKind::KnobAssign,
            WriteKind::ControllerAssign,
            WriteKind::MidiSend,
            WriteKind::PresetDelete,
            WriteKind::ModelUpload,
            WriteKind::ModelEdit,
            WriteKind::PresetRename,
            WriteKind::IrUpload,
            WriteKind::FirmwareUpdate,
            WriteKind::Action,
            WriteKind::ValueBatch,
            WriteKind::Unlock,
            WriteKind::LockPassword,
        ] {
            assert!(hardware_write_allowed("sim", k, "").is_ok());
        }
        assert!(hardware_write_allowed("sim", WriteKind::Value, "root\\sys\\key").is_ok());
    }

    #[test]
    fn hardware_allows_only_the_enabled_writes() {
        for src in ["usb", "ble", "wifi"] {
            for p in [
                "root\\app\\gate\\on_off",
                "root\\app\\gate\\threshold",
                "root\\app\\output\\vol",
                "root\\app\\output\\tempo_bpm",
                TUNER_ON,
                TUNER_REF,
                HEADPHONES,
                "ROOT\\SETTINGS\\MISC\\HEADP",
                INPUT_GAINS[0],
                INPUT_GAINS[1],
                // enabled 2026-12-28, untried on a pedal
                "root\\settings\\misc\\lift",
                "root\\settings\\misc\\encoder",
                "root\\settings\\misc\\midi_a",
                "root\\settings\\ctrl\\tev",
                "root\\settings\\ctrl\\hlv",
                "root\\settings\\input\\in1\\gain1",
                "root\\settings\\input\\in2\\pad2",
                "root\\settings\\misc\\ctl3\\src",
                "root\\settings\\misc\\ctl4\\lrn",
                "root\\settings\\misc\\ctl5\\opt1_address",
            ] {
                assert!(
                    hardware_write_allowed(src, WriteKind::Value, p).is_ok(),
                    "{p}"
                );
            }
            for p in [
                "root\\sys\\wifi\\ssid",
                "root\\sys\\wifi\\password",
                "ROOT\\SYS\\WIFI\\SSID",
            ] {
                assert!(
                    hardware_write_allowed(src, WriteKind::Value, p).is_ok(),
                    "{p}"
                );
            }
            assert!(hardware_write_allowed(src, WriteKind::PresetSelect, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::Chain, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::PresetSave, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::PresetStore, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::PresetDelete, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::PresetMove, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::PresetStoreAt, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::PresetNew, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::ControllerAssign, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::IrUpload, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::ValueBatch, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::Model, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::ModelUpload, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::Unlock, "").is_ok());
            // Never where the app could not unlock it again; a plain value write to it is refused below.
            assert_eq!(
                hardware_write_allowed(src, WriteKind::LockPassword, "").is_ok(),
                src != "ble"
            );
            // renaming, deleting and reordering: confirmed on the amp, IR and drive lists
            for list in ["root\\nam_amp", "root\\ir_list", "root\\nam_drive"] {
                assert!(hardware_write_allowed(src, WriteKind::ModelEdit, list).is_ok());
            }
            // the lists firmware 2.5.3 added: enabled 2026-12-28, untried
            for list in [PNAM_AMP_LIST, PNAM_DRIVE_LIST, VXAMP_LIST] {
                assert!(hardware_write_allowed(src, WriteKind::ModelEdit, list).is_ok());
            }
            assert!(hardware_write_allowed(src, WriteKind::PresetRename, "").is_ok());
            assert!(hardware_write_allowed(src, WriteKind::Value, PRESET_COLOR).is_ok());
            for k in [
                WriteKind::KnobAssign,
                WriteKind::MidiSend,
                WriteKind::FirmwareUpdate,
                WriteKind::LiveEffect,
                WriteKind::Action,
            ] {
                let e = hardware_write_allowed(src, k, "").unwrap_err();
                assert!(e.contains("simulator"), "{k:?}: {e}");
            }
            for p in [
                "root\\app\\router",
                "root\\app\\preset",
                "root\\settings\\input\\_connected1",
                "root\\settings\\misc\\ctl3\\lnk1\\lnk",
                "root\\settings\\misc\\ctl3\\_st",
                "root\\settings\\misc\\factory",
                "root\\sys\\key",
                "root\\sys\\wifi\\state",
                "root\\sys\\wifi",
                "root\\sys\\wifi\\ssid\\x",
                "root\\SYS\\pwd",
                "root\\settings\\misc\\anything",
                "root\\settings\\tuner\\tuner\\lvl",
                "root\\app\\output\\pst\\ctl1\\lnk1",
                "root\\app\\output\\pst\\ctl1\\lnk1\\lnk",
                "root\\app\\output\\pst\\ctl2\\opt1_address",
                "root\\app\\output\\pst\\ctl3\\src",
                "root\\presets",
                "root\\usb\\mode",
            ] {
                assert!(
                    hardware_write_allowed(src, WriteKind::Value, p).is_err(),
                    "{p}"
                );
            }
        }
    }
}
