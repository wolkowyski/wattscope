//! The page and its data, served on 127.0.0.1 only. One thread per connection: the few browser
//! tabs that can be open do not justify a web framework.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

use crate::collector::{Hub, unix_time};
use crate::diagnose;
use crate::psu;
use crate::trend::DAY;

const INDEX_HTML: &str = include_str!("../web/index.html");
/// How far back the page can go when it groups energy by day and month.
const REPORT_SECONDS: u64 = 400 * 24 * 3600;
const MAX_REQUEST: u64 = 16 * 1024;
/// What `/version` answers starts like this, so a second launch recognises the first one.
pub const NAME: &str = "wattscope ";

fn respond(stream: &mut TcpStream, status: &str, kind: &str, body: &str) -> std::io::Result<()> {
    let response = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {kind}; charset=utf-8\r\n\
         Content-Length: {}\r\n\
         Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; \
         style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; \
         form-action 'none'; frame-ancestors 'self'\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Referrer-Policy: no-referrer\r\n\
         Cache-Control: no-store\r\n\
         Connection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes())
}

fn stream_events(mut stream: TcpStream, hub: &Hub) -> std::io::Result<()> {
    stream.write_all(
        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n",
    )?;
    let _watching = hub.watch();
    let mut sent = 0;
    loop {
        let (events, seq) = hub.events_after(sent);
        sent = seq;
        // The comment also detects closed tabs.
        let data = if events.is_empty() {
            ": keep-alive\n\n"
        } else {
            &events
        };
        stream.write_all(data.as_bytes())?;
    }
}

/// Other websites open in the browser can reach 127.0.0.1 too. Requiring our own host name stops
/// DNS rebinding, and requiring our own origin stops them from changing the settings.
fn is_own_host(host: &str, port: u16) -> bool {
    host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}")
}

fn handle(mut stream: TcpStream, hub: &Hub, port: u16) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut reader = BufReader::new(stream.try_clone()?.take(MAX_REQUEST));
    let mut request_line = String::new();
    reader.read_line(&mut request_line)?;
    let (mut host, mut foreign_origin, mut length) = (String::new(), false, 0u64);
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? <= 2 {
            break;
        }
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "host" => host = value.into(),
            "origin" => {
                let origin = value.strip_prefix("http://");
                foreign_origin = !origin.is_some_and(|o| is_own_host(o, port));
            }
            "content-length" => length = value.parse().unwrap_or(0),
            _ => {}
        }
    }

    const TEXT: &str = "text/plain";
    let mut words = request_line.split_whitespace();
    let (method, path) = (words.next().unwrap_or(""), words.next().unwrap_or(""));
    if !is_own_host(&host, port) || foreign_origin {
        return respond(&mut stream, "403 Forbidden", TEXT, "forbidden");
    }
    match (method, path) {
        ("GET", "/") => respond(&mut stream, "200 OK", "text/html", INDEX_HTML),
        ("GET", "/events") => stream_events(stream, hub),
        ("GET", "/history") => {
            let since = unix_time().as_secs().saturating_sub(REPORT_SECONDS);
            let json = hub.history_json(since);
            respond(&mut stream, "200 OK", "application/json", &json)
        }
        ("GET", _) if path.starts_with("/trend?") => {
            let span = path["/trend?".len()..].parse().unwrap_or(DAY);
            let json = hub.trend_json(span.clamp(60, DAY));
            respond(&mut stream, "200 OK", "application/json", &json)
        }
        ("POST", "/peaks") => {
            hub.restart_peaks();
            respond(&mut stream, "200 OK", TEXT, "")
        }
        ("GET", "/psus") => respond(&mut stream, "200 OK", TEXT, psu::LIST),
        ("GET", "/diagnose") => respond(&mut stream, "200 OK", TEXT, &diagnose::report()),
        ("GET", "/version") => {
            let version = format!("{NAME}{}", env!("CARGO_PKG_VERSION"));
            respond(&mut stream, "200 OK", TEXT, &version)
        }
        ("POST", "/config") => {
            let mut body = String::new();
            reader.take(length).read_to_string(&mut body)?;
            match hub.save_config(&body) {
                Ok(()) => respond(&mut stream, "200 OK", TEXT, ""),
                Err(e) => respond(&mut stream, "400 Bad Request", TEXT, &e),
            }
        }
        _ => respond(&mut stream, "404 Not Found", TEXT, "not found"),
    }
}

pub fn serve(listener: TcpListener, hub: &'static Hub, port: u16) {
    for stream in listener.incoming().flatten() {
        std::thread::spawn(move || {
            let _ = handle(stream, hub, port); // a closed tab is not an error worth reporting
        });
    }
}
