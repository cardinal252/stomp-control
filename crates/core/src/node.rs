//! Node model and the in-memory tree built from a `browse` response.

use crate::error::{Error, Result};
use crate::frame::{lenient_json, split_lines, split_path_json};
use serde_json::Value;
use std::collections::HashMap;

pub const SEP: char = '\\';

#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    Item {
        item_type: String,
    },
    Float {
        min: f64,
        max: f64,
        def: f64,
        unit: String,
        shape: f64,
        inv: bool,
        decimals: Option<i64>,
    },
    Enum {
        options: Vec<String>,
        def: Option<String>,
    },
    Action {
        action_type: String,
    },
    List {
        item_type: String,
        count: u64,
        size: u64,
        chunk: u64,
    },
    PList {
        reference: String,
    },
    Ctrl {
        reference: String,
        src: String,
    },
    Router,
    Array,
    Other(String),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Node {
    pub path: String,
    pub desc: String,
    pub kind: Kind,
    pub value: Value,
    /// The full JSON object as sent by the device (includes `value`).
    pub meta: Value,
}

fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
fn f(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(Value::as_f64).unwrap_or(0.0)
}
fn u(v: &Value, k: &str) -> u64 {
    v.get(k).and_then(Value::as_u64).unwrap_or(0)
}

impl Node {
    pub fn parse_line(line: &str) -> Result<Node> {
        let (path, json) = split_path_json(line);
        let json = json.ok_or_else(|| Error::Protocol(format!("line has no JSON: {line}")))?;
        let meta: Value = lenient_json(json)?;
        let ty = s(&meta, "type");
        let kind = match ty.as_str() {
            "item" => Kind::Item {
                item_type: s(&meta, "item_type"),
            },
            "float" => Kind::Float {
                min: f(&meta, "min"),
                max: f(&meta, "max"),
                def: f(&meta, "def"),
                unit: s(&meta, "unit"),
                shape: f(&meta, "shape"),
                inv: meta
                    .get("inv")
                    .map(|v| v.as_i64().map_or(v.as_bool().unwrap_or(false), |n| n != 0))
                    .unwrap_or(false),
                decimals: meta.get("decimals").and_then(Value::as_i64),
            },
            "enum" => Kind::Enum {
                options: meta
                    .get("options")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default(),
                def: meta.get("def").and_then(Value::as_str).map(String::from),
            },
            "action" => Kind::Action {
                action_type: s(&meta, "action_type"),
            },
            "list" => Kind::List {
                item_type: s(&meta, "item_type"),
                count: u(&meta, "count"),
                size: u(&meta, "size"),
                chunk: u(&meta, "chunk"),
            },
            "plist" => Kind::PList {
                reference: s(&meta, "ref"),
            },
            "ctrl" => Kind::Ctrl {
                reference: s(&meta, "ref"),
                src: s(&meta, "src"),
            },
            "router" => Kind::Router,
            "array" => Kind::Array,
            other => Kind::Other(other.to_string()),
        };
        Ok(Node {
            path: path.to_string(),
            desc: s(&meta, "desc"),
            kind,
            value: meta.get("value").cloned().unwrap_or(Value::Null),
            meta,
        })
    }

    /// Last path segment.
    pub fn name(&self) -> &str {
        self.path.rsplit(SEP).next().unwrap_or(&self.path)
    }

    pub fn parent_path(&self) -> Option<&str> {
        self.path.rsplit_once(SEP).map(|(p, _)| p)
    }

    /// Names starting with `_` are read-only, and so is the tuner's live level meter (`lvl`).
    pub fn is_read_only(&self) -> bool {
        self.name().starts_with('_') || self.path.eq_ignore_ascii_case(TUNER_LEVEL)
    }

    /// Serialise back to a `browse`-style line.
    pub fn to_line(&self) -> String {
        format!(
            "{}:{}",
            self.path,
            serde_json::to_string(&self.meta).unwrap_or_default()
        )
    }
}

/// Why a line's JSON did not parse, for the diagnostics log: the parser's fixed message, the key it was in and the
/// position. Never the line's text, which can hold leftover memory or a value. A key is named only when it looks
/// like a key (lower-case letters, digits and `_`); the position is in the text after any repair by `lenient_json`.
pub fn json_fault(e: &serde_json::Error, json: &str) -> String {
    use serde_json::error::Category;
    let what = match e.classify() {
        Category::Syntax | Category::Eof => {
            let m = e.to_string();
            m.split(" at line ")
                .next()
                .unwrap_or("syntax error")
                .to_string()
        }
        Category::Data => "unexpected data".into(),
        Category::Io => "read error".into(),
    };
    let key = key_at(json, e.column())
        .map(|k| format!(" in \"{k}\""))
        .unwrap_or_default();
    format!(
        "{what}{key}, column {} of {}",
        e.column(),
        json.len() // serde_json counts columns in bytes, so the length is in bytes too
    )
}

