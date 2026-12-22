//! Icon next to the clock: opens the page, starts with Windows if asked to, and closes wattscope.

use std::ptr::{null, null_mut};
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RegDeleteKeyValueW, RegSetKeyValueW,
};
use windows_sys::Win32::UI::Shell::{
    NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_SHOWTIP, NIF_TIP, NIM_ADD, NIM_DELETE, NIM_MODIFY,
    NIM_SETVERSION, NOTIFYICON_VERSION_4, NOTIFYICONDATAW, Shell_NotifyIconW, ShellExecuteW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DestroyWindow,
    DispatchMessageW, FindWindowW, GetCursorPos, GetMessageW, LoadIconW, MB_ICONERROR, MF_CHECKED,
    MF_SEPARATOR, MF_STRING, MSG, MessageBoxW, PostMessageW, PostQuitMessage, RegisterClassW,
    RegisterWindowMessageW, SW_SHOWNORMAL, SetForegroundWindow, SetMenuDefaultItem, SetTimer,
    TPM_RIGHTBUTTON, TrackPopupMenu, WM_APP, WM_CLOSE, WM_COMMAND, WM_CONTEXTMENU, WM_DESTROY,
    WM_ENDSESSION, WM_TIMER, WM_USER, WNDCLASSW,
};

use crate::collector::Hub;
use crate::say;
use crate::win::{registry_string, wide};

const WM_TRAY: u32 = WM_APP + 1;
const NIN_SELECT: u32 = WM_USER;
const NIN_KEYSELECT: u32 = WM_USER + 1;
/// Someone clicked on a notice.
const NIN_BALLOONUSERCLICK: u32 = WM_USER + 5;
/// Resource number in assets/wattscope.rc.
const ICON: usize = 1;
const OPEN: usize = 1;
const AUTOSTART: usize = 2;
const EXIT: usize = 3;
/// Class of the hidden window, the same in every version.
const WINDOW: &str = "wattscope";
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE: &str = "wattscope";

struct Tray {
    hub: &'static Hub,
    url: String,
    /// Sent by Windows when Explorer restarts and every icon has to be added again.
    taskbar_created: u32,
}

static TRAY: OnceLock<Tray> = OnceLock::new();

/// Blocks until the user chooses to exit. `welcome` says where the icon is, on the first run.
pub fn run(hub: &'static Hub, url: String, welcome: bool) {
    unsafe {
        let taskbar_created = RegisterWindowMessageW(wide("TaskbarCreated").as_ptr());
        let _ = TRAY.set(Tray {
            hub,
            url,
            taskbar_created,
        });
        let class = wide(WINDOW);
        let instance = GetModuleHandleW(null());
        RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(on_message),
            hInstance: instance,
            lpszClassName: class.as_ptr(),
            ..std::mem::zeroed()
        });
        // Never shown, but a normal window: message-only ones are not told about a shutdown.
        let window = CreateWindowExW(
            0,
            class.as_ptr(),
            class.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            null_mut(),
            null_mut(),
            instance,
            null(),
        );
        add_icon(window);
        if welcome {
            let title = say!("wattscope está midiendo", "wattscope is measuring");
            let text = say!(
                "Queda al lado del reloj. Desde ahí lo abrís o lo cerrás.",
                "It stays next to the clock. Open it or close it from there."
            );
            tell(window, &title, &text);
        }
        SetTimer(window, 1, 2000, None);

        let mut message: MSG = std::mem::zeroed();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            DispatchMessageW(&message);
        }
    }
}

/// Asks the wattscope that is already running to save and close, like its own menu does.
pub fn close_running() {
    let window = unsafe { FindWindowW(wide(WINDOW).as_ptr(), null()) };
    if !window.is_null() {
        unsafe { PostMessageW(window, WM_CLOSE, 0, 0) };
    }
}

