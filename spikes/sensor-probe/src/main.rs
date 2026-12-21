//! Prototype of wattscope's collector: reads or estimates what each part of the PC draws, without
//! admin rights, and serves a live page on this machine only.
//!
//! Usage:
//!   sensor-probe [seconds]    console readout of the measured parts (default 10 s)
//!   sensor-probe serve [port] live page on http://127.0.0.1:<port> (default 8787)
//!   sensor-probe diagnose     report of what this PC exposes, to share

mod config;
mod diagnose;
mod history;
mod inventory;
mod model;
mod plug;
mod serve;
mod sources;
mod win;

use std::time::Duration;

use sources::{CpuEnergyMeter, Hwinfo, Nvml};

fn console(seconds: u32) {
    let cpu = CpuEnergyMeter::open();
    let gpu = Nvml::open();
    let mut hwinfo = Hwinfo::new();
    for (name, error) in [("CPU", cpu.as_ref().err()), ("GPU", gpu.as_ref().err())] {
        if let Some(e) = error {
            println!("[skip] {name}: {e}");
        }
    }

    println!("   t |  CPU W |  GPU W |  RAM W | total W");
    for t in 1..=seconds {
        std::thread::sleep(Duration::from_secs(1));
        let parts = [
            cpu.as_ref().ok().and_then(|c| Some(c.read()?.package)),
            gpu.as_ref().ok().and_then(Nvml::watts),
            hwinfo.read().dimms,
        ];
        let [c, g, r] = parts.map(|w| w.map_or("   n/d".into(), |w| format!("{w:6.1}")));
        let total: f64 = parts.iter().flatten().sum();
        println!("{t:4} | {c} | {g} | {r} | {total:7.1}");
    }
}

fn main() {
    let mut args = std::env::args().skip(1);
    match args.next().as_deref() {
        Some("serve") => {
            let port = args.next().and_then(|p| p.parse().ok()).unwrap_or(8787);
            if let Err(e) = serve::run(port) {
                eprintln!("cannot start server on port {port}: {e}");
                std::process::exit(1);
            }
        }
        Some("diagnose") => diagnose::run(),
        arg => console(arg.and_then(|s| s.parse().ok()).unwrap_or(10)),
    }
}
