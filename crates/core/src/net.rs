//! Wi-Fi / Ethernet transport: the same NUL-terminated frames as USB, over a TCP socket.
//!
//! The PRO announces itself over mDNS as `_http._tcp` (instance `voidx…`, TXT `id=voidx`), and the
//! announcement carries the port. [`TcpTransport`] is plain std networking, so it works on every
//! platform including iPadOS; discovery ([`discover`]) needs the `wifi` feature.
//!
//! Not yet confirmed on a real pedal (see `docs/protocol.md`): everything here follows what the
//! official app is seen to do and is exercised against the simulator over loopback.

use crate::client::Transport;
use crate::error::{Error, Result};
use crate::frame::{encode, FrameReader};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// Give up when no byte arrives for this long.
const IDLE_TIMEOUT: Duration = Duration::from_secs(5);
/// Hard cap for one reply, however steadily it trickles in (the tree is ~96 KB).
const TOTAL_TIMEOUT: Duration = Duration::from_secs(90);

/// Split user input (`192.168.1.20:5555`, `pedal.local:5555`, `[fe80::1]:5555`) into an address
/// that can be resolved. The port is required: the pedal chooses it and announces it over mDNS.
pub fn parse_address(input: &str) -> Result<String> {
    let s = input.trim();
    if s.is_empty() {
        return Err(Error::Protocol(
            "enter the pedal's address, like 192.168.1.20:5555".into(),
        ));
    }
    let (host, port) = s
        .rsplit_once(':')
        .filter(|(h, _)| !h.is_empty() && (!h.contains(':') || h.ends_with(']')))
        .ok_or_else(|| Error::Protocol(format!("'{s}' needs a port, like 192.168.1.20:5555")))?;
    match port.parse::<u16>() {
        Ok(p) if p > 0 => Ok(format!("{host}:{p}")),
        _ => Err(Error::Protocol(format!("'{port}' is not a valid port"))),
    }
}

pub struct TcpTransport {
    stream: TcpStream,
    reader: FrameReader,
    idle_timeout: Duration,
}

impl TcpTransport {
    /// Connect to `host:port` (see [`parse_address`] for accepted forms).
    pub fn connect(address: &str) -> Result<Self> {
        crate::progress::stage("Connecting over Wi-Fi");
        let address = parse_address(address)?;
        let addrs: Vec<SocketAddr> = address
            .to_socket_addrs()
            .map_err(|e| Error::Protocol(format!("{address}: {e}")))?
            .collect();
        let mut last = None;
        for a in addrs {
            match TcpStream::connect_timeout(&a, CONNECT_TIMEOUT) {
                Ok(s) => return Self::from_stream(s),
                Err(e) => last = Some(e),
            }
        }
        Err(match last {
            Some(e) => Error::Protocol(format!("could not connect to {address}: {e}")),
            None => Error::Protocol(format!("{address} did not resolve to an address")),
        })
    }

    /// Wrap an already connected socket (used by tests).
    pub fn from_stream(stream: TcpStream) -> Result<Self> {
        stream.set_nodelay(true)?;
        stream.set_read_timeout(Some(Duration::from_millis(50)))?;
        stream.set_write_timeout(Some(IDLE_TIMEOUT))?;
        Ok(Self {
            stream,
            reader: FrameReader::new(),
            idle_timeout: IDLE_TIMEOUT,
        })
    }

    pub fn set_idle_timeout(&mut self, t: Duration) {
        self.idle_timeout = t;
    }
}

