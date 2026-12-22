//! `stompsim`: a fake StompStation PRO on localhost TCP that LOGS every request.
//!
//! Point VoidX at it (mDNS announce, see docs/capture.md), edit things in VoidX, and read
//! the log to learn the exact wire requests. Unlike `SimDevice` it is deliberately permissive:
//! any `write` to an existing node is accepted so VoidX's UI keeps working, and unknown verbs
//! (`dread`, `list`, `upd`…; `dwrite` to the model and IR lists is acknowledged) are logged loudly and answered with an empty frame.

mod lockprobe;

use serde_json::{json, Value};
use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use stomp_core::frame::{
    encode, lenient_json, split_lines, split_path_json, split_records, FrameReader,
};
use stomp_core::net::TcpTransport;
use stomp_core::{Transport, Tree};

const FIXTURE: &str = include_str!("../../../tests/fixtures/pro_tree.txt");
/// What a real pedal in update mode answers to `browse root` (read over USB 2026-12-08; identity, key and Wi-Fi
/// values replaced with fake ones). `--update-mode` serves it so VoidX offers its firmware update.
const UPDATE_MODE_FIXTURE: &str = include_str!("../../../tests/fixtures/pro_update_mode_tree.txt");

/// `--log-all`: also log reads and browses, which are skipped by default because VoidX sends so many.
static LOG_ALL: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// `--supd-reply TEXT`: what the fake answers to `supd N`, `{}` standing for the request's argument. Unset means no
/// answer. The real pedal's answer is not known yet; this lets a guess be tried against VoidX without a pedal.
static SUPD_REPLY: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// `--supd-only` (with `--forward`): `supd` goes to the real pedal and its answer is logged, but any `upd` (the data)
/// is not forwarded and ends the session, so nothing is flashed.
static SUPD_ONLY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

struct Shared {
    tree: Mutex<Tree>,
    log: Mutex<std::fs::File>,
    /// `--lock-probe PASSWORD` (a throwaway one): see [`lockprobe`].
    probe: Option<String>,
    /// `--save-tokens FILE` (with `--lock-probe` only): every token VoidX sends, raw, for offline analysis. Only
    /// for a throwaway password; the one exception to "token values are never logged".
    tokens: Option<Mutex<std::fs::File>>,
}

/// The time of day (UTC) as the log writes it.
fn now_stamp() -> String {
    let d = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let s = d.as_secs() % 86_400;
    format!(
        "{:02}:{:02}:{:02}.{:03}Z",
        s / 3600,
        (s / 60) % 60,
        s % 60,
        d.subsec_millis()
    )
}

impl Shared {
    fn log(&self, msg: &str) {
        let line = format!("{} {msg}", now_stamp());
        println!("{line}");
        if let Ok(mut f) = self.log.lock() {
            let _ = writeln!(f, "{line}");
        }
    }
}

fn clip(s: &str, n: usize) -> String {
    let e = s.escape_debug().to_string();
    let total = e.chars().count();
    if total <= n {
        e
    } else {
        format!(
            "{}…(+{} chars)",
            e.chars().take(n).collect::<String>(),
            total - n
        )
    }
}

/// Firmware update requests (`supd` start, `upd` data) are logged as their shape, not their bytes: the verb, the
/// whole length and the first 200 characters (the start request is JSON and short; a data chunk is long and is
/// vendor material that must not fill the log). `None` for any other line.
fn describe_update(line: &str) -> Option<String> {
    let verb = ["supd", "upd"]
        .into_iter()
        .find(|v| line.strip_prefix(v).is_some_and(|r| r.starts_with(' ')))?;
    Some(format!(
        "FWUPDATE {verb}: {} chars, starts {}",
        line.chars().count(),
        clip(line.get(verb.len() + 1..).unwrap_or(""), 200)
    ))
}

/// What the log shows for a request line.
fn rx_text(line: &str) -> String {
    describe_update(line).unwrap_or_else(|| clip(line, 4000))
}

/// Handle one request line; returns response lines.
fn handle_line(sh: &Shared, line: &str) -> Vec<String> {
    let mut tree = sh.tree.lock().unwrap();
    let Some((verb, rest)) = line.split_once(' ') else {
        sh.log(&format!("!! MALFORMED line: {}", clip_safe(line, 300)));
        return vec![];
    };
    match verb {
        "browse" => tree.subtree(rest).map(|n| n.to_line()).collect(),
        "read" => tree
            .subtree(rest)
            .map(|n| format!("{}:{}", n.path, json!({ "value": n.value })))
            .collect(),
        "write" => {
            let (path, body) = split_path_json(rest);
            let value: Option<Value> = body
                .and_then(|b| lenient_json(b).ok())
                .and_then(|v| v.get("value").cloned());
            let kind = tree.get(path).map(|n| {
                n.meta
                    .get("type")
                    .and_then(Value::as_str)
                    .unwrap_or("?")
                    .to_string()
            });
            match (kind, value) {
                (Some(k), Some(v)) => {
                    let shown = if touches_system(path) {
                        REDACTED.to_string()
                    } else {
                        clip(&v.to_string(), 2000)
                    };
                    sh.log(&format!(">> WRITE [{k}] {path} = {shown}"));
                    if let (Some(pw), Some(text)) = (&sh.probe, v.as_str()) {
                        if lockprobe::is_probed_path(path) {
                            let p = [("test password", pw.as_str())];
                            sh.log(&lockprobe::describe(path, text, &p, None));
                        }
                    }
                    tree.set_value(path, v.clone());
                    vec![format!("{path}:{}", json!({ "value": v }))]
                }
                (None, _) => {
                    sh.log(&format!(
                        "!! WRITE to UNKNOWN node {path}: {}",
                        clip_safe(line, 500)
                    ));
                    vec![]
                }
                (_, None) => {
                    sh.log(&format!(
                        "!! WRITE with no value {path}: {}",
                        clip_safe(line, 500)
                    ));
                    vec![]
                }
            }
        }
        "dwrite" => {
            let (path, body) = split_path_json(rest);
            match stomp_core::sim::model_dwrite(&mut tree, path, body) {
                Some(ack) => {
                    sh.log(&format!(
                        ">> DWRITE {path} {}",
                        clip(body.unwrap_or(""), 400)
                    ));
                    vec![format!("dwrite {ack}")]
                }
                None => {
                    sh.log(&format!(
                        "!! UNHANDLED dwrite (not a model or IR list): {}",
                        clip_safe(line, 3000)
                    ));
                    vec![]
                }
            }
        }
        "supd" | "upd" => {
            // the real answers are unknown (firmware-update-capture.md, stage 1): unanswered unless `--supd-reply` guesses one
            sh.log(&format!(
                "!! UNHANDLED {}",
                describe_update(line).unwrap_or_default()
            ));
            match (verb, SUPD_REPLY.get()) {
                ("supd", Some(r)) => {
                    sh.log(&format!(">> guessed reply to supd: {}", clip(r, 200)));
                    vec![r.replace("{}", rest)]
                }
                _ => vec![],
            }
        }
        "token" => {
            if sh.probe.is_none() {
                sh.log(&format!(">> TOKEN ({} chars)", rest.chars().count())); // the probe logs its own
            }
            vec![format!("{line} y")]
        }
        other => {
            sh.log(&format!(
                "!! UNHANDLED verb '{other}': {}",
                clip_safe(line, 3000)
            ));
            vec![]
        }
    }
}

