//! Commands that change the pedal (presets, chain, models, IRs, MIDI, Wi-Fi, single values). Every one goes through
//! `hardware_write_allowed` and the editing lock; the logic is in the plain `*_in` functions the tests drive.

use super::*;

/// Switching preset is a performance action (like the pedal's footswitches), so it
/// does not need the editing lock.
pub(crate) fn select_preset_in(
    session: Option<&mut Session>,
    name: &str,
) -> Result<Vec<ValueChange>, String> {
    let s = session.ok_or("not connected")?;
    hardware_write_allowed(&s.source, WriteKind::PresetSelect, "")?;
    Ok(changes(
        s.client
            .select_preset(&mut s.tree, name)
            .map_err(|e| note_link(s, e))?,
    ))
}

pub(crate) fn set_chain_in(
    session: Option<&mut Session>,
    value: &Value,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::Chain, "root\\app\\router")?;
    Ok(changes(
        s.client
            .set_chain(&mut s.tree, value)
            .map_err(|e| note_link(s, e))?,
    ))
}

/// Saving writes the preset slot: simulator-only until the protocol is confirmed.
pub(crate) fn save_preset_in(session: Option<&mut Session>) -> Result<(), String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::PresetSave, "")?;
    s.client.save_preset(&s.tree).map_err(|e| note_link(s, e))
}

/// Preset reorder (`dmove`, the pedal echoes the request and the list is read back).
pub(crate) fn move_preset_in(
    session: Option<&mut Session>,
    from: usize,
    to: usize,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::PresetMove, "")?;
    s.client
        .move_preset(&mut s.tree, from, to)
        .map_err(|e| note_link(s, e))?;
    let v = s
        .tree
        .get("root\\presets")
        .map(|n| n.value.clone())
        .unwrap_or(Value::Null);
    Ok(vec![ValueChange {
        path: "root\\presets".into(),
        value: v,
    }])
}

/// Preset swap (two `dmove`s).
pub(crate) fn swap_presets_in(
    session: Option<&mut Session>,
    a: usize,
    b: usize,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::PresetMove, "")?;
    s.client
        .swap_presets(&mut s.tree, a, b)
        .map_err(|e| note_link(s, e))?;
    let v = s
        .tree
        .get("root\\presets")
        .map(|n| n.value.clone())
        .unwrap_or(Value::Null);
    Ok(vec![ValueChange {
        path: "root\\presets".into(),
        value: v,
    }])
}

/// Store the current sound as a new preset, in `slot` (an empty one) or the first empty slot. The write is
/// the plain save with a new name (`value` first), which the real pedal took on 2026-12-05 for the first
/// empty slot; any other slot needs the unconfirmed `dmove` swap, so that stays simulator-only.
pub(crate) fn store_preset_in(
    session: Option<&mut Session>,
    name: &str,
    slot: Option<usize>,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    let first_empty = s
        .tree
        .get("root\\presets")
        .and_then(|n| n.value.as_array())
        .and_then(|a| a.iter().position(|v| v.as_str() == Some("")));
    let kind = if slot.is_none() || slot == first_empty {
        WriteKind::PresetStore
    } else {
        WriteKind::PresetStoreAt
    };
    hardware_write_allowed(&s.source, kind, "")?;
    let (_, ch) = s
        .client
        .store_preset(&mut s.tree, name, slot)
        .map_err(|e| note_link(s, e))?;
    Ok(changes(ch))
}

/// A new BLANK preset: the working sound is cleared (as VoidX's Clear Chain does) and stored under `name`.
/// Simulator only until it has been tried on a pedal (`PresetNew`).
pub(crate) fn new_preset_in(
    session: Option<&mut Session>,
    name: &str,
    slot: Option<usize>,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::PresetNew, "")?;
    let first_empty = s
        .tree
        .get("root\\presets")
        .and_then(|n| n.value.as_array())
        .and_then(|a| a.iter().position(|v| v.as_str() == Some("")));
    let kind = if slot.is_none() || slot == first_empty {
        WriteKind::PresetStore
    } else {
        WriteKind::PresetStoreAt
    };
    hardware_write_allowed(&s.source, kind, "")?;
    let (_, ch) = s
        .client
        .new_preset(&mut s.tree, name, slot)
        .map_err(|e| note_link(s, e))?;
    Ok(changes(ch))
}

/// Delete a stored preset (a blank-record `dwrite`, confirmed on the pedal 2026-12-05).
pub(crate) fn delete_preset_in(
    session: Option<&mut Session>,
    slot: usize,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::PresetDelete, "")?;
    Ok(changes(
        s.client
            .delete_preset(&mut s.tree, slot)
            .map_err(|e| note_link(s, e))?,
    ))
}

