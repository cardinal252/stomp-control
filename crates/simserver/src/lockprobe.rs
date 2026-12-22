//! `--lock-probe PASSWORD`: learn how VoidX sets and uses the pedal's lock password against the fake pedal,
//! without ever logging a secret. PASSWORD is a THROWAWAY one typed into VoidX for this capture only.
//!
//! - A write to `root\sys\pwd` or `root\sys\key` is logged as its shape (length, characters) and which of a few
//!   guessed recipes built from PASSWORD it equals, never the value.
//! - Each session starts like firmware 2.5.3: every reply begins with `token <16 hex> n` until a `token` line comes.
//!   VoidX sends one before every request (captured 2026-12-22), each logged the same way (recipes may also use
//!   the challenge, the stored password, and a digest cut to the token's length). While the fake holds a password,
//!   tokens are answered `n` until one matches a recipe, then `y` for the rest of the session.

use sha2::{Digest, Sha256, Sha512};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// Mixed into the password by `Security::generateHash` (protocol.md, from the Mini Stomp-X library).
const SALT: &str = "voidxdevteam";

/// The nodes whose writes are probed.
pub fn is_probed_path(path: &str) -> bool {
    ["root\\sys\\pwd", "root\\sys\\key"]
        .iter()
        .any(|p| path.eq_ignore_ascii_case(p))
}

/// A fresh per-session challenge: 16 uppercase hex digits, like the pedal's token line.
pub fn new_nonce() -> String {
    static N: AtomicU64 = AtomicU64::new(0);
    let t = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let h = Sha256::digest(format!("{t}:{}", N.fetch_add(1, Ordering::Relaxed)));
    h[..8].iter().map(|b| format!("{b:02X}")).collect()
}

