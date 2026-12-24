//! The page and its data. One thread per connection: the few browser tabs that can be open do not
//! justify a web framework.
//!
//! There are two doors. The one of this PC listens on 127.0.0.1 only and can do everything. The
//! one for phones exists only while the user wants it, asks for a key and can only look.

use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{IpAddr, Ipv4Addr, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use crate::collector::{Hub, Visitor};
use crate::desktop::browser;
use crate::desktop::diagnose;
use crate::desktop::firewall;
use crate::desktop::hwinfo_icon;
use crate::hardware::psu;
use crate::hardware::uptime;
use crate::json;
use crate::page::sealed::{self, Secret};
use crate::record::history::Energy;
use crate::record::session::Sessions;
use crate::record::trend::DAY;

/// The scripts of the page, each one with its topic. They travel as one: that way they share what they
/// define, and nothing can happen on the page while only some of them have arrived.
const APP_JS: &str = concat!(
    include_str!("../../web/drawing/solid.js"),
    include_str!("../../web/drawing/details.js"),
    include_str!("../../web/drawing/models.js"),
    include_str!("../../web/drawing/light.js"),
    include_str!("../../web/drawing/render.js"),
    include_str!("../../web/shared/sealed.js"),
    include_str!("../../web/shared/door.js"),
    include_str!("../../web/shared/base.js"),
    include_str!("../../web/shared/pages.js"),
    include_str!("../../web/history/ledger.js"),
    include_str!("../../web/shared/motion.js"),
    include_str!("../../web/now/diagram.js"),
    include_str!("../../web/now/energy.js"),
    include_str!("../../web/now/sessions.js"),
    include_str!("../../web/history/history.js"),
    include_str!("../../web/history/uptime.js"),
    include_str!("../../web/history/changes.js"),
    include_str!("../../web/history/beside.js"),
    include_str!("../../web/history/day.js"),
    include_str!("../../web/history/asleep.js"),
    include_str!("../../web/history/saving.js"),
    include_str!("../../web/history/less.js"),
    include_str!("../../web/history/house.js"),
    include_str!("../../web/history/programs.js"),
    include_str!("../../web/now/chart.js"),
    include_str!("../../web/now/parts.js"),
    include_str!("../../web/drawing/cases.js"),
    include_str!("../../web/drawing/scene.js"),
    include_str!("../../web/drawing/lessons.js"),
    include_str!("../../web/drawing/steps.js"),
    include_str!("../../web/setup/settings.js"),
    include_str!("../../web/setup/quality.js"),
    include_str!("../../web/setup/find.js"),
    include_str!("../../web/setup/data.js"),
    include_str!("../../web/drawing/plate.js"),
    include_str!("../../web/setup/gear.js"),
    include_str!("../../web/setup/whatif.js"),
    include_str!("../../web/setup/alerts.js"),
    include_str!("../../web/now/finish.js"),
    include_str!("../../web/now/peers.js"),
    include_str!("../../web/setup/trial.js"),
    include_str!("../../web/setup/card.js"),
    include_str!("../../web/setup/looks.js"),
    include_str!("../../web/welcome/guide.js"),
    include_str!("../../web/welcome/hello.js"),
    include_str!("../../web/shared/pocket.js"),
    include_str!("../../web/now/glance.js"),
    include_str!("../../web/shared/away.js"),
    include_str!("../../web/shared/window.js"),
    include_str!("../../web/shared/live.js"),
);
/// Its style, in the order in which the last word counts: the small screens and the paper go at the end.
const STYLE: &str = concat!(
    include_str!("../../web/style/base.css"),
    include_str!("../../web/style/diagram.css"),
    include_str!("../../web/style/inside.css"),
    include_str!("../../web/style/history.css"),
    include_str!("../../web/style/glance.css"),
    include_str!("../../web/style/setup.css"),
    include_str!("../../web/style/chart.css"),
    include_str!("../../web/style/foot.css"),
    include_str!("../../web/style/narrow.css"),
    include_str!("../../web/style/print.css"),
);
/// Path, type and content of what the page is made of.
const PAGE: [(&str, &str, &str); 4] = [
    ("/", HTML, include_str!("../../web/index.html")),
    ("/style.css", CSS, STYLE),
    ("/boot.js", SCRIPT, include_str!("../../web/boot.js")),
    ("/app.js", SCRIPT, APP_JS),
];
/// What a phone sees until it shows its key.
const PAIR_HTML: &str = include_str!("../../web/pair.html");
const PAIR_JS: &str = concat!(
    include_str!("../../web/shared/sealed.js"),
    include_str!("../../web/pair.js"),
);
/// For the home screen of a phone.
const ICON: &[u8] = include_bytes!("../../assets/icon.png");
const MAX_REQUEST: u64 = 16 * 1024;
/// A backup is a longer one: a year of history with the PC always on takes 8 MB.
const MAX_BACKUP: u64 = 256 * 1024 * 1024;
/// What `/version` answers starts like this, so a second launch recognises the first one.
pub const NAME: &str = "wattscope ";
const COOKIE: &str = "wattscope";
/// Where a phone asks for everything, and where it listens. What it asks for goes closed.
const CLOSED: &str = "/x";
const CLOSED_EVENTS: &str = "/x?";
/// What a device that can close its messages puts before the one that it comes in with.
const NEW: &str = "new.";
const RESTORE: &str = "/restore";
const PROGRAMS: &str = "/programs?";
/// The news for a phone, without usage and temperatures or with them.
const EVENTS: &str = "/events";
const EVENTS_WITH_DETAIL: &str = "/events?detail";
/// Connections from outside at the same time: plenty for a family, and not enough to do harm.
const MAX_PHONES: usize = 24;
const TIMEOUT: Duration = Duration::from_secs(5);
/// How long a backup can take to arrive, which only comes from this PC.
const PATIENCE: Duration = Duration::from_secs(120);
/// The one when the clocks go back.
const LONGEST_DAY: u64 = DAY + 3600;
/// What a wrong key costs, on top of being one in 10^24.
const WRONG_KEY: Duration = Duration::from_millis(500);

const HTML: &str = "text/html; charset=utf-8";
const CSS: &str = "text/css; charset=utf-8";
const SCRIPT: &str = "text/javascript; charset=utf-8";
const TEXT: &str = "text/plain; charset=utf-8";
const JSON: &str = "application/json";

/// Whether the door for phones could be opened.
static PHONES_OPEN: AtomicBool = AtomicBool::new(false);

fn respond_with(
    stream: &mut TcpStream,
    status: &str,
    kind: &str,
    headers: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {kind}\r\n\
         Content-Length: {}\r\n\
         Content-Security-Policy: default-src 'none'; script-src 'self'; \
         style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; \
         manifest-src data:; base-uri 'none'; \
         form-action 'none'; frame-ancestors 'self'\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Referrer-Policy: no-referrer\r\n\
         Cache-Control: no-store\r\n\
         {headers}Connection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(&[head.as_bytes(), body].concat())
}

fn respond(stream: &mut TcpStream, status: &str, kind: &str, body: &str) -> std::io::Result<()> {
    respond_with(stream, status, kind, "", body.as_bytes())
}

/// What closes each of the messages of a stream, one after the other: with its place in it, so that none
/// can be left out or told twice.
struct Closed {
    secret: Secret,
    beside: String,
    count: u64,
}

/// `from`: who looks from another device, whose messages go closed.
fn stream_events(
    mut stream: TcpStream,
    hub: &Hub,
    from: Option<(Visitor, u64)>,
    mut closed: Option<Closed>,
    detail: bool,
) -> std::io::Result<()> {
    stream.write_all(
        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n",
    )?;
    let (visitor, phone) = from.unzip();
    let mut reader = hub.read(visitor, detail);
    loop {
        let events = reader.next();
        if phone.is_some_and(|id| hub.key_of_phone(id).is_none()) {
            return Ok(()); // it was shown the door while it was watching
        }
        // The comment also detects closed tabs.
        let data = match &mut closed {
            _ if events.is_empty() => ": keep-alive\n\n".into(),
            None => events,
            Some(closed) => {
                let beside = format!("{}.{}", closed.beside, closed.count);
                closed.count += 1;
                let text = closed.secret.close(events.as_bytes(), &beside);
                format!("data: {text}\n\n")
            }
        };
        stream.write_all(data.as_bytes())?;
    }
}

/// Other websites open in the browser can reach 127.0.0.1 too. Requiring our own host name stops
/// DNS rebinding, and requiring our own origin stops them from changing the settings.
fn is_own_host(host: &str, port: u16) -> bool {
    host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}")
}