/// Rename a stored preset (`WriteKind::PresetRename`: confirmed on a pedal over USB 2026-12-28).
pub(crate) fn rename_preset_in(
    session: Option<&mut Session>,
    slot: usize,
    name: &str,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::PresetRename, "")?;
    Ok(changes(
        s.client
            .rename_preset(&mut s.tree, slot, name)
            .map_err(|e| note_link(s, e))?,
    ))
}

/// Put a library IR in an empty IR slot (`WriteKind::IrUpload`, confirmed on a pedal over USB 2026-12-06).
#[cfg(test)]
pub(crate) fn upload_ir_in(
    session: Option<&mut Session>,
    slot: usize,
    name: &str,
    wav: &[u8],
) -> Result<Vec<ValueChange>, String> {
    upload_ir_progress_in(session, slot, name, wav, &mut |_, _| {})
}

/// [`upload_ir_in`], reporting `(chunks done, chunks in all)` as the pedal acknowledges them.
pub(crate) fn upload_ir_progress_in(
    session: Option<&mut Session>,
    slot: usize,
    name: &str,
    wav: &[u8],
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::IrUpload, "")?;
    Ok(changes(
        s.client
            .upload_ir_with(&mut s.tree, slot, name, wav, progress)
            .map_err(|e| note_link(s, e))?,
    ))
}

/// Put a library model in an empty slot of the amp or drive list (`WriteKind::ModelUpload`: simulator only until a
/// pedal has taken one of our uploads), reporting `(chunks done, chunks in all)` as the pedal acknowledges them.
pub(crate) fn upload_model_progress_in(
    session: Option<&mut Session>,
    list: &str,
    slot: usize,
    name: &str,
    nam: &[u8],
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::ModelUpload, "")?;
    Ok(changes(
        s.client
            .upload_model_with(&mut s.tree, list, slot, name, nam, progress)
            .map_err(|e| note_link(s, e))?,
    ))
}

fn list_change(s: &Session, list: &str) -> Vec<ValueChange> {
    s.tree
        .get(list)
        .map(|n| {
            vec![ValueChange {
                path: list.to_string(),
                value: n.value.clone(),
            }]
        })
        .unwrap_or_default()
}

/// Rename a model or IR on the pedal (`WriteKind::ModelEdit`: confirmed on a pedal, amp, IR and drive lists).
pub(crate) fn rename_model_in(
    session: Option<&mut Session>,
    list: &str,
    slot: usize,
    name: &str,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::ModelEdit, list)?;
    s.client
        .rename_model(&mut s.tree, list, slot, name)
        .map_err(|e| note_link(s, e))?;
    Ok(list_change(s, list))
}

/// Empty a model or IR slot on the pedal (`WriteKind::ModelEdit`).
pub(crate) fn delete_model_in(
    session: Option<&mut Session>,
    list: &str,
    slot: usize,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::ModelEdit, list)?;
    s.client
        .delete_model(&mut s.tree, list, slot)
        .map_err(|e| note_link(s, e))?;
    Ok(list_change(s, list))
}

/// Move a model or IR to another slot of its list (`WriteKind::ModelEdit`).
pub(crate) fn move_model_in(
    session: Option<&mut Session>,
    list: &str,
    from: usize,
    to: usize,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::ModelEdit, list)?;
    s.client
        .move_model(&mut s.tree, list, from, to)
        .map_err(|e| note_link(s, e))?;
    Ok(list_change(s, list))
}

/// Read a model back off the pedal: its name on the pedal and its `.nam` bytes. Reading changes nothing, so it needs
/// neither editing nor the write policy.
pub(crate) fn download_model_in(
    session: Option<&mut Session>,
    list: &str,
    slot: usize,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<(String, Vec<u8>), String> {
    let s = session.ok_or("not connected")?;
    let name = s
        .tree
        .strings(list)
        .and_then(|l| l.get(slot).cloned())
        .filter(|n| !n.is_empty())
        .ok_or("that slot is empty")?;
    let bytes = s
        .client
        .download_model(&s.tree, list, slot, progress)
        .map_err(|e| note_link(s, e))?;
    Ok((name, bytes))
}

/// Live knob (F1-F4) assignment: where the pedal stores it is a guess, so simulator-only.
pub(crate) fn assign_knob_in(
    session: Option<&mut Session>,
    ctl: &str,
    target: &str,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::KnobAssign, ctl)?;
    Ok(changes(
        s.client
            .assign_knob(&mut s.tree, ctl, target)
            .map_err(|e| note_link(s, e))?,
    ))
}

