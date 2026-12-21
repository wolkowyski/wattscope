//! Throwaway spike: prove we can read CPU, GPU and (optionally) RAM power from Rust
//! without admin rights and without depending on HWiNFO/LHM for CPU and GPU.
//!
//! Usage:
//!   sensor-probe [seconds]   console readout (default 10 s)
//!   sensor-probe serve [port] live page on http://127.0.0.1:<port> (default 8787)

mod serve;
mod sources;

use std::time::{Duration, Instant};

use sources::{CpuEnergyMeter, HwinfoDimms, Nvml};

fn timed<T>(f: impl FnOnce() -> T) -> (T, Duration) {
    let t = Instant::now();
    let v = f();
    (v, t.elapsed())
}

fn fmt(w: Option<f64>) -> String {
    w.map_or("  n/d ".into(), |w| format!("{w:6.1}"))
}

fn console(seconds: u32) {
    let report = |name: &str, r: &Result<(), String>| match r {
        Ok(()) => println!("[ok]   {name}"),
        Err(e) => println!("[skip] {name}: {e}"),
    };
    let cpu = CpuEnergyMeter::open();
    let gpu = Nvml::open();
    let ram = HwinfoDimms::open();
    report(
        "CPU  (Windows Energy Meter)",
        &cpu.as_ref().map(|_| ()).map_err(Clone::clone),
    );
    report(
        "GPU  (NVML)",
        &gpu.as_ref().map(|_| ()).map_err(Clone::clone),
    );
    report(
        "RAM  (HWiNFO, optional)",
        &ram.as_ref().map(|_| ()).map_err(Clone::clone),
    );

    println!("\n   t |  CPU W |  GPU W |  RAM W | total W | read us (cpu/gpu/ram)");
    std::thread::sleep(Duration::from_secs(1));
    for t in 1..=seconds {
        let (c, tc) = timed(|| cpu.as_ref().ok().and_then(CpuEnergyMeter::watts));
        let (g, tg) = timed(|| gpu.as_ref().ok().and_then(Nvml::watts));
        let (r, tr) = timed(|| ram.as_ref().ok().and_then(HwinfoDimms::watts));
        let total: f64 = [c, g, r].iter().flatten().sum();
        println!(
            "{t:4} | {} | {} | {} | {total:7.1} | {}/{}/{}",
            fmt(c),
            fmt(g),
            fmt(r),
            tc.as_micros(),
            tg.as_micros(),
            tr.as_micros()
        );
        std::thread::sleep(Duration::from_secs(1));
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
        arg => console(arg.and_then(|s| s.parse().ok()).unwrap_or(10)),
    }
}
