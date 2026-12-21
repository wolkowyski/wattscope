//! Samples every source once per second and streams the result to a local page via Server-Sent
//! Events. Only the standard library: one sampler thread, one thread for the optional smart plug
//! and one per browser connection, bound to 127.0.0.1.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use windows_sys::Win32::System::Console::SetConsoleCtrlHandler;

use crate::config::{Config, PlugKind};
use crate::history::History;
use crate::inventory::{Adapter, Disk, Smbios, cpu_name, dedicated_gpus, disks, smbios};
use crate::model::{FAN_SIZES, PSUS, PUMP_W, RGB_W, disk_watts, fans_watts, ram_module_watts};
use crate::plug;
use crate::sources::{CpuEnergyMeter, CpuReading, DiskActivity, Hwinfo, Nvml};

const INDEX_HTML: &str = include_str!("../web/index.html");
const HISTORY_LEN: usize = 300;
const TICK: Duration = Duration::from_secs(1);
/// Longer gaps mean the PC was suspended: nothing is known about them, so they add no energy.
const MAX_GAP: Duration = Duration::from_secs(10);
/// How far back the page can go when it groups energy by day and month.
const REPORT_SECONDS: u64 = 400 * 24 * 3600;
const MAX_REQUEST: u64 = 16 * 1024;

// ---------- JSON output ----------

fn json_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if c.is_control() => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn json_opt(s: Option<&str>) -> String {
    s.map_or("null".into(), json_str)
}

fn json_list(items: impl Iterator<Item = String>) -> String {
    format!("[{}]", items.collect::<Vec<_>>().join(","))
}

// ---------- readings ----------

#[derive(Clone, Copy, Debug, PartialEq)]
enum Part {
    Measured(f64),
    Estimated(f64),
    Unknown,
}

impl Part {
    fn watts(self) -> f64 {
        match self {
            Self::Measured(w) | Self::Estimated(w) => w,
            Self::Unknown => 0.0,
        }
    }