/// What arrives until a moment. Without it, whoever sends one letter at a time could keep a place for hours.
struct Until<'a> {
    stream: &'a TcpStream,
    end: Instant,
}

impl Read for Until<'_> {
    fn read(&mut self, to: &mut [u8]) -> std::io::Result<usize> {
        let left = self.end.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(ErrorKind::TimedOut.into());
        }
        self.stream.set_read_timeout(Some(left.min(TIMEOUT)))?;
        self.stream.read(to)
    }
}

struct Request {
    method: String,
    path: String,
    host: String,
    origin: Option<String>,
    /// The key that this browser kept when it was let in.
    key: String,
    /// What the browser says it is.
    agent: String,
    body: String,
}

impl Request {
    /// `long`: the path that can receive a backup.
    fn read(stream: &TcpStream, long: Option<&str>) -> std::io::Result<Self> {
        // Some browsers try HTTPS first even if the address says HTTP. Hanging up at once, instead
        // of waiting for a line that will not come, makes them go on with HTTP.
        const TLS_HANDSHAKE: u8 = 0x16;
        let mut first = [0];
        stream.set_read_timeout(Some(TIMEOUT))?;
        stream.peek(&mut first)?;
        if first[0] == TLS_HANDSHAKE {
            return Err(ErrorKind::InvalidData.into());
        }
        let end = Instant::now() + if long.is_some() { PATIENCE } else { TIMEOUT };
        let mut reader = BufReader::new(Until { stream, end }.take(MAX_REQUEST));
        let mut line = String::new();
        reader.read_line(&mut line)?;
        let mut words = line.split_whitespace().map(String::from);
        let mut request = Self {
            method: words.next().unwrap_or_default(),
            path: words.next().unwrap_or_default(),
            host: String::new(),
            origin: None,
            key: String::new(),
            agent: String::new(),
            body: String::new(),
        };
        let mut length = 0u64;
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
                "host" => request.host = value.into(),
                "origin" => request.origin = Some(value.into()),
                "user-agent" => request.agent = value.into(),
                "content-length" => length = value.parse().unwrap_or(0),
                "cookie" => {
                    let mut cookies = value.split(';').filter_map(|c| c.trim().split_once('='));
                    let ours = cookies.rfind(|(name, _)| *name == COOKIE);
                    request.key = ours.map_or(String::new(), |(_, key)| key.into());
                }
                _ => {}
            }
        }
        if long == Some(&request.path) {
            reader.get_mut().set_limit(MAX_BACKUP);
        }
        reader.take(length).read_to_string(&mut request.body)?;
        // Half of what was sent could be taken for all of it.
        let whole = request.body.len() as u64 == length;
        whole
            .then_some(request)
            .ok_or(ErrorKind::InvalidData.into())
    }
}

