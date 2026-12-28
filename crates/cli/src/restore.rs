//! `stompctl restore-test`: the controlled test for putting a preset file back on a pedal (docs/write-policy.md).
//!
//! It follows what the app does for an import (`importAsNew` in `app/src/lib/undo.svelte.ts` and `planApply` in
//! `app/src/lib/snapshot.ts`): store a blank preset, write the chain, choose the models, write the values, save. It
//! then loads another preset and comes back, so what is compared is what the pedal stored, not what it echoed.

use serde_json::Value;
use stomp_core::client::preset_names;
use stomp_core::policy::is_controller_path;
use stomp_core::{chain::ROUTER, Client, Error, Kind, Result, Transport, Tree};

const PRESET: &str = "root\\app\\preset";
/// The throwaway preset the test makes and deletes.
pub const NAME: &str = "ZZ Restore Test";
/// Device-wide values that are never part of a preset (`GLOBAL_PATHS` in `snapshot.ts`).
const GLOBALS: [&str; 4] = [
    "root\\app\\output\\vol",
    "root\\app\\output\\tempo_bpm",
    "root\\app\\output\\tempo",
    "root\\app\\output\\aux",
];

pub struct Snapshot {
    pub name: String,
    router: Value,
    models: Vec<(String, String)>,
    values: Vec<(String, Value)>,
}

pub struct Plan {
    router: Option<Value>,
    models: Vec<(String, String)>,
    values: Vec<(String, Value)>,
    pub skipped: Vec<(String, String)>,
}

fn rejected(why: impl Into<String>) -> Error {
    Error::Rejected(why.into())
}

/// Whether a path in the file is preset sound: not the preset picker, a controller, or a device-wide value.
fn is_sound(path: &str) -> bool {
    path.starts_with("root\\app\\")
        && path != PRESET
        && path != ROUTER
        && !is_controller_path(path)
        && !GLOBALS.contains(&path)
}

pub fn parse(text: &str) -> Result<Snapshot> {
    let v: Value = serde_json::from_str(text).map_err(|_| rejected("the file is not JSON"))?;
    if v["format"] != "stompstation-preset" || v["version"] != 1 {
        return Err(rejected(
            "not a preset file (export one preset from the app: .stomppreset.json)",
        ));
    }
    let (Some(values), Some(models)) = (v["values"].as_object(), v["models"].as_object()) else {
        return Err(rejected("the preset file has no values or models"));
    };
    Ok(Snapshot {
        name: v["name"].as_str().unwrap_or("").to_string(),
        router: v["router"].clone(),
        models: models
            .iter()
            .filter(|(p, _)| is_sound(p))
            .filter_map(|(p, m)| Some((p.clone(), m.as_str()?.to_string())))
            .collect(),
        values: values
            .iter()
            .filter(|(p, _)| is_sound(p))
            .map(|(p, v)| (p.clone(), v.clone()))
            .collect(),
    })
}

/// The pedal prints six decimals, so a value that went through it can differ by that much.
fn same(a: &Value, b: &Value) -> bool {
    match (a.as_f64(), b.as_f64()) {
        (Some(x), Some(y)) => (x - y).abs() <= 1e-5 * x.abs().max(y.abs()).max(1.0),
        _ => a == b,
    }
}

/// What applying `snap` to `tree` would write: only what differs and only what the pedal accepts.
pub fn plan(tree: &Tree, snap: &Snapshot) -> Plan {
    let mut p = Plan {
        router: None,
        models: vec![],
        values: vec![],
        skipped: vec![],
    };
    if !snap.router.is_null() {
        match tree.validate_router_write(&snap.router) {
            Ok(v) if tree.get(ROUTER).map(|n| &n.value) != Some(&v) => p.router = Some(v),
            Ok(_) => {}
            Err(e) => p.skipped.push((ROUTER.into(), e.to_string())),
        }
    }
    for (path, name) in &snap.models {
        let held = tree.get(path).and_then(|n| n.value.as_str());
        if held == Some(name) {
            continue;
        }
        match tree.validate_model_select(path, name) {
            Ok(_) => p.models.push((path.clone(), name.clone())),
            Err(e) => p.skipped.push((path.clone(), e.to_string())),
        }
    }
    for (path, value) in &snap.values {
        match tree.validate_write(path, value) {
            Ok(v) => {
                if !tree.get(path).is_some_and(|n| same(&n.value, &v)) {
                    p.values.push((path.clone(), v));
                }
            }
            Err(e) => p.skipped.push((path.clone(), e.to_string())),
        }
    }
    p
}