/// The top-level key whose value holds byte `col` (1-based, as serde_json counts) of `json`, when it is a plain
/// identifier.
fn key_at(json: &str, col: usize) -> Option<String> {
    let (mut in_str, mut esc, mut depth) = (false, false, 0i32);
    let (mut cur, mut last_str, mut key) = (String::new(), String::new(), None::<String>);
    for (_, c) in json
        .char_indices()
        .take_while(|&(i, _)| i < col.saturating_sub(1))
    {
        if in_str {
            match (esc, c) {
                (true, _) => esc = false,
                (false, '\\') => esc = true,
                (false, '"') => {
                    in_str = false;
                    last_str = std::mem::take(&mut cur);
                }
                _ if cur.len() <= 32 => cur.push(c),
                _ => {}
            }
            continue;
        }
        match c {
            '"' => in_str = true,
            '{' | '[' => depth += 1,
            '}' | ']' => depth -= 1,
            ':' if depth == 1 => key = Some(std::mem::take(&mut last_str)),
            _ => {}
        }
    }
    key.filter(|k| {
        !k.is_empty()
            && k.len() <= 24
            && k.chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
    })
}

#[derive(Debug, Clone, Default)]
pub struct Tree {
    nodes: Vec<Node>,
    index: HashMap<String, usize>,
    children: HashMap<String, Vec<usize>>,
    skipped: Vec<String>,
    skip_reasons: Vec<String>,
}

impl Tree {
    /// Build a tree from the text of a `browse` response frame.
    pub fn from_browse(frame: &str) -> Result<Tree> {
        let mut t = Tree::default();
        for line in split_lines(frame) {
            if line.is_empty() {
                continue;
            }
            match Node::parse_line(line) {
                Ok(n) => t.upsert(n),
                // The pedal reports leftover memory for some unused nodes (seen in the unused global controllers'
                // `src` and `lnk`), which can break the line's JSON. One such line must not lose the whole tree.
                Err(Error::Json(e)) => {
                    let (path, json) = split_path_json(line);
                    t.skipped.push(path.to_string());
                    t.skip_reasons.push(json_fault(&e, json.unwrap_or("")));
                }
                Err(e) => return Err(e),
            }
        }
        Ok(t)
    }

    /// Paths of lines the device sent that were not valid JSON and were left out of the tree (never their content).
    pub fn skipped(&self) -> &[String] {
        &self.skipped
    }

    /// Why each line in [`Tree::skipped`] did not parse, in the same order (see [`json_fault`]).
    pub fn skip_reasons(&self) -> &[String] {
        &self.skip_reasons
    }