/// The line that starts every reply while a session is locked.
pub fn challenge_line(nonce: &str) -> String {
    format!("token {nonce} n")
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn sha(s: &str) -> String {
    hex(&Sha256::digest(s))
}

/// The digests tried for every recipe: (name, function).
type Hash = (&'static str, fn(&str) -> String);
const HASHES: [Hash; 4] = [
    ("md5", |s| hex(&md5::Md5::digest(s))),
    ("sha1", |s| hex(&sha1::Sha1::digest(s))),
    ("sha256", sha),
    ("sha512", |s| hex(&Sha512::digest(s))),
];

/// Length and character class of a value, never the value.
pub fn shape(v: &str) -> String {
    let n = v.chars().count();
    let class = if v.is_empty() {
        "empty"
    } else if v.bytes().all(|b| b.is_ascii_hexdigit()) {
        if v.bytes().any(|b| b.is_ascii_lowercase()) && v.bytes().any(|b| b.is_ascii_uppercase()) {
            "hex, mixed case"
        } else if v.bytes().any(|b| b.is_ascii_uppercase()) {
            "hex, upper case"
        } else {
            "hex"
        }
    } else if v.bytes().all(|b| b.is_ascii_alphanumeric()) {
        "letters and digits"
    } else if v.bytes().all(|b| b.is_ascii_graphic()) {
        "printable ASCII"
    } else {
        "other characters"
    };
    format!("{n} chars, {class}")
}

/// Which guessed recipes, built from each of `passwords` (label, password) and (for a token) the session's
/// challenge, equal `value` (hex compared without case), or begin with it when `value` is a shortened hex digest
/// of 8 or more characters. Names only.
pub fn matches(value: &str, passwords: &[(&str, &str)], nonce: Option<&str>) -> Vec<String> {
    let mut inputs: Vec<(String, String)> = Vec::new();
    for (label, pw) in passwords {
        inputs.push((label.to_string(), pw.to_string()));
        inputs.push((format!("{label}+salt"), format!("{pw}{SALT}")));
        inputs.push((format!("salt+{label}"), format!("{SALT}{pw}")));
    }
    let mut c: Vec<(String, String)> = passwords
        .iter()
        .map(|(l, p)| (l.to_string(), p.to_string()))
        .collect();
    for (name, input) in &inputs {
        for (h, f) in HASHES {
            c.push((format!("{h}({name})"), f(input)));
        }
    }
    if let Some(n) = nonce {
        let base = c.clone();
        for (name, v) in base {
            for (h, f) in HASHES {
                c.push((format!("{h}({name} then token)"), f(&format!("{v}{n}"))));
                c.push((format!("{h}(token then {name})"), f(&format!("{n}{v}"))));
            }
        }
    }
    let short = value.len() >= 8 && value.bytes().all(|b| b.is_ascii_hexdigit());
    let k = value.len();
    c.into_iter()
        .filter_map(|(name, v)| {
            if v.eq_ignore_ascii_case(value) {
                Some(name)
            } else if short && v.len() > k && v[..k].eq_ignore_ascii_case(value) {
                Some(format!("{name}, first {k} chars"))
            } else if short && v.len() > k && v[v.len() - k..].eq_ignore_ascii_case(value) {
                Some(format!("{name}, last {k} chars"))
            } else {
                None
            }
        })
        .collect()
}

/// The log line for a probed value: where it came from, its shape and the recipes it matches.
pub fn describe(
    what: &str,
    value: &str,
    passwords: &[(&str, &str)],
    nonce: Option<&str>,
) -> String {
    let m = matches(value, passwords, nonce);
    format!(
        "?? LOCK PROBE {what}: {}; matches {}",
        shape(value),
        if m.is_empty() {
            "none of the guesses".into()
        } else {
            m.join(", ")
        }
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shapes_say_length_and_characters_only() {
        assert_eq!(shape(""), "0 chars, empty");
        assert_eq!(shape("a07f"), "4 chars, hex");
        assert_eq!(shape("A07F"), "4 chars, hex, upper case");
        assert_eq!(shape("A07f"), "4 chars, hex, mixed case");
        assert_eq!(shape("hunter2x"), "8 chars, letters and digits");
        assert_eq!(shape("pass word"), "9 chars, other characters");
        assert_eq!(shape("p@ss!"), "5 chars, printable ASCII");
    }

    #[test]
    fn recipes_are_recognised_and_never_echoed() {
        let pw = "throwaway1";
        let n = "A07F00112233BEEF";
        let p = [("password", pw)];
        assert_eq!(matches(pw, &p, None), ["password"]);
        assert_eq!(
            matches(&sha(pw).to_uppercase(), &p, None),
            ["sha256(password)"]
        );
        assert_eq!(
            matches(&sha(pw)[..16].to_uppercase(), &p, None),
            ["sha256(password), first 16 chars"]
        );
        assert_eq!(
            matches(&sha(&format!("{SALT}{pw}")), &p, None),
            ["sha256(salt+password)"]
        );
        let tok = sha(&format!("{}{n}", sha(&format!("{pw}{SALT}"))));
        assert_eq!(
            matches(&tok, &p, Some(n)),
            ["sha256(sha256(password+salt) then token)"]
        );
        assert!(matches("nothing", &p, Some(n)).is_empty());
        let m5 = hex(&md5::Md5::digest(format!("{pw}{SALT}")));
        assert_eq!(
            matches(&m5[16..], &p, None),
            ["md5(password+salt), last 16 chars"]
        );
        let s1 = hex(&sha1::Sha1::digest(pw));
        assert_eq!(matches(&s1, &p, None), ["sha1(password)"]);
        let d = describe("token", &tok, &p, Some(n));
        assert!(
            d.contains("64 chars, hex") && !d.contains(&tok) && !d.contains(pw),
            "{d}"
        );
        assert!(describe("x", "zz", &p, None).ends_with("none of the guesses"));
    }

    #[test]
    fn challenges_look_like_the_pedals_and_differ() {
        let (a, b) = (new_nonce(), new_nonce());
        assert_eq!(a.len(), 16);
        assert!(a
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_lowercase()));
        assert_ne!(a, b);
        assert_eq!(challenge_line("AB"), "token AB n");
        assert!(is_probed_path("root\\sys\\PWD") && is_probed_path("root\\sys\\key"));
        assert!(!is_probed_path("root\\sys\\wifi\\password"));
    }
}
