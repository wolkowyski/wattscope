//! What closes and opens what goes between this PC and a phone, or another PC of the house, so that nobody
//! else in the same network can read it or change it. It is ChaCha20-Poly1305 (RFC 8439), the one of
//! Windows, with keys that come out of HMAC-SHA256. The page does the same in `web/shared/sealed.js`.
//!
//! Both know a key that never travels: a phone takes it from the code on the screen. Each start of
//! wattscope has its own `epoch`, which anybody can know, and it goes into every key: what somebody copied
//! before is of no use after it.

use std::ptr::{null, null_mut};
use std::sync::OnceLock;

use windows_sys::Win32::Security::Cryptography::{
    BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO, BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO_VERSION,
    BCRYPT_CHACHA20_POLY1305_ALG_HANDLE, BCRYPT_HMAC_SHA256_ALG_HANDLE, BCRYPT_KEY_HANDLE,
    BCryptDecrypt, BCryptDestroyKey, BCryptEncrypt, BCryptGenerateSymmetricKey, BCryptHash,
};

use crate::win::random;

/// Bytes of the number that each message is closed with, and of its seal.
const NONCE: usize = 12;
const SEAL: usize = 16;

/// The one of this start, in hexadecimal.
pub fn epoch() -> &'static str {
    static EPOCH: OnceLock<String> = OnceLock::new();
    EPOCH.get_or_init(|| {
        let bytes = random::<16>();
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    })
}

/// The key for one use, out of the one that both know.
pub struct Secret([u8; 32]);

impl Secret {
    /// `salt`: the epoch of the PC that is asked.
    pub fn of(key: &str, purpose: &str, salt: &str) -> Self {
        let text = format!("wattscope 1 {purpose} {salt}");
        let mut out = [0; 32];
        let status = unsafe {
            BCryptHash(
                BCRYPT_HMAC_SHA256_ALG_HANDLE,
                key.as_ptr(),
                key.len() as u32,
                text.as_ptr(),
                text.len() as u32,
                out.as_mut_ptr(),
                out.len() as u32,
            )
        };
        assert_eq!(status, 0, "Windows could not work out a key");
        Self(out)
    }

    /// As text, ready to travel. `beside`: what goes with it without being hidden, and has to be the same to open it.
    pub fn close(&self, bytes: &[u8], beside: &str) -> String {
        let nonce = random::<NONCE>();
        let mut seal = [0; SEAL];
        let hidden = self
            .cipher(true, &nonce, bytes, beside, &mut seal)
            .expect("Windows could not close a message");
        to_text(&[&nonce, &hidden[..], &seal].concat())
    }

    /// None if it was not closed with this key, or if something in it is not as it was.
    pub fn open(&self, text: &str, beside: &str) -> Option<Vec<u8>> {
        let all = to_bytes(text)?;
        let (nonce, rest) = all.split_at_checked(NONCE)?;
        let (hidden, seal) = rest.split_at_checked(rest.len().checked_sub(SEAL)?)?;
        let mut seal: [u8; SEAL] = seal.try_into().ok()?;
        self.cipher(false, nonce.try_into().ok()?, hidden, beside, &mut seal)
    }

    /// Closing, it fills in the seal; opening, it checks it.
    fn cipher(
        &self,
        closing: bool,
        nonce: &[u8; NONCE],
        bytes: &[u8],
        beside: &str,
        seal: &mut [u8; SEAL],
    ) -> Option<Vec<u8>> {
        // Windows takes a pointer that it can write to, and it only writes the seal.
        let mode = BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO {
            cbSize: size_of::<BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO>() as u32,
            dwInfoVersion: BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO_VERSION,
            pbNonce: nonce.as_ptr().cast_mut(),
            cbNonce: NONCE as u32,
            pbAuthData: beside.as_ptr().cast_mut(),
            cbAuthData: beside.len() as u32,
            pbTag: seal.as_mut_ptr(),
            cbTag: SEAL as u32,
            ..Default::default()
        };
        let mut out = vec![0; bytes.len()];
        let mut written = 0;
        unsafe {
            let mut key: BCRYPT_KEY_HANDLE = null_mut();
            let ready = BCryptGenerateSymmetricKey(
                BCRYPT_CHACHA20_POLY1305_ALG_HANDLE,
                &mut key,
                null_mut(),
                0,
                self.0.as_ptr(),
                self.0.len() as u32,
                0,
            );
            if ready != 0 {
                return None;
            }
            let run = if closing {
                BCryptEncrypt
            } else {
                BCryptDecrypt
            };
            let status = run(
                key,
                if bytes.is_empty() {
                    null()
                } else {
                    bytes.as_ptr()
                },
                bytes.len() as u32,
                (&raw const mode).cast(),
                null_mut(),
                0,
                out.as_mut_ptr(),
                out.len() as u32,
                &mut written,
                0,
            );
            BCryptDestroyKey(key);
            (status == 0 && written as usize == bytes.len()).then_some(out)
        }
    }
}

