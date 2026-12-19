//! What the diagnostics log says about the connected unit: its name and firmware, the lines it sent that could
//! not be read, and how its tree differs from the StompStation PRO's. This is how a Core, an AMP Station or any
//! other unit can be understood from a user's log without the developer owning one.
//!
//! Only structure is described (path, type, options, range, description): never a node's value or default,
//! so no preset name, alias, key or id can end up here. Every line still goes through [`crate::diag::log`],
//! which drops any line that mentions a private path.

use crate::node::{Kind, Node, Tree};

/// Most "only here" lines written for one connect; a unit unlike the PRO can differ in hundreds of nodes.
pub const ONLY_HERE_MAX: usize = 150;
/// Most "missing" lines written for one connect (top-most missing paths only). A Core 1.0.8 lacks 55 branches.
pub const MISSING_MAX: usize = 100;

/// The type of a node in a few words, from its metadata only.
pub fn shape(n: &Node) -> String {
    let what = match &n.kind {
        Kind::Item { item_type } => format!("item {item_type}"),
        Kind::Float { min, max, unit, .. } => format!("float {min}..{max} {unit}"),
        Kind::Enum { options, .. } => format!("enum [{}]", options.join(", ")),
        Kind::Action { action_type } => format!("action {action_type}"),
        Kind::List {
            item_type, count, ..
        } => format!("list {item_type} x{count}"),
        Kind::PList { reference } => format!("plist of {reference}"),
        Kind::Ctrl { reference, src } => format!("ctrl {src} on {reference}"),
        Kind::Router => "router".into(),
        Kind::Array => "array".into(),
        Kind::Other(t) => format!("type {t}{}", other_fields(&n.meta)),
    };
    let what = what.trim_end().to_string();
    if n.desc.is_empty() {
        what
    } else {
        format!("{what} \"{}\"", n.desc)
    }
}

/// Metadata keys that describe structure, whose values may be shown for a node of an unknown type.
const STRUCTURAL: &[&str] = &[
    "min",
    "max",
    "unit",
    "ref",
    "src",
    "item_type",
    "action_type",
    "count",
    "shape",
    "decimals",
    "inv",
    "link",
    // firmware 2.5.3: how the editor shows a node (`visible`, and for a `pfloat` its name, range and kind)
    "style",
];

/// The fields of a node of a type the app does not know, so a log shows how to read it: every key but its value,
/// default and description, with the value of structural keys only.
fn other_fields(meta: &serde_json::Value) -> String {
    let Some(obj) = meta.as_object() else {
        return String::new();
    };
    let mut keys: Vec<&String> = obj
        .keys()
        .filter(|k| !matches!(k.as_str(), "value" | "def" | "desc" | "type"))
        .collect();
    keys.sort();
    let parts: Vec<String> = keys
        .into_iter()
        .map(|k| match &obj[k] {
            v @ (serde_json::Value::Number(_) | serde_json::Value::Bool(_))
                if STRUCTURAL.contains(&k.as_str()) =>
            {
                format!("{k}={v}")
            }
            serde_json::Value::String(v) if STRUCTURAL.contains(&k.as_str()) && v.len() <= 200 => {
                format!("{k}={v}")
            }
            serde_json::Value::Array(a) => format!("{k}[{}]", a.len()),
            _ => k.clone(),
        })
        .collect();
    if parts.is_empty() {
        String::new()
    } else {
        format!(" ({})", parts.join(", "))
    }
}

fn text(tree: &Tree, path: &str) -> String {
    tree.get(path)
        .and_then(|n| n.value.as_str())
        .unwrap_or("?")
        .to_string()
}

/// Whether `unit` has the PRO's Wi-Fi settings, said without naming their path (the log drops any line that does).
/// The app also keeps this to cut the start screen's network wait for a unit that cannot be on the network.
pub fn has_wifi(unit: &Tree) -> bool {
    unit.get("root\\sys\\wifi").is_some()
}

