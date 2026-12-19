//! Connection progress for the screen: which step a connect is on, and how many bytes of the current reply have
//! arrived. A transport reports into a process-wide sink that the app sets for the length of a connect; with no
//! sink (the CLI, tests) every call does nothing.
//!
//! Text here is shown to the user, so it never holds a device id, key or other secret (only the advertised name).

use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Progress {
    /// A new step, in plain words ("Looking for the pedal over Bluetooth").
    Stage(String),
    /// Bytes of the reply being received so far (the whole tree is ~100 KB).
    Bytes(usize),
    /// The pedal was found and the system is making the link (Bluetooth on macOS took 5 to 21 s in a 2026-12-19
    /// log): the screen says it was found rather than "still looking". Ends with the next stage.
    Linking,
}

pub type Sink = Arc<dyn Fn(Progress) + Send + Sync>;

static SINK: Mutex<Option<Sink>> = Mutex::new(None);

/// Install (or with `None` remove) the sink. The app runs one connect at a time across every pedal
/// (`connect_guarded`), so one sink is enough. Prefer [`install`], which cannot be left behind.
pub fn set_sink(sink: Option<Sink>) {
    if let Ok(mut g) = SINK.lock() {
        *g = sink;
    }
}

/// Removes the sink when dropped, so an early return cannot leave one behind.
#[must_use = "the sink is removed as soon as the guard is dropped"]
pub struct SinkGuard(());

impl Drop for SinkGuard {
    fn drop(&mut self) {
        set_sink(None);
    }
}

/// Install `sink` until the returned guard is dropped.
pub fn install(sink: Sink) -> SinkGuard {
    set_sink(Some(sink));
    SinkGuard(())
}

/// Is a sink installed?
pub fn is_installed() -> bool {
    SINK.lock().is_ok_and(|g| g.is_some())
}

fn send(p: Progress) {
    // Clone out of the lock so a slow sink never blocks another thread's report.
    let sink = SINK.lock().ok().and_then(|g| g.clone());
    if let Some(s) = sink {
        s(p);
    }
}

pub fn stage(text: impl Into<String>) {
    send(Progress::Stage(text.into()));
}

pub fn bytes(n: usize) {
    send(Progress::Bytes(n));
}

/// The pedal was found and the link is being made (see [`Progress::Linking`]).
pub fn linking() {
    send(Progress::Linking);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex as M;

    static SERIAL: M<()> = M::new(());

    #[test]
    fn reports_reach_the_sink_and_stop_when_it_is_removed() {
        let _g = SERIAL.lock().unwrap();
        let seen = Arc::new(M::new(Vec::new()));
        let s = seen.clone();
        set_sink(Some(Arc::new(move |p| s.lock().unwrap().push(p))));
        stage("Looking");
        bytes(10);
        set_sink(None);
        stage("ignored");
        assert_eq!(
            *seen.lock().unwrap(),
            [Progress::Stage("Looking".into()), Progress::Bytes(10)]
        );
    }

    #[test]
    fn the_guard_removes_the_sink_however_the_scope_ends() {
        let _g = SERIAL.lock().unwrap();
        let seen = Arc::new(M::new(0));
        let attempt = |fail: bool| -> Result<(), ()> {
            let s = seen.clone();
            let _sink = install(Arc::new(move |_| *s.lock().unwrap() += 1));
            assert!(is_installed());
            stage("Looking");
            if fail {
                return Err(()); // an early return, like a `?` in a connect
            }
            Ok(())
        };
        assert!(attempt(true).is_err());
        assert!(!is_installed());
        assert!(attempt(false).is_ok());
        assert!(!is_installed());
        stage("after"); // nothing listening any more
        assert_eq!(*seen.lock().unwrap(), 2);
    }
}