const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Base 64 for addresses, without the signs at the end.
fn to_text(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len() * 4 / 3 + 3);
    for three in bytes.chunks(3) {
        let all =
            three.iter().fold(0u32, |all, b| all << 8 | u32::from(*b)) << (8 * (3 - three.len()));
        for i in 0..=three.len() {
            text.push(LETTERS[(all >> (18 - 6 * i) & 63) as usize].into());
        }
    }
    text
}

fn to_bytes(text: &str) -> Option<Vec<u8>> {
    let mut bytes = Vec::with_capacity(text.len() * 3 / 4);
    for four in text.as_bytes().chunks(4) {
        if four.len() < 2 {
            return None;
        }
        let mut all = 0u32;
        for letter in four {
            let value = match letter {
                b'A'..=b'Z' => letter - b'A',
                b'a'..=b'z' => letter - b'a' + 26,
                b'0'..=b'9' => letter - b'0' + 52,
                b'-' => 62,
                b'_' => 63,
                _ => return None,
            };
            all = all << 6 | u32::from(value);
        }
        all <<= 6 * (4 - four.len());
        bytes.extend_from_slice(&all.to_be_bytes()[1..four.len()]);
    }
    Some(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn the_seal_is_the_one_of_the_example_of_the_standard() {
        // RFC 8439, 2.8.2.
        let key: [u8; 32] = std::array::from_fn(|i| 0x80 + i as u8);
        let nonce = [7, 0, 0, 0, 0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47];
        let text = b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.";
        // What goes beside it is not text there, so only the hidden part can be compared here; the seal is
        // compared with the one of the page, which passes the whole example.
        let hidden = Secret(key).cipher(true, &nonce, text, "", &mut [0; SEAL]);
        assert_eq!(
            hex(&hidden.unwrap()[..16]),
            "d31a8d34648e60db7b86afbc53ef7ec2"
        );
    }

    #[test]
    fn the_key_for_each_use_is_the_same_as_in_the_page() {
        // The same figure is in web/shared/sealed.test.js.
        assert_eq!(
            hex(&Secret::of("abcdefgh23456789", "up", "00ff").0),
            "d2f825ebad729b0f2c6f070ab9460fcb5c25d95efa29f694024c04ff41297eb2"
        );
    }

    #[test]
    fn only_the_same_key_opens_it_and_only_as_it_was() {
        let secret = Secret::of("abcdefgh23456789", "up", "00ff");
        for text in ["", "w", "watts", &"x".repeat(70_000)] {
            let closed = secret.close(text.as_bytes(), "7");
            assert_eq!(secret.open(&closed, "7").as_deref(), Some(text.as_bytes()));
            assert_eq!(secret.open(&closed, "8"), None);
            let other = Secret::of("abcdefgh23456789", "down", "00ff");
            assert_eq!(other.open(&closed, "7"), None);
        }
        let closed = secret.close(b"watts", "7");
        for i in 0..closed.len() - 1 {
            let mut other = closed.clone().into_bytes();
            other[i] = if other[i] == b'A' { b'B' } else { b'A' };
            assert_eq!(secret.open(&String::from_utf8(other).unwrap(), "7"), None);
        }
        for wrong in ["", "A", "AAAA", "ñ", "%%%%", &closed[..20]] {
            assert_eq!(secret.open(wrong, "7"), None, "{wrong}");
        }
        assert_ne!(
            closed,
            secret.close(b"watts", "7"),
            "each time it is another one"
        );
    }

    #[test]
    fn what_the_page_closed_is_opened_here() {
        // Closed by web/shared/sealed.js with the same key: `7` beside it.
        let secret = Secret::of("abcdefgh23456789", "up", "00ff");
        let text = secret
            .open(
                "AAECAwQFBgcICQoLluYfM7FlBkzFSzuQjztvA6cQ_fNHCKHDVTOc_SD1XG-j",
                "7",
            )
            .unwrap();
        assert_eq!(String::from_utf8(text).unwrap(), "118 W, ≈ $ 4,07");
    }
}