fn serve(sh: Arc<Shared>, mut stream: TcpStream) {
    let peer = stream
        .peer_addr()
        .map(|p| p.to_string())
        .unwrap_or_default();
    let mut reader = FrameReader::new();
    let mut buf = [0u8; 8192];
    let mut announced = false;
    // `--lock-probe`: every reply is led by a challenge until a `token` line comes; while a password is stored,
    // tokens are answered `n` until one matches a recipe of it (lockprobe.rs)
    let nonce = sh.probe.as_ref().map(|_| lockprobe::new_nonce());
    let mut locked = nonce.is_some();
    let mut logged_in = false;
    let mut last_note = String::new();
    let mut last_token = String::new(); // kept in memory only, never logged
    loop {
        let n = match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        let Ok(frames) = reader.push(&buf[..n]) else {
            break;
        };
        for frame in frames {
            if !announced {
                sh.log(&format!("== session from {peer}"));
                announced = true;
            }
            let lines = split_lines(&frame);
            let quiet = !LOG_ALL.load(std::sync::atomic::Ordering::Relaxed)
                && lines.iter().all(|l| {
                    l.starts_with("read ")
                        || l.starts_with("browse ")
                        || (sh.probe.is_some() && l.starts_with("token "))
                });
            if !quiet {
                for l in &lines {
                    sh.log(&format!("RX {}", redact(l)));
                }
            } else if sh.probe.is_some() {
                // a read of the system area may be how VoidX checks the password: show the path (a read carries no value)
                for l in lines.iter().filter(|l| is_system_read(l)) {
                    sh.log(&format!("RX {}", l.chars().take(200).collect::<String>()));
                }
            }
            let stored = stored_password(&sh);
            if let (Some(pw), Some(n)) = (&sh.probe, &nonce) {
                let mut pws = vec![("test password", pw.as_str())];
                if !stored.is_empty() {
                    pws.push(("stored password", stored.as_str()));
                }
                for t in lines.iter().filter_map(|l| l.strip_prefix("token ")) {
                    locked = false;
                    let mut d = lockprobe::describe("token", t, &pws, Some(n));
                    d.push_str(if *t == last_token {
                        "; same value as the last token"
                    } else {
                        "; a new value"
                    });
                    last_token = t.to_string();
                    if let Some(f) = &sh.tokens {
                        if let Ok(mut f) = f.lock() {
                            let _ = writeln!(
                                f,
                                "{} stored={} {t}",
                                now_stamp(),
                                if stored.is_empty() { "no" } else { "yes" }
                            );
                        }
                    }
                    if !stored.is_empty()
                        && !logged_in
                        && !lockprobe::matches(t, &pws, Some(n)).is_empty()
                    {
                        logged_in = true;
                        sh.log("?? LOCK PROBE: that token matches a recipe: logged in, tokens answered y from now on");
                    }
                    if d != last_note {
                        sh.log(&d); // only when the shape or matches change: VoidX sends one with every poll
                        last_note = d;
                    }
                }
            }
            let refuse = sh.probe.is_some() && !stored.is_empty() && !logged_in;
            let mut resp: Vec<String> = lines
                .iter()
                .flat_map(|l| handle_line(&sh, l))
                .map(|r| match r.strip_suffix(" y") {
                    Some(t) if refuse && t.starts_with("token ") => format!("{t} n"),
                    _ => r,
                })
                .collect();
            if let (true, Some(n)) = (locked, &nonce) {
                resp.insert(0, lockprobe::challenge_line(n));
            }
            if !quiet && !resp.is_empty() {
                sh.log(&format!(
                    "TX {} line(s), first: {}",
                    resp.len(),
                    clip_safe(&resp[0], 160)
                ));
            }
            if stream.write_all(&encode(&[resp.join("\r\n")])).is_err() {
                return;
            }
        }
    }
    if announced {
        sh.log(&format!("== session closed {peer}"));
    }
}