impl Transport for TcpTransport {
    fn request(&mut self, lines: &[String]) -> Result<String> {
        // A late reply from an earlier timed-out request must never answer this one: start clean
        // and drain whatever is already buffered on the socket.
        self.reader = FrameReader::new();
        self.stream.set_nonblocking(true)?;
        let mut sink = [0u8; 4096];
        while matches!(self.stream.read(&mut sink), Ok(n) if n > 0) {}
        self.stream.set_nonblocking(false)?;

        self.stream.write_all(&encode(lines))?;
        self.stream.flush()?;
        let started = Instant::now();
        let mut last_data = started;
        let mut buf = [0u8; 4096];
        while last_data.elapsed() < self.idle_timeout && started.elapsed() < TOTAL_TIMEOUT {
            match self.stream.read(&mut buf) {
                Ok(0) => {
                    return Err(Error::Io(std::io::Error::new(
                        std::io::ErrorKind::UnexpectedEof,
                        "the pedal closed the connection",
                    )))
                }
                Ok(n) => {
                    last_data = Instant::now();
                    if let Some(frame) = self.reader.push(&buf[..n])?.into_iter().next() {
                        return Ok(frame);
                    }
                    crate::progress::bytes(self.reader.pending());
                }
                Err(e)
                    if matches!(
                        e.kind(),
                        std::io::ErrorKind::TimedOut | std::io::ErrorKind::WouldBlock
                    ) => {}
                Err(e) => return Err(e.into()),
            }
        }
        Err(Error::Timeout)
    }
}

/// A StompStation heard advertising over Bluetooth: its name and the signal strength of the last
/// advertisement (dBm, `None` where the platform does not report one). Lives here, not in `ble`,
/// because that module is compiled out on platforms without Bluetooth (Android) and the start
/// screen's list is built everywhere.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BleFound {
    pub name: String,
    pub rssi: Option<i16>,
}

/// A pedal found on the network.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    /// mDNS instance name, e.g. `voidx1A2B`.
    pub name: String,
    /// `ip:port`, ready for [`TcpTransport::connect`].
    pub address: String,
}

/// Does an mDNS instance name or its TXT `id` look like a StompStation?
pub fn is_stomp_service(instance: &str, txt_id: Option<&str>) -> bool {
    let n = instance.to_lowercase();
    n.starts_with("voidx")
        || n.contains("stompstation")
        || n.contains("sonulab")
        || txt_id.is_some_and(|i| i.eq_ignore_ascii_case("voidx"))
}

/// The pedal an mDNS announcement (full name, TXT `id`, addresses, port) describes, if it is one
/// and has an IPv4 address.
#[cfg(feature = "wifi")]
fn found_from_parts(
    full: &str,
    txt_id: Option<&str>,
    mut v4: Vec<std::net::Ipv4Addr>,
    port: u16,
) -> Option<Found> {
    let instance = full.split("._http._tcp").next().unwrap_or(full);
    if !is_stomp_service(instance, txt_id) {
        return None;
    }
    // Prefer IPv4: it needs no zone id and every router hands one out.
    v4.sort();
    let ip = v4.first()?;
    Some(Found {
        name: instance.to_string(),
        address: format!("{ip}:{port}"),
    })
}

/// After the first pedal answers, how long a scan keeps listening for others.
const GRACE: Duration = Duration::from_millis(1500);

/// Has a network scan listened long enough? It stops [`GRACE`] after the first pedal answers, at
/// `wait` once one has, and at `longest` if none has (a slow unit or a busy network can take more
/// than a few seconds to answer; the Bluetooth scan waits in a similar way, see `ble::scan_done`).
pub fn discover_done(
    elapsed: Duration,
    since_first: Option<Duration>,
    wait: Duration,
    longest: Duration,
) -> bool {
    match since_first {
        Some(s) => s >= GRACE || elapsed >= wait,
        None => elapsed >= longest.max(wait),
    }
}

/// What a network scan heard, for the diagnostics log: counts only, never the names of other
/// people's devices.
#[derive(Default, Debug, PartialEq, Eq)]
pub struct NetHeard {
    /// `_http._tcp` services that resolved (printers, routers, the pedal...).
    pub services: usize,
    /// Of those, ones whose name or TXT `id` looks like a StompStation.
    pub pedals: usize,
    /// Pedals that announced no IPv4 address, so cannot be listed.
    pub pedals_without_ipv4: usize,
    /// Unrecognised services whose TXT record has a `MAC` key, as the PRO's does: a hint that a
    /// unit announces itself under a name this app does not know yet.
    pub unknown_with_mac: usize,
}

