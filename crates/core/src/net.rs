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
    total_timeout: Duration,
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
            total_timeout: TOTAL_TIMEOUT,
        })
    }

    /// Hand replies over exactly as the pedal sent them, token line included (see [`FrameReader::verbatim`]).
    pub fn verbatim(mut self) -> Self {
        self.reader = FrameReader::verbatim();
        self
    }

    pub fn set_idle_timeout(&mut self, t: Duration) {
        self.idle_timeout = t;
    }

    /// Cap one reply, however steadily it trickles in (90 s unless set; a probe sets it short so a
    /// chatty service that is not a pedal cannot hold it).
    pub fn set_total_timeout(&mut self, t: Duration) {
        self.total_timeout = t;
    }
}

impl Transport for TcpTransport {
    fn tracks_lock(&self) -> bool {
        true
    }

    fn lock_signal(&self) -> Option<bool> {
        self.reader.last_token_verdict()
    }

    fn lock_challenge(&self) -> Option<String> {
        self.reader.last_token_challenge()
    }

    fn request(&mut self, lines: &[String]) -> Result<String> {
        // A late reply from an earlier timed-out request must never answer this one: start clean
        // and drain whatever is already buffered on the socket.
        self.reader.clear();
        self.stream.set_nonblocking(true)?;
        let mut sink = [0u8; 4096];
        while matches!(self.stream.read(&mut sink), Ok(n) if n > 0) {}
        self.stream.set_nonblocking(false)?;

        self.stream.write_all(&encode(lines))?;
        self.stream.flush()?;
        let started = Instant::now();
        let mut last_data = started;
        let mut buf = [0u8; 4096];
        while last_data.elapsed() < self.idle_timeout && started.elapsed() < self.total_timeout {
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
    /// What to call it: the unit's own name when it was asked (a sweep), else `StompStation`. Never the
    /// mDNS instance name: on a real PRO that carries the full device id (`voidx` + id).
    pub name: String,
    /// [`unit_key`] of the unit's id, when it is known (from the announcement or a sweep): lets the app
    /// show a nickname without ever holding the id.
    pub key: Option<String>,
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

/// Does a unit's own name (`root\sys\_name`, or a Bluetooth name) look like a StompStation?
pub fn is_unit_name(name: &str) -> bool {
    let n = name.to_lowercase();
    n.contains("stompstation") || n.contains("sonulab") || n.contains("amp station")
}

/// What asking one address for its name found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Probe {
    /// Nothing accepted a connection.
    Closed,
    /// Something accepted the connection but did not answer as a pedal.
    Other,
    Pedal(Found),
}

/// Ask `addr` for its name, read-only: connect within `connect`, send one `read` of `root\sys\_name` and
/// `root\sys\_id`, and give the reply `reply` in all. The id only becomes a [`unit_key`] and is never kept.
pub fn probe(addr: SocketAddr, connect: Duration, reply: Duration) -> Probe {
    let Ok(stream) = TcpStream::connect_timeout(&addr, connect) else {
        return Probe::Closed;
    };
    let Ok(mut t) = TcpTransport::from_stream(stream) else {
        return Probe::Other;
    };
    t.set_idle_timeout(reply);
    t.set_total_timeout(reply);
    // The name says whether it is a pedal; the id only becomes a key and is dropped here.
    let paths = ["root\\sys\\_name", "root\\sys\\_id"].map(String::from);
    let got = crate::client::Client::new(t)
        .read_values(&paths)
        .unwrap_or_default();
    let text = |i: usize| -> Option<String> { got.get(i)?.as_ref()?.as_str().map(str::to_string) };
    match text(0) {
        Some(name) if is_unit_name(&name) => Probe::Pedal(Found {
            name,
            key: text(1).and_then(|id| unit_key(&id)),
            address: addr.to_string(),
        }),
        _ => Probe::Other,
    }
}

/// The addresses a sweep tries around `own` on a network with netmask `mask`: the whole subnet, but
/// never more than the /24 around `own` (a wide office network is not swept), without `own`, the
/// network and the broadcast address. Only private (RFC 1918) networks are swept.
pub fn sweep_hosts(own: std::net::Ipv4Addr, mask: std::net::Ipv4Addr) -> Vec<std::net::Ipv4Addr> {
    if !own.is_private() {
        return Vec::new();
    }
    let mask = u32::from(mask) | 0xFFFF_FF00;
    let ip = u32::from(own);
    let network = ip & mask;
    let broadcast = network | !mask;
    (network + 1..broadcast)
        .filter(|&a| a != ip)
        .map(std::net::Ipv4Addr::from)
        .collect()
}

/// After a sweep: how much was tried and what answered, for the diagnostics log (no names).
#[derive(Default, Debug, PartialEq, Eq)]
pub struct Swept {
    pub tried: usize,
    pub open: usize,
    pub pedals: usize,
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
        name: "StompStation".to_string(),
        // A PRO's instance is `voidx` + its device id (checked on a real PRO, 2026-12-18).
        key: instance
            .get(..5)
            .filter(|p| p.eq_ignore_ascii_case("voidx"))
            .and_then(|_| unit_key(&instance[5..])),
        address: format!("{ip}:{port}"),
    })
}

