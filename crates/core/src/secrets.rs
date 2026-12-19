//! What must never be shown, logged or sent to the UI: the licence, the key, the password, anything under
//! `root\sys\wifi`, and (except masked) the device id. Every program in the workspace asks here.

/// Nodes whose values never leave the program that read them.
const SECRET: [&str; 4] = [
    "root\\sys\\key",
    "root\\sys\\pwd",
    "root\\sys\\_license",
    "root\\sys\\wifi",
];

/// The device id: shown only through [`mask_id`].
pub const ID_PATH: &str = "root\\sys\\_id";

/// Is `path` one of the secret nodes, or under one (case ignored)?
pub fn is_secret_path(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    SECRET.iter().any(|s| {
        p.strip_prefix(s)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('\\'))
    })
}

/// Is `path` the device id (case ignored)?
pub fn is_id_path(path: &str) -> bool {
    path.eq_ignore_ascii_case(ID_PATH)
}

/// Does this text (a request, a reply, an error) mention a secret node or the device id? Also catches paths
/// written JSON-escaped (`root\\sys\\key`). For logs, where the whole line is dropped.
pub fn mentions_secret(text: &str) -> bool {
    let t = text.to_ascii_lowercase().replace("\\\\", "\\");
    SECRET.iter().chain([&ID_PATH]).any(|s| t.contains(s))
}

/// The device id with only its last four characters showing (never a byte slice, so any text is safe).
pub fn mask_id(id: &str) -> String {
    let n = id.chars().count();
    if n == 0 {
        return String::new();
    }
    format!(
        "•••• {}",
        id.chars().skip(n.saturating_sub(4)).collect::<String>()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_paths_are_the_nodes_and_what_is_under_them() {
        for p in [
            "root\\sys\\key",
            "ROOT\\SYS\\Pwd",
            "root\\sys\\_license",
            "root\\sys\\wifi",
            "root\\sys\\wifi\\password",
            "root\\sys\\WiFi\\ssid",
        ] {
            assert!(is_secret_path(p), "{p}");
        }
        for p in [
            "root\\sys",
            "root\\sys\\_id",
            "root\\sys\\_name",
            "root\\sys\\keyboard",
            "root\\sys\\wifix",
            "root\\app\\key",
        ] {
            assert!(!is_secret_path(p), "{p}");
        }
        assert!(is_id_path("ROOT\\SYS\\_ID"));
        assert!(!is_id_path("root\\sys\\_id2"));
    }

    #[test]
    fn text_that_mentions_a_secret_or_the_id_is_caught_escaped_or_not() {
        for t in [
            "read root\\sys\\key",
            "write root\\sys\\wifi\\password:{\"value\":\"x\"}",
            "root\\sys\\_ID:{\"value\":\"abc\"}",
            "{\"ref\":\"root\\\\sys\\\\pwd\"}",
            "error at ROOT\\SYS\\_LICENSE",
        ] {
            assert!(mentions_secret(t), "{t}");
        }
        for t in [
            "browse root",
            "read root\\sys\\_name",
            "write root\\app\\gate\\on_off:{}",
        ] {
            assert!(!mentions_secret(t), "{t}");
        }
    }

    #[test]
    fn ids_are_masked_to_their_last_four_characters() {
        assert_eq!(mask_id(""), "");
        assert_eq!(mask_id("ab"), "•••• ab");
        assert_eq!(mask_id("abcdef123"), "•••• f123");
        assert_eq!(mask_id("héllo wörld"), "•••• örld");
    }
}
