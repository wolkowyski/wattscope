//! Throwaway visual prototype: samples the sources once per second and streams them to a local
//! page via Server-Sent Events. Only the standard library: one sampler thread plus one thread per
//! browser connection, bound to 127.0.0.1.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::sources::{CpuEnergyMeter, HwinfoDimms, Nvml, cpu_name};

const INDEX_HTML: &str = include_str!("../web/index.html");
const HISTORY_LEN: usize = 300;

/// Prototype PSU profile: be quiet! Straight Power 12 1000 W. Cybenetics 230 V points as listed by
/// the manufacturer (still to be confirmed, see docs/RESEARCH.md).
const PSU_NAME: &str = "be quiet! Straight Power 12 1000 W";
const PSU_RATED_W: f64 = 1000.0;
const PSU_CURVE: [(f64, f64); 5] = [
    (0.02, 0.640),
    (0.10, 0.881),
    (0.20, 0.922),
    (0.50, 0.939),
    (1.00, 0.918),
];

/// Efficiency at a given DC load, linearly interpolated; clamped outside the published points.
fn psu_efficiency(dc_watts: f64) -> f64 {
    let load = dc_watts / PSU_RATED_W;
    let (first, last) = (PSU_CURVE[0], PSU_CURVE[PSU_CURVE.len() - 1]);
    if load <= first.0 {
        return first.1;
    }
    if load >= last.0 {
        return last.1;
    }
    PSU_CURVE
        .windows(2)
        .find(|w| load <= w[1].0)
        .map(|w| {
            let ((x0, y0), (x1, y1)) = (w[0], w[1]);
            y0 + (y1 - y0) * (load - x0) / (x1 - x0)
        })
        .unwrap_or(last.1)
}

fn json_str(s: Option<&str>) -> String {
    match s {
        None => "null".into(),
        Some(s) => {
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
    }
}

fn json_num(v: Option<f64>) -> String {
    v.map_or("null".into(), |v| format!("{v:.2}"))
}

/// Latest samples shared between the sampler and the browser connections.
#[derive(Default)]
struct Hub {
    state: Mutex<HubState>,
    updated: Condvar,
}

#[derive(Default)]
struct HubState {
    meta: String,
    history: VecDeque<(u64, String)>,
    seq: u64,
}

impl Hub {
    fn publish(&self, json: String) {
        let mut s = self.state.lock().unwrap();
        s.seq += 1;
        let seq = s.seq;
        s.history.push_back((seq, json));
        if s.history.len() > HISTORY_LEN {
            s.history.pop_front();
        }
        self.updated.notify_all();
    }
}

fn sampler(hub: Arc<Hub>) {
    // Sources hold raw OS handles, so they live and die on this thread only.
    let cpu = CpuEnergyMeter::open().ok();
    let gpu = Nvml::open().ok();
    let ram = HwinfoDimms::open().ok();

    hub.state.lock().unwrap().meta = format!(
        r#"{{"cpu_name":{},"gpu_name":{},"sources":{{"cpu":{},"gpu":{},"ram":{}}},"psu":{{"name":{},"rated_w":{PSU_RATED_W}}}}}"#,
        json_str(cpu_name().as_deref()),
        json_str(gpu.as_ref().and_then(Nvml::name)),
        json_str(cpu.as_ref().map(|_| "Windows Energy Meter")),
        json_str(gpu.as_ref().map(|_| "NVML")),
        json_str(ram.as_ref().map(|_| "HWiNFO")),
        json_str(Some(PSU_NAME)),
    );

    let (mut energy_dc_wh, mut energy_ac_wh) = (0.0, 0.0);
    let mut last: Option<(Instant, f64, f64)> = None;
    std::thread::sleep(Duration::from_secs(1)); // first PDH rate needs one interval
    loop {
        let tick = Instant::now();
        let c = cpu.as_ref().and_then(CpuEnergyMeter::watts);
        let g = gpu.as_ref().and_then(Nvml::watts);
        let r = ram.as_ref().and_then(HwinfoDimms::watts);
        let dc: f64 = [c, g, r].iter().flatten().sum();
        let efficiency = psu_efficiency(dc);
        let ac = dc / efficiency;

        // Trapezoidal integration between consecutive samples.
        if let Some((t0, dc0, ac0)) = last {
            let hours = tick.duration_since(t0).as_secs_f64() / 3600.0;
            energy_dc_wh += (dc0 + dc) / 2.0 * hours;
            energy_ac_wh += (ac0 + ac) / 2.0 * hours;
        }
        last = Some((tick, dc, ac));

        let t_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis());
        hub.publish(format!(
            r#"{{"t":{t_ms},"cpu":{},"gpu":{},"ram":{},"dc":{dc:.2},"ac":{ac:.2},"eff":{efficiency:.4},"energy_dc_wh":{energy_dc_wh:.4},"energy_ac_wh":{energy_ac_wh:.4}}}"#,
            json_num(c),
            json_num(g),
            json_num(r),
        ));

        std::thread::sleep(Duration::from_secs(1).saturating_sub(tick.elapsed()));
    }
}

