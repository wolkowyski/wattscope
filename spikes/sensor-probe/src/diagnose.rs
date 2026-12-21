//! `diagnose`: a report about what this PC exposes, meant to be shared to learn how other hardware
//! behaves. It never includes serial numbers, user names or network data.

use std::time::Duration;

use crate::inventory::{cpu_name, dedicated_gpus, disks, smbios};
use crate::sources::{CpuEnergyMeter, DiskActivity, Hwinfo, Nvml};
use crate::win::registry_string;

const WINDOWS_KEY: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";

pub fn run() {
    let or_unknown = |v: Option<String>| v.unwrap_or_else(|| "?".into());
    println!("# wattscope diagnose {}\n", env!("CARGO_PKG_VERSION"));
    println!(
        "- Windows build: {}",
        or_unknown(registry_string(WINDOWS_KEY, "CurrentBuildNumber"))
    );
    println!("- CPU: {}", or_unknown(cpu_name()));
    println!(
        "- CPU family: {}",
        or_unknown(registry_string(
            r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            "Identifier"
        ))
    );

    let cpu = CpuEnergyMeter::open();
    let nvml = Nvml::open();
    let activity = DiskActivity::open();
    let adapters = dedicated_gpus();
    let mut hwinfo = Hwinfo::new();
    hwinfo.read();
    std::thread::sleep(Duration::from_secs(2)); // rates need an interval

    println!("\n## Energy Meter\n");
    match &cpu {
        Ok(cpu) => {
            println!("- Reading: {:?}", cpu.read());
            for (name, energy) in cpu.channels() {
                println!("- `{name}`: {:.3} Wh accumulated", energy / 1e12);
            }
        }
        Err(e) => println!("- Not available: {e}"),
    }

    println!("\n## Video cards\n");
    match &nvml {
        Ok(nvml) => println!("- NVML {:?}: {:?} W", nvml.names, nvml.watts()),
        Err(e) => println!("- NVML not available: {e}"),
    }
    for a in &adapters {
        println!(
            "- Windows, {}: {:?} of its limit",
            a.name,
            a.power_fraction()
        );
    }

    let smbios = smbios();
    println!("\n## Motherboard and RAM\n");
    println!("- {}", or_unknown(smbios.board));
    for m in &smbios.modules {
        println!(
            "- {} {} GB, {} MT/s, {}",
            m.kind, m.size_gb, m.speed, m.part
        );
    }

    println!("\n## Disks\n");
    let busy = activity
        .as_ref()
        .map(DiskActivity::busy)
        .unwrap_or_default();
    for d in disks() {
        let busy = busy.iter().find(|(i, _)| *i == d.index).map(|b| b.1);
        println!(
            "- {} ({}): max {:?} W, busy {busy:?}",
            d.name,
            d.kind.label(),
            d.max_w
        );
    }

    let extras = hwinfo.read();
    println!("\n## HWiNFO (optional)\n");
    println!("- RAM: {:?} W", extras.dimms);
    println!("- Average fan speed: {:?} RPM", extras.fan_rpm);
}