impl NetHeard {
    pub fn count(&mut self, pedal: bool, has_ipv4: bool, has_mac: bool) {
        self.services += 1;
        if pedal {
            self.pedals += 1;
            self.pedals_without_ipv4 += usize::from(!has_ipv4);
        } else {
            self.unknown_with_mac += usize::from(has_mac);
        }
    }

    pub fn summary(&self) -> String {
        format!(
            "heard {} _http._tcp service(s), {} like a pedal ({} without an IPv4 address), {} other(s) with a MAC in their TXT record",
            self.services, self.pedals, self.pedals_without_ipv4, self.unknown_with_mac
        )
    }
}

/// Browse `_http._tcp` for up to `wait` and return every pedal that answered (stops early once
/// one has, after a short grace period for others).
#[cfg(feature = "wifi")]
pub fn discover(wait: Duration) -> Result<Vec<Found>> {
    discover_up_to(wait, wait)
}

/// Like [`discover`], but while no pedal has answered keep listening up to `longest`. What the
/// scan heard, and any failure, goes to the diagnostics log.
#[cfg(feature = "wifi")]
pub fn discover_up_to(wait: Duration, longest: Duration) -> Result<Vec<Found>> {
    let r = browse(wait, longest);
    if let Err(e) = &r {
        crate::diag::log("wifi", format!("network scan failed: {e}"));
    }
    r
}