/// Paths where the pedal does not hold what the file says, leaving out what the plan skipped.
pub fn differences(tree: &Tree, snap: &Snapshot, skipped: &[(String, String)]) -> Vec<String> {
    let skip = |p: &str| skipped.iter().any(|(s, _)| s == p);
    let held = |p: &str| tree.get(p).map_or(Value::Null, |n| n.value.clone());
    let mut out = Vec::new();
    if !snap.router.is_null() && !skip(ROUTER) && held(ROUTER) != snap.router {
        out.push(format!("{ROUTER}: the chain is not the file's"));
    }
    let models = snap
        .models
        .iter()
        .map(|(p, m)| (p, Value::from(m.as_str())));
    for (path, want) in models.chain(snap.values.iter().map(|(p, v)| (p, v.clone()))) {
        let got = held(path);
        if !skip(path) && !same(&got, &want) {
            out.push(format!("{path}: file {want}, pedal {got}"));
        }
    }
    out
}

/// A browse of everything. The pedal sometimes cuts a browse short, so look again until nothing `like` had is missing.
fn browse_all<T: Transport>(c: &mut Client<T>, like: Option<&Tree>) -> Result<Tree> {
    for _ in 0..6 {
        let t = c.browse("root")?;
        let whole = match like {
            Some(l) => l.iter().all(|n| t.get(&n.path).is_some()),
            None => {
                [PRESET, ROUTER, "root\\presets"]
                    .iter()
                    .all(|p| t.get(p).is_some())
                    && t.skipped().iter().all(|p| !is_sound(p))
            }
        };
        if whole {
            return Ok(t);
        }
    }
    Err(rejected(
        "the pedal kept sending an incomplete reply: try again",
    ))
}

/// The sound values of the loaded preset, to check another preset was left alone.
fn sound(tree: &Tree) -> Vec<(String, Value)> {
    tree.iter()
        .filter(|n| (is_sound(&n.path) || n.path == ROUTER) && !n.is_read_only())
        .filter(|n| !matches!(n.kind, Kind::Action { .. }))
        .map(|n| (n.path.clone(), n.value.clone()))
        .collect()
}

fn report(what: &str, diffs: &[String]) -> bool {
    if diffs.is_empty() {
        println!("PASS  {what}");
        return true;
    }
    println!("FAIL  {what}: {} difference(s)", diffs.len());
    for d in diffs.iter().take(20) {
        println!("        {d}");
    }
    false
}

/// Only look: what the file holds and what this pedal would refuse. Writes nothing.
pub fn check<T: Transport>(c: &mut Client<T>, snap: &Snapshot) -> Result<bool> {
    let tree = browse_all(c, None)?;
    let p = plan(&tree, snap);
    println!(
        "{:?}: {} values, {} models",
        snap.name,
        snap.values.len(),
        snap.models.len()
    );
    for (path, why) in &p.skipped {
        println!("  would skip {path}: {why}");
    }
    let names = preset_names(&tree);
    let free = names.iter().position(String::is_empty);
    match free {
        Some(s) => println!("the test would use empty slot {s} (from 0)"),
        None => println!("no empty preset slot: the test needs one"),
    }
    if names.iter().any(|n| n.eq_ignore_ascii_case(NAME)) {
        println!("a preset called {NAME:?} is already there: delete it first");
        return Ok(false);
    }
    println!("nothing was written");
    Ok(free.is_some())
}

/// Run the whole test. `keep` leaves the throwaway preset loaded so it can be listened to. On any failure the
/// throwaway is left in place to look at. Returns whether everything matched.
pub fn run<T: Transport>(c: &mut Client<T>, snap: &Snapshot, keep: bool) -> Result<bool> {
    let mut tree = browse_all(c, None)?;
    let full = tree.clone();
    let before = preset_names(&tree);
    let original = tree
        .get(PRESET)
        .and_then(|n| n.value.as_str())
        .filter(|n| before.iter().any(|p| p == n))
        .ok_or_else(|| rejected("load a stored preset first"))?
        .to_string();
    let original_sound = sound(&tree);

    let (slot, _) = c.new_preset(&mut tree, NAME, None)?;
    println!("made {NAME:?} in slot {slot} (from 0)");
    let result = apply_and_compare(c, &mut tree, &full, snap, &original, &original_sound);
    if !matches!(result, Ok(true)) || keep {
        if matches!(result, Ok(true)) {
            c.select_preset(&mut tree, NAME)?;
            println!("{NAME:?} is loaded: compare it by ear with {:?}", snap.name);
        }
        println!(
            "left {NAME:?} on the pedal. To remove it: stompctl --allow-write delete-preset {slot}"
        );
        return result;
    }
    // The original is loaded at this point, so deleting the throwaway does not switch presets.
    c.delete_preset(&mut tree, slot)?;
    let after = preset_names(&browse_all(c, Some(&full))?);
    let moved: Vec<String> = (0..before.len().max(after.len()))
        .filter(|&i| before.get(i) != after.get(i))
        .map(|i| format!("slot {i}: {:?} -> {:?}", before.get(i), after.get(i)))
        .collect();
    Ok(report("the preset list is as it was", &moved))
}