/// `/programs?from-to` in Unix time, `/programs?front-seconds`, `/programs?used` or
/// `/programs?now`. Only this PC knows them: the phones never see this.
fn programs_json(hub: &Hub, path: &str) -> Option<String> {
    let what = path.strip_prefix(PROGRAMS)?;
    match what {
        "used" => return Some(hub.used_programs_json()),
        "now" => return Some(hub.working_programs_json()),
        _ => {}
    }
    let (from, to) = what.split_once('-')?;
    let to = to.parse().ok()?;
    if from == "front" {
        return Some(hub.fronts_json(u64::min(to, DAY)));
    }
    Some(hub.programs_json(from.parse().ok()?, to))
}

/// What goes back to whoever asked.
struct Answer {
    status: &'static str,
    kind: &'static str,
    body: Vec<u8>,
}

impl Answer {
    fn good(kind: &'static str, body: impl Into<Vec<u8>>) -> Self {
        Self {
            status: "200 OK",
            kind,
            body: body.into(),
        }
    }

    fn bad(status: &'static str, why: &str) -> Self {
        Self {
            status,
            kind: TEXT,
            body: why.into(),
        }
    }

    /// Nothing, or why it could not be done.
    fn of(done: Result<(), String>) -> Self {
        match done {
            Ok(()) => Self::good(TEXT, ""),
            Err(e) => Self::bad("400 Bad Request", &e),
        }
    }