/// Point a MIDI CC at a parameter through one of the pedal's controllers (source, CC address, link target and
/// range). The tree shows these nodes but no write to them was tried on the pedal, so simulator-only.
#[allow(clippy::too_many_arguments)]
pub(crate) fn assign_controller_in(
    session: Option<&mut Session>,
    ctl: &str,
    slot: u8,
    cc: u8,
    target: &str,
    min: f64,
    max: f64,
) -> Result<Vec<ValueChange>, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::ControllerAssign, ctl)?;
    let link = stomp_core::ControllerLink {
        slot,
        cc,
        target: target.to_string(),
        min,
        max,
    };
    Ok(changes(
        s.client
            .assign_controller(&mut s.tree, ctl, &link)
            .map_err(|e| note_link(s, e))?,
    ))
}

#[derive(Serialize)]
pub(crate) struct MidiResult {
    pub(crate) note: String,
    pub(crate) changes: Vec<ValueChange>,
}

/// MIDI test message ("pc" or "cc"; channel 1-16). Simulator only: a real pedal takes MIDI on its own
/// input, which this app cannot reach yet. It can change the sound, so it needs editing on.
pub(crate) fn send_midi_in(
    session: Option<&mut Session>,
    kind: &str,
    channel: u8,
    number: u8,
    value: u8,
) -> Result<MidiResult, String> {
    let s = editable(session)?;
    hardware_write_allowed(&s.source, WriteKind::MidiSend, "")?;
    let msg = match kind {
        "pc" => MidiMessage::ProgramChange {
            channel,
            program: number,
        },
        "cc" => MidiMessage::ControlChange {
            channel,
            controller: number,
            value,
        },
        _ => return Err("unknown MIDI message".into()),
    };
    let (note, ch) = s
        .client
        .send_midi(&mut s.tree, msg)
        .map_err(|e| note_link(s, e))?;
    Ok(MidiResult {
        note,
        changes: changes(ch),
    })
}

/// Model/IR pickers: the write format is assumed from the preset plist and unconfirmed, so
/// simulator-only until the user opts in.
pub(crate) fn select_model_in(
    session: Option<&mut Session>,
    path: &str,
    name: &str,
) -> Result<Vec<ValueChange>, String> {
    select_model_on(editable(session)?, path, name)
}

fn select_model_on(s: &mut Session, path: &str, name: &str) -> Result<Vec<ValueChange>, String> {
    hardware_write_allowed(&s.source, WriteKind::Model, path)?;
    Ok(changes(
        s.client
            .select_model(&mut s.tree, path, name)
            .map_err(|e| note_link(s, e))?,
    ))
}

/// The amp's two capture pickers (NAM and Parametric NAM): all that [`select_live_amp_in`] may set.
const AMP_PICKERS: [&str; 2] = ["root\\app\\amp\\model", "root\\app\\amp\\pmodel"];

/// Live mode's amp capture by CC (the MIDI bridge's `model:amp`): choose the amp's capture while the editing lock is
/// on. Any other picker is refused; the hardware write policy and validation apply as in [`select_model_in`].
pub(crate) fn select_live_amp_in(
    session: Option<&mut Session>,
    path: &str,
    name: &str,
) -> Result<Vec<ValueChange>, String> {
    let s = session.ok_or("not connected")?;
    if !AMP_PICKERS.contains(&path) {
        return Err("only the amp's capture can be chosen in Live".into());
    }
    select_model_on(s, path, name)
}

/// The one model choice that works while editing is locked (see [`select_live_amp_in`]).
#[tauri::command]
pub async fn select_live_amp<R: Runtime>(
    path: String,
    name: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| select_live_amp_in(s, &path, &name)).await
}

#[tauri::command]
pub async fn select_model<R: Runtime>(
    path: String,
    name: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| select_model_in(s, &path, &name)).await
}

#[tauri::command]
pub async fn select_preset<R: Runtime>(
    name: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    // MIDI bridge values still waiting belonged to the sound being left: never write them onto the new preset.
    app.state::<bridge::BridgeState>()
        .clear_pending(unit.as_deref());
    with_session(app, unit, move |s| select_preset_in(s, &name)).await
}

#[tauri::command]
pub async fn set_chain<R: Runtime>(
    value: Value,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| set_chain_in(s, &value)).await
}

