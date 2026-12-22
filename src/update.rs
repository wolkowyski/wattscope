//! Whether there is a newer version. It is the only thing that asks something to the internet, and
//! only if the user wants it: GitHub is asked where its page of the latest version is, and its
//! answer has the number. Nothing is downloaded, and nothing about this PC is sent.

use std::ffi::c_void;
use std::path::Path;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Networking::WinHttp::{
    WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_DISABLE_REDIRECTS, WINHTTP_FLAG_SECURE,
    WINHTTP_OPTION_DISABLE_FEATURE, WINHTTP_QUERY_LOCATION, WinHttpCloseHandle, WinHttpConnect,
    WinHttpOpen, WinHttpOpenRequest, WinHttpQueryHeaders, WinHttpReceiveResponse,
    WinHttpSendRequest, WinHttpSetOption, WinHttpSetTimeouts,
};

use crate::alerts::{Notice, notice};
use crate::json;
use crate::say;
use crate::win::wide;

const HOST: &str = "github.com";
const LATEST: &str = "/wolkowyski/wattscope/releases/latest";
const HTTPS: u16 = 443;
const TIMEOUT_MS: i32 = 8000;
/// The version that Windows already told about, so that it does not insist every day.
const FILE: &str = "update.txt";
pub const CURRENT: &str = env!("CARGO_PKG_VERSION");

/// What is known about the latest version.
#[derive(Clone, Default)]
pub struct Newest {
    /// When GitHub answered, in Unix time.
    checked: Option<u64>,
    version: Option<String>,
    error: Option<String>,
}

impl Newest {
    /// Asks, and tells what to say if there is a version that was never told.
    pub fn check(
        &mut self,
        answer: Result<String, String>,
        now: u64,
        dir: &Path,
    ) -> Option<Notice> {
        match answer {
            Err(e) => {
                self.error = Some(e);
                None
            }
            Ok(version) => {
                (self.checked, self.error) = (Some(now), None);
                let told = std::fs::read_to_string(dir.join(FILE)).unwrap_or_default();
                let news = is_older(CURRENT, &version) && told.trim() != version;
                let _ = news.then(|| std::fs::write(dir.join(FILE), &version));
                self.version = Some(version.clone());
                news.then(|| {
                    notice(
                        now,
                        ["Hay una versión nueva", "There is a new version"],
                        format!("Salió wattscope {version} y tenés la {CURRENT}."),
                        format!("wattscope {version} is out and you have {CURRENT}."),
                    )
                })
            }
        }
    }

    /// `{"checked", "version", "newer", "error"}`
    pub fn json(&self) -> String {
        let newer = self.version.as_ref().is_some_and(|v| is_older(CURRENT, v));
        format!(
            r#"{{"checked":{},"version":{},"newer":{newer},"error":{}}}"#,
            self.checked.map_or("null".into(), |t| t.to_string()),
            json::text_or_null(self.version.as_deref()),
            json::text_or_null(self.error.as_deref()),
        )
    }
}

pub fn is_older(version: &str, than: &str) -> bool {
    let numbers = |v: &str| {
        v.split('.')
            .map(|n| n.parse().unwrap_or(0))
            .collect::<Vec<u32>>()
    };
    numbers(version) < numbers(than)
}

/// The number at the end of an address like `…/releases/tag/v0.8.0`.
fn version_in(address: &str) -> Option<&str> {
    let (_, tag) = address.rsplit_once("/tag/")?;
    let version = tag.strip_prefix('v').unwrap_or(tag);
    let whole = version.split('.').count() == 3
        && version
            .split('.')
            .all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    whole.then_some(version)
}

/// Closes itself, whatever happens after it was opened.
struct Handle(*mut c_void);

impl Handle {
    fn of(raw: *mut c_void) -> Option<Self> {
        (!raw.is_null()).then_some(Self(raw))
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe { WinHttpCloseHandle(self.0) };
    }
}

/// Where that page sends whoever asks for it.
fn redirection(host: &str, page: &str) -> Option<String> {
    unsafe {
        let session = Handle::of(WinHttpOpen(
            wide("wattscope").as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        ))?;
        WinHttpSetTimeouts(session.0, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS);
        let connection = Handle::of(WinHttpConnect(session.0, wide(host).as_ptr(), HTTPS, 0))?;
        let request = Handle::of(WinHttpOpenRequest(
            connection.0,
            wide("HEAD").as_ptr(),
            wide(page).as_ptr(),
            null(),
            null(),
            null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        // The answer that matters is the redirection itself.
        let stay = WINHTTP_DISABLE_REDIRECTS;
        let size = std::mem::size_of_val(&stay) as u32;
        let option = WINHTTP_OPTION_DISABLE_FEATURE;
        if WinHttpSetOption(request.0, option, (&raw const stay).cast(), size) == 0
            || WinHttpSendRequest(request.0, null(), 0, null(), 0, 0, 0) == 0
            || WinHttpReceiveResponse(request.0, null_mut()) == 0
        {
            return None;
        }
        let mut address = [0u16; 512];
        let mut size = std::mem::size_of_val(&address) as u32;
        let found = WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_LOCATION,
            null(),
            address.as_mut_ptr().cast(),
            &mut size,
            null_mut(),
        );
        let letters = size as usize / std::mem::size_of::<u16>();
        (found != 0).then(|| String::from_utf16_lossy(&address[..letters]))
    }
}

/// The number of the latest version. It waits for the answer.
pub fn latest() -> Result<String, String> {
    let address = redirection(HOST, LATEST).ok_or_else(|| {
        say!(
            "No se pudo preguntar: fijate si hay internet.",
            "It could not be asked: check that there is internet."
        )
    })?;
    version_in(&address).map(String::from).ok_or_else(|| {
        say!(
            "GitHub respondió otra cosa. Probá más tarde.",
            "GitHub answered something else. Try later."
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_by_number() {
        assert!(is_older("0.3.0", "0.10.0") && is_older("0.9.9", "1.0.0"));
        assert!(!is_older("0.4.0", "0.4.0") && !is_older("0.4.1", "0.4.0"));
    }

    #[test]
    fn the_version_comes_at_the_end_of_the_address() {
        let page = "https://github.com/wolkowyski/wattscope/releases";
        assert_eq!(version_in(&format!("{page}/tag/v0.10.2")), Some("0.10.2"));
        for other in ["", "/tag/v1", "/tag/vnew.0.1", "/tag/v1..2"] {
            assert_eq!(version_in(&format!("{page}{other}")), None, "{other}");
        }
    }

    #[test]
    fn each_new_version_is_told_once() {
        let dir = std::env::temp_dir().join(format!("wattscope-update-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut newest = Newest::default();
        assert!(newest.check(Ok(CURRENT.into()), 1, &dir).is_none());
        assert!(newest.check(Ok("99.0.0".into()), 2, &dir).is_some());
        // Neither the next day nor after opening it again.
        assert!(newest.check(Ok("99.0.0".into()), 3, &dir).is_none());
        let mut again = Newest::default();
        assert!(again.check(Ok("99.0.0".into()), 4, &dir).is_none());
        assert!(again.json().contains(r#""newer":true"#));
        // A failure does not forget what was known.
        assert!(again.check(Err("x".into()), 5, &dir).is_none());
        assert!(again.json().contains(r#""version":"99.0.0""#));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