fn network_line(unit: &Tree) -> &'static str {
    if has_wifi(unit) {
        "network: this unit has Wi-Fi settings"
    } else {
        "network: this unit has no Wi-Fi settings, so it cannot be found or connected over the network"
    }
}

/// The lines to log about `unit`, compared with `reference` (the PRO's tree).
pub fn describe(unit: &Tree, reference: &Tree) -> Vec<String> {
    let mut out = vec![format!(
        "unit: name {}, firmware {}, arch {}, {} nodes",
        text(unit, "root\\sys\\_name"),
        text(unit, "root\\sys\\_ver"),
        text(unit, "root\\sys\\_arch"),
        unit.len()
    )];
    out.push(network_line(unit).into());
    for (i, p) in unit.skipped().iter().enumerate() {
        match unit.skip_reasons().get(i) {
            Some(why) => out.push(format!("skipped (not valid JSON): {p}: {why}")),
            None => out.push(format!("skipped (not valid JSON): {p}")),
        }
    }
    let only_here: Vec<&Node> = unit
        .iter()
        .filter(|n| reference.get(&n.path).is_none())
        .collect();
    // a line the unit sent but that could not be read is listed as skipped above, not again as missing
    // (nor what would sit under it)
    let absent = |path: &str| {
        unit.get(path).is_none()
            && !unit.skipped().iter().any(|s| {
                path == s
                    || path
                        .strip_prefix(s.as_str())
                        .is_some_and(|rest| rest.starts_with('\\'))
            })
    };
    // a missing branch is listed once, at its top
    let missing: Vec<&Node> = reference
        .iter()
        .filter(|n| absent(&n.path))
        .filter(|n| n.parent_path().is_none_or(|p| unit.get(p).is_some()))
        .collect();
    let missing_all = reference.iter().filter(|n| absent(&n.path)).count();
    out.push(format!(
        "compared with the PRO: {} node(s) only on this unit, {} PRO node(s) missing ({} branch(es))",
        only_here.len(),
        missing_all,
        missing.len()
    ));
    for n in only_here.iter().take(ONLY_HERE_MAX) {
        out.push(format!("only here: {}: {}", n.path, shape(n)));
    }
    if only_here.len() > ONLY_HERE_MAX {
        out.push(format!(
            "only here: … and {} more",
            only_here.len() - ONLY_HERE_MAX
        ));
    }
    for n in missing.iter().take(MISSING_MAX) {
        out.push(format!("missing: {}", n.path));
    }
    if missing.len() > MISSING_MAX {
        out.push(format!(
            "missing: … and {} more",
            missing.len() - MISSING_MAX
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRO: &str = "root:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"\",\"value\":\"\"}\r\n\
root\\app:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"Application\",\"value\":\"\"}\r\n\
root\\app\\router:{\"type\":\"router\",\"desc\":\"Router\",\"value\":[[\"\"]]}\r\n\
root\\settings:{\"type\":\"item\",\"item_type\":\"sfolder\",\"desc\":\"Settings\",\"value\":\"\"}\r\n\
root\\settings\\misc:{\"type\":\"item\",\"item_type\":\"hfolder\",\"desc\":\"Misc\",\"value\":\"\"}\r\n\
root\\settings\\misc\\headp:{\"type\":\"enum\",\"desc\":\"Headphones\",\"options\":[\"A\",\"B\"],\"value\":\"A\"}\r\n\
root\\settings\\misc\\headp\\x:{\"type\":\"float\",\"desc\":\"X\",\"min\":0,\"max\":1,\"value\":0}\r\n\
root\\sys:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"System\",\"value\":\"\"}\r\n\
root\\sys\\_name:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"Name\",\"value\":\"StompStation PRO\"}\r\n\
root\\assign1:{\"type\":\"item\",\"item_type\":\"assign\",\"desc\":\"Assign 1\",\"value\":\"0_2\"}\r\n\
root\\assign1\\src:{\"type\":\"float\",\"desc\":\"Src\",\"min\":0,\"max\":1,\"value\":0}\r\n";

    const CORE: &str = "root:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"\",\"value\":\"\"}\r\n\
root\\app:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"Application\",\"value\":\"\"}\r\n\
root\\app\\router:{\"type\":\"router\",\"desc\":\"Router\",\"value\":[[\"\"]]}\r\n\
root\\settings:{\"type\":\"item\",\"item_type\":\"sfolder\",\"desc\":\"Settings\",\"value\":\"\"}\r\n\
root\\settings\\misc:{\"type\":\"item\",\"item_type\":\"hfolder\",\"desc\":\"Misc\",\"value\":\"\"}\r\n\
root\\settings\\misc\\out_mode:{\"type\":\"enum\",\"desc\":\"Output mode\",\"options\":[\"STEREO\",\"MONO\"],\"def\":\"STEREO\",\"value\":\"MONO\"}\r\n\
root\\settings\\misc\\level:{\"type\":\"float\",\"desc\":\"Level\",\"min\":-20,\"max\":20,\"unit\":\"dB\",\"value\":3.5}\r\n\
root\\presets:{\"type\":\"list\",\"item_type\":\"pst_pst\",\"count\":30,\"desc\":\"Presets\",\"value\":[\"My secret song\"]}\r\n\
root\\sys:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"System\",\"value\":\"\"}\r\n\
root\\sys\\_name:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"Name\",\"value\":\"StompStation CORE\"}\r\n\
root\\sys\\_ver:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"Version\",\"value\":\"1.0.8\"}\r\n\
root\\sys\\alias:{\"type\":\"item\",\"item_type\":\"string\",\"desc\":\"Alias\",\"value\":\"Nat's pedal\"}\r\n\
root\\ctl\\src:{\"type\":\"item\",\"value\":\"\u{1}broken\r\n\
root\\assign1:{\"type\":\"item\",\"value\":\"\u{1}broken too\r\n";

    fn tree(s: &str) -> Tree {
        Tree::from_browse(s).unwrap()
    }

    #[test]
    fn a_unit_is_described_by_its_differences_from_the_pro_without_any_value() {
        let lines = describe(&tree(CORE), &tree(PRO));
        let all = lines.join("\n");
        assert_eq!(
            lines[0],
            "unit: name StompStation CORE, firmware 1.0.8, arch ?, 12 nodes"
        );
        assert!(lines[1].starts_with("network: this unit has no Wi-Fi settings"));
        assert!(all.contains("skipped (not valid JSON): root\\ctl\\src: "));
        assert!(!all.contains("broken"), "skipped text leaked: {all}");
        assert!(all.contains(
            "only here: root\\settings\\misc\\out_mode: enum [STEREO, MONO] \"Output mode\""
        ));
        assert!(all.contains("only here: root\\settings\\misc\\level: float -20..20 dB \"Level\""));
        assert!(all.contains("only here: root\\presets: list pst_pst x30 \"Presets\""));
        // the missing branch is named once, at its top
        assert!(all.contains("missing: root\\settings\\misc\\headp"));
        assert!(!all.contains("missing: root\\settings\\misc\\headp\\x"));
        assert!(all.contains("2 PRO node(s) missing (1 branch(es))"));
        // a line the unit sent but could not be read is skipped, not also missing
        assert!(all.contains("skipped (not valid JSON): root\\assign1: "));
        assert!(!all.contains("missing: root\\assign1"), "{all}");
        // values and defaults never appear
        for private in ["My secret song", "Nat's pedal", "3.5", "MONO\"", "def"] {
            assert!(!all.contains(private), "{private} leaked: {all}");
        }
    }

    #[test]
    fn the_network_line_says_whether_the_unit_has_wifi_and_survives_the_log_filter() {
        let pro = Tree::from_browse(include_str!("../../../tests/fixtures/pro_tree.txt")).unwrap();
        let amp = Tree::from_browse(include_str!("../../../tests/fixtures/amp_station_tree.txt"))
            .unwrap();
        assert!(has_wifi(&pro));
        assert!(!has_wifi(&amp));
        for t in [&pro, &amp] {
            let line = network_line(t);
            assert_eq!(crate::diag::safe(line), line);
        }
        assert_eq!(
            describe(&pro, &pro)[1],
            "network: this unit has Wi-Fi settings"
        );
    }

    #[test]
    fn firmware_2_5_3_is_described_against_the_older_pro_capture() {
        let new =
            Tree::from_browse(include_str!("../../../tests/fixtures/pro_253_tree.txt")).unwrap();
        let pro = Tree::from_browse(include_str!("../../../tests/fixtures/pro_tree.txt")).unwrap();
        assert_eq!(new.len(), 694);
        assert!(new.skipped().is_empty());
        let lines = describe(&new, &pro);
        let all = lines.join("\n");
        assert!(all.contains(
            "compared with the PRO: 59 node(s) only on this unit, 0 PRO node(s) missing (0 branch(es))"
        ));
        let p1 = lines
            .iter()
            .find(|l| l.starts_with("only here: root\\app\\amp\\p1:"))
            .unwrap();
        assert!(p1.contains("type pfloat ("));
        assert!(p1.contains("vname:Parameter 1;"));
    }

    #[test]
    fn long_differences_are_cut_with_a_count() {
        let mut big = String::from(
            "root:{\"type\":\"item\",\"item_type\":\"system\",\"desc\":\"\",\"value\":\"\"}\r\n",
        );
        for i in 0..ONLY_HERE_MAX + 5 {
            big.push_str(&format!(
                "root\\n{i}:{{\"type\":\"item\",\"item_type\":\"x\",\"desc\":\"\",\"value\":\"\"}}\r\n"
            ));
        }
        let lines = describe(&tree(&big), &tree(PRO));
        assert_eq!(
            lines
                .iter()
                .filter(|l| l.starts_with("only here: root"))
                .count(),
            ONLY_HERE_MAX
        );
        assert!(lines.contains(&"only here: … and 5 more".to_string()));
    }

    #[test]
    fn every_kind_of_node_has_a_short_shape() {
        let t = tree(
            "root\\a:{\"type\":\"action\",\"action_type\":\"smp_cfm\",\"desc\":\"Reset\",\"value\":\"idle\"}\r\n\
root\\b:{\"type\":\"plist\",\"ref\":\"root\\\\presets\",\"desc\":\"Preset\",\"value\":\"x\"}\r\n\
root\\c:{\"type\":\"ctrl\",\"src\":\"midicc\",\"ref\":\"root\\\\app\\\\on_off\",\"desc\":\"Midi CC\",\"value\":1}\r\n\
root\\d:{\"type\":\"array\",\"desc\":\"\",\"value\":[]}\r\n\
root\\e:{\"type\":\"weird\",\"desc\":\"\",\"value\":0}\r\n\
root\\f:{\"type\":\"pfloat\",\"desc\":\"Parameter 1\",\"min\":0,\"max\":10,\"ref\":\"root\\\\pnam_list\",\"names\":[\"a\",\"b\"],\"label\":\"Gain\",\"def\":5,\"value\":7}\r\n",
        );
        let s: Vec<String> = t.iter().map(shape).collect();
        assert_eq!(
            s,
            [
                "action smp_cfm \"Reset\"",
                "plist of root\\presets \"Preset\"",
                "ctrl midicc on root\\app\\on_off \"Midi CC\"",
                "array",
                "type weird",
                "type pfloat (label, max=10, min=0, names[2], ref=root\\pnam_list) \"Parameter 1\"",
            ]
        );
    }
}
