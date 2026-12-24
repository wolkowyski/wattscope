//! What is asked to GitHub, which is the only thing that goes out to the internet: which version is the
//! latest one and, when the user wants it, that version. Nothing about this PC is sent.

use std::ffi::c_void;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Networking::WinHttp::{
    WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_DISABLE_REDIRECTS, WINHTTP_FLAG_SECURE,
    WINHTTP_OPTION_DISABLE_FEATURE, WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_LOCATION,
    WINHTTP_QUERY_STATUS_CODE, WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
    WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse, WinHttpSendRequest,
    WinHttpSetOption, WinHttpSetTimeouts,
};

use crate::say;
use crate::win::{sha256, wide};

const HOST: &str = "github.com";
const PROJECT: &str = "/wolkowyski/wattscope/releases";
const PROGRAM: &str = "wattscope.exe";
/// It goes beside each program, with its SHA-256. The API of GitHub has it too, but it only answers 60
/// times an hour to each connection, and many houses can share one.
const PRINT: &str = "wattscope.exe.sha256";
const HTTPS: u16 = 443;
const TIMEOUT_MS: i32 = 8000;
/// Bytes. The program takes 3 MB: more than this is something else.
const LONGEST: usize = 64 * 1024 * 1024;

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

/// An answer that can be read. The connection goes on for as long as it does.
struct Answer {
    request: Handle,
    _connection: Handle,
    _session: Handle,
}

impl Answer {
    /// `follow`: goes where the page sends whoever asks for it, always with HTTPS.
    fn ask(verb: &str, host: &str, page: &str, follow: bool) -> Option<Self> {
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
                wide(verb).as_ptr(),
                wide(page).as_ptr(),
                null(),
                null(),
                null(),
                WINHTTP_FLAG_SECURE,
            ))?;
            let stay = WINHTTP_DISABLE_REDIRECTS;
            let size = std::mem::size_of_val(&stay) as u32;
            let option = WINHTTP_OPTION_DISABLE_FEATURE;
            let ready =
                follow || WinHttpSetOption(request.0, option, (&raw const stay).cast(), size) != 0;
            let answered = ready
                && WinHttpSendRequest(request.0, null(), 0, null(), 0, 0, 0) != 0
                && WinHttpReceiveResponse(request.0, null_mut()) != 0;
            answered.then_some(Self {
                request,
                _connection: connection,
                _session: session,
            })
        }
    }

    fn status(&self) -> u32 {
        let mut status = 0u32;
        let mut size = std::mem::size_of_val(&status) as u32;
        let what = WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER;
        let to = (&raw mut status).cast();
        unsafe { WinHttpQueryHeaders(self.request.0, what, null(), to, &mut size, null_mut()) };
        status
    }

    /// Where it sends whoever asks.
    fn location(&self) -> Option<String> {
        let mut address = [0u16; 512];
        let mut size = std::mem::size_of_val(&address) as u32;
        let (what, to) = (WINHTTP_QUERY_LOCATION, address.as_mut_ptr().cast());
        let found =
            unsafe { WinHttpQueryHeaders(self.request.0, what, null(), to, &mut size, null_mut()) };
        let letters = size as usize / std::mem::size_of::<u16>();
        (found != 0).then(|| String::from_utf16_lossy(&address[..letters]))
    }

    /// All of it, unless it was cut or it is too long.
    fn body(&self) -> Option<Vec<u8>> {
        let (mut all, mut piece) = (Vec::new(), vec![0u8; 64 * 1024]);
        loop {
            let (to, size, mut read) = (piece.as_mut_ptr().cast(), piece.len() as u32, 0);
            if unsafe { WinHttpReadData(self.request.0, to, size, &mut read) } == 0 {
                return None;
            }
            if read == 0 {
                return Some(all);
            }
            all.extend_from_slice(&piece[..read as usize]);
            if all.len() > LONGEST {
                return None;
            }
        }
    }
}

fn no_internet() -> String {
    say!(
        "GitHub no contestó: fijate si hay internet.",
        "GitHub did not answer: check that there is internet."
    )
}

fn something_else() -> String {
    say!(
        "GitHub respondió otra cosa. Probá más tarde.",
        "GitHub answered something else. Try later."
    )
}

/// The number of the latest version. It waits for the answer.
pub fn latest() -> Result<String, String> {
    // The page of the latest one only sends to the page of its number: that is the whole answer.
    let answer = Answer::ask("HEAD", HOST, &format!("{PROJECT}/latest"), false);
    let address = answer.and_then(|answer| answer.location());
    let address = address.ok_or_else(no_internet)?;
    let version = version_in(&address).map(String::from);
    version.ok_or_else(something_else)
}

/// The SHA-256 of a file like the ones of `sha256sum`: the print and then the name.
fn print_in(text: &str) -> Option<String> {
    let print = text.split_whitespace().next()?;
    let whole = print.len() == 64 && print.bytes().all(|b| b.is_ascii_hexdigit());
    whole.then(|| print.to_ascii_lowercase())
}

/// The program of a version, once it is the same that was published.
pub fn download(version: &str) -> Result<Vec<u8>, String> {
    let read = |file: &str| {
        let page = format!("{PROJECT}/download/v{version}/{file}");
        let answer = Answer::ask("GET", HOST, &page, true).ok_or_else(no_internet)?;
        if answer.status() != 200 {
            return Err(something_else());
        }
        answer.body().ok_or_else(|| {
            say!(
                "La descarga se cortó. Probá de nuevo.",
                "The download was cut short. Try again."
            )
        })
    };
    let print = print_in(&String::from_utf8_lossy(&read(PRINT)?)).ok_or_else(something_else)?;
    let program = read(PROGRAM)?;
    let same = sha256(&program) == print;
    same.then_some(program).ok_or_else(|| {
        say!(
            "Lo que se descargó no es lo que se publicó, así que no se instaló.",
            "What was downloaded is not what was published, so it was not installed."
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_version_comes_at_the_end_of_the_address() {
        let page = "https://github.com/wolkowyski/wattscope/releases";
        assert_eq!(version_in(&format!("{page}/tag/v0.10.2")), Some("0.10.2"));
        for other in ["", "/tag/v1", "/tag/vnew.0.1", "/tag/v1..2"] {
            assert_eq!(version_in(&format!("{page}{other}")), None, "{other}");
        }
    }

    #[test]
    fn a_print_is_read_only_if_it_is_whole() {
        let print = "AB".repeat(32);
        let text = format!("{print}  wattscope.exe\n");
        assert_eq!(print_in(&text), Some("ab".repeat(32)));
        for wrong in ["", "ab", &"zz".repeat(32), &format!("{print}00")] {
            assert_eq!(print_in(wrong), None, "{wrong}");
        }
    }

    /// `cargo test -- --ignored`, with internet.
    #[test]
    #[ignore = "it asks GitHub"]
    fn the_latest_version_arrives_whole() {
        let program = download(&latest().unwrap()).unwrap(); // from 0.15.0 on
        assert!(program.starts_with(b"MZ") && program.len() > 1_000_000);
        assert!(download("0.0.0").is_err());
    }
}
