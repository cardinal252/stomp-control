//! USB serial transport (CDC-ACM). Baud rate is irrelevant for the PRO's USB port.

use crate::client::Transport;
use crate::error::{Error, Result};
use crate::frame::{encode, FrameReader};
use std::io::{Read, Write};
use std::time::{Duration, Instant};

const USB_VID: u16 = 0x1d6b;
const USB_PID: u16 = 0x0104;

/// Serial ports that look like a StompStation (product name or USB IDs).
pub fn find_ports() -> Result<Vec<String>> {
    let ports = serialport::available_ports().map_err(|e| Error::Protocol(e.to_string()))?;
    Ok(ports
        .into_iter()
        .filter(is_stomp_port)
        .map(|p| p.port_name)
        // macOS lists both tty.* and cu.*; prefer cu.* (no carrier wait)
        .filter(|n| !n.contains("/tty."))
        .collect())
}

/// What the diagnostics log says about this computer's serial ports, so a unit the app does not recognise on USB
/// (another USB chip, a missing driver) shows up in a user's log. Each USB port gives its vendor and product IDs,
/// maker and product name and whether it matched; never its serial number or port name (on macOS the name
/// can carry the serial number). Other kinds of port are only counted.
// coverage: the ports come from the system; `describe_usb_ports` is tested.
pub fn usb_port_report() -> Vec<String> {
    match serialport::available_ports() {
        Ok(ports) => describe_usb_ports(&ports),
        Err(e) => vec![format!("serial ports could not be listed: {e}")],
    }
}

/// Longest maker or product name written to the log.
const USB_NAME_MAX: usize = 40;

fn short(name: Option<&str>) -> String {
    match name.map(str::trim).filter(|n| !n.is_empty()) {
        Some(n) => format!("\"{}\"", n.chars().take(USB_NAME_MAX).collect::<String>()),
        None => "none".into(),
    }
}

/// The log lines for `ports` (see [`usb_port_report`]).
pub fn describe_usb_ports(ports: &[serialport::SerialPortInfo]) -> Vec<String> {
    // macOS lists every device twice (tty.* and cu.*): describe it once
    let ports: Vec<_> = ports
        .iter()
        .filter(|p| !p.port_name.contains("/tty."))
        .collect();
    let mut out = Vec::new();
    let mut others = 0;
    for p in &ports {
        match &p.port_type {
            serialport::SerialPortType::UsbPort(u) => out.push(format!(
                "usb serial port {:04x}:{:04x}, maker {}, product {}: {}",
                u.vid,
                u.pid,
                short(u.manufacturer.as_deref()),
                short(u.product.as_deref()),
                if is_stomp_port(p) {
                    "recognised as a pedal"
                } else {
                    "not recognised"
                }
            )),
            _ => others += 1,
        }
    }
    out.insert(
        0,
        format!(
            "serial ports: {} usb, {} other (not usb, not listed)",
            ports.len() - others,
            others
        ),
    );
    out
}

/// A USB serial port whose product name or USB IDs match the pedal.
fn is_stomp_port(p: &serialport::SerialPortInfo) -> bool {
    match &p.port_type {
        serialport::SerialPortType::UsbPort(u) => {
            u.product
                .as_deref()
                .is_some_and(|n| n.to_lowercase().contains("stompstation"))
                || (u.vid == USB_VID && u.pid == USB_PID)
        }
        _ => false,
    }
}

pub struct SerialTransport {
    port: Box<dyn serialport::SerialPort>,
    reader: FrameReader,
    /// Give up when no byte arrives for this long.
    timeout: Duration,
}

/// Hard cap for one reply, however steadily it trickles in (the tree is ~96 KB).
const TOTAL_TIMEOUT: Duration = Duration::from_secs(90);

impl SerialTransport {
    // coverage: the success path needs a real USB CDC-ACM device (a pty cannot be reopened by
    // path on macOS, see the pseudo-terminal test); only the error path is unit tested.
    pub fn open(path: &str) -> Result<Self> {
        crate::progress::stage("Opening the USB port");
        let mut port = serialport::new(path, 115_200)
            .timeout(Duration::from_millis(50))
            .open()
            .map_err(|e| Error::Protocol(format!("{path}: {e}")))?;
        let _ = port.write_data_terminal_ready(true);
        let _ = port.write_request_to_send(true);
        let _ = port.clear(serialport::ClearBuffer::All);
        Ok(Self {
            port,
            reader: FrameReader::new(),
            timeout: Duration::from_secs(5),
        })
    }

    /// Hand replies over exactly as the pedal sent them, token line included (see [`FrameReader::verbatim`]).
    pub fn verbatim(mut self) -> Self {
        self.reader = FrameReader::verbatim();
        self
    }

    /// Open the first StompStation found.
    // coverage: needs a real USB StompStation to be enumerated.
    pub fn open_first() -> Result<Self> {
        let p = find_ports()?.into_iter().next().ok_or(Error::NoDevice)?;
        Self::open(&p)
    }
}

