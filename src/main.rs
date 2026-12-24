//! wattscope: how much electricity this PC uses right now, part by part.
//!
//! Usage:
//!   wattscope                 measures from the tray and opens the page
//!   wattscope --background    the same without opening the page (used to start with Windows)
//!   wattscope --again         the same, after a failure closed the one before
//!   wattscope --updated       the same, in the place of the version that has just downloaded it
//!   wattscope diagnose        prints what this PC exposes, to share

#![windows_subsystem = "windows"]

mod alerts;
mod backup;
mod badge;
mod browser;
mod collector;
mod config;
mod detail;
mod diagnose;
mod disk;
mod estimate;
mod fault;
mod finish;
mod firewall;
mod github;
mod history;
mod http;
mod hwinfo_icon;
mod inventory;
mod json;
mod lang;
mod learned;
mod load;
mod marks;
mod nap;
mod own;
mod peaks;
mod peers;
mod phones;
mod plug;
mod programs;
mod psu;
mod radeon;
mod running;
mod session;
mod sources;
mod tray;
mod trend;
mod trial;
mod update;
mod uptime;
mod win;

use std::net::{SocketAddr, TcpListener};
use std::path::PathBuf;
use std::time::Duration;

use windows_sys::Win32::System::Console::{ATTACH_PARENT_PROCESS, AttachConsole};

use crate::config::Config;
use crate::update::is_older;

/// The first one is the usual address; the rest are for when another program took it.
const PORTS: std::ops::Range<u16> = 8787..8797;

/// The phones come in through another port, this much further: the usual one never leaves this PC.
pub const PHONES: u16 = 10;

/// `WATTSCOPE_DATA` overrides the folder, mainly to try things without touching the real history.
pub fn data_dir() -> PathBuf {
    std::env::var_os("WATTSCOPE_DATA").map_or_else(
        || PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("wattscope"),
        PathBuf::from,
    )
}

/// The version of the wattscope that answers on that port, if there is one.
fn running_version(port: u16) -> Option<String> {
    let answer = plug::get(SocketAddr::from(([127, 0, 0, 1], port)), "/version").ok()?;
    let (_, body) = answer.split_once("\r\n\r\n")?;
    Some(body.strip_prefix(http::NAME)?.trim().into())
}

/// Takes the place of an older version that is still running: otherwise, opening a new download
/// would only show the page of the old one.
fn replace_older(port: u16) -> Option<TcpListener> {
    if !is_older(&running_version(port)?, update::CURRENT) {
        return None;
    }
    tray::close_running();
    let listener = (0..50).find_map(|_| {
        std::thread::sleep(Duration::from_millis(100));
        TcpListener::bind(("127.0.0.1", port)).ok()
    })?;
    tray::inherit_autostart();
    Some(listener)
}

fn main() {
    let arg = std::env::args().nth(1);
    if arg.as_deref() == Some("diagnose") {
        unsafe { AttachConsole(ATTACH_PARENT_PROCESS) };
        println!("{}", diagnose::report());
        return;
    }
    if arg.as_deref() == Some(firewall::ALLOW) {
        let port = std::env::args().nth(2).and_then(|port| port.parse().ok());
        return port.into_iter().for_each(firewall::allow);
    }
    let again = arg.as_deref() == Some(fault::AGAIN);
    if again {
        std::thread::sleep(fault::LEAVING);
    }
    if arg.as_deref() == Some(update::RENEWED) {
        update::tidy();
    }
    let quiet = ["--background", fault::AGAIN, update::RENEWED];
    let background = arg.is_some_and(|arg| quiet.contains(&arg.as_str()));
    let data_dir = data_dir();
    fault::watch(data_dir.clone());

    for port in PORTS {
        let url = format!("http://127.0.0.1:{port}");
        let listener = TcpListener::bind(("127.0.0.1", port)).ok();
        match listener.or_else(|| replace_older(port)) {
            Some(listener) => {
                let first_run = !data_dir.exists();
                let hub = collector::start(data_dir);
                fault::keep(move || http::serve(listener, hub, port));
                fault::keep(move || http::serve_phones(hub, port + PHONES));
                if again {
                    hub.say_it_failed();
                }
                if !background {
                    hub.open(&url);
                }
                return tray::run(hub, url, first_run);
            }
            None if running_version(port).is_some() => {
                // Already running: launching it again means the user wants to see it.
                if !background {
                    browser::open(&url, Config::load(&data_dir).own_window());
                }
                return;
            }
            None => {}
        }
    }
    lang::choose(None);
    let (first, last) = (PORTS.start, PORTS.end - 1);
    tray::show_error(&say!(
        "No se pudo iniciar: los puertos {first} a {last} están ocupados por otros programas.",
        "It could not start: other programs are using the ports {first} to {last}."
    ));
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_exe_properties_show_the_current_version() {
        let version: Vec<u8> = env!("CARGO_PKG_VERSION")
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        let resource = include_bytes!("../assets/wattscope.res");
        assert!(
            resource.windows(version.len()).any(|part| part == version),
            "update assets/wattscope.rc and compile it again"
        );
    }
}
