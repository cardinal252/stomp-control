//! Bluetooth LE transport over the Nordic UART Service.
//!
//! Same frames as USB (see `frame.rs`): requests are written to the RX characteristic in small
//! chunks, replies arrive as notifications on the TX characteristic and are reassembled until
//! the terminating NUL. btleplug is async, so all BLE work runs on one background thread with
//! its own small runtime; [`BleTransport`] talks to it over channels and stays a plain blocking
//! [`Transport`] that is safe to call from anywhere (including inside another async runtime).

use crate::client::Transport;
use crate::diag;
use crate::error::{Error, Result};
use crate::frame::{encode, FrameReader};
use btleplug::api::{
    Central, ConnectionParameterPreset, Manager as _, Peripheral as _, ScanFilter, WriteType,
};
use btleplug::platform::{Manager, Peripheral};
use futures::{FutureExt, StreamExt};
use std::sync::mpsc;
use std::time::Duration;
use uuid::Uuid;

/// Nordic UART Service.
pub const NUS_SERVICE: Uuid = Uuid::from_u128(0x6E400001_B5A3_F393_E0A9_E50E24DCCA9E);
/// Write here (client to device).
pub const NUS_RX: Uuid = Uuid::from_u128(0x6E400002_B5A3_F393_E0A9_E50E24DCCA9E);
/// Notifications come from here (device to client).
pub const NUS_TX: Uuid = Uuid::from_u128(0x6E400003_B5A3_F393_E0A9_E50E24DCCA9E);

/// Bytes per GATT write. Far below the negotiated MTU (515 on the PRO) so it works on every
/// stack; requests are short, so this costs nothing noticeable.
const WRITE_CHUNK: usize = 120;
const SCAN_TIMEOUT: Duration = Duration::from_secs(30);
/// A reply may take long in total (the tree is ~96 KB) but must keep making progress.
const IDLE_TIMEOUT: Duration = Duration::from_secs(5);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(90);

/// Does an advertised name look like a StompStation?
pub fn is_stomp_name(name: &str) -> bool {
    crate::net::is_unit_name(name)
}

/// Split `data` into pieces of at most `size` bytes.
pub fn chunks(data: &[u8], size: usize) -> impl Iterator<Item = &[u8]> {
    data.chunks(size.max(1))
}

fn ble_err<E: std::fmt::Display>(e: E) -> Error {
    Error::Protocol(format!("bluetooth: {e}"))
}

/// The link to the pedal is gone (closed, dropped, or a write that could not be sent): an I/O error, like a lost USB
/// or Wi-Fi link, so the app marks the session broken and stops writing to it.
fn link_lost<E: std::fmt::Display>(e: E) -> Error {
    Error::Io(std::io::Error::new(
        std::io::ErrorKind::ConnectionAborted,
        format!("bluetooth: {e}"),
    ))
}

struct Job {
    frame: Vec<u8>,
    reply: mpsc::Sender<Result<String>>,
}

pub struct BleTransport {
    jobs: Option<mpsc::Sender<Job>>,
    worker: Option<std::thread::JoinHandle<()>>,
}

// coverage: everything below that touches btleplug (connect_first, worker, exchange, open,
// connect_peripheral, request, Drop) needs a real Bluetooth adapter and a powered StompStation;
// it is excluded from the coverage run (see scripts/coverage-rust.sh), only the pure helpers
// above are unit tested.
impl BleTransport {
    /// Scan for the first StompStation (up to ~30 s), connect, and subscribe to replies.
    pub fn connect_first() -> Result<Self> {
        let (jobs_tx, jobs_rx) = mpsc::channel::<Job>();
        let (ready_tx, ready_rx) = mpsc::channel::<Result<String>>();
        let worker = std::thread::Builder::new()
            .name("stomp-ble".into())
            .spawn(move || {
                let rt = match tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                {
                    Ok(rt) => rt,
                    Err(e) => {
                        let _ = ready_tx.send(Err(ble_err(e)));
                        return;
                    }
                };
                rt.block_on(worker(jobs_rx, ready_tx));
            })
            .map_err(Error::Io)?;
        // The advertised name is only needed to decide what to connect to; wait for "ready".
        let _name = ready_rx
            .recv()
            .map_err(|_| Error::Protocol("bluetooth thread stopped".into()))??;
        Ok(Self {
            jobs: Some(jobs_tx),
            worker: Some(worker),
        })
    }
}

impl Drop for BleTransport {
    fn drop(&mut self) {
        // Closing the channel ends the worker, which disconnects the peripheral. Wait for that:
        // the pedal takes one connection at a time and would stay busy if we exited mid-teardown.
        self.jobs.take();
        if let Some(w) = self.worker.take() {
            let _ = w.join();
        }
    }
}