pub fn open(url: &str) {
    let (verb, url) = (wide("open"), wide(url));
    unsafe {
        ShellExecuteW(
            null_mut(),
            verb.as_ptr(),
            url.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
}

pub fn show_error(text: &str) {
    let (text, title) = (wide(text), wide("wattscope"));
    unsafe { MessageBoxW(null_mut(), text.as_ptr(), title.as_ptr(), MB_ICONERROR) };
}

fn copy(field: &mut [u16], text: &str) {
    let text = wide(text);
    let len = text.len().min(field.len() - 1);
    field[..len].copy_from_slice(&text[..len]);
}

fn icon_data(window: HWND, flags: u32) -> NOTIFYICONDATAW {
    let mut data: NOTIFYICONDATAW = unsafe { std::mem::zeroed() };
    data.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
    data.hWnd = window;
    data.uID = 1;
    data.uFlags = flags;
    data
}

/// A notice of Windows, over the clock.
fn tell(window: HWND, title: &str, text: &str) {
    let mut data = icon_data(window, NIF_INFO);
    copy(&mut data.szInfoTitle, title);
    copy(&mut data.szInfo, text);
    unsafe { Shell_NotifyIconW(NIM_MODIFY, &data) };
}

fn add_icon(window: HWND) {
    let mut data = icon_data(window, NIF_ICON | NIF_MESSAGE | NIF_TIP | NIF_SHOWTIP);
    data.uCallbackMessage = WM_TRAY;
    data.hIcon = unsafe { LoadIconW(GetModuleHandleW(null()), ICON as *const u16) };
    copy(&mut data.szTip, "wattscope");
    data.Anonymous.uVersion = NOTIFYICON_VERSION_4;
    unsafe {
        Shell_NotifyIconW(NIM_ADD, &data);
        Shell_NotifyIconW(NIM_SETVERSION, &data); // version 4 also reports the keyboard
    }
}

unsafe extern "system" fn on_message(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let Some(tray) = TRAY.get() else {
        return unsafe { DefWindowProcW(window, message, w, l) };
    };
    match message {
        WM_TRAY => match l as u32 & 0xFFFF {
            NIN_SELECT | NIN_KEYSELECT | NIN_BALLOONUSERCLICK => open(&tray.url),
            WM_CONTEXTMENU => show_menu(window),
            _ => {}
        },
        WM_COMMAND => match w & 0xFFFF {
            OPEN => open(&tray.url),
            AUTOSTART => set_autostart(!autostart()),
            EXIT => {
                unsafe { DestroyWindow(window) };
            }
            _ => {}
        },
        WM_TIMER => {
            let mut data = icon_data(window, NIF_TIP | NIF_SHOWTIP);
            let watts = tray.hub.watts();
            if watts > 0.0 {
                copy(
                    &mut data.szTip,
                    &say!(
                        "wattscope: {watts:.0} W medidos",
                        "wattscope: {watts:.0} W measured"
                    ),
                );
            } else {
                copy(
                    &mut data.szTip,
                    &say!("wattscope: sin lecturas", "wattscope: no readings"),
                );
            }
            unsafe { Shell_NotifyIconW(NIM_MODIFY, &data) };
            if let Some(notice) = tray.hub.next_notice() {
                let [title, text] = notice.text();
                tell(window, title, text);
            }
        }
        WM_ENDSESSION if w != 0 => tray.hub.flush(),
        WM_DESTROY => {
            tray.hub.flush();
            unsafe {
                Shell_NotifyIconW(NIM_DELETE, &icon_data(window, 0));
                PostQuitMessage(0);
            }
        }
        m if m == tray.taskbar_created => add_icon(window),
        _ => return unsafe { DefWindowProcW(window, message, w, l) },
    }
    0
}

fn show_menu(window: HWND) {
    unsafe {
        let menu = CreatePopupMenu();
        let item = |id: usize, text: &str, flags: u32| {
            AppendMenuW(menu, MF_STRING | flags, id, wide(text).as_ptr());
        };
        item(OPEN, &say!("Abrir wattscope", "Open wattscope"), 0);
        item(
            AUTOSTART,
            &say!("Iniciar con Windows", "Start with Windows"),
            if autostart() { MF_CHECKED } else { 0 },
        );
        AppendMenuW(menu, MF_SEPARATOR, 0, null());
        item(EXIT, &say!("Salir", "Exit"), 0);
        SetMenuDefaultItem(menu, OPEN as u32, 0);
        let mut at = POINT { x: 0, y: 0 };
        GetCursorPos(&mut at);
        SetForegroundWindow(window); // without this the menu stays open when clicking elsewhere
        TrackPopupMenu(menu, TPM_RIGHTBUTTON, at.x, at.y, 0, window, null());
        DestroyMenu(menu);
    }
}

// ---------- start with Windows ----------

/// Off until the user turns it on. Only counts if it points to this very file.
fn autostart() -> bool {
    registry_string(HKEY_CURRENT_USER, RUN_KEY, RUN_VALUE) == Some(autostart_command())
}

/// If the version that was replaced started with Windows, this one does it in its place.
pub fn inherit_autostart() {
    if registry_string(HKEY_CURRENT_USER, RUN_KEY, RUN_VALUE).is_some() {
        set_autostart(true);
    }
}

fn autostart_command() -> String {
    let exe = std::env::current_exe().unwrap_or_default();
    format!("\"{}\" --background", exe.display())
}

fn set_autostart(on: bool) {
    let (key, value) = (wide(RUN_KEY), wide(RUN_VALUE));
    unsafe {
        if on {
            let command = wide(&autostart_command());
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                value.as_ptr(),
                REG_SZ,
                command.as_ptr().cast(),
                std::mem::size_of_val(&command[..]) as u32,
            );
        } else {
            RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), value.as_ptr());
        }
    }
}