    fn send(&self, stream: &mut TcpStream) -> std::io::Result<()> {
        respond_with(stream, self.status, self.kind, "", &self.body)
    }
}

/// What both doors show. None if there is no such thing.
fn look(hub: &Hub, path: &str) -> Option<Answer> {
    Some(match path {
        "/now.json" => Answer::good(JSON, hub.now_json()),
        "/sessions" => Answer::good(JSON, hub.sessions_json()),
        "/uptime" => Answer::good(JSON, uptime::json()),
        "/version" => Answer::good(TEXT, format!("{NAME}{}", env!("CARGO_PKG_VERSION"))),
        _ => {
            let (name, number) = path.split_once('?')?;
            if name == "/detail" {
                let (from, to) = number.split_once('-')?;
                let (from, to): (u64, u64) = (from.parse().ok()?, to.parse().ok()?);
                let to = to.min(from.saturating_add(LONGEST_DAY));
                return Some(Answer::good(JSON, hub.detail_json(from, to)));
            }
            let number = number.parse().ok()?;
            let json = match name {
                "/trend" => hub.trend_json(u64::clamp(number, 60, DAY)),
                "/history" => hub.history_json(number),
                "/unused" => hub.unused_json(number),
                _ => return None,
            };
            Answer::good(JSON, json)
        }
    })
}

/// The page itself, which is the same for everybody and says nothing about this PC.
fn page_file(path: &str) -> Option<Answer> {
    if path == "/icon.png" {
        return Some(Answer::good("image/png", ICON));
    }
    let (_, kind, content) = PAGE.iter().find(|(name, ..)| *name == path)?;
    Some(Answer::good(kind, *content))
}

/// `start`, `finish`, `name` or `delete`. The last two say in the next lines when the session began
/// and its new name.
fn change_sessions(sessions: &mut Sessions, now: (u128, Energy), order: &str) {
    let mut lines = order.lines();
    let order = lines.next().unwrap_or_default();
    let which = lines.next().and_then(|start| start.parse().ok());
    match (order, which) {
        ("start", _) => sessions.start(now),
        ("finish", _) => sessions.finish(now),
        ("name", Some(start)) => sessions.rename(start, lines.next().unwrap_or_default()),
        ("delete", Some(start)) => sessions.delete(start),
        _ => {}
    }
}