/// A `read` or `browse` of a path in the system area, other than the whole tree (VoidX polls `read root`).
fn is_system_read(line: &str) -> bool {
    ["read ", "browse "].iter().any(|v| {
        line.strip_prefix(v)
            .is_some_and(|p| p.to_ascii_lowercase().starts_with("root\\sys") && !p.contains(':'))
    })
}

/// The password the fake pedal holds now (empty when none is set).
fn stored_password(sh: &Shared) -> String {
    sh.tree
        .lock()
        .unwrap()
        .get("root\\sys\\pwd")
        .and_then(|n| n.value.as_str().map(str::to_string))
        .unwrap_or_default()
}

/// Does this text touch the system area (Wi-Fi name and password, licence key, device id)? Wider than
/// [`stomp_core::secrets::mentions_secret`] on purpose: a capture only needs the shape of these requests.
fn touches_system(text: &str) -> bool {
    let t = text.to_ascii_lowercase();
    stomp_core::secrets::mentions_secret(text)
        || t.contains("root\\sys")
        || t.contains("root\\\\sys")
}

const REDACTED: &str = "<redacted: system area>";

/// What the log shows for a request line, in both modes: nothing from the system area, the session token
/// as its length only, firmware data as its shape.
fn redact(line: &str) -> String {
    if touches_system(line) {
        REDACTED.into()
    } else if let Some(token) = line.strip_prefix("token ") {
        // a reply ends in the pedal's verdict, ` y` or ` n`: keep it, it is not secret
        match token.rsplit_once(' ') {
            Some((t, v @ ("y" | "n"))) => format!("token <{} chars> {v}", t.chars().count()),
            _ => format!("token <{} chars>", token.chars().count()),
        }
    } else {
        rx_text(line)
    }
}

/// `clip`, unless the text touches the system area.
fn clip_safe(s: &str, n: usize) -> String {
    if touches_system(s) {
        REDACTED.into()
    } else {
        clip(s, n)
    }
}

/// A request that touches the system area, for the proxy's log: its verb and, for a write, the path; for the lock
/// password also the value's shape (length and kind of characters). Never a value.
fn describe_system(line: &str) -> String {
    let (verb, rest) = line.split_once(' ').unwrap_or((line, ""));
    if verb != "write" {
        let known = verb.len() <= 12 && verb.bytes().all(|b| b.is_ascii_alphabetic());
        return format!("{} {REDACTED}", if known { verb } else { "?" });
    }
    let (path, _) = split_path_json(rest);
    match password_state(rest) {
        Some(state) => format!("write {path} = <{state}>"),
        None => format!("write {path} = {REDACTED}"),
    }
}

/// What a `root\\sys\\pwd:{...}` record in `text` says, as a shape: never the value or an error's text.
fn password_state(text: &str) -> Option<String> {
    let record = split_records(text)
        .into_iter()
        .find(|r| split_path_json(r).0.eq_ignore_ascii_case("root\\sys\\pwd"))?;
    let v = split_path_json(record).1.and_then(|j| lenient_json(j).ok());
    Some(match v {
        Some(v) if v.get("error").is_some() => "an error".into(),
        Some(v) => match v.get("value").and_then(Value::as_str) {
            Some(p) => lockprobe::shape(p),
            None => "no text value".into(),
        },
        None => "unreadable".into(),
    })
}

/// `--save-tokens` with the proxy: append the token lines of one message, raw, with the time and who sent them.
/// Nothing else from the message is written. Throwaway password only (docs/capture.md).
fn save_tokens(sh: &Shared, who: &str, text: &[&str]) {
    let Some(Ok(mut f)) = sh.tokens.as_ref().map(|f| f.lock()) else {
        return;
    };
    for t in text.iter().filter_map(|l| l.strip_prefix("token ")) {
        let _ = writeln!(f, "{} {who} {t}", now_stamp());
    }
}

/// The pedal's verdict in a reply's token line: "y", "n", or "no token line".
fn token_verdict(resp: &str) -> &'static str {
    let first = resp.split("\r\n").next().unwrap_or("");
    match first
        .strip_prefix("token ")
        .and_then(|t| t.rsplit_once(' '))
    {
        Some((_, "y")) => "y",
        Some((_, "n")) => "n",
        Some(_) => "another token line",
        None => "no token line",
    }
}

