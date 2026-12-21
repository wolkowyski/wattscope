//! wattscope: how much electricity this PC uses right now, part by part.
//!
//! Usage:
//!   wattscope                 measures from the tray and opens the page
//!   wattscope --background    the same without opening the page (used to start with Windows)
//!   wattscope diagnose        prints what this PC exposes, to share

#![windows_subsystem = "windows"]

mod collector;
mod config;
mod detail;
mod diagnose;
mod estimate;
mod history;
mod http;
mod inventory;
mod json;
mod plug;
mod psu;
mod sources;
mod tray;
mod win;

use std::net::{SocketAddr, TcpListener};
use std::path::PathBuf;

use windows_sys::Win32::System::Console::{ATTACH_PARENT_PROCESS, AttachConsole};

/// The first one is the usual address; the rest are for when another program took it.
const PORTS: std::ops::Range<u16> = 8787..8797;

/// `WATTSCOPE_DATA` overrides the folder, mainly to try things without touching the real history.
fn data_dir() -> PathBuf {
    std::env::var_os("WATTSCOPE_DATA").map_or_else(
        || PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("wattscope"),
        PathBuf::from,
    )
}

fn is_wattscope(port: u16) -> bool {
    plug::get(SocketAddr::from(([127, 0, 0, 1], port)), "/version")
        .is_ok_and(|r| r.contains(&format!("\r\n\r\n{}", http::NAME)))
}

fn main() {
    let arg = std::env::args().nth(1);
    if arg.as_deref() == Some("diagnose") {
        unsafe { AttachConsole(ATTACH_PARENT_PROCESS) };
        println!("{}", diagnose::report());
        return;
    }
    let background = arg.as_deref() == Some("--background");

    for port in PORTS {
        let url = format!("http://127.0.0.1:{port}");
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(listener) => {
                let data_dir = data_dir();
                let first_run = !data_dir.exists();
                let hub = collector::start(data_dir);
                std::thread::spawn(move || http::serve(listener, hub, port));
                if !background {
                    tray::open(&url);
                }
                return tray::run(hub, url, first_run);
            }
            Err(_) if is_wattscope(port) => {
                // Already running: launching it again means the user wants to see it.
                if !background {
                    tray::open(&url);
                }
                return;
            }
            Err(_) => {}
        }
    }
    tray::show_error(&format!(
        "No se pudo iniciar: los puertos {} a {} están ocupados por otros programas.",
        PORTS.start,
        PORTS.end - 1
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