fn apply_and_compare<T: Transport>(
    c: &mut Client<T>,
    tree: &mut Tree,
    full: &Tree,
    snap: &Snapshot,
    original: &str,
    original_sound: &[(String, Value)],
) -> Result<bool> {
    let p = plan(tree, snap);
    println!(
        "applying: chain {}, {} models, {} values",
        if p.router.is_some() { "yes" } else { "same" },
        p.models.len(),
        p.values.len()
    );
    for (path, why) in &p.skipped {
        println!("  skipped {path}: {why}");
    }
    if let Some(r) = &p.router {
        c.set_chain(tree, r)?;
    }
    for (path, name) in &p.models {
        c.select_model(tree, path, name)?;
    }
    let (results, _) = c.write_many_checked(tree, &p.values)?;
    for ((path, _), r) in p.values.iter().zip(results) {
        r.map_err(|e| rejected(format!("{path}: {e}")))?;
    }
    let live = browse_all(c, Some(full))?;
    let mut ok = report(
        "the pedal holds the file's sound before saving",
        &differences(&live, snap, &p.skipped),
    );
    c.save_preset(tree)?;

    c.select_preset(tree, original)?;
    c.select_preset(tree, NAME)?;
    let stored = browse_all(c, Some(full))?;
    if stored.get(PRESET).and_then(|n| n.value.as_str()) != Some(NAME) {
        return Err(rejected("the pedal did not load the test preset back"));
    }
    ok &= report(
        "the stored preset matches the file after loading another and coming back",
        &differences(&stored, snap, &p.skipped),
    );

    c.select_preset(tree, original)?;
    let back = browse_all(c, Some(full))?;
    let changed: Vec<String> = original_sound
        .iter()
        .filter(|(path, v)| !back.get(path).is_some_and(|n| same(&n.value, v)))
        .map(|(path, _)| path.clone())
        .collect();
    ok &= report(
        "the preset you had loaded is unchanged (fails if it had unsaved edits)",
        &changed,
    );
    if !p.skipped.is_empty() {
        println!(
            "note: {} item(s) were skipped, so this was not a full restore",
            p.skipped.len()
        );
    }
    Ok(ok)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tree() -> Tree {
        Tree::from_browse(include_str!("../../../tests/fixtures/pro_tree.txt")).unwrap()
    }
    fn file(values: Value, models: Value) -> Snapshot {
        parse(
            &json!({"format": "stompstation-preset", "version": 1, "name": "T", "router": null, "values": values, "models": models})
                .to_string(),
        )
        .unwrap()
    }

    #[test]
    fn only_preset_files_are_read() {
        for bad in [
            "x",
            "{}",
            r#"{"format":"stompstation-backup","version":1}"#,
            r#"{"format":"stompstation-preset","version":1}"#,
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn device_wide_values_controllers_and_system_paths_are_never_planned() {
        let s = file(
            json!({"root\\app\\output\\vol": 100.0, "root\\app\\output\\tempo_bpm": 60.0,
                "root\\app\\output\\pst\\ctl1\\opt1_address": 40.0, "root\\sys\\pwd": "x", "root\\app\\output\\pst\\level": 3.0}),
            json!({"root\\app\\preset": "Other"}),
        );
        let p = plan(&tree(), &s);
        assert_eq!(
            p.values,
            vec![("root\\app\\output\\pst\\level".to_string(), json!(3.0))]
        );
        assert!(p.models.is_empty() && p.skipped.is_empty());
    }

    #[test]
    fn what_the_pedal_would_refuse_is_skipped_and_not_counted_as_a_difference() {
        let s = file(
            json!({"root\\app\\output\\pst\\level": 99.0, "root\\app\\nosuch\\x": 1.0}),
            json!({"root\\app\\amp\\model": "No Such Model"}),
        );
        let p = plan(&tree(), &s);
        assert_eq!(p.skipped.len(), 3);
        assert!(differences(&tree(), &s, &p.skipped).is_empty());
        assert_eq!(differences(&tree(), &s, &[]).len(), 3);
    }

    #[test]
    fn six_decimals_are_the_same_value() {
        assert!(same(&json!(0.1234567), &json!(0.123457)));
        assert!(!same(&json!(0.5), &json!(0.501)));
        assert!(same(&json!("ON"), &json!("ON")) && !same(&json!("ON"), &json!("OFF")));
    }
}