/// Recording proxy (`--forward HOST:PORT`): everything VoidX sends goes to the REAL pedal unchanged and
/// the pedal's answer goes back, so VoidX behaves normally while the exact requests (and the first line of
/// each answer) are logged. It writes to the real pedal whatever VoidX asks: use it only for what the user
/// would do in VoidX anyway.
fn serve_forward(
    sh: Arc<Shared>,
    mut stream: TcpStream,
    fwd: Arc<Mutex<Box<dyn Transport + Send>>>,
) {
    let peer = stream
        .peer_addr()
        .map(|p| p.to_string())
        .unwrap_or_default();
    let mut reader = FrameReader::new();
    let mut buf = [0u8; 8192];
    sh.log(&format!("== proxy session from {peer}"));
    // logged only when they change: VoidX polls several times a second
    let (mut last_sent, mut last_verdict, mut last_pwd) = (None, "", String::new());
    loop {
        let n = match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        let Ok(frames) = reader.push(&buf[..n]) else {
            break;
        };
        for frame in frames {
            let lines: Vec<String> = split_lines(&frame).iter().map(|l| l.to_string()).collect();
            let quiet = !LOG_ALL.load(std::sync::atomic::Ordering::Relaxed)
                && lines.iter().all(|l| {
                    l.starts_with("read ") || l.starts_with("browse ") || l.starts_with("token ")
                });
            if !quiet {
                for l in &lines {
                    let shown = if touches_system(l) {
                        describe_system(l)
                    } else {
                        redact(l)
                    };
                    sh.log(&format!("RX {shown}"));
                }
            }
            save_tokens(&sh, "voidx", &split_lines(&frame));
            let sent = lines.iter().any(|l| l.starts_with("token "));
            if last_sent != Some(sent) {
                sh.log(&format!(
                    "?? VoidX {} a token with its requests",
                    if sent { "sends" } else { "does not send" }
                ));
                last_sent = Some(sent);
            }
            if SUPD_ONLY.load(std::sync::atomic::Ordering::Relaxed)
                && lines.iter().any(|l| l.starts_with("upd "))
            {
                sh.log("!! BLOCKED upd (--supd-only): not forwarded, session ended");
                return;
            }
            let resp = match fwd.lock().unwrap().request(&lines) {
                Ok(r) => r,
                Err(e) => {
                    sh.log(&format!("!! pedal error: {e}"));
                    return;
                }
            };
            if !quiet {
                let answer: Vec<String> = split_lines(&resp).into_iter().map(redact).collect();
                sh.log(&format!(
                    "TX pedal answered {} line(s): {}",
                    answer.len(),
                    clip(&answer.join(" | "), 400)
                ));
            }
            save_tokens(&sh, "pedal", &split_lines(&resp));
            let verdict = token_verdict(&resp);
            if verdict != last_verdict {
                sh.log(&format!("?? the pedal's token verdict is now: {verdict}"));
                last_verdict = verdict;
            }
            if let Some(p) = password_state(&resp).filter(|p| *p != last_pwd) {
                sh.log(&format!("?? the pedal reports its password as: {p}"));
                last_pwd = p;
            }
            if stream.write_all(&encode(&[resp])).is_err() {
                return;
            }
        }
    }
    sh.log(&format!("== proxy session closed {peer}"));
}

/// `--port N` and `--log PATH`; `None` for anything else (the caller prints usage).
fn parse_args(args: impl Iterator<Item = String>) -> Option<(u16, String)> {
    let mut port = 5555u16;
    let mut log_path = "traces/capture.log".to_string();
    let mut it = args;
    while let Some(a) = it.next() {
        match a.as_str() {
            "--port" => port = it.next().and_then(|v| v.parse().ok()).unwrap_or(port),
            "--log" => log_path = it.next().unwrap_or(log_path),
            _ => return None,
        }
    }
    Some((port, log_path))
}

/// Remove `--forward VALUE` from `argv` and return the value.
/// Remove a bare flag from `argv`; true if it was there.
fn take_flag(argv: &mut Vec<String>, flag: &str) -> bool {
    let n = argv.len();
    argv.retain(|a| a != flag);
    argv.len() != n
}

fn take_forward(argv: &mut Vec<String>) -> Option<String> {
    take_value(argv, "--forward")
}

/// Remove `FLAG VALUE` from `argv` and return the value.
fn take_value(argv: &mut Vec<String>, flag: &str) -> Option<String> {
    argv.iter().position(|a| a == flag).and_then(|i| {
        let v = argv.get(i + 1).cloned();
        argv.drain(i..(i + 2).min(argv.len()));
        v
    })
}