fn handle(mut stream: TcpStream, hub: &Hub, port: u16) -> std::io::Result<()> {
    let request = Request::read(&stream, Some(RESTORE))?;
    let foreign = |origin: &String| {
        let host = origin.strip_prefix("http://");
        !host.is_some_and(|host| is_own_host(host, port))
    };
    if !is_own_host(&request.host, port) || request.origin.as_ref().is_some_and(foreign) {
        return respond(&mut stream, "403 Forbidden", TEXT, "forbidden");
    }
    match (request.method.as_str(), request.path.as_str()) {
        ("GET", "/events") => stream_events(stream, hub, None, None, true),
        ("POST", "/session") => {
            hub.change_sessions(|sessions, now| change_sessions(sessions, now, &request.body));
            respond(&mut stream, "200 OK", TEXT, "")
        }
        ("POST", "/mark") => Answer::of(hub.change_marks(&request.body)).send(&mut stream),
        ("POST", "/finish") => {
            hub.wait_for_the_end(request.body.trim());
            respond(&mut stream, "200 OK", TEXT, "")
        }
        ("POST", "/sleep") => Answer::of(hub.sleep()).send(&mut stream),
        // The user is the one who changes it.
        ("POST", "/sleep/settings") => {
            browser::show("ms-settings:powersleep");
            respond(&mut stream, "200 OK", TEXT, "")
        }
        ("GET", "/phone") => respond(&mut stream, "200 OK", JSON, &phone_json(hub, port)),
        ("POST", "/phone/change") => {
            hub.change_phones(&request.body);
            respond(&mut stream, "200 OK", TEXT, "")
        }
        ("POST", "/peer") => Answer::of(hub.add_peer(&request.body)).send(&mut stream),
        ("POST", "/phone/allow") => match firewall::ask(port + crate::PHONES) {
            Ok(()) => respond(&mut stream, "200 OK", TEXT, ""),
            Err(e) => respond(&mut stream, "409 Conflict", TEXT, &e),
        },
        ("GET", path) if path.starts_with("/hwinfo.ico") => match hwinfo_icon::read() {
            Some(icon) => respond_with(&mut stream, "200 OK", "image/x-icon", "", &icon),
            None => respond(&mut stream, "404 Not Found", TEXT, ""),
        },
        ("GET", "/psus") => respond(&mut stream, "200 OK", TEXT, psu::LIST),
        ("GET", "/diagnose") => respond(&mut stream, "200 OK", TEXT, &diagnose::report()),
        ("POST", "/notice") => {
            hub.try_notice();
            respond(&mut stream, "200 OK", TEXT, "")
        }
        ("POST", "/update") => Answer::of(hub.look_for_update()).send(&mut stream),
        ("POST", "/update/install") => Answer::of(hub.install_update()).send(&mut stream),
        ("POST", "/trial") => Answer::of(hub.trial(&request.body)).send(&mut stream),
        ("POST", "/programs/forget") => Answer::of(hub.forget_programs()).send(&mut stream),
        ("GET", path) if path.starts_with(PROGRAMS) => {
            let json = programs_json(hub, path);
            respond(&mut stream, "200 OK", JSON, &json.unwrap_or("null".into()))
        }
        ("GET", "/backup") => respond(&mut stream, "200 OK", TEXT, &hub.backup()),
        ("POST", "/config") => Answer::of(hub.save_config(&request.body)).send(&mut stream),
        ("POST", RESTORE) => Answer::of(hub.restore(&request.body)).send(&mut stream),
        ("POST", "/forget") => Answer::of(hub.forget()).send(&mut stream),
        ("GET", path) if let Some(answer) = page_file(path).or_else(|| look(hub, path)) => {
            answer.send(&mut stream)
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

// ---------- phones ----------

/// The device that a browser says it is on. An iPad says that it is a Mac.
fn device_of(agent: &str) -> &'static str {
    const KNOWN: [(&str, &str); 7] = [
        ("wattscope", "wattscope"),
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android"),
        ("Windows", "Windows"),
        ("Macintosh", "Mac"),
        ("Linux", "Linux"),
    ];
    let found = KNOWN.iter().find(|(sign, _)| agent.contains(sign));
    found.map_or("", |(_, name)| name)
}

/// How a program that cannot close its messages keeps its key.
fn cookie_of(key: &str) -> String {
    format!("Set-Cookie: {COOKIE}={key}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Strict\r\n")
}

/// The door of the phones. Anybody near can get the page, which is the same for all, but what it says
/// about this PC goes closed with the key of each phone. It gets that key once, with the invitation of
/// the screen, and with it, it can only look, unless the user also lets it do a few things.
fn handle_phone(mut stream: TcpStream, hub: &Hub) -> std::io::Result<()> {
    stream.set_write_timeout(Some(TIMEOUT))?;
    let request = Request::read(&stream, None)?;
    let Some(invitation) = hub.phone_key() else {
        return Ok(());
    };
    let ip = stream.peer_addr()?.ip();
    let kind = device_of(&request.agent);
    match (request.method.as_str(), request.path.as_str()) {
        ("GET", "/pair") => respond(&mut stream, "200 OK", HTML, PAIR_HTML),
        ("GET", "/pair.js") => respond(&mut stream, "200 OK", SCRIPT, PAIR_JS),
        ("GET", "/hello") => respond(&mut stream, "200 OK", TEXT, sealed::epoch()),
        ("POST", "/pair") => match welcome(hub, &invitation, request.body.trim(), kind, ip) {
            Some((body, cookie)) => {
                respond_with(&mut stream, "200 OK", TEXT, &cookie, body.as_bytes())
            }
            None => {
                std::thread::sleep(WRONG_KEY);
                respond(&mut stream, "403 Forbidden", TEXT, "wrong key")
            }
        },
        ("POST", CLOSED) => match Asked::open(hub, &request.body) {
            Some(asked) => {
                let Answer { status, kind, body } = asked.answer(hub);
                let code = status.split(' ').next().unwrap_or_default();
                let whole = [format!("{code}\n{kind}\n").as_bytes(), &body].concat();
                let text = asked.back.close(&whole, &asked.beside);
                respond(&mut stream, "200 OK", TEXT, &text)
            }
            None => respond(&mut stream, "401 Unauthorized", TEXT, "key needed"),
        },
        ("GET", path) if let Some(text) = path.strip_prefix(CLOSED_EVENTS) => {
            let asked = Asked::open(hub, text).filter(|asked| asked.path.starts_with(EVENTS));
            let Some(asked) = asked else {
                return respond(&mut stream, "401 Unauthorized", TEXT, "key needed");
            };
            let detail = asked.path == EVENTS_WITH_DETAIL;
            let from = (Visitor::new(asked.phone, ip), asked.phone);
            let closed = Closed {
                secret: asked.back,
                beside: asked.beside,
                count: 0,
            };
            stream_events(stream, hub, Some(from), Some(closed), detail)
        }
        // A program of the house that cannot close its messages gets the reading of now, and nothing else.
        ("GET", "/now.json") if hub.program_of(&request.key).is_some() => {
            respond(&mut stream, "200 OK", JSON, &hub.now_json())
        }
        ("GET", path) if let Some(answer) = page_file(path) => answer.send(&mut stream),
        _ => respond(&mut stream, "401 Unauthorized", TEXT, "key needed"),
    }
}

/// What a new device gets for the invitation: its number and its key, closed with the invitation itself, so
/// neither of them travels in the open. A program that only sends the invitation gets a key that only
/// opens the reading of now, in a cookie.
fn welcome(
    hub: &Hub,
    invitation: &str,
    shown: &str,
    kind: &str,
    ip: IpAddr,
) -> Option<(String, String)> {
    let Some(text) = shown.strip_prefix(NEW) else {
        let (_, key) = hub.let_in(shown, kind, ip, false)?;
        return Some((String::new(), cookie_of(&key)));
    };
    let secret = |purpose| Secret::of(invitation, purpose, sealed::epoch());
    secret("pair").open(text, NEW)?;
    let (id, key) = hub.let_in(invitation, kind, ip, true)?;
    let own = format!("{id}.{key}");
    Some((secret("welcome").close(own.as_bytes(), text), String::new()))
}

/// What a phone asks for, once it is opened.
struct Asked {
    phone: u64,
    method: String,
    path: String,
    body: String,
    /// What closes the answer, and what goes beside it: the question, so that it cannot be the answer to
    /// another one.
    back: Secret,
    beside: String,
}

impl Asked {
    /// `number.message`: which phone it is and, closed with its key, the number of the question, its method
    /// and its path, each one on its line, and what it sends.
    fn open(hub: &Hub, text: &str) -> Option<Self> {
        let (id, text) = text.trim().split_once('.')?;
        let phone = id.parse().ok()?;
        let key = hub.key_of_phone(phone)?;
        let bytes = Secret::of(&key, "up", sealed::epoch()).open(text, id)?;
        let whole = String::from_utf8(bytes).ok()?;
        let mut lines = whole.splitn(4, '\n');
        let count = lines.next()?.parse().ok()?;
        let (method, path) = (lines.next()?.into(), lines.next()?.into());
        let body = lines.next()?.into();
        // Looking again at the same does no harm. Doing the same again could.
        let new = hub.saw_phone(phone, (method != "GET").then_some(count));
        new.then(|| Self {
            phone,
            method,
            path,
            body,
            back: Secret::of(&key, "down", sealed::epoch()),
            beside: text.into(),
        })
    }

    fn answer(&self, hub: &Hub) -> Answer {
        match (self.method.as_str(), self.path.as_str()) {
            ("POST", "/session") if hub.phone_controls() && !self.body.starts_with("delete") => {
                hub.change_sessions(|sessions, now| change_sessions(sessions, now, &self.body));
                Answer::good(TEXT, "")
            }
            ("POST", "/finish") if hub.phone_controls() => {
                // Only who can put it to sleep can ask for it to happen later.
                let order = self.body.trim();
                let allowed = order != "sleep" || hub.phone_sleeps();
                hub.wait_for_the_end(if allowed { order } else { "on" });
                Answer::good(TEXT, "")
            }
            ("POST", "/sleep") if hub.phone_sleeps() => Answer::of(hub.sleep()),
            ("GET", path) if let Some(answer) = look(hub, path) => answer,
            _ => Answer::bad("403 Forbidden", "only on the PC"),
        }
    }
}

/// Addresses of a home network, or of a private one made with Tailscale.
fn is_near(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(ip) if ip.is_private() || ip.is_loopback() || is_tailscale(ip))
}

/// The range that Tailscale gives out, 100.64.0.0/10.
fn is_tailscale(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    a == 100 && b & 0b1100_0000 == 64
}

/// Opens the door while the user wants it, and closes it when they no longer do.
pub fn serve_phones(hub: &'static Hub, port: u16) {
    static INSIDE: AtomicUsize = AtomicUsize::new(0);
    loop {
        hub.wait_for_phones(true);
        let Ok(listener) = TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)) else {
            std::thread::sleep(TIMEOUT); // another program has the port: it may leave it
            continue;
        };
        PHONES_OPEN.store(true, Ordering::Relaxed);
        std::thread::spawn(move || {
            hub.wait_for_phones(false);
            let _ = TcpStream::connect((Ipv4Addr::LOCALHOST, port)); // wakes the loop below
        });
        for stream in listener.incoming().flatten() {
            if hub.phone_key().is_none() {
                break;
            }
            let near = stream.peer_addr().is_ok_and(|peer| is_near(peer.ip()));
            if !near || INSIDE.load(Ordering::Relaxed) >= MAX_PHONES {
                continue;
            }
            INSIDE.fetch_add(1, Ordering::Relaxed);
            std::thread::spawn(move || {
                let _ = handle_phone(stream, hub);
                INSIDE.fetch_sub(1, Ordering::Relaxed);
            });
        }
        PHONES_OPEN.store(false, Ordering::Relaxed);
    }
}

