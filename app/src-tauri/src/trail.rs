//! A trail of risky steps that survives a crash. The diagnostics log (`stomp_core::diag`) is in memory, so when the
//! app crashes it is gone and a user has nothing to send. Steps that talk to the operating system's MIDI and
//! Bluetooth MIDI screens are therefore also written, one short line each, to a small file in the app's data folder
//! before they run, and marked done after. At the next launch a step left unfinished is what the app was doing when
//! it stopped: the diagnostics report says so at the top, and the file starts afresh.
//!
//! Written whether diagnostics is on or not (a user turns diagnostics on after the crash, to send it), so lines hold
//! only step names and counts: never port or device names.

use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The file, in the app's data folder.
pub const FILE: &str = "step-trail.txt";
/// Lines kept from one run; past it the oldest half is dropped.
const MAX_LINES: usize = 200;

struct Trail {
    file: Option<File>,
    path: Option<PathBuf>,
    lines: usize,
    /// What the previous run left unfinished, read at launch.
    previous: Option<String>,
}

static TRAIL: Mutex<Trail> = Mutex::new(Trail {
    file: None,
    path: None,
    lines: 0,
    previous: None,
});

/// What a previous run's trail says: the last step begun and never marked done, if any.
pub fn unfinished(text: &str) -> Option<String> {
    let mut open: Vec<&str> = Vec::new();
    for line in text.lines() {
        if let Some(step) = line.strip_prefix("begin ") {
            open.push(step);
        } else if let Some(step) = line.strip_prefix("done ") {
            if let Some(i) = open.iter().rposition(|s| *s == step) {
                open.remove(i);
            }
        }
    }
    open.last().map(|s| s.to_string())
}

/// Read what the last run left in `dir`, then start a fresh trail there. Called once at launch.
pub fn init(dir: &Path) {
    let path = dir.join(FILE);
    let previous = std::fs::read_to_string(&path)
        .ok()
        .and_then(|t| unfinished(&t));
    let _ = std::fs::create_dir_all(dir);
    let file = File::create(&path).ok();
    if let Ok(mut t) = TRAIL.lock() {
        *t = Trail {
            file,
            path: Some(path),
            lines: 0,
            previous,
        };
    }
}

/// The step the previous run began and never finished (it most likely crashed there).
pub fn previous_unfinished() -> Option<String> {
    TRAIL.lock().ok().and_then(|t| t.previous.clone())
}

fn write(line: String) {
    stomp_core::diag::log("step", &line);
    let Ok(mut t) = TRAIL.lock() else { return };
    if t.lines >= MAX_LINES {
        // Keep it small: start the file again, keeping nothing open (each step is begun and done close together).
        if let Some(p) = t.path.clone() {
            t.file = File::create(p).ok();
        }
        t.lines = 0;
    }
    if let Some(f) = t.file.as_mut() {
        // Written and synced before the step runs: a crash in it must not lose this line.
        let _ = writeln!(f, "{line}").and_then(|_| f.sync_data());
        t.lines += 1;
    }
}

/// Mark `step` as begun. `step` is a fixed name, never data from a device or port.
pub fn begin(step: &str) {
    write(format!("begin {step}"));
}

/// Mark `step` as done, with an outcome such as a count or "failed".
pub fn done(step: &str, outcome: impl AsRef<str>) {
    write(format!("done {step}"));
    let o = outcome.as_ref();
    if !o.is_empty() {
        write(format!("result {step}: {o}"));
    }
}

/// Run `f` as `step`, recording whether it succeeded.
pub fn around<T, E: std::fmt::Display>(
    step: &str,
    f: impl FnOnce() -> Result<T, E>,
) -> Result<T, E> {
    begin(step);
    let r = f();
    match &r {
        Ok(_) => done(step, "ok"),
        Err(e) => done(
            step,
            format!("failed: {}", stomp_core::diag::safe(&e.to_string())),
        ),
    }
    r
}

/// Have a panic (in any thread) leave its place in the trail: on iOS a panic in a callback from the system aborts
/// the app before anything else can be written.
pub fn on_panic() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let place = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_default();
        if let Ok(mut t) = TRAIL.try_lock() {
            if let Some(f) = t.file.as_mut() {
                let _ = writeln!(f, "panic at {place}").and_then(|_| f.sync_data());
            }
        }
        previous(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_step_begun_and_never_done_is_what_the_last_run_stopped_on() {
        assert_eq!(unfinished(""), None);
        assert_eq!(unfinished("begin a\ndone a\nresult a: ok\n"), None);
        assert_eq!(
            unfinished("begin midi ports\ndone midi ports\nbegin bluetooth midi screen\n"),
            Some("bluetooth midi screen".into())
        );
        // nested: the innermost unfinished step is reported
        assert_eq!(
            unfinished("begin bridge start\nbegin open port 2 of 3\n"),
            Some("open port 2 of 3".into())
        );
        assert_eq!(
            unfinished("begin bridge start\nbegin open port 1 of 1\ndone open port 1 of 1\n"),
            Some("bridge start".into())
        );
    }

    #[test]
    fn the_trail_is_kept_across_a_restart_and_then_starts_afresh() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        init(dir);
        assert_eq!(previous_unfinished(), None);
        begin("midi ports");
        done("midi ports", "3 ports");
        begin("bluetooth midi screen");
        // "crash", then the next launch
        init(dir);
        assert_eq!(previous_unfinished(), Some("bluetooth midi screen".into()));
        let text = std::fs::read_to_string(dir.join(FILE)).unwrap();
        assert_eq!(text, "", "a new run starts a fresh trail");
        // a clean run leaves nothing to report next time
        around::<(), String>("midi ports", || Ok(())).unwrap();
        init(dir);
        assert_eq!(previous_unfinished(), None);
    }
}