    fn json(self) -> String {
        match self {
            Self::Measured(w) => format!(r#"[{w:.2},"meas"]"#),
            Self::Estimated(w) => format!(r#"[{w:.2},"est"]"#),
            Self::Unknown => r#"[null,"none"]"#.into(),
        }
    }
}

/// Everything that is read or estimated in one tick, in watts on the PC side of the supply.
struct Parts {
    cpu: Part,
    gpu: Part,
    ram: Part,
    disks: Part,
    fans: Part,
    board: Part,
}

/// How the parts add up at the outlet.
#[derive(Debug, PartialEq)]
struct Totals {
    dc: f64,
    ac: Part,
    /// What a smart plug sees beyond the known parts. None without a plug.
    rest: Option<f64>,
}

fn totals(known: f64, config: &Config, outlet: Option<f64>) -> Totals {
    let psu = config.psu_model();
    match outlet {
        Some(ac) => {
            let dc = psu.dc_from_ac(ac, config.psu_w);
            Totals {
                dc,
                ac: Part::Measured(ac),
                rest: Some((dc - known).max(0.0)),
            }
        }
        None => Totals {
            dc: known,
            ac: Part::Estimated(known + psu.loss(known, config.psu_w)),
            rest: None,
        },
    }
}

/// Raw OS handles inside, so it lives and dies on the sampler thread.
struct Sensors {
    cpu: Option<CpuEnergyMeter>,
    nvml: Option<Nvml>,
    /// Dedicated cards NVML does not cover; they only report a share of their limit.
    other_gpus: Vec<Adapter>,
    disk_activity: Option<DiskActivity>,
    hwinfo: Hwinfo,
    smbios: Smbios,
    disks: Vec<Disk>,
}

impl Sensors {
    fn open() -> Self {
        let nvml = Nvml::open().ok();
        let mut other_gpus = dedicated_gpus();
        if nvml.is_some() {
            other_gpus.retain(|a| !a.name.contains("NVIDIA"));
        }
        Self {
            cpu: CpuEnergyMeter::open().ok(),
            nvml,
            other_gpus,
            disk_activity: DiskActivity::open().ok(),
            hwinfo: Hwinfo::new(),
            smbios: smbios(),
            disks: disks(),
        }
    }

    fn read(&mut self, config: &Config) -> (Parts, Vec<f64>) {
        let cpu = self.cpu.as_ref().and_then(CpuEnergyMeter::read);
        let hwinfo = self.hwinfo.read();
        let modules = &self.smbios.modules;

        let ram = match (hwinfo.dimms, cpu.as_ref().and_then(|c| c.dram)) {
            (Some(w), _) | (None, Some(w)) => Part::Measured(w),
            _ if modules.is_empty() => Part::Unknown,
            _ => Part::Estimated(modules.iter().map(|m| ram_module_watts(m.kind)).sum()),
        };
        let busy = self
            .disk_activity
            .as_ref()
            .map(DiskActivity::busy)
            .unwrap_or_default();
        let disks = self.disks.iter().map(|d| {
            let busy = busy
                .iter()
                .find(|(i, _)| *i == d.index)
                .map_or(0.0, |b| b.1);
            disk_watts(d.kind, d.max_w, busy)
        });
        let fans = fans_watts(&config.fans, hwinfo.fan_rpm)
            + f64::from(config.pumps) * PUMP_W
            + f64::from(config.rgb) * RGB_W;

        let parts = Parts {
            cpu: cpu
                .as_ref()
                .map_or(Part::Unknown, |c| Part::Measured(c.package)),
            gpu: self.gpu(config),
            ram,
            disks: Part::Estimated(disks.sum()),
            fans: if config.saved {
                Part::Estimated(fans)
            } else {
                Part::Unknown
            },
            board: Part::Estimated(config.board_w),
        };
        let CpuReading { cores, .. } = cpu.unwrap_or_default();
        (parts, cores)
    }

    fn gpu(&self, config: &Config) -> Part {
        let nvidia = self.nvml.as_ref().map(Nvml::watts);
        let others: Option<f64> = self
            .other_gpus
            .iter()
            .map(|a| Some(a.power_fraction()? * config.gpu_w?))
            .sum();
        match (nvidia, others) {
            (Some(Some(w)), _) if self.other_gpus.is_empty() => Part::Measured(w),
            (Some(Some(w)), Some(o)) => Part::Estimated(w + o),
            // Better a partial figure than none: the page says which card is missing.
            (Some(Some(w)), None) => Part::Estimated(w),
            (None, Some(o)) if !self.other_gpus.is_empty() => Part::Estimated(o),
            _ => Part::Unknown,
        }
    }

    fn meta(&self, config: &Config) -> String {
        let gpus = self.nvml.iter().flat_map(|n| n.names.iter());
        let gpus = gpus.chain(self.other_gpus.iter().map(|a| &a.name));
        let psus = PSUS.iter().map(|p| {
            format!(
                r#"{{"id":{},"name":{},"rated_w":{}}}"#,
                json_str(p.id),
                json_str(p.name),
                p.rated_w.map_or("null".into(), |w| w.to_string())
            )
        });
        let config_json: Vec<String> = config
            .entries()
            .iter()
            .map(|(k, v)| format!("{}:{}", json_str(k), json_str(v)))
            .collect();
        format!(
            r#"{{"cpu":{},"gpus":{},"gpu_needs_limit":{},"board":{},"ram":{},"disks":{},"psus":{},"fan_sizes":{},"saved":{},"config":{{{}}}}}"#,
            json_opt(cpu_name().as_deref()),
            json_list(gpus.map(|n| json_str(n))),
            !self.other_gpus.is_empty(),
            json_opt(self.smbios.board.as_deref()),
            json_list(self.smbios.modules.iter().map(|m| {
                format!(
                    r#"{{"kind":{},"gb":{},"speed":{},"part":{}}}"#,
                    json_str(m.kind),
                    m.size_gb,
                    m.speed,
                    json_str(&m.part)
                )
            })),
            json_list(self.disks.iter().map(|d| {
                format!(
                    r#"{{"name":{},"kind":{}}}"#,
                    json_str(&d.name),
                    json_str(d.kind.label())
                )
            })),
            json_list(psus),
            json_list(FAN_SIZES.iter().map(|(mm, ..)| mm.to_string())),
            config.saved,
            config_json.join(",")
        )
    }
}

// ---------- shared state ----------

/// Latest samples shared between the sampler and the browser connections.
struct Hub {
    state: Mutex<HubState>,
    updated: Condvar,
    data_dir: PathBuf,
}

struct HubState {
    config: Config,
    /// Bumped on every save so the sampler rebuilds `meta`.
    config_version: u64,
    meta: String,
    /// `seq` of the sample published right after the latest `meta`.
    meta_seq: u64,
    samples: VecDeque<(u64, String)>,
    seq: u64,
    history: History,
    /// Latest smart plug reading and when it arrived.
    outlet: Option<(f64, Instant)>,
    plug_error: Option<String>,
}

fn unix_time() -> Duration {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
}

fn sampler(hub: &Hub) {
    const OUTLET_FRESH: Duration = Duration::from_secs(8);

    let mut sensors = Sensors::open();
    let mut seen_version = None;
    let mut last_tick: Option<Instant> = None;
    std::thread::sleep(TICK); // the first rate needs one interval
    loop {
        let tick = Instant::now();
        let (config, version, outlet, plug_error) = {
            let s = hub.state.lock().unwrap();
            let outlet = s.outlet.filter(|(_, at)| at.elapsed() < OUTLET_FRESH);
            (
                s.config.clone(),
                s.config_version,
                outlet.map(|o| o.0),
                s.plug_error.clone(),
            )
        };

        let (parts, cores) = sensors.read(&config);
        let all = [
            parts.cpu,
            parts.gpu,
            parts.ram,
            parts.disks,
            parts.fans,
            parts.board,
        ];
        let known: f64 = all.iter().map(|p| p.watts()).sum();
        let measured: f64 = all
            .iter()
            .filter(|p| matches!(p, Part::Measured(_)))
            .map(|p| p.watts())
            .sum();
        let t = totals(known, &config, outlet);

        let elapsed = last_tick.map(|t| tick.duration_since(t));
        last_tick = Some(tick);
        let wh = elapsed
            .filter(|e| *e <= MAX_GAP)
            .map_or(0.0, |e| t.ac.watts() * e.as_secs_f64() / 3600.0);

        let now = unix_time();
        let mut s = hub.state.lock().unwrap();
        s.history.add(now.as_secs(), wh);
        s.seq += 1;
        let seq = s.seq;
        if seen_version != Some(version) {
            seen_version = Some(version);
            s.meta = sensors.meta(&config);
            s.meta_seq = seq;
        }
        let sample = format!(
            r#"{{"t":{},"cpu":{},"gpu":{},"ram":{},"disks":{},"fans":{},"board":{},"rest":{},"cores":{},"dc":{:.2},"measured":{measured:.2},"ac":{},"total_wh":{:.4},"plug_error":{}}}"#,
            now.as_millis(),
            parts.cpu.json(),
            parts.gpu.json(),
            parts.ram.json(),
            parts.disks.json(),
            parts.fans.json(),
            parts.board.json(),
            t.rest.map_or("null".into(), |w| Part::Estimated(w).json()),
            json_list(cores.iter().map(|w| format!("{w:.2}"))),
            t.dc,
            t.ac.json(),
            s.history.total_wh(),
            json_opt(plug_error.as_deref()),
        );
        s.samples.push_back((seq, sample));
        if s.samples.len() > HISTORY_LEN {
            s.samples.pop_front();
        }
        drop(s);
        hub.updated.notify_all();

        std::thread::sleep(TICK.saturating_sub(tick.elapsed()));
    }
}

/// Runs apart from the sampler so a slow or unplugged device never delays the other readings.
fn plug_reader(hub: &Hub) {
    loop {
        let plug: Option<(PlugKind, _)> = hub.state.lock().unwrap().config.plug;
        let result = plug.map(|(kind, ip)| plug::read_watts(kind, SocketAddr::from((ip, 80))));
        {
            let mut s = hub.state.lock().unwrap();
            // The settings may have changed while the device was answering.
            if s.config.plug == plug {
                match result {
                    Some(Ok(w)) => {
                        s.outlet = Some((w, Instant::now()));
                        s.plug_error = None;
                    }
                    Some(Err(e)) => s.plug_error = Some(e),
                    None => {
                        s.outlet = None;
                        s.plug_error = None;
                    }
                }
            }
        }
        std::thread::sleep(2 * TICK);
    }
}

// ---------- HTTP ----------

fn respond(stream: &mut TcpStream, status: &str, kind: &str, body: &str) -> std::io::Result<()> {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {kind}; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes())
}

fn stream_events(mut stream: TcpStream, hub: &Hub) -> std::io::Result<()> {
    stream.write_all(
        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n",
    )?;
    let mut sent = 0;
    loop {
        let events = {
            let s = hub.state.lock().unwrap();
            let (s, _) = hub
                .updated
                .wait_timeout_while(s, Duration::from_secs(5), |s| s.seq == sent)
                .unwrap();
            let mut events = String::new();
            if s.meta_seq > sent {
                events += &format!("event: meta\ndata: {}\n\n", s.meta);
            }
            for (_, json) in s.samples.iter().filter(|(seq, _)| *seq > sent) {
                events += &format!("data: {json}\n\n");
            }
            sent = s.seq;
            events
        };
        if events.is_empty() {
            stream.write_all(b": keep-alive\n\n")?; // also detects closed tabs
        } else {
            stream.write_all(events.as_bytes())?;
        }
    }
}

fn save_config(hub: &Hub, body: &str) -> Result<(), String> {
    let config = Config::parse(body)?;
    config
        .save(&hub.data_dir)
        .map_err(|e| format!("No se pudo guardar: {e}"))?;
    let mut s = hub.state.lock().unwrap();
    if s.config.plug != config.plug {
        (s.outlet, s.plug_error) = (None, None);
    }
    s.config = config;
    s.config_version += 1;
    Ok(())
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
    let (mut host, mut origin, mut length) = (String::new(), None, 0u64);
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
                origin = value
                    .strip_prefix("http://")
                    .map(String::from)
                    .or(Some(String::new()))
            }
            "content-length" => length = value.parse().unwrap_or(0),
            _ => {}
        }
    }

    const TEXT: &str = "text/plain";
    let mut words = request_line.split_whitespace();
    let (method, path) = (words.next().unwrap_or(""), words.next().unwrap_or(""));
    let foreign_origin = origin.is_some_and(|o| !is_own_host(&o, port));
    if !is_own_host(&host, port) || foreign_origin {
        return respond(&mut stream, "403 Forbidden", TEXT, "forbidden");
    }
    match (method, path) {
        ("GET", "/") => respond(&mut stream, "200 OK", "text/html", INDEX_HTML),
        ("GET", "/events") => stream_events(stream, hub),
        ("GET", "/history") => {
            let since = unix_time().as_secs().saturating_sub(REPORT_SECONDS);
            let json = hub.state.lock().unwrap().history.json(since);
            respond(&mut stream, "200 OK", "application/json", &json)
        }
        ("POST", "/config") => {
            let mut body = String::new();
            reader.take(length).read_to_string(&mut body)?;
            match save_config(hub, &body) {
                Ok(()) => respond(&mut stream, "200 OK", TEXT, ""),
                Err(e) => respond(&mut stream, "400 Bad Request", TEXT, &e),
            }
        }
        _ => respond(&mut stream, "404 Not Found", TEXT, "not found"),
    }
}