#[tauri::command]
pub async fn save_preset<R: Runtime>(
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<(), String> {
    with_session(app, unit, save_preset_in).await
}

#[tauri::command]
pub async fn store_preset<R: Runtime>(
    name: String,
    slot: Option<usize>,
    blank: Option<bool>,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| {
        if blank.unwrap_or(false) {
            new_preset_in(s, &name, slot)
        } else {
            store_preset_in(s, &name, slot)
        }
    })
    .await
}

#[tauri::command]
pub async fn delete_preset<R: Runtime>(
    slot: usize,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| delete_preset_in(s, slot)).await
}

#[tauri::command]
pub async fn rename_preset<R: Runtime>(
    slot: usize,
    name: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| rename_preset_in(s, slot, &name)).await
}

#[tauri::command]
pub async fn upload_ir<R: Runtime>(
    slot: usize,
    name: String,
    id: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    let wav = tone3000::library_ir_bytes(&app, &id)?;
    let events = app.clone();
    with_session(app, unit, move |s| {
        // Progress goes to the screen as `ir-progress` events: over Bluetooth the chunks take several seconds.
        upload_ir_progress_in(s, slot, &name, &wav, &mut |done, total| {
            let _ = events.emit(
                "ir-progress",
                serde_json::json!({ "done": done, "total": total }),
            );
        })
    })
    .await
}

#[tauri::command]
pub async fn upload_model<R: Runtime>(
    list: String,
    slot: usize,
    name: String,
    id: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    let nam = tone3000::library_model_bytes(&app, &id)?;
    let events = app.clone();
    with_session(app, unit, move |s| {
        // Same `ir-progress` event as an IR upload: the screen only shows one upload at a time.
        upload_model_progress_in(s, &list, slot, &name, &nam, &mut |done, total| {
            let _ = events.emit(
                "ir-progress",
                serde_json::json!({ "done": done, "total": total }),
            );
        })
    })
    .await
}

#[tauri::command]
pub async fn rename_model<R: Runtime>(
    list: String,
    slot: usize,
    name: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| rename_model_in(s, &list, slot, &name)).await
}

#[tauri::command]
pub async fn delete_model<R: Runtime>(
    list: String,
    slot: usize,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| delete_model_in(s, &list, slot)).await
}

#[tauri::command]
pub async fn move_model<R: Runtime>(
    list: String,
    from: usize,
    to: usize,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| move_model_in(s, &list, from, to)).await
}

/// Copy a model off the pedal into the library (folder "From pedal"); resolves to the new library item.
#[tauri::command]
pub async fn download_model<R: Runtime>(
    list: String,
    slot: usize,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<tone3000::LibraryItem, String> {
    let events = app.clone();
    let (name, bytes) = with_session(app.clone(), unit, move |s| {
        download_model_in(s, &list, slot, &mut |done, total| {
            let _ = events.emit(
                "ir-progress",
                serde_json::json!({ "done": done, "total": total }),
            );
        })
    })
    .await?;
    tone3000::library_add_model(&app, &name, &bytes)
}

#[tauri::command]
pub async fn assign_knob<R: Runtime>(
    ctl: String,
    target: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| assign_knob_in(s, &ctl, &target)).await
}

// The page sends each field as its own argument.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn assign_controller<R: Runtime>(
    ctl: String,
    slot: u8,
    cc: u8,
    target: String,
    min: f64,
    max: f64,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| {
        assign_controller_in(s, &ctl, slot, cc, &target, min, max)
    })
    .await
}

#[tauri::command]
pub async fn send_midi<R: Runtime>(
    kind: String,
    channel: u8,
    number: u8,
    value: u8,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<MidiResult, String> {
    with_session(app, unit, move |s| {
        send_midi_in(s, &kind, channel, number, value)
    })
    .await
}

#[tauri::command]
pub async fn swap_presets<R: Runtime>(
    a: usize,
    b: usize,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| swap_presets_in(s, a, b)).await
}

#[tauri::command]
pub async fn move_preset<R: Runtime>(
    from: usize,
    to: usize,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| move_preset_in(s, from, to)).await
}

/// Validate (stomp-core's `validate_write`), write, and return the value the device reports.
/// Rejected writes never reach the device.
/// The only tuner writes: power and reference pitch. They work on hardware and while the editing
/// lock is on (the tuner is a performance tool, like switching presets).
pub(crate) const TUNER_LEVEL: &str = "root\\settings\\tuner\\tuner\\lvl";

