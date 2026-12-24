//! Opens the page in the browser: in a tab of the usual one, or in a window without tabs or an
//! address, when one that can do it is installed. It is for whoever prefers it, and for a Windows that
//! cannot show it in the window of wattscope.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{HWND, LPARAM};
use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use windows_sys::Win32::UI::Shell::{
    ASSOCF_NONE, ASSOCSTR_EXECUTABLE, AssocQueryStringW, ShellExecuteW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassNameW, GetWindowTextW, IsIconic, IsWindowVisible, SW_RESTORE,
    SW_SHOWNORMAL, SetForegroundWindow, ShowWindow,
};
use windows_sys::core::BOOL;

use crate::desktop::webview;
use crate::win::{from_wide, registry_string, wide};

/// The ones made with Chromium, where `--app` opens a page as if it were a program.
const ABLE: [&str; 4] = ["msedge.exe", "chrome.exe", "brave.exe", "vivaldi.exe"];
/// The class of all their windows.
const WINDOW: &str = "Chrome_WidgetWin_1";
/// How the title of the page ends or begins. In a tab, the browser adds its own name.
const TITLE: &str = "wattscope";

fn is_able(browser: &Path) -> bool {
    let name = browser.file_name().unwrap_or_default().to_string_lossy();
    ABLE.contains(&name.to_lowercase().as_str())
}

/// The browser that opens the links.
fn usual() -> Option<PathBuf> {
    let mut path = [0u16; 1024];
    let mut length = path.len() as u32;
    let (link, verb) = (wide("https"), wide("open"));
    let found = unsafe {
        AssocQueryStringW(
            ASSOCF_NONE,
            ASSOCSTR_EXECUTABLE,
            link.as_ptr(),
            verb.as_ptr(),
            path.as_mut_ptr(),
            &mut length,
        )
    };
    (found == 0).then(|| from_wide(&path).into())
}

/// The one that can open a window of its own: the usual browser, or else any that is installed.
fn able() -> Option<PathBuf> {
    let installed = ABLE.iter().flat_map(|name| {
        let key = format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}");
        [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER].map(|root| registry_string(root, &key, ""))
    });
    let installed = installed
        .flatten()
        .map(|path| path.trim_matches('"').into());
    let mut all = usual().filter(|b| is_able(b)).into_iter().chain(installed);
    all.find(|path: &PathBuf| path.exists())
}

pub fn has_own_window() -> bool {
    webview::is_here() || able().is_some()
}

/// Until the user chooses, unless that would take them to another browser.
pub fn prefers_own_window() -> bool {
    webview::is_here() || usual().is_some_and(|browser| is_able(&browser))
}

/// `own`: in a window of its own. If there is one already, it comes to the front.
pub fn open(url: &str, own: bool) {
    if own && focus_own() {
        return;
    }
    let browser = own.then(able).flatten();
    let app = browser.and_then(|path| {
        let mut app = Command::new(path);
        app.arg(format!("--app={url}")).stdout(Stdio::null());
        app.spawn().ok()
    });
    if app.is_none() {
        show(url);
    }
}

/// Opens an address with whatever Windows has for it.
pub fn show(address: &str) {
    let (verb, address) = (wide("open"), wide(address));
    unsafe {
        ShellExecuteW(
            null_mut(),
            verb.as_ptr(),
            address.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
}

fn focus_own() -> bool {
    let mut found: HWND = null_mut();
    unsafe {
        EnumWindows(Some(look), &raw mut found as LPARAM);
        if found.is_null() {
            return false;
        }
        if IsIconic(found) != 0 {
            ShowWindow(found, SW_RESTORE);
        }
        SetForegroundWindow(found);
    }
    true
}

/// Stops at the window whose title is only the one of the page.
unsafe extern "system" fn look(window: HWND, found: LPARAM) -> BOOL {
    let (mut class, mut title) = ([0u16; 64], [0u16; 256]);
    unsafe {
        GetClassNameW(window, class.as_mut_ptr(), class.len() as i32);
        GetWindowTextW(window, title.as_mut_ptr(), title.len() as i32);
        let title = from_wide(&title);
        let ours = title.starts_with(TITLE) || title.ends_with(TITLE);
        if from_wide(&class) != WINDOW || !ours || IsWindowVisible(window) == 0 {
            return 1;
        }
        *(found as *mut HWND) = window;
    }
    0
}
