//! Other PCs of the house that also run wattscope. Each one is asked for the reading of now by the
//! same door that its phones use. This one comes in with an invitation, like a phone, and gets a key
//! of its own, so it is the owner of the other one who lets it look and who can show it the door.

use std::net::SocketAddrV4;

use crate::hardware::plug;
use crate::json;
use crate::say;

#[derive(Clone, Debug, PartialEq)]
pub struct Peer {
    /// How the user calls it.
    pub name: String,
    pub address: SocketAddrV4,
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
            && key.bytes().all(|b| b.is_ascii_alphanumeric());
        valid.then(|| Self {
            name: name.into(),
            address,
            key: key.into(),
        })
    }

    pub fn text(&self) -> String {
        format!("{}|{}|{}", self.name, self.address, self.key)
    }

    /// Changes the invitation that came in its link for a key of its own. An older version gives back
    /// the same one.
    pub fn join(self) -> Result<Self, String> {
        let Self { address, key, .. } = &self;
        let request = format!(
            "POST /pair HTTP/1.0\r\nHost: {address}\r\nUser-Agent: wattscope\r\nContent-Length: {}\r\n\r\n{key}",
            key.len()
        );
        let answer = plug::send((*address).into(), &request).map_err(|_| {
            say!(
                "Esa PC no responde. Fijate que esté prendida, con wattscope abierto y el celular activado.",
                "That PC does not answer. Check that it is on, with wattscope open and the phone turned on."
            )
        })?;
        let key = key_in(&answer).ok_or_else(|| {
            say!(
                "Ese enlace ya se usó o cambió. Copiá uno nuevo en la otra PC.",
                "That link was already used or it changed. Copy a new one on the other PC."
            )
        })?;
        Ok(Self { key, ..self })
    }

    /// What it answers when it is asked how it is, or None if it does not or its key is another one.
    fn ask(&self) -> Option<String> {
        let cookie = format!("Cookie: wattscope={}\r\n", self.key);
        let answer = plug::get_with(self.address.into(), "/now.json", &cookie).ok()?;
        let (head, body) = answer.split_once("\r\n\r\n")?;
        let good = head.split(' ').nth(1) == Some("200") && body.starts_with('{');
        good.then(|| body.to_string())
    }
}

/// The key that comes with a welcome.
fn key_in(answer: &str) -> Option<String> {
    let (head, _) = answer.split_once("\r\n\r\n")?;
    let mut lines = head.lines();
    let welcome = lines.next()?.split(' ').nth(1) == Some("200");
    let cookie = lines.find_map(|line| line.strip_prefix("Set-Cookie: wattscope="))?;
    let key = cookie.split(';').next()?;
    let valid = key.len() >= 8 && key.bytes().all(|b| b.is_ascii_alphanumeric());
    (welcome && valid).then(|| key.into())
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

    #[test]
    fn an_invitation_turns_into_a_key_of_its_own() {
        let welcome = "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nSet-Cookie: wattscope=zzzzefgh23456789; Path=/\r\n\r\n";
        assert_eq!(key_in(welcome).as_deref(), Some("zzzzefgh23456789"));
        for bad in [
            "HTTP/1.1 403 Forbidden\r\nSet-Cookie: wattscope=zzzzefgh23456789\r\n\r\n",
            "HTTP/1.1 200 OK\r\n\r\nSet-Cookie: wattscope=zzzzefgh23456789",
            "HTTP/1.1 200 OK\r\nSet-Cookie: wattscope=a|b;c\r\n\r\n",
            "",
        ] {
            assert_eq!(key_in(bad), None, "{bad}");
        }
    }

    #[test]
    fn it_shows_the_key_and_tells_who_does_not_answer() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        let other = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = [0u8; 512];
            let n = stream.read(&mut request).unwrap();
            let answer = b"HTTP/1.1 200 OK\r\n\r\n{\"watts\":91.5}";
            stream.write_all(answer).unwrap();
            String::from_utf8_lossy(&request[..n]).into_owned()
        });
        let peer = |name: &str, port| {
            Peer::parse(&format!("{name}|127.0.0.1:{port}|abcdefgh23456789")).unwrap()
        };
        let answer = ask(&[peer("Living", port), peer("Apagada", 9)]);
        assert!(answer.contains(r#""now":"{\"watts\":91.5}""#), "{answer}");
        assert!(answer.ends_with(r#""address":"127.0.0.1:9","now":null}]"#));
        let request = other.join().unwrap();
        assert!(request.contains("Cookie: wattscope=abcdefgh23456789\r\n"));
    }
}
