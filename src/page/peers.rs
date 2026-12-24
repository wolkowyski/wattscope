//! Other PCs of the house that also run wattscope. Each one is asked for the reading of now by the
//! same door that its phones use. This one comes in with an invitation, like a phone, and gets a key
//! of its own, so it is the owner of the other one who lets it look and who can show it the door.

use std::net::SocketAddrV4;

use crate::hardware::plug;
use crate::json;
use crate::page::sealed::Secret;
use crate::say;

#[derive(Clone, Debug, PartialEq)]
pub struct Peer {
    /// How the user calls it.
    pub name: String,
    pub address: SocketAddrV4,
    /// Its number there and its key, with a dot in between, or an invitation that was not used yet.
    pub key: String,
}

impl Peer {
    const MAX_NAME: usize = 40;

    /// `name|ip:port|key`
    pub fn parse(text: &str) -> Option<Self> {
        let mut fields = text.split('|');
        let (name, address, key) = (fields.next()?.trim(), fields.next()?, fields.next()?);
        let address: SocketAddrV4 = address.parse().ok()?;
        let valid = !name.is_empty()
            && name.chars().count() <= Self::MAX_NAME
            && is_near(&address)
            && (8..=64).contains(&key.len())
            && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.');
        valid.then(|| Self {
            name: name.into(),
            address,
            key: key.into(),
        })
    }

    pub fn text(&self) -> String {
        format!("{}|{}|{}", self.name, self.address, self.key)
    }

    /// Changes the invitation that came in its link for a key of its own.
    pub fn join(self) -> Result<Self, String> {
        let silent = || {
            say!(
                "Esa PC no responde. Fijate que esté prendida, con wattscope abierto y el celular activado.",
                "That PC does not answer. Check that it is on, with wattscope open and the phone turned on."
            )
        };
        let old = || {
            say!(
                "Esa PC tiene una versión anterior de wattscope: actualizala primero.",
                "That PC has an older version of wattscope: update it first."
            )
        };
        let epoch = self.epoch().map_err(|_| silent())?.ok_or_else(old)?;
        let secret = |purpose| Secret::of(&self.key, purpose, &epoch);
        let text = secret("pair").close(b"", "new.");
        let answer = self
            .post("/pair", &format!("new.{text}"))
            .map_err(|_| silent())?;
        let key = answer.and_then(|answer| secret("welcome").open(&answer, &text));
        let key = key.and_then(|key| String::from_utf8(key).ok());
        let key = key.ok_or_else(|| {
            say!(
                "Ese enlace ya se usó o cambió. Copiá uno nuevo en la otra PC.",
                "That link was already used or it changed. Copy a new one on the other PC."
            )
        })?;
        Ok(Self { key, ..self })
    }

    /// The one of the other PC, or None if it is of a version that did not have it.
    fn epoch(&self) -> std::io::Result<Option<String>> {
        let answer = plug::get(self.address.into(), "/hello")?;
        let epoch = body_of(&answer).filter(|epoch| epoch.len() == 32);
        Ok(epoch.filter(|epoch| epoch.bytes().all(|b| b.is_ascii_hexdigit())))
    }

    /// What it answers to something that is sent to it, or None if it does not want it.
    fn post(&self, path: &str, body: &str) -> std::io::Result<Option<String>> {
        let request = format!(
            "POST {path} HTTP/1.0\r\nHost: {}\r\nUser-Agent: wattscope\r\nContent-Length: {}\r\n\r\n{body}",
            self.address,
            body.len()
        );
        Ok(body_of(&plug::send(self.address.into(), &request)?))
    }

    /// What it answers when it is asked how it is, or None if it does not or its key is another one.
    fn ask(&self) -> Option<String> {
        let (id, key) = self.key.split_once('.')?;
        let epoch = self.epoch().ok()??;
        let text = Secret::of(key, "up", &epoch).close(b"0\nGET\n/now.json\n", id);
        let answer = self.post("/x", &format!("{id}.{text}")).ok()??;
        let whole = Secret::of(key, "down", &epoch).open(&answer, &text)?;
        let whole = String::from_utf8(whole).ok()?;
        let body = whole.strip_prefix("200\napplication/json\n")?;
        body.starts_with('{').then(|| body.into())
    }
}

/// What an answer says, if it is a good one.
fn body_of(answer: &str) -> Option<String> {
    let (head, body) = answer.split_once("\r\n\r\n")?;
    let good = head.split(' ').nth(1) == Some("200");
    good.then(|| body.trim().into())
}