// coverage: main() only opens the log file, binds the port and accepts connections forever; it
// never returns, so a test cannot run it to completion. Everything it calls is unit tested.
fn main() {
    let mut argv: Vec<String> = std::env::args().skip(1).collect();
    let forward = take_forward(&mut argv);
    let update_mode = take_flag(&mut argv, "--update-mode");
    SUPD_ONLY.store(
        take_flag(&mut argv, "--supd-only"),
        std::sync::atomic::Ordering::Relaxed,
    );
    if let Some(r) = take_value(&mut argv, "--supd-reply") {
        let _ = SUPD_REPLY.set(r);
    }
    let probe = take_value(&mut argv, "--lock-probe");
    if probe.is_some() && forward.is_some() {
        eprintln!("--lock-probe works on the fake pedal only, never with --forward");
        std::process::exit(2);
    }
    let tokens_path = take_value(&mut argv, "--save-tokens");
    if tokens_path.is_some() && probe.is_none() && forward.is_none() {
        eprintln!("--save-tokens needs --lock-probe or --forward (throwaway password only)");
        std::process::exit(2);
    }
    LOG_ALL.store(
        take_flag(&mut argv, "--log-all"),
        std::sync::atomic::Ordering::Relaxed,
    );
    let Some((port, log_path)) = parse_args(argv.into_iter()) else {
        eprintln!(
            "usage: stompsim [--port 5555] [--log traces/capture.log] [--forward usb|PORT_PATH|PEDAL_HOST:PORT] [--update-mode] [--log-all] [--supd-reply TEXT] [--supd-only] [--lock-probe THROWAWAY_PASSWORD] [--save-tokens FILE (with --lock-probe or --forward, throwaway password only)]"
        );
        std::process::exit(2);
    };
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .expect("open log file");
    let sh = Arc::new(Shared {
        tree: Mutex::new(
            Tree::from_browse(if update_mode {
                UPDATE_MODE_FIXTURE
            } else {
                FIXTURE
            })
            .expect("fixture"),
        ),
        log: Mutex::new(file),
        probe,
        tokens: tokens_path.as_ref().map(|p| {
            Mutex::new(
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(p)
                    .expect("open the token file"),
            )
        }),
    });
    if let Some(p) = &tokens_path {
        sh.log(&format!(
            "SAVING RAW TOKENS to {p} (throwaway password only)"
        ));
    }
    let listener = TcpListener::bind(("127.0.0.1", port)).expect("bind 127.0.0.1");
    sh.log(&format!(
        "stompsim listening on 127.0.0.1:{port}, logging to {log_path}"
    ));
    if let Some(pw) = &sh.probe {
        sh.log(&format!(
            "LOCK PROBE: sessions start locked; pwd, key and token values are logged as their shape and recipe matches only (test password: {} chars)",
            pw.chars().count()
        ));
    }
    if update_mode {
        sh.log("UPDATE MODE: serving the tree a pedal in update mode shows; supd/upd are logged and not answered");
    }
    let fwd = forward.map(|a| {
        // `usb` = the first StompStation serial port, `/dev/...` (or COMn) = that port, anything else HOST:PORT
        let t: Box<dyn Transport + Send> = if a == "usb" {
            Box::new(stomp_core::serial::SerialTransport::open_first().expect("open the pedal's USB port").verbatim())
        } else if a.starts_with('/') || a.to_ascii_uppercase().starts_with("COM") {
            Box::new(stomp_core::serial::SerialTransport::open(&a).expect("open the pedal's USB port").verbatim())
        } else {
            Box::new(TcpTransport::connect(&a).expect("connect to the pedal given with --forward").verbatim())
        };
        sh.log("RECORDING PROXY: VoidX's requests go to the real pedal and are logged (system area redacted)");
        Arc::new(Mutex::new(t))
    });
    for s in listener.incoming().flatten() {
        let sh = sh.clone();
        match fwd.clone() {
            Some(f) => std::thread::spawn(move || serve_forward(sh, s, f)),
            None => std::thread::spawn(move || serve(sh, s)),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_update_mode_tree_looks_like_a_pedal_waiting_for_firmware() {
        let t = Tree::from_browse(UPDATE_MODE_FIXTURE).unwrap();
        let v = |p: &str| t.get(p).map(|n| n.value.to_string());
        assert_eq!(v("root\\sys\\_ver").as_deref(), Some("\"Update Mode\""));
        assert!(t.get("root\\sys\\_upd").is_some());
        assert!(Tree::from_browse(FIXTURE)
            .unwrap()
            .get("root\\sys\\_upd")
            .is_none());
        // secrets from the real read were replaced
        for p in [
            "root\\sys\\key",
            "root\\sys\\wifi\\password",
            "root\\sys\\_id",
        ] {
            assert!(v(p).unwrap().contains("FAKE-"), "{p}");
        }
    }

    #[test]
    fn a_bare_flag_is_taken_out_of_the_args() {
        let mut a: Vec<String> = ["--port", "1", "--update-mode"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert!(take_flag(&mut a, "--update-mode"));
        assert_eq!(a, ["--port", "1"]);
        assert!(!take_flag(&mut a, "--update-mode"));
    }

    #[test]
    fn firmware_update_lines_are_logged_as_shape_not_bytes() {
        let start = describe_update("supd {\"size\":1234}").unwrap();
        assert!(start.starts_with("FWUPDATE supd: 18 chars"), "{start}");
        let chunk = format!("upd {}", "A".repeat(10_000));
        let d = describe_update(&chunk).unwrap();
        assert!(d.starts_with("FWUPDATE upd: 10004 chars"), "{d}");
        assert!(d.len() < 400, "{}", d.len());
        // the proxy path and the plain path agree, and other lines are untouched
        assert_eq!(redact(&chunk), d);
        assert_eq!(redact("token 0123456789ABCDEF n"), "token <16 chars> n");
        assert_eq!(redact("token 0123456789ABCDEF y"), "token <16 chars> y");
        assert_eq!(redact("token 0123456789ABCDEF"), "token <16 chars>");
        assert_eq!(describe_update("read root\\x"), None);
        assert_eq!(describe_update("updx 1"), None);
    }

    #[test]
    fn the_proxy_describes_system_requests_without_their_values() {
        assert_eq!(
            describe_system("write root\\sys\\pwd:{\"value\":\"hunter\"}"),
            "write root\\sys\\pwd = <6 chars, letters and digits>"
        );
        let w = describe_system("write root\\sys\\wifi\\password:{\"value\":\"hunter\"}");
        assert!(w.contains("wifi\\password") && !w.contains("hunter"), "{w}");
        let u = describe_system("login root\\sys hunter");
        assert!(u.starts_with("login ") && !u.contains("hunter"), "{u}");
        let state = |t: &str| password_state(t);
        assert_eq!(
            state("token 0123456789ABCDEF n\r\nroot\\sys\\key:{\"value\":\"k\"}root\\sys\\pwd:{\"value\":\"\"}"),
            Some("0 chars, empty".into())
        );
        assert_eq!(
            state("root\\sys\\pwd:{\"error\":\"no hunter\"}"),
            Some("an error".into())
        );
        assert_eq!(state("root\\sys\\pwd:{hunter"), Some("unreadable".into()));
        assert_eq!(state("root\\app\\x:{\"value\":1}"), None);
        assert_eq!(token_verdict("token 0123456789ABCDEF n\r\nx"), "n");
        assert_eq!(token_verdict("token 0123456789ABCDEF y"), "y");
        assert_eq!(token_verdict("root\\x:{}"), "no token line");
    }

    #[test]
    fn saved_tokens_hold_token_lines_only_and_stay_out_of_the_log() {
        let (mut sh, log) = shared("save-tokens");
        save_tokens(&sh, "voidx", &["token AAAA"]); // no file asked for: nothing happens
        let (file, path) = tempfile::NamedTempFile::new().unwrap().into_parts();
        Arc::get_mut(&mut sh).unwrap().tokens = Some(Mutex::new(file));
        save_tokens(
            &sh,
            "voidx",
            &["token AAAA", "write root\\sys\\pwd:{\"value\":\"hunter\"}"],
        );
        save_tokens(&sh, "pedal", &["token BBBB n", "root\\x:{}"]);
        let saved = std::fs::read_to_string(&path).unwrap();
        assert_eq!(saved.lines().count(), 2, "{saved}");
        assert!(saved.contains(" voidx AAAA\n") && saved.contains(" pedal BBBB n\n"));
        assert!(!saved.contains("hunter"));
        assert_eq!(std::fs::read_to_string(&log).unwrap(), "");
    }

    #[test]
    fn a_verbatim_transport_keeps_the_pedals_token_line() {
        for verbatim in [false, true] {
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = l.local_addr().unwrap().to_string();
            let th = std::thread::spawn(move || {
                let (mut st, _) = l.accept().unwrap();
                let mut b = [0u8; 256];
                for _ in 0..2 {
                    let _ = st.read(&mut b).unwrap();
                    st.write_all(b"token 0123456789ABCDEF n\r\nroot\\x:{}\0")
                        .unwrap();
                }
            });
            let mut t = TcpTransport::connect(&addr).unwrap();
            if verbatim {
                t = t.verbatim();
            }
            // twice: the setting must survive the reset before each request
            for _ in 0..2 {
                let r = t.request(&[s("read root\\x")]).unwrap();
                assert_eq!(r.starts_with("token "), verbatim, "{r}");
            }
            th.join().unwrap();
        }
    }

    struct Failing;
    impl Transport for Failing {
        fn request(&mut self, _: &[String]) -> stomp_core::Result<String> {
            Err(stomp_core::Error::Protocol("pedal gone".into()))
        }
    }

    #[test]
    fn the_forward_option_is_taken_out_of_the_args() {
        let mut a: Vec<String> = ["--port", "1", "--forward", "usb", "--log", "x"]
            .iter()
            .map(|x| x.to_string())
            .collect();
        assert_eq!(take_forward(&mut a).as_deref(), Some("usb"));
        assert_eq!(a, ["--port", "1", "--log", "x"]);
        assert_eq!(take_forward(&mut a), None);
        // a trailing `--forward` with no value is dropped and gives nothing
        let mut a = vec!["--forward".to_string()];
        assert_eq!(take_forward(&mut a), None);
        assert!(a.is_empty());
    }

    #[test]
    fn an_oversized_frame_ends_the_session_and_a_dead_pedal_ends_the_proxy_session() {
        use std::io::Write as _;
        for proxy in [false, true] {
            let (sh, path) = shared("bad");
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = l.local_addr().unwrap();
            let sh2 = sh.clone();
            let th = std::thread::spawn(move || {
                let (st, _) = l.accept().unwrap();
                if proxy {
                    let f: Arc<Mutex<Box<dyn Transport + Send>>> =
                        Arc::new(Mutex::new(Box::new(Failing)));
                    serve_forward(sh2, st, f);
                } else {
                    serve(sh2, st);
                }
            });
            let mut c = std::net::TcpStream::connect(addr).unwrap();
            if proxy {
                // a normal request, but the pedal behind the proxy fails
                c.write_all(&encode(&["write root\\x:{}".to_string()]))
                    .unwrap();
            } else {
                let _ = c.write_all(&vec![b'a'; 5 * 1024 * 1024]);
            }
            th.join().unwrap();
            if proxy {
                let log = std::fs::read_to_string(&path).unwrap();
                assert!(log.contains("!! pedal error"), "{log}");
            }
            drop(path);
        }
    }

    /// A log file with a unique name that is removed when the returned path is dropped.
    fn shared(name: &str) -> (Arc<Shared>, tempfile::TempPath) {
        let (file, path) = tempfile::Builder::new()
            .prefix(&format!("stompsim-test-{name}-"))
            .suffix(".log")
            .tempfile()
            .unwrap()
            .into_parts();
        let sh = Arc::new(Shared {
            tree: Mutex::new(Tree::from_browse(FIXTURE).unwrap()),
            log: Mutex::new(file),
            probe: None,
            tokens: None,
        });
        (sh, path)
    }

    fn s(x: &str) -> String {
        x.to_string()
    }

    #[test]
    fn args_are_parsed_or_refused() {
        let a = |v: &[&str]| parse_args(v.iter().map(|x| x.to_string()));
        assert_eq!(a(&[]), Some((5555, "traces/capture.log".into())));
        assert_eq!(
            a(&["--port", "7000", "--log", "x.log"]),
            Some((7000, "x.log".into()))
        );
        // an unparsable port keeps the default
        assert_eq!(a(&["--port", "abc"]).unwrap().0, 5555);
        assert_eq!(a(&["--port"]).unwrap().0, 5555);
        assert_eq!(a(&["--log"]).unwrap().1, "traces/capture.log");
        assert_eq!(a(&["--bogus"]), None);
    }

    #[test]
    fn long_text_is_clipped_and_escaped() {
        assert_eq!(clip("a\nb", 10), "a\\nb");
        assert_eq!(clip("abcdef", 3), "abc…(+3 chars)");
    }

    #[test]
    fn requests_are_answered_and_logged() {
        let (sh, path) = shared("lines");
        assert!(handle_line(&sh, "browse root\\app\\gate").len() > 1);
        assert_eq!(handle_line(&sh, "read root\\app\\gate\\on_off").len(), 1);
        // a write to an existing node is accepted and visible to the next read
        let w = handle_line(&sh, "write root\\app\\gate\\on_off:{\"value\":\"ON\"}");
        assert_eq!(w, vec![s("root\\app\\gate\\on_off:{\"value\":\"ON\"}")]);
        assert!(handle_line(&sh, "read root\\app\\gate\\on_off")[0].contains("ON"));
        // problems are logged and answered with nothing
        assert!(handle_line(&sh, "write root\\nope:{\"value\":1}").is_empty());
        assert!(handle_line(&sh, "write root\\app\\gate\\on_off").is_empty());
        assert!(handle_line(&sh, "garbage").is_empty());
        assert!(handle_line(&sh, "dread root").is_empty());
        let ack = handle_line(
            &sh,
            "dwrite root\\nam_amp:{\"index\":10,\"chunk\":0,\"value\":\"4142\"}",
        );
        assert_eq!(
            ack,
            vec![s("dwrite root\\nam_amp:{\"chunk\":0,\"index\":10}")]
        );
        assert!(handle_line(&sh, "dwrite root\\nope:{\"index\":1,\"chunk\":0}").is_empty());
        assert_eq!(handle_line(&sh, "token abc"), vec![s("token abc y")]);
        let log = std::fs::read_to_string(&path).unwrap();
        for needle in [
            ">> WRITE [",
            "!! WRITE to UNKNOWN node",
            "!! WRITE with no value",
            "!! MALFORMED line",
            "!! UNHANDLED verb 'dread'",
            ">> DWRITE root\\nam_amp",
            "!! UNHANDLED dwrite (not a model or IR list)",
            ">> TOKEN (3 chars)",
        ] {
            assert!(log.contains(needle), "{needle} missing from {log}");
        }
        drop(path);
    }

    #[test]
    fn a_session_over_tcp_is_served_and_logged() {
        let (sh, path) = shared("tcp");
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        let sh2 = sh.clone();
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            serve(sh2, stream);
        });
        {
            let mut t = TcpTransport::connect(&addr).unwrap();
            // quiet reads are not logged; a write and an unknown verb are
            assert!(t
                .request(&[s("read root\\sys\\_name")])
                .unwrap()
                .contains("StompStation"));
            let r = t
                .request(&[
                    s("write root\\app\\gate\\on_off:{\"value\":\"ON\"}"),
                    s("zap root"),
                ])
                .unwrap();
            assert!(r.contains("ON"));
        } // dropping the transport closes the socket and ends the session
        server.join().unwrap();
        let log = std::fs::read_to_string(&path).unwrap();
        assert!(log.contains("== session from"));
        assert!(log.contains("RX write root"));
        assert!(log.contains("TX 1 line(s)"));
        assert!(log.contains("== session closed"));
        assert!(!log.contains("RX read"));
        drop(path);
    }

    #[test]
    fn the_plain_simulator_never_logs_wifi_details_or_the_token() {
        let (sh, path) = shared("secrets");
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        let sh2 = sh.clone();
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            serve(sh2, stream);
        });
        {
            let mut t = TcpTransport::connect(&addr).unwrap();
            let r = t
                .request(&[
                    s("write root\\sys\\wifi\\ssid:{\"value\":\"HomeNet-xyz\"}"),
                    s("write root\\sys\\wifi\\password:{\"value\":\"hunter2-secret\"}"),
                    s("token sess-1234567"),
                ])
                .unwrap();
            assert!(r.contains("hunter2-secret")); // answered as the pedal would…
        }
        server.join().unwrap();
        let log = std::fs::read_to_string(&path).unwrap();
        for leaked in ["HomeNet-xyz", "hunter2-secret", "sess-1234567"] {
            assert!(!log.contains(leaked), "{leaked} in {log}"); // …but never logged
        }
        assert!(log.contains("RX <redacted: system area>"), "{log}");
        assert!(
            log.contains(">> WRITE [item] root\\sys\\wifi\\password = <redacted"),
            "{log}"
        );
        assert!(log.contains("RX token <12 chars>"), "{log}");
        assert!(log.contains(">> TOKEN (12 chars)"), "{log}");
        drop(path);
    }

    #[test]
    fn the_lock_probe_challenges_until_a_token_and_logs_only_shapes() {
        let (file, path) = tempfile::Builder::new()
            .prefix("stompsim-test-probe-")
            .suffix(".log")
            .tempfile()
            .unwrap()
            .into_parts();
        let pw = "throwaway-pw1";
        let (tok_file, tok_path) = tempfile::Builder::new()
            .prefix("stompsim-test-tokens-")
            .tempfile()
            .unwrap()
            .into_parts();
        let sh = Arc::new(Shared {
            tree: Mutex::new(Tree::from_browse(FIXTURE).unwrap()),
            log: Mutex::new(file),
            probe: Some(pw.into()),
            tokens: Some(Mutex::new(tok_file)),
        });
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            serve(sh, stream);
        });
        // raw bytes: the client's own reader drops a leading token line, as it should for the app
        let mut c = TcpStream::connect(&addr).unwrap();
        let mut ask = |line: &str| {
            c.write_all(&encode(&[line.to_string()])).unwrap();
            let mut buf = [0u8; 8192];
            let n = c.read(&mut buf).unwrap();
            String::from_utf8_lossy(&buf[..n]).to_string()
        };
        let first = ask("read root\\sys\\_name");
        let at = first.find("token ").expect("a challenge line");
        let challenge = first[at..at + 24].to_string();
        assert!(challenge.ends_with(" n"), "{first}");
        assert!(first.contains("StompStation"), "{first}");
        assert!(ask(&format!("write root\\sys\\pwd:{{\"value\":\"{pw}\"}}")).contains(&challenge));
        // a password is stored now: tokens are refused until one matches a recipe of it
        assert!(ask("token 0123abcd").contains("token 0123abcd n"));
        assert!(ask("token 4567abcd").contains("token 4567abcd n"));
        let good: String = {
            use sha2::Digest;
            sha2::Sha256::digest(pw)
                .iter()
                .take(8)
                .map(|b| format!("{b:02X}"))
                .collect()
        };
        assert!(ask(&format!("token {good}")).contains(&format!("token {good} y")));
        assert!(ask("token 89abcdef").contains("token 89abcdef y")); // logged in for the rest of the session
        let after = ask("read root\\sys\\_name");
        assert!(!after.contains("token "), "{after}"); // no challenge once a token was sent
        drop(c);
        server.join().unwrap();
        let log = std::fs::read_to_string(&path).unwrap();
        assert!(!log.contains(pw), "{log}");
        assert!(
            log.contains(
                "?? LOCK PROBE root\\sys\\pwd: 13 chars, printable ASCII; matches test password"
            ),
            "{log}"
        );
        assert!(
            log.contains("?? LOCK PROBE token: 8 chars, hex; matches none of the guesses"),
            "{log}"
        );
        assert_eq!(
            log.matches("LOCK PROBE token: 8 chars, hex; matches none")
                .count(),
            2,
            "{log}"
        ); // two refused in a row log once; the one after the matching token logs again
        assert!(log.contains("matches sha256(test password), first 16 chars, sha256(stored password), first 16 chars"), "{log}");
        assert!(log.contains("logged in, tokens answered y"), "{log}");
        let toks = std::fs::read_to_string(&tok_path).unwrap();
        assert!(
            toks.contains(" stored=yes 0123abcd") && toks.lines().count() == 4,
            "{toks}"
        );
        assert!(!log.contains("0123abcd"), "{log}"); // the log itself still never holds a token
        assert!(log.contains("RX read root\\sys\\_name"), "{log}"); // a system read is shown by its path
        assert!(is_system_read("browse root\\sys") && !is_system_read("read root\\app\\x"));
        assert!(!is_system_read("read root\\sys\\pwd:{\"value\":\"x\"}"));
        drop(path);
    }

    #[test]
    fn the_recording_proxy_forwards_unchanged_logs_requests_and_hides_the_system_area() {
        // `pedal` is a stompsim standing in for the real pedal; `proxy` sits in front of it
        let (pedal_sh, pedal_log) = shared("pedal");
        let pedal = TcpListener::bind("127.0.0.1:0").unwrap();
        let pedal_addr = pedal.local_addr().unwrap().to_string();
        let pedal_thread = std::thread::spawn(move || {
            let (stream, _) = pedal.accept().unwrap();
            serve(pedal_sh, stream);
        });
        let (sh, path) = shared("proxy");
        let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
        let proxy_addr = proxy.local_addr().unwrap().to_string();
        let fwd: Arc<Mutex<Box<dyn Transport + Send>>> = Arc::new(Mutex::new(Box::new(
            TcpTransport::connect(&pedal_addr).unwrap(),
        )));
        let sh2 = sh.clone();
        let proxy_thread = std::thread::spawn(move || {
            let (stream, _) = proxy.accept().unwrap();
            serve_forward(sh2, stream, fwd);
        });
        {
            let mut t = TcpTransport::connect(&proxy_addr).unwrap();
            // answers come from the pedal, unchanged
            assert!(t
                .request(&[s("read root\\sys\\_name")])
                .unwrap()
                .contains("StompStation"));
            let r = t
                .request(&[s(
                    "write root\\app\\preset:{\"value\":\"New One\",\"save\":\"save\"}",
                )])
                .unwrap();
            assert!(r.contains("New One"), "{r}");
            t.request(&[s(
                "write root\\sys\\wifi\\password:{\"value\":\"hunter2hunter2\"}",
            )])
            .unwrap();
        }
        proxy_thread.join().unwrap();
        pedal_thread.join().unwrap();
        let log = std::fs::read_to_string(&path).unwrap();
        assert!(log.contains("RX write root\\\\app\\\\preset"), "{log}");
        assert!(log.contains("save"), "{log}");
        assert!(log.contains("TX pedal answered"), "{log}");
        assert!(!log.contains("RX read"), "reads are quiet");
        assert!(
            !log.contains("hunter2"),
            "secrets never reach the log: {log}"
        );
        assert!(log.contains("<redacted: system area>"));
        drop((path, pedal_log));
    }

    #[test]
    fn supd_only_forwards_the_start_and_blocks_the_data() {
        use std::sync::atomic::Ordering::Relaxed;
        let (pedal_sh, pedal_path) = shared("pedal2");
        let pedal = TcpListener::bind("127.0.0.1:0").unwrap();
        let pedal_addr = pedal.local_addr().unwrap().to_string();
        let pedal_thread = std::thread::spawn(move || {
            let (stream, _) = pedal.accept().unwrap();
            serve(pedal_sh, stream);
        });
        let (sh, path) = shared("proxy2");
        let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
        let proxy_addr = proxy.local_addr().unwrap().to_string();
        let fwd: Arc<Mutex<Box<dyn Transport + Send>>> = Arc::new(Mutex::new(Box::new(
            TcpTransport::connect(&pedal_addr).unwrap(),
        )));
        let sh2 = sh.clone();
        SUPD_ONLY.store(true, Relaxed);
        let proxy_thread = std::thread::spawn(move || {
            let (stream, _) = proxy.accept().unwrap();
            serve_forward(sh2, stream, fwd);
        });
        {
            let mut t = TcpTransport::connect(&proxy_addr).unwrap();
            t.request(&[s("supd 1234")]).unwrap();
            // the data is refused: the proxy ends the session, so this request gets no answer
            assert!(t.request(&[s("upd AAAA")]).is_err());
        }
        proxy_thread.join().unwrap();
        SUPD_ONLY.store(false, Relaxed);
        let log = std::fs::read_to_string(&path).unwrap();
        assert!(log.contains("FWUPDATE supd: 9 chars"), "{log}");
        assert!(log.contains("BLOCKED upd"), "{log}");
        drop(pedal_thread);
        let pedal_log = std::fs::read_to_string(&pedal_path).unwrap();
        assert!(
            !pedal_log.contains("FWUPDATE upd:"),
            "the pedal never saw the data: {pedal_log}"
        );
    }
}