impl Transport for SerialTransport {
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
        // Forget anything left from an earlier (timed-out) request, so a late reply or a
        // partial frame can never be mistaken for this request's answer.
        self.reader.clear();
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.port.write_all(&encode(lines))?;
        self.port.flush()?;
        let started = Instant::now();
        let mut last_data = started;
        let mut buf = [0u8; 4096];
        while last_data.elapsed() < self.timeout && started.elapsed() < TOTAL_TIMEOUT {
            match self.port.read(&mut buf) {
                Ok(0) => {}
                Ok(n) => {
                    last_data = Instant::now();
                    // One request has one reply frame; anything after it is stale and is dropped
                    // (the next request starts from a clean reader).
                    if let Some(frame) = self.reader.push(&buf[..n])?.into_iter().next() {
                        return Ok(frame);
                    }
                    crate::progress::bytes(self.reader.pending());
                }
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(e.into()),
            }
        }
        Err(Error::Timeout)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use crate::SimDevice;
    use serialport::{SerialPortInfo, SerialPortType, UsbPortInfo};

    fn usb(vid: u16, pid: u16, product: Option<&str>) -> SerialPortInfo {
        SerialPortInfo {
            port_name: "/dev/cu.test".into(),
            port_type: SerialPortType::UsbPort(UsbPortInfo {
                vid,
                pid,
                serial_number: None,
                manufacturer: None,
                product: product.map(String::from),
            }),
        }
    }

    #[test]
    fn ports_are_recognised_by_name_or_usb_ids() {
        assert!(is_stomp_port(&usb(1, 2, Some("StompStation PRO"))));
        assert!(is_stomp_port(&usb(USB_VID, USB_PID, None)));
        assert!(!is_stomp_port(&usb(USB_VID, 1, Some("Keyboard"))));
        assert!(!is_stomp_port(&usb(1, 2, None)));
        let other = SerialPortInfo {
            port_name: "x".into(),
            port_type: SerialPortType::Unknown,
        };
        assert!(!is_stomp_port(&other));
    }

    #[test]
    fn usb_ports_are_described_without_serial_numbers_or_names() {
        let mut core = usb(0x303a, 0x1001, Some("StompStation CORE"));
        let mut chip = usb(0x10c4, 0xea60, Some(&"CP2102 USB to UART Bridge".repeat(3)));
        if let SerialPortType::UsbPort(u) = &mut chip.port_type {
            u.manufacturer = Some("Silicon Labs".into());
            u.serial_number = Some("SECRET123".into());
        }
        chip.port_name = "/dev/cu.usbserial-SECRET123".into();
        core.port_name = "/dev/cu.usbmodem1".into();
        let mut twin = core.clone();
        twin.port_name = "/dev/tty.usbmodem1".into();
        let other = SerialPortInfo {
            port_name: "/dev/cu.Bluetooth-Incoming-Port".into(),
            port_type: SerialPortType::Unknown,
        };
        let lines = describe_usb_ports(&[core, twin, chip, other]);
        assert_eq!(
            lines[0],
            "serial ports: 2 usb, 1 other (not usb, not listed)"
        );
        assert_eq!(
            lines[1],
            "usb serial port 303a:1001, maker none, product \"StompStation CORE\": recognised as a pedal"
        );
        assert!(lines[2]
            .starts_with("usb serial port 10c4:ea60, maker \"Silicon Labs\", product \"CP2102"));
        assert!(lines[2].ends_with(": not recognised"));
        assert_eq!(lines.len(), 3);
        let all = lines.join("\n");
        assert!(!all.contains("SECRET") && !all.contains("/dev/") && !all.contains("Bluetooth"));
        assert!(usb_port_report()[0].starts_with("serial ports"));
    }

    #[test]
    fn finding_ports_works_without_hardware() {
        assert!(find_ports().is_ok());
        assert!(SerialTransport::open("/dev/does-not-exist").is_err());
    }

    /// A pseudo-terminal pair stands in for the USB cable: the transport wraps the slave side
    /// like a real port (opening a real one is not possible without the device), a thread plays the pedal on the master side.
    #[cfg(unix)]
    #[test]
    fn requests_round_trip_over_a_pseudo_terminal() {
        let (mut master, slave) = serialport::TTYPort::pair().unwrap();
        let mut t = SerialTransport {
            port: Box::new(slave),
            reader: FrameReader::new(),
            timeout: Duration::from_millis(400),
        };
        std::thread::spawn(move || {
            let mut dev =
                SimDevice::from_browse(include_str!("../../../tests/fixtures/pro_tree.txt"))
                    .unwrap();
            let (mut pending, mut buf, mut n) = (Vec::new(), [0u8; 4096], 0);
            loop {
                match master.read(&mut buf) {
                    Ok(k) if k > 0 => pending.extend_from_slice(&buf[..k]),
                    Ok(_) => {}
                    Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                    Err(_) => return,
                }
                while let Some(i) = pending.iter().position(|&b| b == 0) {
                    let req: Vec<u8> = pending.drain(..=i).collect();
                    n += 1;
                    if n > 1 {
                        continue; // go silent after the first answer
                    }
                    let mut out = dev
                        .handle_frame(&String::from_utf8_lossy(&req[..i]))
                        .into_bytes();
                    out.push(0);
                    let _ = master.write_all(&out);
                }
            }
        });
        let r = t.request(&["read root\\sys\\_name".to_string()]).unwrap();
        assert!(r.contains("StompStation"), "{r}");
        assert!(matches!(
            t.request(&["read root\\sys\\_ver".to_string()]),
            Err(Error::Timeout)
        ));
    }
}