/// The written change alone, for the many tests that only care about it. Production goes through
/// [`write_in_changes`], which also carries the changes the pedal volunteered in the reply.
#[cfg(test)]
pub(crate) fn write_in(
    session: Option<&mut Session>,
    path: &str,
    value: &Value,
) -> Result<ValueChange, String> {
    Ok(write_in_changes(session, path, value)?.remove(0))
}

/// Like [`write_in`], but returns the written change first and then any OTHER `root\app` changes the
/// pedal attached to the reply (see [`stomp_core::Client::write_checked_changes`]).
pub(crate) fn write_in_changes(
    session: Option<&mut Session>,
    path: &str,
    value: &Value,
) -> Result<Vec<ValueChange>, String> {
    write_one(session, path, value, require_editing)
}

/// The editing lock a write has to pass: [`require_editing`], or [`require_editing_or_live`] for the MIDI bridge.
type Lock = fn(&Session) -> Result<(), String>;

fn write_one(
    session: Option<&mut Session>,
    path: &str,
    value: &Value,
    lock: Lock,
) -> Result<Vec<ValueChange>, String> {
    let s = session.ok_or("not connected")?;
    hardware_write_allowed(&s.source, WriteKind::Value, path)?;
    if path != TUNER_ON && path != TUNER_REF {
        lock(s)?;
    }
    let changes = s
        .client
        .write_checked_changes(&mut s.tree, path, value)
        .map_err(|e| note_link(s, e))?;
    Ok(changes
        .into_iter()
        .map(|(path, value)| ValueChange { path, value })
        .collect())
}

/// Is `path` the on/off switch of a chain block? The expression block holds two effects, each with its own switch.
fn is_block_switch(tree: &Tree, path: &str) -> bool {
    let Some(block) = path.strip_suffix("\\on_off") else {
        return false;
    };
    let block = match block {
        "root\\app\\exp\\vfold" | "root\\app\\exp\\wfolder" => "root\\app\\exp",
        b => b,
    };
    stomp_core::chain::is_block(tree, block)
}

/// The written change alone, for tests that only care about it; production uses the `_changes` form.
#[cfg(test)]
pub(crate) fn write_live_block_in(
    session: Option<&mut Session>,
    path: &str,
    value: &Value,
) -> Result<ValueChange, String> {
    Ok(write_live_block_in_changes(session, path, value)?.remove(0))
}

/// Live mode's Tap blocks: switch one chain block on or off while the editing lock is on. Any other path is refused;
/// the hardware write policy and validation apply as in [`write_in_changes`]. Returns the written change first, then
/// any OTHER `root\app` changes the pedal attached to the reply (see [`stomp_core::Client::write_checked_changes`]).
/// This matters most in Live: the main poll is paused there, so a block toggled by hand would otherwise be swallowed
/// by the next tap's write and never reach the app.
pub(crate) fn write_live_block_in_changes(
    session: Option<&mut Session>,
    path: &str,
    value: &Value,
) -> Result<Vec<ValueChange>, String> {
    let s = session.ok_or("not connected")?;
    if !is_block_switch(&s.tree, path) {
        return Err("only a block's on/off switch can be changed in Live".into());
    }
    hardware_write_allowed(&s.source, WriteKind::Value, path)?;
    let changes = s
        .client
        .write_checked_changes(&mut s.tree, path, value)
        .map_err(|e| note_link(s, e))?;
    Ok(changes
        .into_iter()
        .map(|(path, value)| ValueChange { path, value })
        .collect())
}

/// What a recall in Live did: everything that changed, and what stopped or refused part of it.
#[derive(Debug, Default, Serialize)]
pub struct LiveRecall {
    pub changes: Vec<ValueChange>,
    pub error: Option<String>,
}

/// Live mode's effect template by MIDI (the bridge's `effect:…`): set values and choose captures or IRs inside ONE
/// chain block while the editing lock is on. Everything must lie under `block`, or nothing at all is sent. Gated
/// by `WriteKind::LiveEffect` (confirmed on a pedal over USB 2026-12-30); each write is still gated and validated as usual.
pub(crate) fn recall_live_effect_in(
    session: Option<&mut Session>,
    block: &str,
    models: &[(String, String)],
    values: &[(String, Value)],
) -> Result<LiveRecall, String> {
    let s = session.ok_or("not connected")?;
    hardware_write_allowed(&s.source, WriteKind::LiveEffect, block)?;
    recall_in_block(s, block, models, values)
}