/// Only the network of the house, or a private one made with Tailscale.
fn is_near(address: &SocketAddrV4) -> bool {
    let ip = address.ip();
    let [a, b, ..] = ip.octets();
    ip.is_private() || ip.is_loopback() || a == 100 && b & 0b1100_0000 == 64
}

/// All of them at once: `[{"name", "address", "now"}]`, where `now` is the answer as it came, in a
/// text that only the page reads, or null.
pub fn ask(peers: &[Peer]) -> String {
    let answers = std::thread::scope(|scope| {
        let asked: Vec<_> = peers.iter().map(|p| scope.spawn(|| p.ask())).collect();
        let answers = asked.into_iter().map(|one| one.join().unwrap_or(None));
        answers.collect::<Vec<_>>()
    });
    json::list(peers.iter().zip(answers).map(|(peer, now)| {
        format!(
            r#"{{"name":{},"address":{},"now":{}}}"#,
            json::text(&peer.name),
            json::text(&peer.address.to_string()),
            json::text_or_null(now.as_deref())
        )
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn only_a_pc_of_the_house_with_its_key_is_valid() {
        let text = "Living|192.168.0.20:8797|abcdefgh23456789";
        assert_eq!(Peer::parse(text).unwrap().text(), text);
        for bad in [
            "Living|192.168.0.20|abcdefgh23456789",
            "Living|8.8.8.8:8797|abcdefgh23456789",
            "|192.168.0.20:8797|abcdefgh23456789",
            "Living|192.168.0.20:8797|abc\r\nHost: x",
            "Living|192.168.0.20:8797",
        ] {
            assert_eq!(Peer::parse(bad), None, "{bad}");
        }
    }

    /// Another PC, that answers some requests as the real one would.
    fn other(times: usize, answer: impl Fn(&str) -> String + Send + 'static) -> u16 {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for _ in 0..times {
                let (mut stream, _) = server.accept().unwrap();
                let mut request = [0u8; 1024];
                let n = stream.read(&mut request).unwrap();
                let said = answer(&String::from_utf8_lossy(&request[..n]));
                let _ = write!(stream, "HTTP/1.1 {said}");
            }
        });
        port
    }

    const EPOCH: &str = "00112233445566778899aabbccddeeff";
    const INVITATION: &str = "abcdefgh23456789";

    fn peer(name: &str, port: u16, key: &str) -> Peer {
        Peer::parse(&format!("{name}|127.0.0.1:{port}|{key}")).unwrap()
    }

    #[test]
    fn an_invitation_turns_into_a_key_of_its_own() {
        let port = other(2, |request| {
            if request.starts_with("GET /hello ") {
                return format!("200 OK\r\n\r\n{EPOCH}");
            }
            assert!(!request.contains(INVITATION), "it never travels");
            let text = request.split("new.").nth(1).unwrap();
            let secret = |purpose| Secret::of(INVITATION, purpose, EPOCH);
            assert_eq!(secret("pair").open(text, "new.").as_deref(), Some(&[][..]));
            format!("200 OK\r\n\r\n{}", secret("welcome").close(b"7.zzzz", text))
        });
        let joined = peer("Living", port, INVITATION).join().unwrap();
        assert_eq!(joined.key, "7.zzzz");
        // One that was used, and a PC with an older version.
        let used = |request: &str| match request.starts_with("GET /hello ") {
            true => format!("200 OK\r\n\r\n{EPOCH}"),
            false => "403 Forbidden\r\n\r\nwrong key".into(),
        };
        assert!(peer("Living", other(2, used), INVITATION).join().is_err());
        let older = other(1, |_| "401 Unauthorized\r\n\r\nkey needed".into());
        assert!(peer("Living", older, INVITATION).join().is_err());
    }

    #[test]
    fn it_opens_what_the_other_one_closed_and_tells_who_does_not_answer() {
        let port = other(2, |request| {
            if request.starts_with("GET /hello ") {
                return format!("200 OK\r\n\r\n{EPOCH}");
            }
            let text = request.split("7.").last().unwrap();
            let asked = Secret::of("zzzz0000", "up", EPOCH).open(text, "7").unwrap();
            assert_eq!(asked, b"0\nGET\n/now.json\n");
            let now = b"200\napplication/json\n{\"watts\":91.5}";
            format!(
                "200 OK\r\n\r\n{}",
                Secret::of("zzzz0000", "down", EPOCH).close(now, text)
            )
        });
        let answer = ask(&[
            peer("Living", port, "7.zzzz0000"),
            peer("Apagada", 9, "7.zzzz0000"),
        ]);
        assert!(answer.contains(r#""now":"{\"watts\":91.5}""#), "{answer}");
        assert!(answer.ends_with(r#""address":"127.0.0.1:9","now":null}]"#));
    }
}