impl Transport for BleTransport {
    fn request(&mut self, lines: &[String]) -> Result<String> {
        let (tx, rx) = mpsc::channel();
        self.jobs
            .as_ref()
            .ok_or_else(|| link_lost("closed"))?
            .send(Job {
                frame: encode(lines),
                reply: tx,
            })
            .map_err(|_| link_lost("connection lost"))?;
        rx.recv_timeout(TOTAL_TIMEOUT + Duration::from_secs(5))
            .map_err(|_| Error::Timeout)?
    }
}

async fn worker(jobs: mpsc::Receiver<Job>, ready: mpsc::Sender<Result<String>>) {
    let (peripheral, name) = match open().await {
        Ok(p) => p,
        Err(e) => {
            diag::log("ble", format!("open failed: {e}"));
            let _ = ready.send(Err(e));
            return;
        }
    };
    let mut notifications = match peripheral.notifications().await {
        Ok(s) => s,
        Err(e) => {
            let _ = ready.send(Err(ble_err(e)));
            return;
        }
    };
    let chars = peripheral.characteristics();
    diag::log(
        "ble",
        format!(
            "{} characteristics; uart rx {}, tx {}",
            chars.len(),
            chars.iter().any(|c| c.uuid == NUS_RX),
            chars.iter().any(|c| c.uuid == NUS_TX)
        ),
    );
    let (Some(rx_char), Some(tx_char)) = (
        chars.iter().find(|c| c.uuid == NUS_RX).cloned(),
        chars.iter().find(|c| c.uuid == NUS_TX).cloned(),
    ) else {
        let _ = peripheral.disconnect().await;
        let _ = ready.send(Err(Error::Protocol(
            "device has no Nordic UART characteristics".into(),
        )));
        return;
    };
    if let Err(e) = peripheral.subscribe(&tx_char).await {
        let _ = ready.send(Err(ble_err(e)));
        return;
    }
    diag::log("ble", "subscribed to notifications; ready");
    let _ = ready.send(Ok(name));

    // `recv` blocks this thread, which is fine: it has no other work.
    while let Ok(job) = jobs.recv() {
        // Forget anything left over from an earlier, timed-out request.
        while notifications.next().now_or_never().flatten().is_some() {}
        let mut reader = FrameReader::new();
        let result = exchange(
            &peripheral,
            &rx_char,
            &mut notifications,
            &mut reader,
            &job.frame,
        )
        .await;
        let _ = job.reply.send(result);
    }
    diag::log("ble", "closing; disconnecting");
    let _ = peripheral.disconnect().await;
}

async fn exchange(
    peripheral: &Peripheral,
    rx_char: &btleplug::api::Characteristic,
    notifications: &mut (impl futures::Stream<Item = btleplug::api::ValueNotification> + Unpin),
    reader: &mut FrameReader,
    frame: &[u8],
) -> Result<String> {
    for piece in chunks(frame, WRITE_CHUNK) {
        peripheral
            .write(rx_char, piece, WriteType::WithoutResponse)
            .await
            .map_err(link_lost)?;
    }
    let started = tokio::time::Instant::now();
    loop {
        let left = TOTAL_TIMEOUT.saturating_sub(started.elapsed());
        if left.is_zero() {
            return Err(Error::Timeout);
        }
        match tokio::time::timeout(IDLE_TIMEOUT.min(left), notifications.next()).await {
            Err(_) => {
                diag::log("ble", "no notification before the idle timeout");
                // On Android the notifications do not end when the link drops, so ask.
                if cfg!(target_os = "android") && !peripheral.is_connected().await.unwrap_or(false)
                {
                    return Err(link_lost("connection lost"));
                }
                return Err(Error::Timeout);
            }
            Ok(None) => return Err(link_lost("connection lost")),
            Ok(Some(n)) if n.uuid == NUS_TX => {
                diag::log_with("ble", || format!("notification {} bytes", n.value.len()));
                if let Some(frame) = reader.push(&n.value)?.into_iter().next() {
                    return Ok(frame);
                }
                crate::progress::bytes(reader.pending());
            }
            Ok(Some(_)) => {}
        }
    }
}