#[cfg(feature = "wifi")]
fn browse(wait: Duration, longest: Duration) -> Result<Vec<Found>> {
    use mdns_sd::{ServiceDaemon, ServiceEvent};
    let net = |e: mdns_sd::Error| Error::Protocol(format!("network discovery: {e}"));
    let daemon = ServiceDaemon::new().map_err(net)?;
    // The daemon runs its own thread and has no `Drop`: stop it on every way out.
    let rx = match daemon.browse("_http._tcp.local.") {
        Ok(rx) => rx,
        Err(e) => {
            let _ = daemon.shutdown();
            return Err(net(e));
        }
    };
    let started = Instant::now();
    let mut found: Vec<Found> = Vec::new();
    let mut heard = NetHeard::default();
    let mut first_at: Option<Instant> = None;
    while !discover_done(
        started.elapsed(),
        first_at.map(|t| t.elapsed()),
        wait,
        longest,
    ) {
        let Ok(ServiceEvent::ServiceResolved(info)) = rx.recv_timeout(Duration::from_millis(250))
        else {
            continue;
        };
        let v4: Vec<_> = info.get_addresses_v4().into_iter().collect();
        let txt_id = info.get_property_val_str("id");
        let instance = info
            .get_fullname()
            .split("._http._tcp")
            .next()
            .unwrap_or("");
        heard.count(
            is_stomp_service(instance, txt_id),
            !v4.is_empty(),
            info.get_property("MAC").is_some(),
        );
        let Some(f) = found_from_parts(info.get_fullname(), txt_id, v4, info.get_port()) else {
            continue;
        };
        if !found.iter().any(|g| g.address == f.address) {
            first_at.get_or_insert_with(Instant::now);
            crate::diag::log(
                "wifi",
                format!(
                    "pedal at {} after {} ms",
                    f.address,
                    started.elapsed().as_millis()
                ),
            );
            found.push(f);
        }
    }
    let _ = daemon.shutdown();
    crate::diag::log(
        "wifi",
        format!(
            "scan listened {} ms: {}",
            started.elapsed().as_millis(),
            heard.summary()
        ),
    );
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_need_a_port() {
        assert_eq!(
            parse_address(" 192.168.1.20:5555 ").unwrap(),
            "192.168.1.20:5555"
        );
        assert_eq!(parse_address("pedal.local:80").unwrap(), "pedal.local:80");
        assert_eq!(parse_address("[fe80::1]:5555").unwrap(), "[fe80::1]:5555");
        for bad in [
            "",
            "  ",
            "192.168.1.20",
            "host:",
            "host:0",
            "host:70000",
            ":5555",
            "fe80::1",
        ] {
            assert!(parse_address(bad).is_err(), "{bad:?} should be refused");
        }
    }

    #[test]
    fn recognises_the_pedals_announcement() {
        assert!(is_stomp_service("voidx1A2B", None));
        assert!(is_stomp_service("Kitchen", Some("voidx")));
        assert!(is_stomp_service("StompStation PRO", None));
        assert!(!is_stomp_service("Printer", None));
        assert!(!is_stomp_service("Printer", Some("other")));
    }

    #[cfg(feature = "wifi")]
    #[test]
    fn announcements_become_found_pedals() {
        let ip = |a, b, c, d| std::net::Ipv4Addr::new(a, b, c, d);
        let f = found_from_parts(
            "voidx1A2B._http._tcp.local.",
            Some("voidx"),
            vec![ip(192, 168, 1, 9), ip(192, 168, 1, 5)],
            5555,
        )
        .unwrap();
        assert_eq!(f.address, "192.168.1.5:5555");
        assert_eq!(f.name, "voidx1A2B");
        // not a pedal
        assert!(
            found_from_parts("Printer._http._tcp.local.", None, vec![ip(1, 2, 3, 4)], 80).is_none()
        );
        // no IPv4 address
        assert!(found_from_parts("voidx1._http._tcp.local.", None, vec![], 80).is_none());
    }

    #[test]
    fn a_network_scan_listens_longer_while_no_pedal_has_answered() {
        let s = Duration::from_millis;
        let (wait, longest) = (s(3_000), s(9_000));
        // nobody yet: keep going until `longest`
        assert!(!discover_done(s(3_000), None, wait, longest));
        assert!(!discover_done(s(8_900), None, wait, longest));
        assert!(discover_done(s(9_000), None, wait, longest));
        // a pedal answered: a short grace for others, never past `wait`
        assert!(!discover_done(s(1_000), Some(s(500)), wait, longest));
        assert!(discover_done(s(2_000), Some(s(1_500)), wait, longest));
        assert!(discover_done(s(3_000), Some(s(100)), wait, longest));
        // `longest` shorter than `wait` (plain `discover`) still waits `wait`
        assert!(!discover_done(s(2_000), None, wait, s(0)));
        assert!(discover_done(s(3_000), None, wait, s(0)));
    }

    #[test]
    fn what_a_network_scan_heard_is_counted_without_names() {
        let mut h = NetHeard::default();
        h.count(false, true, false); // a printer
        h.count(false, true, true); // unknown, MAC in TXT
        h.count(true, true, true); // the pedal
        h.count(true, false, true); // a pedal with only IPv6
        assert_eq!(
            h,
            NetHeard {
                services: 4,
                pedals: 2,
                pedals_without_ipv4: 1,
                unknown_with_mac: 1
            }
        );
        assert_eq!(
            h.summary(),
            "heard 4 _http._tcp service(s), 2 like a pedal (1 without an IPv4 address), 1 other(s) with a MAC in their TXT record"
        );
    }

    #[cfg(feature = "wifi")]
    #[test]
    fn discovery_returns_without_error_or_hangs() {
        // Whatever the network offers (usually nothing), a short scan must finish; a sandbox
        // without multicast may refuse to start the daemon, which is also a clean error.
        let t = Instant::now();
        let _ = discover(Duration::from_millis(300));
        assert!(t.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn unresolvable_hosts_and_closed_connections_are_errors() {
        let e = TcpTransport::connect("nonexistent.invalid:5555")
            .err()
            .unwrap();
        assert!(matches!(e, Error::Protocol(_)), "{e}");
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap().to_string();
        let h = std::thread::spawn(move || drop(l.accept().unwrap()));
        let mut t = TcpTransport::connect(&addr).unwrap();
        h.join().unwrap();
        let e = t.request(&["read root".to_string()]).unwrap_err();
        assert!(
            matches!(e, Error::Protocol(_) | Error::Io(_)),
            "closed peer: {e}"
        );
    }
}