/// [`recall_live_effect_in`] behind its gate. Only that function and the pedal test (`live_recall_tests.rs`) call it.
pub(crate) fn recall_in_block(
    s: &mut Session,
    block: &str,
    models: &[(String, String)],
    values: &[(String, Value)],
) -> Result<LiveRecall, String> {
    if !stomp_core::chain::is_block(&s.tree, block) {
        return Err("only a block in the chain can take an effect template".into());
    }
    let inside = |p: &str| p.strip_prefix(block).is_some_and(|r| r.starts_with('\\'));
    let paths = || {
        let m = models.iter().map(|(p, _)| p.as_str());
        m.chain(values.iter().map(|(p, _)| p.as_str()))
    };
    if !paths().all(inside) {
        return Err("only the block's own settings can be recalled in Live".into());
    }
    for (path, _) in values {
        hardware_write_allowed(&s.source, WriteKind::Value, path)?;
    }
    let mut done = LiveRecall::default();
    for (path, name) in models {
        match select_model_on(s, path, name) {
            Ok(c) => done.changes.extend(c),
            Err(e) => {
                done.error = Some(e);
                return Ok(done);
            }
        }
    }
    if values.is_empty() {
        return Ok(done);
    }
    match s.client.write_many_checked(&mut s.tree, values) {
        Ok((results, attached)) => {
            for ((path, _), r) in values.iter().zip(results) {
                match r {
                    Ok(value) => done.changes.push(ValueChange {
                        path: path.clone(),
                        value,
                    }),
                    Err(e) => done.error = Some(err(e)),
                }
            }
            done.changes.extend(
                attached
                    .into_iter()
                    .map(|(path, value)| ValueChange { path, value }),
            );
        }
        Err(e) => done.error = Some(note_link(s, e)),
    }
    Ok(done)
}

/// Write several parameters, one result per item and in order. Each goes through the same gate, editing lock and
/// validation as [`write_in`]; the ones that pass are sent in a single frame when the connection may do that
/// (`WriteKind::ValueBatch`, allowed on every connection since 2026-12-07), else one at a time. A link failure fails every item that was
/// in flight and marks the link broken, as `write_in` does.
#[cfg(test)]
pub(crate) fn write_many_in(
    session: Option<&mut Session>,
    items: &[(String, Value)],
) -> Vec<Result<ValueChange, String>> {
    write_many_in_changes(session, items).0
}

/// The MIDI bridge's writes: like [`write_many_in_changes`], but Live mode's lock does not stop them. The other changes
/// the pedal reported follow the items' own results: the pedal reports each once, so a block switched on the pedal
/// would otherwise never reach the screen.
pub(crate) fn write_bridge_in(
    session: Option<&mut Session>,
    items: &[(String, Value)],
) -> Vec<Result<ValueChange, String>> {
    let (mut results, extra) = write_many(session, items, require_editing_or_live);
    results.extend(extra.into_iter().map(Ok));
    results
}

/// Like [`write_many_in`], but also returns any OTHER `root\app` changes the pedal attached to the
/// batch's replies (see [`stomp_core::Client::write_checked_changes`]): block toggles and other
/// edits made on the pedal itself, which the pedal reports once and a write would otherwise swallow.
pub(crate) fn write_many_in_changes(
    session: Option<&mut Session>,
    items: &[(String, Value)],
) -> (Vec<Result<ValueChange, String>>, Vec<ValueChange>) {
    write_many(session, items, require_editing)
}

fn write_many(
    session: Option<&mut Session>,
    items: &[(String, Value)],
    lock: Lock,
) -> (Vec<Result<ValueChange, String>>, Vec<ValueChange>) {
    let Some(s) = session else {
        return (
            items.iter().map(|_| Err("not connected".into())).collect(),
            Vec::new(),
        );
    };
    let batch =
        items.len() > 1 && hardware_write_allowed(&s.source, WriteKind::ValueBatch, "").is_ok();
    let mut extra: Vec<ValueChange> = Vec::new();
    if !batch {
        let results = items
            .iter()
            .map(|(p, v)| {
                write_one(Some(&mut *s), p, v, lock).map(|mut cs| {
                    let primary = cs.remove(0);
                    extra.append(&mut cs);
                    primary
                })
            })
            .collect();
        return (results, extra);
    }
    let mut results: Vec<Option<Result<ValueChange, String>>> =
        items.iter().map(|_| None).collect();
    let mut send: Vec<usize> = Vec::new();
    for (i, (path, _)) in items.iter().enumerate() {
        let allowed = hardware_write_allowed(&s.source, WriteKind::Value, path).and_then(|()| {
            if path != TUNER_ON && path != TUNER_REF {
                lock(s)
            } else {
                Ok(())
            }
        });
        match allowed {
            Ok(()) => send.push(i),
            Err(e) => results[i] = Some(Err(e)),
        }
    }
    let list: Vec<(String, Value)> = send.iter().map(|&i| items[i].clone()).collect();
    match s.client.write_many_checked(&mut s.tree, &list) {
        Ok((done, attached)) => {
            for (&i, r) in send.iter().zip(done) {
                results[i] = Some(match r {
                    Ok(value) => Ok(ValueChange {
                        path: items[i].0.clone(),
                        value,
                    }),
                    Err(e) => Err(err(e)),
                });
            }
            extra.extend(
                attached
                    .into_iter()
                    .map(|(path, value)| ValueChange { path, value }),
            );
        }
        Err(e) => {
            let msg = note_link(s, e);
            for &i in &send {
                results[i] = Some(Err(msg.clone()));
            }
        }
    }
    (
        results
            .into_iter()
            .map(|r| r.unwrap_or_else(|| Err("not sent".into())))
            .collect(),
        extra,
    )
}