/// The address this PC would use to talk to that one. Nothing is sent: the system only looks up
/// which network leads there.
fn address_towards(ip: Ipv4Addr) -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((ip, 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(own) => Some(own),
        IpAddr::V6(_) => None,
    }
}

/// `{"open", "firewall", "home", "away", "devices"}`: whether phones can come in, where they find
/// this PC, which ones may look and which ones are doing it.
fn phone_json(hub: &Hub, port: u16) -> String {
    const ANYWHERE: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 1); // reserved for documentation
    const TAILSCALE: Ipv4Addr = Ipv4Addr::new(100, 100, 100, 100); // every member answers there
    let link = |ip: Option<Ipv4Addr>| {
        let url = ip.map(|ip| format!("http://{ip}:{}/", port + crate::PHONES));
        json::text_or_null(url.as_deref())
    };
    let home = address_towards(ANYWHERE).filter(|ip| ip.is_private());
    let away = address_towards(TAILSCALE).filter(|ip| is_tailscale(*ip));
    let open = PHONES_OPEN.load(Ordering::Relaxed);
    format!(
        r#"{{"open":{open},"firewall":{},"home":{},"away":{},"devices":{}}}"#,
        json::text(firewall::state(port + crate::PHONES)),
        link(home),
        link(away),
        hub.phones_json()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_private_networks_are_near() {
        let near = |ip: &str| is_near(ip.parse().unwrap());
        assert!(near("192.168.1.7") && near("10.0.0.2") && near("100.101.102.103"));
        assert!(!near("8.8.8.8") && !near("100.128.0.1") && !near("::1"));
    }

    #[test]
    fn each_device_is_known_by_what_its_browser_says() {
        let iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15";
        let android = "Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36";
        assert_eq!(
            (device_of(iphone), device_of(android)),
            ("iPhone", "Android")
        );
        assert_eq!(
            (device_of("wattscope"), device_of("curl/8.0")),
            ("wattscope", "")
        );
    }

    #[test]
    fn a_browser_that_tries_https_is_not_kept_waiting() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = TcpStream::connect(server.local_addr().unwrap()).unwrap();
        client.write_all(&[0x16, 3, 1, 2, 0]).unwrap(); // no line ever ends
        assert!(Request::read(&server.accept().unwrap().0, None).is_err());
    }

    #[test]
    fn who_sends_one_letter_at_a_time_does_not_keep_its_place() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = TcpStream::connect(server.local_addr().unwrap()).unwrap();
        let slow = std::thread::spawn(move || {
            while client.write_all(b"x").is_ok() {
                std::thread::sleep(Duration::from_millis(20));
            }
        });
        let (stream, _) = server.accept().unwrap();
        let end = Instant::now() + Duration::from_millis(150);
        let mut all = Vec::new();
        let read = Until {
            stream: &stream,
            end,
        }
        .read_to_end(&mut all);
        assert_eq!(read.unwrap_err().kind(), ErrorKind::TimedOut);
        assert!(!all.is_empty() && end.elapsed() < Duration::from_secs(1));
        drop(stream);
        slow.join().unwrap();
    }

    #[test]
    fn half_of_what_was_sent_is_not_taken_for_all_of_it() {
        let read = |length: usize, body: &str| {
            let server = TcpListener::bind("127.0.0.1:0").unwrap();
            let mut client = TcpStream::connect(server.local_addr().unwrap()).unwrap();
            let head = format!("POST /config HTTP/1.1\r\nContent-Length: {length}\r\n\r\n");
            client.write_all((head + body).as_bytes()).unwrap();
            drop(client);
            Request::read(&server.accept().unwrap().0, None).map(|request| request.body)
        };
        assert_eq!(read(7, "every=2").unwrap(), "every=2");
        assert!(read(20, "every=2").is_err(), "the connection was cut");
        let long = "x".repeat(MAX_REQUEST as usize);
        assert!(read(long.len(), &long).is_err(), "it does not fit");
    }

    #[test]
    fn the_key_is_found_among_other_cookies() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = TcpStream::connect(server.local_addr().unwrap()).unwrap();
        client
            .write_all(b"POST /pair HTTP/1.1\r\nCookie: a=1; wattscope=abcd; b=2\r\nContent-Length: 4\r\n\r\nkeyX")
            .unwrap();
        let request = Request::read(&server.accept().unwrap().0, None).unwrap();
        assert_eq!(
            (request.key.as_str(), request.body.as_str()),
            ("abcd", "keyX")
        );
        assert_eq!(
            (request.method.as_str(), request.path.as_str()),
            ("POST", "/pair")
        );
    }
}
