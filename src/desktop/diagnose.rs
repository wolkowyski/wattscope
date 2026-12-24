//! A report about what this PC exposes, meant to be shared to learn how other hardware behaves.
//! It never includes serial numbers, user names or network data.

use std::fmt::{Display, Write};
use std::time::Duration;

use windows_sys::Win32::System::Registry::HKEY_LOCAL_MACHINE;

use crate::desktop::fault;
use crate::hardware::estimate::usual_tdp;
use crate::hardware::inventory::{
    Adapter, adapters, cores, cpu_name, dedicated_gpus, disks, has_own_screen, monitors,
    reserved_memory, smbios,
};
use crate::hardware::radeon::Radeon;
use crate::hardware::sources::{CpuEnergyMeter, DiskActivity, Hwinfo, Nvml};
use crate::hardware::usb::Ports;
use crate::win::{Battery, registry_string};

const WINDOWS_KEY: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
const CPU_KEY: &str = r"HARDWARE\DESCRIPTION\System\CentralProcessor\0";

fn or_none(value: Option<impl Display>) -> String {
    value.map_or("no data".into(), |v| v.to_string())
}

fn watts(value: Option<f64>) -> String {
    or_none(value.map(|w| format!("{w:.2} W")))
}

/// Takes two seconds: rates need an interval.
pub fn report() -> String {
    // Before anything else, because asking a card for its figures can wake it up.
    let sleep = |a: &Adapter| a.sleep().map(|state| format!("D{state}"));
    let slept: Vec<_> = adapters().iter().map(sleep).collect();
    let cpu = CpuEnergyMeter::open();
    let mut nvml = Nvml::open();
    if let Ok(nvml) = &mut nvml {
        nvml.watts(|_| true); // where its energy counter starts
    }
    let activity = DiskActivity::open();
    let mut hwinfo = Hwinfo::new();
    hwinfo.read();
    std::thread::sleep(Duration::from_secs(2));

    let registry = |key, value| or_none(registry_string(HKEY_LOCAL_MACHINE, key, value));
    let mut lines = vec![
        format!("# wattscope diagnose {}\n", env!("CARGO_PKG_VERSION")),
        format!(
            "- Windows build: {}",
            registry(WINDOWS_KEY, "CurrentBuildNumber")
        ),
        format!("- CPU: {}", or_none(cpu_name())),
        format!("- CPU family: {}", registry(CPU_KEY, "Identifier")),
        format!("- Cores, as class x threads: {}", kinds_of_cores()),
        format!(
            "- TDP by its name: {}",
            or_none(
                cpu_name()
                    .and_then(|n| usual_tdp(&n))
                    .map(|r| format!("{} to {} W", r.lo, r.hi))
            )
        ),
        "\n## Energy Meter\n".into(),
    ];
    match &cpu {
        Ok(cpu) => {
            let reading = cpu.read();
            let cores = reading.as_ref().map_or(0, |r| r.cores.len());
            lines.push(format!(
                "- Package: {}",
                watts(reading.as_ref().map(|r| r.package))
            ));
            lines.push(format!("- Cores reported: {cores}"));
            let (dram, graphics) = reading.map_or((None, None), |r| (r.dram, r.graphics));
            lines.push(format!("- Memory: {}", watts(dram)));
            lines.push(format!("- Graphics inside: {}", watts(graphics)));
            for (name, energy) in cpu.channels() {
                lines.push(format!("- `{name}`: {:.3} Wh accumulated", energy / 1e12));
            }
        }
        Err(e) => lines.push(format!("- Not available: {e}")),
    }

    lines.push("\n## Video cards\n".into());
    match &mut nvml {
        Ok(nvml) => {
            let cards = nvml.watts(|_| true);
            for (name, w) in nvml.names.iter().zip(cards) {
                let (now, mean) = (watts(w.map(|w| w.now)), watts(w.map(|w| w.mean)));
                lines.push(format!("- NVML, {name}: {now}, {mean} by its counter"));
            }
        }
        Err(e) => lines.push(format!("- NVML not available: {e}")),
    }
    match Radeon::open() {
        Ok(radeon) => {
            let names = radeon.names();
            lines.extend(names.map(|n| format!("- ADL, {n}: {:?}", radeon.watts(n, 0))));
        }
        Err(e) => lines.push(format!("- ADL not available: {e}")),
    }
    const MB: u64 = 1 << 20;
    let cards: Vec<_> = dedicated_gpus().iter().map(|a| a.name.clone()).collect();
    for (a, slept) in adapters().iter().zip(slept) {
        let share = a
            .state()
            .power_fraction
            .map(|f| format!("{:.1} % of its limit", f * 100.0));
        lines.push(format!(
            "- Windows, {}: {}, {} MB of its own, {}, {} before asking and {} after",
            a.name,
            or_none(share),
            a.dedicated_bytes / MB,
            if cards.contains(&a.name) {
                "a card"
            } else {
                "inside the processor or not real"
            },
            or_none(slept),
            or_none(sleep(a))
        ));
    }
    lines.push(format!(
        "- RAM out of reach for Windows: {} MB",
        reserved_memory() / MB
    ));

    let smbios = smbios();
    lines.push("\n## Motherboard and RAM\n".into());
    lines.push(format!("- {}", or_none(smbios.board)));
    lines.push(format!(
        "- Form: {}, chassis {}, screen of its own: {}",
        smbios.form.id(),
        smbios.chassis,
        has_own_screen()
    ));
    for m in &smbios.modules {
        lines.push(format!(
            "- {} {} GB, {} MT/s, {}",
            m.kind, m.size_gb, m.speed, m.part
        ));
    }

    lines.push("\n## Battery and monitors\n".into());
    lines.push(match Battery::read() {
        Some(b) => format!(
            "- Battery: gives {}, takes {}, {:.0} %",
            watts(b.watts),
            watts(b.charging),
            b.percent
        ),
        None => "- No battery".into(),
    });
    lines.extend(monitors().iter().map(|name| format!("- {name}")));

    let mut ports = Ports::default();
    ports.look();
    lines.push(format!(
        "- USB: {} devices that declare {} at most, without disks nor hubs",
        ports.there.count,
        watts(Some(ports.there.max_w))
    ));

    lines.push("\n## Disks\n".into());
    let busy = activity
        .as_ref()
        .map(DiskActivity::busy)
        .unwrap_or_default();
    for d in disks() {
        let busy = busy.iter().find(|(i, _)| *i == d.index);
        lines.push(format!(
            "- {} ({}, bus {}): declared maximum {}, asleep {}, busy {}, {} °C",
            d.name,
            d.kind.label(),
            d.bus,
            watts(d.max_w),
            watts(d.sleep_w),
            or_none(busy.map(|b| format!("{:.1} %", b.1 * 100.0))),
            or_none(d.celsius())
        ));
    }

    let extras = hwinfo.read();
    let shared = Hwinfo::report();
    let mut out = lines.join("\n");
    let _ = write!(
        out,
        "\n\n## HWiNFO (optional)\n\n- State: {}\n- CPU: {}\n- RAM: {}\n- Fans: {:?}\n",
        shared.state,
        watts(extras.cpu),
        or_none((!extras.dimms.is_empty()).then(|| {
            let each = extras.dimms.iter().map(|d| watts(Some(d.watts)));
            each.collect::<Vec<_>>().join(", ")
        })),
        extras.fans
    );
    let failures = fault::latest(&crate::data_dir());
    if !failures.is_empty() {
        let _ = writeln!(out, "\n## Failures\n\n- {}", failures.join("\n- "));
    }
    for sensor in shared.power.chunk_by(|a, b| a.sensor == b.sensor) {
        let each = sensor
            .iter()
            .map(|p| format!("{} {:.2} W", p.label, p.watts));
        let each: Vec<String> = each.collect();
        let _ = writeln!(out, "- {}: {}", sensor[0].sensor, each.join(", "));
    }
    out
}

/// "8 x 2, 16 x 1": how many there are of each kind, from the fastest one.
fn kinds_of_cores() -> String {
    let mut kinds: Vec<(u8, usize, usize)> = Vec::new();
    for core in cores() {
        let same = |k: &&mut (u8, usize, usize)| (k.0, k.2) == (core.class, core.threads.len());
        match kinds.iter_mut().find(same) {
            Some(kind) => kind.1 += 1,
            None => kinds.push((core.class, 1, core.threads.len())),
        }
    }
    kinds.sort_by_key(|kind| std::cmp::Reverse(kind.0));
    let each = kinds
        .iter()
        .map(|(class, count, threads)| format!("{count} of class {class} with {threads} threads"));
    each.collect::<Vec<_>>().join(", ")
}
