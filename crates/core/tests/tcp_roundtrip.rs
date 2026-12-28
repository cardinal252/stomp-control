//! The TCP (Wi-Fi) transport against the simulator served over loopback.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::Duration;
use stomp_core::net::TcpTransport;
use stomp_core::{Client, SimDevice};

const FIXTURE: &str = include_str!("../../../tests/fixtures/pro_tree.txt");

/// Serve a simulated pedal on a free loopback port; replies are written in odd-sized pieces so
/// frames arrive split across reads. `silent_after` stops answering after that many requests.
fn serve(chunk: usize, silent_after: Option<usize>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap().to_string();
    std::thread::spawn(move || {
        let Ok((mut s, _)) = listener.accept() else {
            return;
        };
        let mut dev = SimDevice::from_browse(FIXTURE).unwrap();
        let (mut pending, mut buf, mut n) = (Vec::new(), [0u8; 4096], 0);
        loop {
            let Ok(k) = s.read(&mut buf) else { return };
            if k == 0 {
                return;
            }
            pending.extend_from_slice(&buf[..k]);
            while let Some(i) = pending.iter().position(|&b| b == 0) {
                let req: Vec<u8> = pending.drain(..=i).collect();
                n += 1;
                if silent_after.is_some_and(|m| n > m) {
                    continue;
                }
                let reply = dev.handle_frame(&String::from_utf8_lossy(&req[..i]));
                let mut out = reply.into_bytes();
                out.push(0);
                for piece in out.chunks(chunk) {
                    if s.write_all(piece).is_err() {
                        return;
                    }
                }
            }
        }
    });
    addr
}

#[test]
fn full_session_over_tcp() {
    let mut c = Client::new(TcpTransport::connect(&serve(1000, None)).unwrap());
    assert_eq!(c.info().unwrap().name, "StompStation PRO");
    let tree = c.browse("root").unwrap();
    assert_eq!(tree.len(), 635);
}

#[test]
fn a_reply_split_into_tiny_pieces_is_reassembled() {
    let mut c = Client::new(TcpTransport::connect(&serve(7, None)).unwrap());
    assert!(!c.info().unwrap().version.is_empty());
}

#[test]
fn a_silent_pedal_times_out_and_the_next_request_is_not_confused() {
    let mut t = TcpTransport::connect(&serve(4096, Some(1))).unwrap();
    t.set_idle_timeout(Duration::from_millis(300));
    let mut c = Client::new(t);
    assert!(c.read_value("root\\sys\\_name").is_ok());
    assert!(matches!(
        c.read_value("root\\sys\\_ver"),
        Err(stomp_core::Error::Timeout)
    ));
}

#[test]
fn nothing_listening_is_a_clear_error() {
    let port = {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        l.local_addr().unwrap().port()
    };
    let e = TcpTransport::connect(&format!("127.0.0.1:{port}"))
        .err()
        .unwrap();
    assert!(e.to_string().contains("could not connect"), "{e}");
}

/// A listener that accepts and then answers `reply` (or nothing) to whatever it is sent.
fn serve_other(reply: Option<&'static [u8]>) -> std::net::SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for s in listener.incoming() {
            let Ok(mut s) = s else { return };
            let mut buf = [0u8; 256];
            let _ = s.read(&mut buf);
            if let Some(r) = reply {
                let _ = s.write_all(r);
            }
            std::thread::sleep(Duration::from_secs(3));
        }
    });
    addr
}

/// An address that refuses connections for as long as the returned stream is kept: the port is taken by the client
/// end of a connection, so nothing listens on it, and no other test (or a connection's own source port) can be given
/// it, as happens with a port that was only just let go.
fn closed_port() -> (std::net::SocketAddr, std::net::TcpStream) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let held = std::net::TcpStream::connect(l.local_addr().unwrap()).unwrap();
    (held.local_addr().unwrap(), held)
}

#[test]
fn a_probe_finds_the_pedal_by_its_name_and_nothing_else() {
    use stomp_core::net::{probe, Probe};
    let ms = Duration::from_millis;
    let pedal = serve(1000, None).parse().unwrap();
    match probe(pedal, ms(500), ms(800)) {
        Probe::Pedal(f) => {
            assert_eq!(f.name, "StompStation PRO");
            assert_eq!(f.address, pedal.to_string());
            // the id is read once, kept only as its key (a second simulated pedal has the same id)
            let mut c = Client::new(TcpTransport::connect(&serve(1000, None)).unwrap());
            assert_eq!(f.key, stomp_core::net::unit_key(&c.info().unwrap().id));
            assert!(f.key.is_some());
        }
        other => panic!("{other:?}"),
    }
    // a web server, a silent service and a closed port are not pedals, and none holds the probe
    let started = std::time::Instant::now();
    let web = serve_other(Some(b"HTTP/1.1 400 Bad Request\r\n\r\n"));
    assert_eq!(probe(web, ms(500), ms(800)), Probe::Other);
    assert_eq!(probe(serve_other(None), ms(500), ms(800)), Probe::Other);
    let (closed, _held) = closed_port();
    assert_eq!(probe(closed, ms(500), ms(800)), Probe::Closed);
    assert!(
        started.elapsed() < Duration::from_secs(4),
        "{:?}",
        started.elapsed()
    );
}

#[test]
fn a_sweep_returns_the_pedals_among_many_addresses_in_order() {
    use stomp_core::net::sweep_targets;
    let ms = Duration::from_millis;
    let first = serve(1000, None).parse().unwrap();
    let second = serve(1000, None).parse().unwrap();
    let (mut targets, _held): (Vec<std::net::SocketAddr>, Vec<_>) =
        (0..40).map(|_| closed_port()).unzip();
    targets.insert(5, first);
    targets.insert(20, serve_other(Some(b"hello")));
    targets.push(second);
    let (found, swept) = sweep_targets(&targets, ms(300), ms(800));
    assert_eq!(
        found.iter().map(|f| f.address.clone()).collect::<Vec<_>>(),
        vec![first.to_string(), second.to_string()]
    );
    assert_eq!((swept.tried, swept.open, swept.pedals), (43, 3, 2));
}
