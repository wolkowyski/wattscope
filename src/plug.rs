//! Optional smart plug on the local network: the only way to measure the real total.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

use crate::config::PlugKind;
use crate::say;

const TIMEOUT: Duration = Duration::from_secs(2);
const MAX_RESPONSE: u64 = 64 * 1024;

pub fn read_watts(kind: PlugKind, addr: SocketAddr) -> Result<f64, String> {
    let (path, field) = match kind {
        PlugKind::Shelly2 => ("/rpc/Switch.GetStatus?id=0", "apower"),
        PlugKind::Shelly1 => ("/meter/0", "power"),
        PlugKind::Tasmota => ("/cm?cmnd=Status%2010", "Power"),
    };
    let ip = addr.ip();
    let body =
        get(addr, path).map_err(|_| say!("no responde en {ip}", "does not answer at {ip}"))?;
    json_number(&body, field).ok_or_else(|| {
        say!(
            "responde en {ip}, pero no informa potencia: revisá el modelo elegido",
            "answers at {ip} but does not report its power: check the chosen model"
        )
    })
}

/// Minimal HTTP client, also used to recognise another wattscope already running.
pub fn get(addr: SocketAddr, path: &str) -> std::io::Result<String> {
    get_with(addr, path, "")
}

/// `headers`: whole lines, each one with its ending.
pub fn get_with(addr: SocketAddr, path: &str, headers: &str) -> std::io::Result<String> {
    // HTTP/1.0 so the device answers in one piece and closes the connection.
    let request = format!("GET {path} HTTP/1.0\r\nHost: {addr}\r\n{headers}\r\n");
    send(addr, &request)
}

/// Sends a whole request and brings the whole answer.
pub fn send(addr: SocketAddr, request: &str) -> std::io::Result<String> {
    let mut stream = TcpStream::connect_timeout(&addr, TIMEOUT)?;
    stream.set_read_timeout(Some(TIMEOUT))?;
    stream.set_write_timeout(Some(TIMEOUT))?;
    // Sent as one block: small devices may only look at the first one.
    stream.write_all(request.as_bytes())?;
    let mut body = Vec::new();
    stream.take(MAX_RESPONSE).read_to_end(&mut body)?;
    Ok(String::from_utf8_lossy(&body).into_owned())
}

/// First number stored under `"field":`. Multi-channel Tasmota plugs report an array: the first
/// channel is used.
fn json_number(json: &str, field: &str) -> Option<f64> {
    let key = format!("\"{field}\"");
    let rest = &json[json.find(&key)? + key.len()..];
    let rest = rest.trim_start().strip_prefix(':')?;
    let rest = rest.trim_start().trim_start_matches('[').trim_start();
    let end = rest
        .find(|c: char| !matches!(c, '0'..='9' | '.' | '-' | '+' | 'e' | 'E'))
        .unwrap_or(rest.len());
    rest[..end].parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn reads_the_power_field_of_each_device() {
        let shelly2 = r#"{"id":0,"output":true,"apower":87.4,"voltage":221.3}"#;
        assert_eq!(json_number(shelly2, "apower"), Some(87.4));
        let shelly1 = r#"{"power": 0, "is_valid": true}"#;
        assert_eq!(json_number(shelly1, "power"), Some(0.0));
        let tasmota = r#"{"StatusSNS":{"ENERGY":{"ApparentPower":95,"Power":88,"Factor":0.93}}}"#;
        assert_eq!(json_number(tasmota, "Power"), Some(88.0));
        assert_eq!(json_number(r#"{"Power":[42, 0]}"#, "Power"), Some(42.0));
        assert_eq!(json_number(r#"{"apower":null}"#, "apower"), None);
    }

    #[test]
    fn asks_the_device_over_http() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = server.local_addr().unwrap();
        let device = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = [0u8; 256];
            let n = stream.read(&mut request).unwrap();
            stream
                .write_all(b"HTTP/1.1 200 OK\r\n\r\n{\"apower\":91.5}")
                .unwrap();
            String::from_utf8_lossy(&request[..n]).into_owned()
        });
        assert_eq!(read_watts(PlugKind::Shelly2, addr), Ok(91.5));
        assert!(
            device
                .join()
                .unwrap()
                .starts_with("GET /rpc/Switch.GetStatus?id=0 ")
        );
    }
}