/// `WATTSCOPE_DATA` overrides the folder, mainly to try things without touching the real history.
fn data_dir() -> PathBuf {
    std::env::var_os("WATTSCOPE_DATA").map_or_else(
        || PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("wattscope"),
        PathBuf::from,
    )
}

/// Lives as long as the process: every thread and the closing handler share it.
static HUB: OnceLock<Hub> = OnceLock::new();

/// Ctrl+C, closing the window, signing out or shutting down: keep the last minutes of energy.
unsafe extern "system" fn on_close(_event: u32) -> i32 {
    if let Some(mut s) = HUB.get().and_then(|hub| hub.state.lock().ok()) {
        s.history.flush(unix_time().as_secs());
    }
    0 // let Windows end the process as usual
}

pub fn run(port: u16) -> std::io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", port))?;
    let data_dir = data_dir();
    let hub = HUB.get_or_init(|| Hub {
        state: Mutex::new(HubState {
            config: Config::load(&data_dir),
            config_version: 0,
            meta: String::new(),
            meta_seq: 0,
            samples: VecDeque::new(),
            seq: 0,
            history: History::load(data_dir.clone(), unix_time().as_secs()),
            outlet: None,
            plug_error: None,
        }),
        updated: Condvar::new(),
        data_dir,
    });
    for worker in [sampler, plug_reader] {
        std::thread::spawn(move || worker(hub));
    }
    unsafe { SetConsoleCtrlHandler(Some(on_close), 1) };
    println!("wattscope: http://127.0.0.1:{port}  (Ctrl+C to stop)");
    println!("data folder: {}", hub.data_dir.display());
    for stream in listener.incoming().flatten() {
        std::thread::spawn(move || {
            let _ = handle(stream, hub, port); // a closed tab is not an error worth reporting
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_a_plug_the_outlet_is_estimated_from_the_parts() {
        let t = totals(100.0, &Config::default(), None);
        assert_eq!((t.dc, t.rest), (100.0, None));
        assert!(matches!(t.ac, Part::Estimated(ac) if ac > 100.0));
    }

    #[test]
    fn a_plug_reveals_what_the_known_parts_miss() {
        let config = Config::default();
        let outlet = totals(120.0, &config, None).ac.watts();
        let t = totals(100.0, &config, Some(outlet));
        assert_eq!(t.ac, Part::Measured(outlet));
        assert!((t.rest.unwrap() - 20.0).abs() < 1e-6);
        // Estimates above the real reading never produce a negative rest.
        assert_eq!(totals(200.0, &config, Some(outlet)).rest, Some(0.0));
    }
}