fn stream_events(mut stream: TcpStream, hub: &Hub) -> std::io::Result<()> {
    stream.write_all(
        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n",
    )?;
    let mut sent = {
        let s = hub.state.lock().unwrap();
        stream.write_all(format!("event: meta\ndata: {}\n\n", s.meta).as_bytes())?;
        for (_, json) in &s.history {
            stream.write_all(format!("data: {json}\n\n").as_bytes())?;
        }
        s.seq
    };
    loop {
        let pending: Vec<String> = {
            let s = hub.state.lock().unwrap();
            let (s, _) = hub
                .updated
                .wait_timeout_while(s, Duration::from_secs(5), |s| s.seq == sent)
                .unwrap();
            let new = s
                .history
                .iter()
                .filter(|(seq, _)| *seq > sent)
                .map(|(_, json)| format!("data: {json}\n\n"))
                .collect();
            sent = s.seq;
            new
        };
        if pending.is_empty() {
            stream.write_all(b": keep-alive\n\n")?; // also detects closed tabs
        }
        for event in pending {
            stream.write_all(event.as_bytes())?;
        }
    }
}

fn handle(stream: TcpStream, hub: &Hub) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    reader.read_line(&mut request_line)?;
    // Drain headers; the prototype ignores them.
    let mut line = String::new();
    while reader.read_line(&mut line)? > 2 {
        line.clear();
    }

    let path = request_line.split_whitespace().nth(1).unwrap_or("/");
    let mut stream = stream;
    match path {
        "/" | "/index.html" => {
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\n\r\n",
                INDEX_HTML.len()
            );
            stream.write_all(header.as_bytes())?;
            stream.write_all(INDEX_HTML.as_bytes())
        }
        "/events" => stream_events(stream, hub),
        _ => stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n"),
    }
}

pub fn run(port: u16) -> std::io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", port))?;
    let hub = Arc::new(Hub::default());
    {
        let hub = Arc::clone(&hub);
        std::thread::spawn(move || sampler(hub));
    }
    println!("wattscope prototype: http://127.0.0.1:{port}  (Ctrl+C to stop)");
    for stream in listener.incoming().flatten() {
        let hub = Arc::clone(&hub);
        std::thread::spawn(move || {
            let _ = handle(stream, &hub); // a closed tab is not an error worth reporting
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::psu_efficiency;

    #[test]
    fn efficiency_matches_published_points() {
        assert!((psu_efficiency(200.0) - 0.922).abs() < 1e-9);
        assert!((psu_efficiency(500.0) - 0.939).abs() < 1e-9);
    }

    #[test]
    fn efficiency_interpolates_between_points() {
        // 150 W = 15 % load, halfway between 10 % (0.881) and 20 % (0.922).
        assert!((psu_efficiency(150.0) - 0.9015).abs() < 1e-9);
    }

    #[test]
    fn efficiency_is_clamped_outside_the_curve() {
        assert_eq!(psu_efficiency(0.0), 0.640);
        assert_eq!(psu_efficiency(5000.0), 0.918);
    }
}
