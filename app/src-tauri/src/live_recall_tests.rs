//! The controlled test behind recalling effect templates in Live mode on a pedal (`WriteKind::LiveEffect`): passed over
//! USB 2026-12-30. Run it again after a change to the recall. The same check runs on the simulator with the ordinary tests, and on a real pedal over
//! USB only when asked for by name (docs/write-policy.md, "Effect templates in Live mode").

use super::*;
use serde_json::json;
use std::time::Duration;
use stomp_core::{Kind, Tree};

/// The only preset the check will run on, so that no preset anybody cares about is touched.
const THROWAWAY: &str = "ZZ Live test";

/// Two EQ templates that differ in every value, all gentle: at most 3 dB up.
fn templates(block: &str) -> [(&'static str, Vec<(String, Value)>); 2] {
    let make = |bands: [f64; 8], level: f64, lo_cut: f64, hi_cut: f64| {
        let mut v = vec![
            (format!("{block}\\lo_cut"), json!(lo_cut)),
            (format!("{block}\\hi_cut"), json!(hi_cut)),
            (format!("{block}\\eq_nbands\\level"), json!(level)),
        ];
        for (i, b) in bands.into_iter().enumerate() {
            v.push((format!("{block}\\eq_nbands\\band_{i}"), json!(b)));
        }
        v
    };
    [
        (
            "boost",
            make([1.0, 1.0, 1.5, 2.0, 2.0, 1.5, 1.0, 0.5], 3.0, 40.0, 16000.0),
        ),
        (
            "clean-up",
            make(
                [-3.0, -2.0, -4.0, -1.0, 0.0, -1.5, -2.0, -3.0],
                0.0,
                90.0,
                9000.0,
            ),
        ),
    ]
}

fn same(a: &Value, b: &Value) -> bool {
    match (a.as_f64(), b.as_f64()) {
        (Some(a), Some(b)) => (a - b).abs() < 0.01,
        _ => a == b,
    }
}

/// Every setting under `root\app` that differs between two full reads (the pedal's own read-only values left out).
fn differences(before: &Tree, after: &Tree) -> Vec<String> {
    before
        .iter()
        .filter(|n| n.path.starts_with("root\\app\\") && !n.is_read_only())
        .filter(|n| !after.get(&n.path).is_some_and(|a| same(&n.value, &a.value)))
        .map(|n| n.path.clone())
        .collect()
}

/// Leave the preset and come back, which drops everything not saved.
fn reload(s: &mut Session, settle: Duration) -> Result<(), String> {
    let other = s
        .tree
        .strings("root\\presets")
        .unwrap_or_default()
        .into_iter()
        .find(|n| !n.is_empty() && n != THROWAWAY)
        .ok_or("a second preset is needed to switch to")?;
    for name in [other.as_str(), THROWAWAY] {
        select_preset_in(Some(&mut *s), name)?;
        std::thread::sleep(settle);
    }
    Ok(())
}

/// Recall both templates in turn on every graphic EQ in the chain with editing locked, as Live does. Returns what went
/// wrong (nothing: passed). Never saves, and always reloads the preset at the end.
fn check(s: &mut Session, settle: Duration) -> Result<Vec<String>, String> {
    let loaded = s.client.read_value("root\\app\\preset").map_err(err)?;
    if loaded != json!(THROWAWAY) {
        return Err(format!(
            "load a preset named \"{THROWAWAY}\" first; nothing was written"
        ));
    }
    let chain = stomp_core::chain::Chain::from_tree(&s.tree).map_err(err)?;
    let eqs: Vec<String> = ["root\\app\\eq", "root\\app\\eq2"]
        .into_iter()
        .filter(|b| chain.slots.iter().any(|x| x == b))
        .map(String::from)
        .collect();
    if eqs.is_empty() {
        return Err("put a Graphic EQ in the preset and save it; nothing was written".into());
    }
    s.editing = false;
    let mut wrong = Vec::new();
    let outcome = recall_each(s, &eqs, settle, &mut wrong);
    let back = reload(s, settle); // whatever happened above
    outcome?;
    back?;
    Ok(wrong)
}

fn recall_each(
    s: &mut Session,
    eqs: &[String],
    settle: Duration,
    wrong: &mut Vec<String>,
) -> Result<(), String> {
    reload(s, settle)?;
    let stored = s.client.browse("root").map_err(err)?;
    for eq in eqs {
        for (name, values) in templates(eq) {
            let t0 = std::time::Instant::now();
            let r = recall_in_block(s, eq, &[], &values)?;
            eprintln!(
                "{eq}: {name}, {} values in {:?}",
                values.len(),
                t0.elapsed()
            );
            wrong.extend(r.error.map(|e| format!("{eq} {name}: {e}")));
            std::thread::sleep(settle);
            // a full read of the pedal, not the echo
            let held = s.client.browse("root").map_err(err)?;
            for (path, want) in &values {
                let got = held.get(path).map(|n| n.value.clone()).unwrap_or_default();
                if !same(&got, want) {
                    wrong.push(format!("{name}: {path} is {got}, not {want}"));
                }
            }
            let inside = format!("{eq}\\");
            wrong.extend(
                differences(&stored, &held)
                    .into_iter()
                    .filter(|p| !values.iter().any(|(v, _)| v == p))
                    .map(|p| {
                        let place = if p.starts_with(&inside) {
                            "in the block"
                        } else {
                            "elsewhere"
                        };
                        format!("{name}: {p} changed too ({place})")
                    }),
            );
            // the lock still holds for everything else
            let (path, value) = &values[0];
            if write_in(Some(&mut *s), path, value).is_ok() {
                wrong.push("an ordinary edit was let through".into());
            }
            let outside = ("root\\app\\output\\vol".to_string(), json!(0.0));
            if recall_in_block(s, eq, &[], &[outside]).is_ok() {
                wrong.push("a value outside the block was let through".into());
            }
        }
        reload(s, settle)?;
        let after = s.client.browse("root").map_err(err)?;
        wrong.extend(
            differences(&stored, &after)
                .into_iter()
                .map(|p| format!("{p} did not come back with the preset")),
        );
    }
    Ok(())
}

const AMP: &str = "root\\app\\amp";
const AMP_MODEL: &str = "root\\app\\amp\\model";
type Recall = (String, Vec<(String, String)>, Vec<(String, Value)>);

/// Two scenes, each an amp template that picks another capture (with quieter settings than a new preset has), then the
/// EQ templates in the chain: what one press with several rules sends, in that order.
fn scenes(s: &Session, eqs: &[String]) -> Result<[(&'static str, Vec<Recall>); 2], String> {
    let stored = s.tree.get(AMP_MODEL).map(|n| n.value.clone());
    let mut others = s
        .tree
        .strings("root\\nam_amp")
        .unwrap_or_default()
        .into_iter()
        .filter(|n| !n.is_empty() && Some(json!(n)) != stored);
    let (Some(a), Some(b)) = (others.next(), others.next()) else {
        return Err("two more amp captures are needed on the pedal; nothing was written".into());
    };
    let make = |i: usize, capture: String, gain: f64, lvl: f64, tone: f64| {
        let v = |p: &str, x: f64| (format!("{AMP}\\{p}"), json!(x));
        let amp = vec![
            v("gain", gain),
            v("lvl", lvl),
            v("low", tone),
            v("treble", -tone),
        ];
        let mut parts = vec![(AMP.to_string(), vec![(AMP_MODEL.to_string(), capture)], amp)];
        for eq in eqs {
            parts.push((eq.clone(), vec![], templates(eq)[i].1.clone()));
        }
        parts
    };
    Ok([
        ("lead", make(0, a, -4.0, 30.0, -1.0)),
        ("clean", make(1, b, -8.0, 25.0, 1.0)),
    ])
}

/// Recall both scenes in turn with editing locked: every part must hold at once, and nothing outside the recalled
/// blocks may change. A capture that brings other amp settings with it is printed, not failed.
fn check_scenes(s: &mut Session, settle: Duration) -> Result<Vec<String>, String> {
    let loaded = s.client.read_value("root\\app\\preset").map_err(err)?;
    if loaded != json!(THROWAWAY) {
        return Err(format!(
            "load a preset named \"{THROWAWAY}\" first; nothing was written"
        ));
    }
    let chain = stomp_core::chain::Chain::from_tree(&s.tree).map_err(err)?;
    let has = |b: &str| chain.slots.iter().any(|x| x == b);
    if !has(AMP)
        || s.tree
            .get(&format!("{AMP}\\type"))
            .is_some_and(|n| n.value != json!("NAM"))
    {
        return Err("put an Amp of type NAM in the preset and save it; nothing was written".into());
    }
    let eqs: Vec<String> = ["root\\app\\eq", "root\\app\\eq2"]
        .into_iter()
        .filter(|b| has(b))
        .map(String::from)
        .collect();
    let scenes = scenes(s, &eqs)?;
    s.editing = false;
    let mut wrong = Vec::new();
    let outcome = recall_scenes(s, &scenes, settle, &mut wrong);
    let back = reload(s, settle); // whatever happened above
    outcome?;
    back?;
    Ok(wrong)
}

fn recall_scenes(
    s: &mut Session,
    scenes: &[(&str, Vec<Recall>)],
    settle: Duration,
    wrong: &mut Vec<String>,
) -> Result<(), String> {
    reload(s, settle)?;
    let stored = s.client.browse("root").map_err(err)?;
    for (name, parts) in scenes {
        let t0 = std::time::Instant::now();
        for (block, models, values) in parts {
            let r = recall_in_block(s, block, models, values)?;
            wrong.extend(r.error.map(|e| format!("{name}, {block}: {e}")));
        }
        eprintln!("{name}: {} blocks in {:?}", parts.len(), t0.elapsed());
        std::thread::sleep(settle);
        let held = s.client.browse("root").map_err(err)?;
        let mut asked = Vec::new();
        for (_, models, values) in parts {
            let models = models.iter().map(|(p, m)| (p.clone(), json!(m)));
            for (path, want) in models.chain(values.iter().cloned()) {
                let got = held.get(&path).map(|n| n.value.clone()).unwrap_or_default();
                if !same(&got, &want) {
                    wrong.push(format!("{name}: {path} is {got}, not {want}"));
                }
                asked.push(path);
            }
        }
        for p in differences(&stored, &held) {
            if asked.contains(&p) {
                continue;
            }
            if p.starts_with(&format!("{AMP}\\")) {
                eprintln!("{name}: the capture also changed {p}");
            } else {
                wrong.push(format!("{name}: {p} changed too"));
            }
        }
    }
    let other = (AMP_MODEL.to_string(), "x".to_string());
    if recall_in_block(s, "root\\app\\eq", &[other], &[]).is_ok() {
        wrong.push("a capture outside the block was let through".into());
    }
    reload(s, settle)?;
    let after = s.client.browse("root").map_err(err)?;
    wrong.extend(
        differences(&stored, &after)
            .into_iter()
            .map(|p| format!("{p} did not come back with the preset")),
    );
    Ok(())
}

fn simulated() -> Session {
    let (mut s, _) = open_session("sim", None).unwrap();
    s.client.store_preset(&mut s.tree, THROWAWAY, None).unwrap();
    s.tree = s.client.browse("root").unwrap();
    s
}

#[test]
fn both_eq_templates_pass_the_check_on_the_simulator() {
    let mut s = simulated();
    assert_eq!(check(&mut s, Duration::ZERO).unwrap(), Vec::<String>::new());
    assert_eq!(
        s.client.read_value("root\\app\\preset").unwrap(),
        json!(THROWAWAY)
    );
}

#[test]
fn scenes_with_an_amp_capture_pass_the_check_on_the_simulator() {
    let mut s = simulated();
    assert_eq!(
        check_scenes(&mut s, Duration::ZERO).unwrap(),
        Vec::<String>::new()
    );
    assert_eq!(
        s.client.read_value("root\\app\\preset").unwrap(),
        json!(THROWAWAY)
    );
}

#[test]
fn the_scenes_change_the_capture_and_every_value_from_one_to_the_other() {
    let s = simulated();
    let [(_, a), (_, b)] = scenes(&s, &["root\\app\\eq".to_string()]).unwrap();
    assert_eq!(a.len(), 2);
    for ((block, m1, v1), (_, m2, v2)) in a.iter().zip(&b) {
        assert_eq!(m1.len(), usize::from(block == AMP));
        for ((path, x), (_, y)) in m1.iter().zip(m2) {
            assert_ne!(x, y);
            s.tree.validate_model_select(path, x).unwrap();
            s.tree.validate_model_select(path, y).unwrap();
        }
        for ((path, x), (_, y)) in v1.iter().zip(v2) {
            assert!(!same(x, y), "{path}");
            s.tree.validate_write(path, x).unwrap();
            s.tree.validate_write(path, y).unwrap();
        }
    }
}

#[test]
fn the_check_writes_nothing_on_any_other_preset() {
    let (mut s, _) = open_session("sim", None).unwrap();
    let before = s.client.browse("root").unwrap();
    for e in [
        check(&mut s, Duration::ZERO).unwrap_err(),
        check_scenes(&mut s, Duration::ZERO).unwrap_err(),
    ] {
        assert!(e.contains(THROWAWAY) && e.contains("nothing was written"));
    }
    let after = s.client.browse("root").unwrap();
    assert!(differences(&before, &after).is_empty());
}

#[test]
fn the_templates_fit_the_pedals_ranges_and_differ_in_every_value() {
    let (s, _) = open_session("sim", None).unwrap();
    for eq in ["root\\app\\eq", "root\\app\\eq2"] {
        let [(_, a), (_, b)] = templates(eq);
        for ((path, x), (_, y)) in a.iter().zip(&b) {
            assert!(!same(x, y), "{path}");
            assert!(matches!(s.tree.get(path).unwrap().kind, Kind::Float { .. }));
            for v in [x, y] {
                s.tree.validate_write(path, v).unwrap();
            }
        }
    }
}

fn on_usb() -> Session {
    let mut client: Client<Boxed> = Client::new(Box::new(
        stomp_core::serial::SerialTransport::open_first().expect("no pedal on USB"),
    ));
    let tree = client.browse("root").unwrap();
    Session {
        client,
        tree,
        source: "usb".into(),
        editing: false,
        live: false,
        broken: false,
    }
}

/// REAL PEDAL over USB (nothing else may be connected to it, and leave its controls alone while it runs). Load a
/// throwaway preset named "ZZ Live test" with a Graphic EQ in it. Saves nothing.
/// Run: `cargo test -- --ignored real_pedal_live_recall --nocapture`.
#[test]
#[ignore = "writes to a real pedal on USB"]
fn real_pedal_live_recall_of_two_eq_templates_and_the_preset_comes_back() {
    let wrong = check(&mut on_usb(), Duration::from_millis(500)).unwrap();
    assert!(wrong.is_empty(), "{wrong:#?}");
    eprintln!("PASSED");
}

/// REAL PEDAL over USB, the same preset with a NAM amp in it too: two scenes, each another amp capture with its settings
/// and the EQ templates. A new capture can be louder, so turn the volume down. Saves nothing.
/// Run: `cargo test -- --ignored real_pedal_live_scenes --nocapture`.
#[test]
#[ignore = "writes to a real pedal on USB"]
fn real_pedal_live_scenes_with_an_amp_capture_and_the_preset_comes_back() {
    let wrong = check_scenes(&mut on_usb(), Duration::from_millis(1500)).unwrap();
    assert!(wrong.is_empty(), "{wrong:#?}");
    eprintln!("PASSED");
}