/// A short, stable key for a unit, made from its device id (`root\sys\_id`) so the app can remember
/// things about a unit (a nickname) without keeping or showing the id: SHA-256 of the id's hex digits,
/// lower case, cut to 16 hex characters. `None` when the id has too few hex digits to tell units apart.
pub fn unit_key(id: &str) -> Option<String> {
    use sha2::{Digest, Sha256};
    let hex: String = id
        .chars()
        .filter(char::is_ascii_hexdigit)
        .map(|c| c.to_ascii_lowercase())
        .collect();
    if hex.len() < 8 {
        return None;
    }
    let digest = Sha256::digest(hex.as_bytes());
    Some(digest.iter().take(8).map(|b| format!("{b:02x}")).collect())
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

/// Whether an interface could be the network a pedal is on. VPN tunnels, containers and virtual machines
/// also get private addresses (a work VPN's 10.x, a Docker bridge), and asking 253 hosts there for a pedal
/// is slow at best and looks like a port scan at worst, so they are left out by name.
pub fn is_sweepable_interface(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    const PREFIXES: [&str; 20] = [
        "utun",
        "tun",
        "tap",
        "wg",
        "ppp",
        "ipsec",
        "gif",
        "stf",
        "docker",
        "br-",
        "veth",
        "vmnet",
        "vboxnet",
        "virbr",
        "zt",
        "tailscale",
        "awdl",
        "llw",
        "bridge",
        "anpi",
    ];
    const ANYWHERE: [&str; 9] = [
        "vethernet",
        "virtualbox",
        "vmware",
        "hyper-v",
        "wireguard",
        "tailscale",
        "openvpn",
        "tap-",
        "zerotier",
    ];
    !PREFIXES.iter().any(|p| n.starts_with(p)) && !ANYWHERE.iter().any(|w| n.contains(w))
}

/// At most this many networks are swept, so a sweep stays a few seconds.
pub const SWEEP_NETS: usize = 2;

/// The private IPv4 networks this machine is on, as (own address, netmask), without tunnels and virtual
/// interfaces ([`is_sweepable_interface`]).
#[cfg(feature = "wifi")]
pub fn local_networks() -> Vec<(std::net::Ipv4Addr, std::net::Ipv4Addr)> {
    let Ok(ifs) = if_addrs::get_if_addrs() else {
        return Vec::new();
    };
    let mut nets: Vec<_> = ifs
        .into_iter()
        .filter(|i| !i.is_loopback())
        .filter(|i| is_sweepable_interface(&i.name))
        .filter_map(|i| match i.addr {
            if_addrs::IfAddr::V4(v4) if v4.ip.is_private() => Some((v4.ip, v4.netmask)),
            _ => None,
        })
        .collect();
    nets.sort();
    nets.dedup();
    nets
}

/// The ports to sweep: no 0, no repeats (the first one kept, so the most recent stays first), at most
/// [`SWEEP_PORTS`].
pub fn sweep_ports(ports: &[u16]) -> Vec<u16> {
    let mut out: Vec<u16> = Vec::new();
    for &p in ports {
        if p != 0 && !out.contains(&p) {
            out.push(p);
        }
    }
    out.truncate(SWEEP_PORTS);
    out
}

/// How many addresses a sweep asks at once.
const SWEEP_THREADS: usize = 64;
/// At most this many ports are swept (the ones the app has seen pedals on).
pub const SWEEP_PORTS: usize = 4;

/// Look for pedals without mDNS: ask every address on this machine's private networks (at most the
/// /24 around each) on each of `ports` for its name, read-only (see [`probe`]). For when announcements
/// do not get through; the ports come from earlier announcements or addresses that worked.
#[cfg(feature = "wifi")]
pub fn sweep(ports: &[u16]) -> Vec<Found> {
    let ports = sweep_ports(ports);
    let mut nets = local_networks();
    nets.truncate(SWEEP_NETS);
    let targets: Vec<SocketAddr> = nets
        .iter()
        .flat_map(|&(ip, mask)| sweep_hosts(ip, mask))
        .flat_map(|h| ports.iter().map(move |&p| SocketAddr::from((h, p))))
        .collect();
    let (found, swept) = sweep_targets(
        &targets,
        Duration::from_millis(300),
        Duration::from_millis(800),
    );
    crate::diag::log(
        "wifi",
        format!(
            "sweep of {} network(s) on {} port(s): asked {} address(es), {} accepted a connection, {} pedal(s)",
            nets.len(),
            ports.len(),
            swept.tried,
            swept.open,
            swept.pedals
        ),
    );
    for f in &found {
        crate::diag::log("wifi", format!("sweep found a pedal at {}", f.address));
    }
    found
}

/// Probe `targets` in parallel; pedals in the order of `targets`.
pub fn sweep_targets(
    targets: &[SocketAddr],
    connect: Duration,
    reply: Duration,
) -> (Vec<Found>, Swept) {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;
    let next = AtomicUsize::new(0);
    let results: Mutex<Vec<(usize, Probe)>> = Mutex::new(Vec::new());
    std::thread::scope(|s| {
        for _ in 0..SWEEP_THREADS.min(targets.len()) {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some(&addr) = targets.get(i) else { break };
                let p = probe(addr, connect, reply);
                if p != Probe::Closed {
                    if let Ok(mut r) = results.lock() {
                        r.push((i, p));
                    }
                }
            });
        }
    });
    let mut results = results.into_inner().unwrap_or_default();
    results.sort_by_key(|(i, _)| *i);
    let mut swept = Swept {
        tried: targets.len(),
        open: results.len(),
        ..Swept::default()
    };
    let found: Vec<Found> = results
        .into_iter()
        .filter_map(|(_, p)| match p {
            Probe::Pedal(f) => Some(f),
            _ => None,
        })
        .collect();
    swept.pedals = found.len();
    (found, swept)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tunnels_and_virtual_interfaces_are_not_swept() {
        for ok in [
            "en0", "en1", "eth0", "wlan0", "wlp2s0", "Wi-Fi", "Ethernet", "WLAN",
        ] {
            assert!(is_sweepable_interface(ok), "{ok}");
        }
        for no in [
            "utun3",
            "tun0",
            "wg0",
            "ppp0",
            "docker0",
            "br-1a2b",
            "veth12",
            "vmnet8",
            "vboxnet0",
            "virbr0",
            "bridge100",
            "tailscale0",
            "zt7nnig26",
            "awdl0",
            "vEthernet (WSL)",
            "VirtualBox Host-Only Network",
            "VMware Network Adapter VMnet1",
            "OpenVPN TAP-Windows6",
        ] {
            assert!(!is_sweepable_interface(no), "{no}");
        }
    }

    #[test]
    fn sweep_ports_drop_zero_and_repeats_keeping_the_order() {
        assert_eq!(sweep_ports(&[8080, 0, 80, 8080, 81]), [8080, 80, 81]);
        assert_eq!(sweep_ports(&[1, 2, 3, 4, 5, 1]), [1, 2, 3, 4]);
        assert!(sweep_ports(&[0]).is_empty());
    }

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
        assert_eq!(
            f.name, "StompStation",
            "never the instance name: it holds the device id"
        );
        assert_eq!(f.key, None, "too short an id to key");
        // a PRO's instance is `voidx` + its id: the key is the id's, and the id itself is not kept
        let pro = found_from_parts(
            "VOIDX0123456789abcdef0123456789ab._http._tcp.local.",
            None,
            vec![ip(192, 168, 1, 5)],
            8080,
        )
        .unwrap();
        assert_eq!(pro.key, unit_key("0123456789ABCDEF0123456789AB"));
        assert!(!format!("{pro:?}").contains("0123456789"));
        // a pedal recognised by name or TXT only has no key
        let named = found_from_parts(
            "StompStation PRO._http._tcp.local.",
            None,
            vec![ip(10, 0, 0, 2)],
            80,
        )
        .unwrap();
        assert_eq!(named.key, None);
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
    fn a_sweep_covers_the_private_slash_24_around_this_machine() {
        let ip = std::net::Ipv4Addr::new;
        let hosts = sweep_hosts(ip(192, 168, 1, 20), ip(255, 255, 255, 0));
        assert_eq!(hosts.len(), 253); // .1 to .254, without .20
        assert_eq!(hosts.first(), Some(&ip(192, 168, 1, 1)));
        assert_eq!(hosts.last(), Some(&ip(192, 168, 1, 254)));
        assert!(!hosts.contains(&ip(192, 168, 1, 20)));
        // a wider network is cut to the /24 around this machine
        let wide = sweep_hosts(ip(10, 0, 5, 9), ip(255, 0, 0, 0));
        assert_eq!(wide.len(), 253);
        assert!(wide.iter().all(|h| h.octets()[..3] == [10, 0, 5]));
        // a narrower one is kept as it is
        let narrow = sweep_hosts(ip(172, 16, 0, 66), ip(255, 255, 255, 192));
        assert_eq!(narrow.first(), Some(&ip(172, 16, 0, 65)));
        assert_eq!(narrow.last(), Some(&ip(172, 16, 0, 126)));
        assert_eq!(narrow.len(), 61);
        // public, link-local and loopback addresses are never swept
        assert!(sweep_hosts(ip(8, 8, 8, 8), ip(255, 255, 255, 0)).is_empty());
        assert!(sweep_hosts(ip(169, 254, 3, 4), ip(255, 255, 0, 0)).is_empty());
        assert!(sweep_hosts(ip(127, 0, 0, 1), ip(255, 0, 0, 0)).is_empty());
    }

    #[test]
    fn a_unit_key_is_short_stable_and_hides_the_id() {
        let k = unit_key("0123456789abcdef0123456789ab").unwrap();
        assert_eq!(k.len(), 16);
        assert!(k.chars().all(|c| c.is_ascii_hexdigit()));
        // case, separators and stray characters do not change it
        assert_eq!(unit_key("0123456789ABCDEF0123456789AB\r\n").unwrap(), k);
        assert_eq!(
            unit_key("01:23:45:67:89:ab:cd:ef:01:23:45:67:89:ab").unwrap(),
            k
        );
        assert_ne!(unit_key("0123456789abcdef0123456789ac").unwrap(), k);
        assert!(!k.contains("0123"));
        // too little to tell units apart
        assert_eq!(unit_key(""), None);
        assert_eq!(unit_key("1a2b"), None);
    }

    #[test]
    fn unit_names_are_recognised() {
        assert!(is_unit_name("StompStation PRO"));
        assert!(is_unit_name("StompStation CORE"));
        assert!(is_unit_name("AMP Station"));
        assert!(!is_unit_name("Living room TV"));
        assert!(!is_unit_name(""));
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