    /// Add a node, or replace the one at the same path in place (last one wins).
    pub fn upsert(&mut self, n: Node) {
        if let Some(&i) = self.index.get(&n.path) {
            self.nodes[i] = n;
            return;
        }
        let i = self.nodes.len();
        self.index.insert(n.path.clone(), i);
        if let Some(p) = n.parent_path() {
            self.children.entry(p.to_string()).or_default().push(i);
        }
        self.nodes.push(n);
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }
    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }
    pub fn iter(&self) -> impl Iterator<Item = &Node> {
        self.nodes.iter()
    }
    pub fn get(&self, path: &str) -> Option<&Node> {
        self.index.get(path).map(|&i| &self.nodes[i])
    }
    /// The strings in a list node's value (`root\\presets`, `root\\ir_list`), an empty string for an empty slot.
    /// `None` when there is no such node or its value is not a list.
    pub fn strings(&self, path: &str) -> Option<Vec<String>> {
        let list = self.get(path)?.value.as_array()?;
        Some(
            list.iter()
                .map(|v| v.as_str().unwrap_or("").to_string())
                .collect(),
        )
    }
    /// Direct children, in device order.
    pub fn children(&self, path: &str) -> Vec<&Node> {
        self.children
            .get(path)
            .map(|v| v.iter().map(|&i| &self.nodes[i]).collect())
            .unwrap_or_default()
    }
    /// The node at `path` and everything beneath it, in device order.
    pub fn subtree<'a>(&'a self, path: &'a str) -> impl Iterator<Item = &'a Node> {
        let prefix = format!("{path}{SEP}");
        self.nodes
            .iter()
            .filter(move |n| n.path == path || n.path.starts_with(&prefix))
    }

    /// Update a node's value (and its stored JSON). Returns false if unknown.
    pub fn set_value(&mut self, path: &str, value: Value) -> bool {
        match self.index.get(path) {
            Some(&i) => {
                let n = &mut self.nodes[i];
                if let Some(o) = n.meta.as_object_mut() {
                    o.insert("value".into(), value.clone());
                }
                n.value = value;
                true
            }
            None => false,
        }
    }

    /// False for a global controller setting whose controller reports a source that is not one of its options: it was
    /// never set up and holds leftover memory, which must not be written over (`Client::assign_controller` refuses it
    /// too).
    fn controller_is_set_up(&self, path: &str) -> bool {
        if !crate::policy::is_global_controller_setting(path) {
            return true;
        }
        let src = path
            .rsplit_once(SEP)
            .and_then(|(ctl, _)| self.get(&format!("{ctl}{SEP}src")));
        src.is_some_and(|n| {
            matches!(&n.kind, Kind::Enum { options, .. }
                if n.value.as_str().is_some_and(|v| options.iter().any(|o| o == v)))
        })
    }

    /// Check that writing `value` to `path` is allowed, and return the normalised value
    /// to send (floats become JSON numbers). This is the single safety gate for every
    /// write path (simulator, CLI, desktop app). It never allows: unknown or read-only
    /// (`_name`) nodes, anything under `root\sys` or `root\presets`, list/plist/action/
    /// router/ctrl/array nodes, floats outside `min..=max` or non-finite, enum values
    /// that are not in `options`.
    pub fn validate_write(&self, path: &str, value: &Value) -> Result<Value> {
        let reject = |why: &str| Err(Error::Rejected(format!("{path}: {why}")));
        if is_protected_path(path) {
            return reject("this part of the device is protected");
        }
        let node = self
            .get(path)
            .ok_or_else(|| Error::NotFound(path.to_string()))?;
        if node.is_read_only() {
            return reject("read-only");
        }
        if !self.controller_is_set_up(path) {
            return reject("this controller has not been set up, set it up in VoidX first");
        }
        match &node.kind {
            Kind::Float { min, max, .. } => {
                let x = value
                    .as_f64()
                    .or_else(|| value.as_str().and_then(|s| s.trim().parse().ok()))
                    .filter(|x| x.is_finite());
                match x {
                    None => reject("not a finite number"),
                    Some(x) if x < *min || x > *max => {
                        reject(&format!("{x} is outside {min}..{max}"))
                    }
                    Some(x) => Ok(serde_json::json!(x)),
                }
            }
            Kind::Enum { options, .. } => match value.as_str() {
                Some(s) if options.iter().any(|o| o == s) => Ok(value.clone()),
                _ => reject("not one of the allowed options"),
            },
            // Only plain value items are writable. Structural items (blocks, folders, modules,
            // assigns, the master/NAM pickers…) are never written by value.
            Kind::Item { item_type } if item_type == "color" => match value.as_str() {
                Some(s) if s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit()) => {
                    Ok(value.clone())
                }
                _ => reject("a colour must be six hexadecimal digits"),
            },
            Kind::Item { item_type } if WRITABLE_ITEM_TYPES.contains(&item_type.as_str()) => {
                if matches!(value, Value::String(_) | Value::Number(_) | Value::Bool(_)) {
                    Ok(value.clone())
                } else {
                    reject("unsupported value type")
                }
            }
            Kind::Item { .. } => reject("this item type cannot be written"),
            _ => reject("this node type cannot be written"),
        }
    }

    /// Apply a `read`/`write` response (`path:{"value":…}` lines).
    /// Returns the nodes whose value actually changed, with their new values.
    pub fn apply_values_changes(&mut self, frame: &str) -> Result<Vec<(String, Value)>> {
        let mut changed = Vec::new();
        for line in crate::frame::split_records(frame) {
            let (path, json) = split_path_json(line);
            let Some(json) = json else { continue };
            // A line of leftover bytes (see `from_browse`) is skipped rather than failing the whole refresh.
            let Ok(v) = lenient_json(json) else { continue };
            if let Some(val) = v.get("value") {
                if self.get(path).map(|n| &n.value) != Some(val)
                    && self.set_value(path, val.clone())
                {
                    changed.push((path.to_string(), val.clone()));
                }
            }
        }
        Ok(changed)
    }
}