/// Give the pedal a Wi-Fi network. Allowed on the pedal (the one `root\sys` exception, see
/// `hardware_write_allowed`); editing must be on. The name and password are validated, sent, and never stored or echoed.
pub(crate) fn join_wifi_in(
    session: Option<&mut Session>,
    ssid: &str,
    password: &str,
) -> Result<String, String> {
    let s = session.ok_or("not connected")?;
    hardware_write_allowed(&s.source, WriteKind::Value, stomp_core::client::WIFI_SSID)?;
    require_editing(s)?;
    s.client
        .join_wifi(ssid, password)
        .map_err(|e| note_link(s, e))?;
    s.client.wifi_state().map_err(|e| note_link(s, e))
}

#[tauri::command]
pub async fn join_wifi<R: Runtime>(
    ssid: String,
    password: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<String, String> {
    with_session(app, unit, move |s| join_wifi_in(s, &ssid, &password)).await
}

/// The pedal's Wi-Fi state text only (never the network name or password). Read-only.
#[tauri::command]
pub async fn wifi_state<R: Runtime>(
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<String, String> {
    with_session(app, unit, wifi_state_in).await
}

/// The network name the pedal has stored (read-only; the password is never read).
#[tauri::command]
pub async fn wifi_network<R: Runtime>(
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<String, String> {
    with_session(app, unit, wifi_network_in).await
}

pub(crate) fn wifi_network_in(session: Option<&mut Session>) -> Result<String, String> {
    let s = session.ok_or("not connected")?;
    s.client.wifi_ssid().map_err(|e| note_link(s, e))
}

pub(crate) fn wifi_state_in(session: Option<&mut Session>) -> Result<String, String> {
    let s = session.ok_or("not connected")?;
    s.client.wifi_state().map_err(|e| note_link(s, e))
}

/// Set the pedal's lock password, or remove it (`None`). On a real pedal it needs Development features
/// (`development`, sent by the page) and is never allowed over Bluetooth (`WriteKind::LockPassword`); untried on a
/// pedal. Editing must be on. Returns whether a password is set, never the value.
pub(crate) fn set_lock_password_in(
    session: Option<&mut Session>,
    password: Option<&str>,
    development: bool,
) -> Result<bool, String> {
    let s = session.ok_or("not connected")?;
    hardware_write_allowed(&s.source, WriteKind::LockPassword, "")?;
    if s.source != "sim" && !development {
        return Err(
            "changing the pedal password needs Development features (Settings > About)".into(),
        );
    }
    require_editing(s)?;
    match password {
        Some(p) => s.client.set_lock_password(p),
        None => s.client.clear_lock_password(),
    }
    .map_err(|e| note_link(s, e))?;
    // The client has confirmed the change; a locked pedal reads its password back empty, so it is not asked again.
    Ok(password.is_some())
}

#[tauri::command]
pub async fn set_lock_password<R: Runtime>(
    password: Option<String>,
    development: Option<bool>,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<bool, String> {
    with_session(app, unit, move |s| {
        set_lock_password_in(s, password.as_deref(), development.unwrap_or(false))
    })
    .await
}

/// Prove the pedal's lock password so a locked pedal can be used, then keep the session
/// authenticated. Allowed on a real pedal (a login, not a settings write; `WriteKind::Unlock`),
/// pending a controlled hardware test — see docs/write-policy.md. Needs the reply's challenge, which
/// Bluetooth does not report, so it works over USB and Wi-Fi only. Returns whether the pedal is now authenticated. The password is never stored,
/// returned or logged.
pub(crate) fn unlock_pedal_in(
    session: Option<&mut Session>,
    password: &str,
) -> Result<bool, String> {
    let s = session.ok_or("not connected")?;
    hardware_write_allowed(&s.source, WriteKind::Unlock, "")?;
    s.client.unlock(password).map_err(|e| note_link(s, e))
}

#[tauri::command]
pub async fn unlock_pedal<R: Runtime>(
    password: String,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<bool, String> {
    with_session(app, unit, move |s| unlock_pedal_in(s, &password)).await
}

/// Whether the pedal holds a lock password (never the value). Read-only.
#[tauri::command]
pub async fn has_lock_password<R: Runtime>(
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<bool, String> {
    with_session(app, unit, has_lock_password_in).await
}

pub(crate) fn has_lock_password_in(session: Option<&mut Session>) -> Result<bool, String> {
    let s = session.ok_or("not connected")?;
    s.client.has_lock_password().map_err(|e| note_link(s, e))
}

/// The pedal's lock state from the reply token line (read-only, never the password): "locked",
/// "unlocked" or "unknown" (Bluetooth, or firmware with no token line).
#[tauri::command]
pub async fn pedal_lock_state<R: Runtime>(
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<String, String> {
    with_session(app, unit, pedal_lock_state_in).await
}

pub(crate) fn pedal_lock_state_in(session: Option<&mut Session>) -> Result<String, String> {
    use stomp_core::client::LockState;
    let s = session.ok_or("not connected")?;
    Ok(
        match s.client.pedal_lock_state().map_err(|e| note_link(s, e))? {
            // This connection has already proved the password.
            LockState::Locked if s.client.is_authenticated() => "unlocked",
            LockState::Locked => "locked",
            LockState::Unlocked => "unlocked",
            LockState::Unknown => "unknown",
        }
        .to_string(),
    )
}

/// One parameter of a `write_values` call.
#[derive(serde::Deserialize, Debug, Clone)]
pub struct WriteItem {
    pub path: String,
    pub value: Value,
}

/// What became of one item of `write_values`: the device's value, or why it was not written. `extra`
/// carries any OTHER `root\app` changes the pedal volunteered in the batch's replies (block toggles and
/// the like made on the pedal); it is attached to the first written item and empty on the rest.
#[derive(Serialize, Debug, Clone)]
pub struct WriteOutcome {
    pub change: Option<ValueChange>,
    pub error: Option<String>,
    #[serde(default)]
    pub extra: Vec<ValueChange>,
}

/// Write several parameters at once (templates, undo, A/B compare): one answer per item, in order, one failing does
/// not stop the others, and where the connection allows it they travel as one message to the pedal.
#[tauri::command]
pub async fn write_values<R: Runtime>(
    items: Vec<WriteItem>,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<WriteOutcome>, String> {
    with_session(app, unit, move |s| {
        let list: Vec<(String, Value)> = items.into_iter().map(|i| (i.path, i.value)).collect();
        let (results, mut extra) = write_many_in_changes(s, &list);
        Ok(results
            .into_iter()
            .map(|r| match r {
                Ok(change) => WriteOutcome {
                    // The pedal's volunteered changes ride with the first written item.
                    extra: std::mem::take(&mut extra),
                    change: Some(change),
                    error: None,
                },
                Err(e) => WriteOutcome {
                    change: None,
                    error: Some(e),
                    extra: Vec::new(),
                },
            })
            .collect())
    })
    .await
}

/// Write one parameter. Only float/enum/simple item nodes outside `root\sys` and
/// `root\presets` are accepted; see `Tree::validate_write`.
#[tauri::command]
pub async fn write_value<R: Runtime>(
    path: String,
    value: Value,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| write_in_changes(s, &path, &value)).await
}

/// Live mode's Tap blocks: the one parameter write that works while editing is locked (see `write_live_block_in`).
#[tauri::command]
pub async fn write_live_block<R: Runtime>(
    path: String,
    value: Value,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<Vec<ValueChange>, String> {
    with_session(app, unit, move |s| {
        write_live_block_in_changes(s, &path, &value)
    })
    .await
}

/// Live mode's effect template by MIDI, within one block while editing is locked (see `recall_live_effect_in`).
#[tauri::command]
pub async fn recall_live_effect<R: Runtime>(
    block: String,
    models: Vec<(String, String)>,
    values: Vec<(String, Value)>,
    unit: Option<String>,
    app: AppHandle<R>,
) -> Result<LiveRecall, String> {
    with_session(app, unit, move |s| {
        recall_live_effect_in(s, &block, &models, &values)
    })
    .await
}