/// btleplug's Android half has been started ([`start_android`]); asking it for an adapter before that panics.
#[cfg(target_os = "android")]
static STARTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Start btleplug on Android. Call it from a thread whose class loader sees the app's classes, once the user has
/// allowed Bluetooth; calling it again does nothing.
#[cfg(target_os = "android")]
pub fn start_android(env: &mut jni::Env) -> Result<()> {
    btleplug::platform::init(env).map_err(ble_err)?;
    STARTED.store(true, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Android ignores an app's sixth scan start within 30 s without an error: the scan just hears nothing.
/// One of the five is kept free for the Android plugin, which listens for a missing MIDI controller (MidiPlugin.kt
/// starts that at most once in the window).
const SCAN_STARTS: usize = 4;
const SCAN_STARTS_WINDOW: Duration = Duration::from_secs(31);

/// How long to wait before starting a scan now, given the `ages` of the earlier starts, newest first.
pub fn scan_start_wait(ages: &[Duration]) -> Duration {
    ages.get(SCAN_STARTS - 1).map_or(Duration::ZERO, |age| {
        SCAN_STARTS_WINDOW.saturating_sub(*age)
    })
}

/// Android only: wait until another scan start is allowed, and count it. The limit is the whole app's, so any other
/// scan (Bluetooth MIDI) has to ask here too.
pub async fn wait_for_scan_start() {
    static STARTS: std::sync::Mutex<Vec<std::time::Instant>> = std::sync::Mutex::new(Vec::new());
    loop {
        let wait = {
            let mut starts = STARTS.lock().unwrap_or_else(|e| e.into_inner());
            let ages: Vec<Duration> = starts.iter().map(|t| t.elapsed()).collect();
            let wait = scan_start_wait(&ages);
            if wait.is_zero() {
                starts.insert(0, std::time::Instant::now());
                starts.truncate(SCAN_STARTS);
                return;
            }
            wait
        };
        diag::log(
            "ble",
            format!(
                "waiting {} ms: Android limits scans to a few in 30 s",
                wait.as_millis()
            ),
        );
        tokio::time::sleep(wait).await;
    }
}

/// The first Bluetooth adapter, scanning. There is no service filter: the PRO does not put the UART service in its
/// advertisement, only its name.
async fn start_scanning() -> Result<btleplug::platform::Adapter> {
    #[cfg(target_os = "android")]
    if !STARTED.load(std::sync::atomic::Ordering::SeqCst) {
        return Err(Error::Protocol(
            "bluetooth: not allowed or not started".into(),
        ));
    }
    let manager = Manager::new().await.map_err(ble_err)?;
    let adapter = manager
        .adapters()
        .await
        .map_err(ble_err)?
        .into_iter()
        .next()
        .ok_or_else(|| Error::Protocol("no Bluetooth adapter".into()))?;
    if cfg!(target_os = "android") {
        wait_for_scan_start().await;
        // The adapter is one for the whole app here, so it still lists what earlier scans heard: a pedal that has
        // since been switched off would be "found" at once.
        adapter.clear_peripherals().await.map_err(ble_err)?;
    }
    adapter
        .start_scan(ScanFilter::default())
        .await
        .map_err(ble_err)?;
    Ok(adapter)
}

/// Find and connect to the first StompStation, with services discovered.
async fn open() -> Result<(Peripheral, String)> {
    let adapter = start_scanning().await?;
    diag::log("ble", "scanning for a StompStation (up to 30 s)");
    crate::progress::stage("Looking for the pedal over Bluetooth");
    let started = tokio::time::Instant::now();
    let deadline = started + SCAN_TIMEOUT;
    loop {
        let mut heard = Heard::default();
        for p in adapter.peripherals().await.map_err(ble_err)? {
            if let Ok(Some(props)) = p.properties().await {
                let uart = props.services.contains(&NUS_SERVICE);
                heard.count(&props.local_name, uart);
                let by_name = props.local_name.as_deref().is_some_and(is_stomp_name);
                if by_name || uart {
                    let name = props.local_name.unwrap_or_else(|| "StompStation".into());
                    diag::log(
                        "ble",
                        format!(
                            "found {name} after {} ms (by {}, signal {}); connecting",
                            started.elapsed().as_millis(),
                            if by_name { "name" } else { "UART service" },
                            props.rssi.map_or("unknown".into(), |r| format!("{r} dBm"))
                        ),
                    );
                    crate::progress::stage(format!("Found {name}, connecting"));
                    crate::progress::linking();
                    let _ = adapter.stop_scan().await;
                    return connect_peripheral(p, name).await;
                }
            }
        }
        if tokio::time::Instant::now() >= deadline {
            diag::log(
                "ble",
                format!("scan timed out: no StompStation seen; {}", heard.summary()),
            );
            let _ = adapter.stop_scan().await;
            return Err(Error::NoDevice);
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

pub use crate::net::BleFound;

/// Names of the StompStations advertising within `wait`; nothing is connected. Needs a Bluetooth
/// adapter (an error otherwise). Runs on its own thread with its own runtime, like [`BleTransport`].
pub fn scan(wait: Duration) -> Result<Vec<String>> {
    Ok(scan_found(wait)?.into_iter().map(|f| f.name).collect())
}

/// Like [`scan`], with the signal strength of each pedal heard.
pub fn scan_found(wait: Duration) -> Result<Vec<BleFound>> {
    std::thread::Builder::new()
        .name("stomp-ble-scan".into())
        .spawn(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(ble_err)?;
            rt.block_on(scan_names(wait))
        })
        .map_err(Error::Io)?
        .join()
        .map_err(|_| Error::Protocol("bluetooth scan stopped".into()))?
}

async fn scan_names(wait: Duration) -> Result<Vec<BleFound>> {
    let adapter = start_scanning().await?;
    let started = tokio::time::Instant::now();
    let mut names: Vec<BleFound> = Vec::new();
    let mut first_ms: Option<u128> = None;
    let heard = loop {
        tokio::time::sleep(SCAN_TICK).await;
        let mut heard = Heard::default();
        for p in adapter.peripherals().await.map_err(ble_err)? {
            if let Ok(Some(props)) = p.properties().await {
                heard.count(&props.local_name, props.services.contains(&NUS_SERVICE));
                let by_name = props.local_name.as_deref().is_some_and(is_stomp_name);
                if by_name || props.services.contains(&NUS_SERVICE) {
                    let name = props.local_name.unwrap_or_else(|| "StompStation".into());
                    match names.iter_mut().find(|f| f.name == name) {
                        Some(f) => f.rssi = props.rssi.or(f.rssi),
                        None => {
                            first_ms.get_or_insert(started.elapsed().as_millis());
                            names.push(BleFound {
                                name,
                                rssi: props.rssi,
                            });
                        }
                    }
                }
            }
        }
        if scan_done(started.elapsed(), wait, !names.is_empty()) {
            break heard;
        }
    };
    let _ = adapter.stop_scan().await;
    diag::log(
        "ble",
        format!(
            "scan listened {} ms: {}",
            started.elapsed().as_millis(),
            heard.summary()
        ),
    );
    for f in &names {
        diag::log(
            "ble",
            format!(
                "scan heard {} (signal {})",
                f.name,
                f.rssi.map_or("unknown".into(), |r| format!("{r} dBm"))
            ),
        );
    }
    if let Some(ms) = first_ms {
        diag::log("ble", format!("first pedal heard after {ms} ms"));
    }
    Ok(names)
}

/// How often a scan looks at what the adapter has heard.
const SCAN_TICK: Duration = Duration::from_millis(250);

/// A scan listens for `wait`; if no pedal has been heard by then it keeps listening up to twice that. A Core
/// was missed by a 3 s scan and then found 3.8 s into a connect (user log, 2026-12-16): some units
/// advertise their name slowly.
pub fn scan_done(elapsed: Duration, wait: Duration, found: bool) -> bool {
    elapsed >= wait * 2 || (found && elapsed >= wait)
}

/// What a scan heard, for the diagnostics log: counts only, never the names of other people's devices.
#[derive(Default, Debug, PartialEq, Eq)]
pub struct Heard {
    pub devices: usize,
    pub named: usize,
    pub with_uart: usize,
}

impl Heard {
    pub fn count(&mut self, name: &Option<String>, uart: bool) {
        self.devices += 1;
        self.named += usize::from(name.as_deref().is_some_and(|n| !n.is_empty()));
        self.with_uart += usize::from(uart);
    }

    pub fn summary(&self) -> String {
        format!(
            "heard {} bluetooth device(s), {} with a name, {} advertising the UART service",
            self.devices, self.named, self.with_uart
        )
    }
}

async fn connect_peripheral(p: Peripheral, name: String) -> Result<(Peripheral, String)> {
    p.connect().await.map_err(ble_err)?;
    if cfg!(target_os = "android") {
        // Android starts a link at a relaxed pace, which makes reading the whole tree slow; ask for the quick one. It
        // is only a request: refused, the link works as before.
        match p
            .request_connection_parameters(ConnectionParameterPreset::ThroughputOptimized)
            .await
        {
            Ok(()) => diag::log("ble", "asked Android for a fast link"),
            Err(e) => diag::log("ble", format!("no fast link: {e}")),
        }
    }
    diag::log("ble", "connected; discovering services");
    crate::progress::stage("Connected, setting up the link");
    p.discover_services().await.map_err(ble_err)?;
    diag::log("ble", "services discovered");
    Ok((p, name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lost_link_is_an_io_error_so_the_session_is_marked_broken() {
        let e = link_lost("connection lost");
        assert!(
            matches!(e, Error::Io(ref io) if io.kind() == std::io::ErrorKind::ConnectionAborted)
        );
        assert!(e.to_string().contains("bluetooth: connection lost"));
        // other Bluetooth failures (no adapter, scan) stay protocol errors
        assert!(matches!(ble_err("no adapter"), Error::Protocol(_)));
    }

    #[test]
    fn recognises_the_pedal_by_name() {
        assert!(is_stomp_name("StompStation PRO"));
        assert!(is_stomp_name("SONULAB StompStation"));
        assert!(is_stomp_name("StompStation CORE"));
        assert!(is_stomp_name("AMP Station"));
        assert!(!is_stomp_name("P124 SkyQ LC103"));
        assert!(!is_stomp_name(""));
    }

    #[test]
    fn a_scan_listens_longer_while_no_pedal_has_been_heard() {
        let wait = Duration::from_secs(3);
        let ms = Duration::from_millis;
        assert!(!scan_done(ms(2_900), wait, true));
        assert!(scan_done(ms(3_000), wait, true));
        assert!(!scan_done(ms(3_000), wait, false));
        assert!(!scan_done(ms(5_900), wait, false));
        assert!(scan_done(ms(6_000), wait, false));
    }

    #[test]
    fn a_fifth_scan_in_half_a_minute_waits_for_android() {
        let s = Duration::from_secs;
        assert_eq!(scan_start_wait(&[]), Duration::ZERO);
        assert_eq!(scan_start_wait(&[s(1), s(2), s(3)]), Duration::ZERO);
        assert_eq!(scan_start_wait(&[s(1), s(2), s(3), s(10)]), s(21));
        assert_eq!(scan_start_wait(&[s(1), s(2), s(3), s(40)]), Duration::ZERO);
    }

    #[test]
    fn what_a_scan_heard_is_counted_without_names() {
        let mut h = Heard::default();
        h.count(&Some("Someone's headphones".into()), false);
        h.count(&None, false);
        h.count(&Some(String::new()), true);
        assert_eq!(
            h,
            Heard {
                devices: 3,
                named: 1,
                with_uart: 1
            }
        );
        assert_eq!(
            h.summary(),
            "heard 3 bluetooth device(s), 1 with a name, 1 advertising the UART service"
        );
        assert!(!h.summary().contains("headphones"));
    }

    #[test]
    fn errors_are_labelled_as_bluetooth() {
        assert_eq!(
            ble_err("no adapter").to_string(),
            "protocol error: bluetooth: no adapter"
        );
    }

    #[test]
    fn splits_writes_without_losing_bytes() {
        let data: Vec<u8> = (0..=255).collect();
        let parts: Vec<&[u8]> = chunks(&data, WRITE_CHUNK).collect();
        assert!(parts.iter().all(|p| p.len() <= WRITE_CHUNK));
        assert_eq!(parts.concat(), data);
        assert_eq!(chunks(&[], 20).count(), 0);
        assert_eq!(chunks(&[1, 2, 3], 0).count(), 3); // size 0 is treated as 1
    }

    #[test]
    fn fault_drop_closes_job_channel_and_joins_fake_worker() {
        let (tx, rx) = mpsc::channel::<Job>();
        let (done_tx, done_rx) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            assert!(rx.recv_timeout(Duration::from_secs(5)).is_err());
            done_tx.send(()).unwrap();
        });
        let transport = BleTransport {
            jobs: Some(tx),
            worker: Some(worker),
        };
        drop(transport);
        done_rx.recv_timeout(Duration::from_secs(1)).unwrap();
    }

    #[test]
    fn fault_drop_waits_for_worker_teardown() {
        let (tx, rx) = mpsc::channel::<Job>();
        let (entered_tx, entered_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            assert!(rx.recv_timeout(Duration::from_secs(5)).is_err());
            entered_tx.send(()).unwrap();
            let _ = release_rx.recv_timeout(Duration::from_secs(5));
        });
        let transport = BleTransport {
            jobs: Some(tx),
            worker: Some(worker),
        };
        let (done_tx, done_rx) = mpsc::channel();
        let closer = std::thread::spawn(move || {
            drop(transport);
            done_tx.send(()).unwrap();
        });
        entered_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let early = done_rx.recv_timeout(Duration::from_millis(50));
        release_tx.send(()).unwrap();
        assert!(matches!(early, Err(mpsc::RecvTimeoutError::Timeout)));
        done_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        closer.join().unwrap();
    }
}