/// `item_type`s that hold a plain value and may be written (outside the protected paths).
const WRITABLE_ITEM_TYPES: [&str; 2] = ["string", "color"];

/// The tuner level meter is read-only although its name has no underscore.
pub const TUNER_LEVEL: &str = "root\\settings\\tuner\\tuner\\lvl";

/// Paths that must never be written: system settings (password, key, wifi, licence…)
/// and preset slot storage.
pub fn is_protected_path(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    ["root\\sys", "root\\presets"]
        .iter()
        .any(|b| p == *b || p.starts_with(&format!("{b}\\")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const FX: &str = include_str!("../../../tests/fixtures/pro_tree.txt");
    fn tree() -> Tree {
        Tree::from_browse(FX).unwrap()
    }
    fn is_rejected(r: Result<Value>) -> bool {
        matches!(r, Err(Error::Rejected(_)))
    }
    const GATE: &str = "root\\app\\gate\\threshold";

    #[test]
    fn a_line_of_leftover_bytes_is_skipped_by_path_without_losing_the_rest() {
        let frame = "root\\a:{\"type\":\"float\",\"value\":1}\r\nroot\\b\\src:{\"value\":\"x\"y\",\"type\":\"enum\"}\r\nroot\\c:{\"type\":\"float\",\"value\":2}";
        let mut t = Tree::from_browse(frame).unwrap();
        assert_eq!(t.len(), 2);
        assert_eq!(t.skipped(), ["root\\b\\src"]);
        // the parser's column is in bytes: a multibyte character before the break does not move the key past it
        let t2 = Tree::from_browse(
            "root\\d:{\"desc\":\"\u{fffd}\u{fffd}\u{fffd}\u{fffd}\u{fffd}\",\"value\":\"x\"y\",\"bad\":1}",
        )
        .unwrap();
        assert_eq!(t2.skip_reasons().len(), 1);
        assert!(
            t2.skip_reasons()[0].contains("in \"value\""),
            "{:?}",
            t2.skip_reasons()
        );
        // why it was skipped is said without its text
        assert_eq!(
            t.skip_reasons(),
            ["expected `,` or `}` in \"value\", column 13 of 29"]
        );
        // a read response with a bad line still applies the good ones
        let ch = t
            .apply_values_changes("root\\b\\src:{\"value\":\"x\"y\"}\r\nroot\\a:{\"value\":5}")
            .unwrap();
        assert_eq!(ch, vec![("root\\a".to_string(), json!(5))]);
        // a line with no JSON at all is still an error
        assert!(Tree::from_browse("root\\a").is_err());
    }

    #[test]
    fn accepts_in_range_float_and_normalises_strings() {
        let t = tree();
        let Kind::Float { min, max, .. } = t.get(GATE).unwrap().kind else {
            panic!()
        };
        let mid = (min + max) / 2.0;
        assert_eq!(t.validate_write(GATE, &json!(mid)).unwrap(), json!(mid));
        assert_eq!(t.validate_write(GATE, &json!(min)).unwrap(), json!(min));
        assert_eq!(t.validate_write(GATE, &json!(max)).unwrap(), json!(max));
        assert_eq!(
            t.validate_write(GATE, &json!(format!("{mid}"))).unwrap(),
            json!(mid)
        );
    }

    #[test]
    fn a_controller_that_was_never_set_up_is_not_written() {
        let t = tree();
        let (ok, stale) = ("root\\settings\\misc\\ctl3", "root\\settings\\misc\\ctl4");
        assert!(t
            .validate_write(&format!("{ok}\\src"), &json!("Ctrl"))
            .is_ok());
        assert!(t
            .validate_write(&format!("{ok}\\opt1_address"), &json!(40))
            .is_ok());
        for (leaf, v) in [
            ("src", json!("MIDI CC")),
            ("lrn", json!("ON")),
            ("opt1_address", json!(40)),
        ] {
            assert!(is_rejected(
                t.validate_write(&format!("{stale}\\{leaf}"), &v)
            ));
        }
    }

    #[test]
    fn rejects_bad_floats() {
        let t = tree();
        let Kind::Float { min, max, .. } = t.get(GATE).unwrap().kind else {
            panic!()
        };
        for v in [
            json!(max + 1.0),
            json!(min - 1.0),
            json!("NaN"),
            json!("inf"),
            json!("x"),
            json!(null),
            json!([1]),
        ] {
            assert!(is_rejected(t.validate_write(GATE, &v)), "{v}");
        }
    }

    #[test]
    fn enum_options_only() {
        let t = tree();
        assert!(t
            .validate_write("root\\usb\\mode", &json!("STANDARD"))
            .is_ok());
        assert!(is_rejected(
            t.validate_write("root\\usb\\mode", &json!("NOPE"))
        ));
        assert!(is_rejected(t.validate_write("root\\usb\\mode", &json!(1))));
        assert!(t
            .validate_write("root\\app\\gate\\on_off", &json!("ON"))
            .is_ok());
    }

    #[test]
    fn rejects_unknown_read_only_protected_and_structural_nodes() {
        let t = tree();
        assert!(matches!(
            t.validate_write("root\\nope", &json!(1)),
            Err(Error::NotFound(_))
        ));
        assert!(is_rejected(
            t.validate_write("root\\usb\\_volume", &json!(0))
        ));
        assert!(is_rejected(
            t.validate_write("root\\sys\\_name", &json!("x"))
        ));
        assert!(is_rejected(t.validate_write("root\\presets", &json!([]))));
        assert!(is_rejected(
            t.validate_write("root\\app\\router", &json!([]))
        ));
        assert!(is_rejected(
            t.validate_write("root\\app\\preset", &json!("x"))
        ));
        let mut checked = 0;
        for n in t.iter() {
            let bad_kind = matches!(
                n.kind,
                Kind::List { .. }
                    | Kind::PList { .. }
                    | Kind::Action { .. }
                    | Kind::Router
                    | Kind::Ctrl { .. }
                    | Kind::Array
            );
            if bad_kind || is_protected_path(&n.path) {
                checked += 1;
                for v in [json!("ON"), json!(0), json!([]), json!("idle")] {
                    assert!(t.validate_write(&n.path, &v).is_err(), "{}", n.path);
                }
            }
        }
        assert!(checked > 20);
    }

    #[test]
    fn structural_items_are_not_writable_but_plain_ones_are() {
        let t = tree();
        for p in [
            "root\\app\\gate",
            "root\\app\\output",
            "root\\app",
            "root\\settings",
        ] {
            assert!(is_rejected(t.validate_write(p, &json!("x"))), "{p}");
        }
        assert!(t
            .validate_write("root\\app\\output\\pst\\color", &json!("FF0000"))
            .is_ok());
        for bad in [json!("#FF0000"), json!("red"), json!(12), json!("")] {
            assert!(is_rejected(
                t.validate_write("root\\app\\output\\pst\\color", &bad)
            ));
        }
    }

    #[test]
    fn protected_path_matching() {
        assert!(is_protected_path("root\\sys"));
        assert!(is_protected_path("root\\sys\\wifi\\pass"));
        assert!(is_protected_path("ROOT\\SYS\\key"));
        assert!(is_protected_path("root\\presets\\x"));
        assert!(!is_protected_path("root\\system"));
        assert!(!is_protected_path("root\\app\\sys"));
    }

    #[test]
    fn unknown_node_types_and_arrays_parse() {
        let a = Node::parse_line("root\\a:{\"type\":\"array\",\"value\":[]}").unwrap();
        assert_eq!(a.kind, Kind::Array);
        let o = Node::parse_line("root\\b:{\"type\":\"weird\",\"value\":1}").unwrap();
        assert_eq!(o.kind, Kind::Other("weird".into()));
    }

    #[test]
    fn tree_basics_and_blank_lines() {
        let mut t = Tree::from_browse("\r\nroot\\a:{\"type\":\"array\",\"value\":1}\r\n").unwrap();
        assert!(!t.is_empty());
        assert_eq!(t.len(), 1);
        assert!(!t.set_value("root\\nope", json!(1)));
        assert!(Tree::default().is_empty());
        // a response line for an unknown path changes nothing; one without JSON is skipped
        assert!(t
            .apply_values_changes("root\\zzz:{\"value\":3}\r\nroot\\a")
            .unwrap()
            .is_empty());
    }

    #[test]
    fn unwritable_items_and_values_are_rejected() {
        let t = tree();
        // a structural item (block) and a non-item/float/enum node
        assert!(is_rejected(
            t.validate_write("root\\app\\gate", &json!("x"))
        ));
        assert!(is_rejected(
            t.validate_write("root\\app\\router", &json!("x"))
        ));
        let t2 = Tree::from_browse(
            "root\\app\\s:{\"type\":\"item\",\"item_type\":\"string\",\"value\":\"a\"}",
        )
        .unwrap();
        assert!(is_rejected(t2.validate_write("root\\app\\s", &json!([1]))));
        assert!(t2.validate_write("root\\app\\s", &json!("b")).is_ok());
    }
}
