//! Icon next to the clock: it shows the watts, opens the page, begins and finishes sessions, starts
//! with Windows if asked to, and closes wattscope.

use std::cell::RefCell;
use std::ptr::{null, null_mut};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows_sys::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Power::{POWERBROADCAST_SETTING, RegisterPowerSettingNotification};
use windows_sys::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RegDeleteKeyValueW, RegSetKeyValueW,
};
use windows_sys::Win32::UI::HiDpi::{GetDpiForSystem, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::Shell::{
    NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_SHOWTIP, NIF_TIP, NIM_ADD, NIM_DELETE, NIM_MODIFY,
    NIM_SETVERSION, NOTIFYICON_VERSION_4, NOTIFYICONDATAW, Shell_NotifyIconW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, AppendMenuW, CreatePopupMenu, CreateWindowExW,
    DEVICE_NOTIFY_WINDOW_HANDLE, DefWindowProcW, DestroyIcon, DestroyMenu, DestroyWindow,
    DispatchMessageW, ENDSESSION_CLOSEAPP, ENDSESSION_LOGOFF, FindWindowW, GetCursorPos,
    GetMessageW, GetWindowThreadProcessId, HICON, LoadIconW, MB_ICONERROR, MF_CHECKED, MF_GRAYED,
    MF_SEPARATOR, MF_STRING, MSG, MessageBoxW, PBT_APMSUSPEND, PBT_POWERSETTINGCHANGE,
    PostMessageW, PostQuitMessage, RegisterClassW, RegisterWindowMessageW, SM_CXSMICON,
    SetForegroundWindow, SetMenuDefaultItem, SetTimer, TPM_RIGHTBUTTON, TrackPopupMenu,
    TranslateMessage, WM_APP, WM_CLOSE, WM_COMMAND, WM_CONTEXTMENU, WM_DESTROY, WM_ENDSESSION,
    WM_POWERBROADCAST, WM_TIMER, WM_USER, WNDCLASSW,
};
use windows_sys::core::GUID;

use crate::collector::{Hub, Summary};
use crate::desktop::badge;
use crate::desktop::{browser, fault, webview, window};
use crate::hardware::estimate::Range;
use crate::lang::number;
use crate::say;
use crate::win::{SCREENS_OFF, currency_sign, registry_number, registry_string, wide};

const WM_TRAY: u32 = WM_APP + 1;
/// Somebody wants to see the page: this thread, or another wattscope that was opened after this one.
const WM_SHOW: u32 = WM_APP + 2;
const NIN_SELECT: u32 = WM_USER;
/// `GUID_CONSOLE_DISPLAY_STATE`: whether the screens are on.
const SCREENS: GUID = GUID::from_u128(0x6fe69556_704a_47a0_8f24_c28d936fda47);
const NIN_KEYSELECT: u32 = WM_USER + 1;
/// Someone clicked on a notice.
const NIN_BALLOONUSERCLICK: u32 = WM_USER + 5;
/// Resource number in assets/wattscope.rc.
const ICON: usize = 1;
const OPEN: usize = 1;
const AUTOSTART: usize = 2;
const EXIT: usize = 3;
const SESSION: usize = 4;
const STOP_TEST: usize = 5;
const FIGURE: usize = 6;
const WAIT: usize = 7;
/// Explorer remembers how the taskbar was chosen here.
const COLOURS: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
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

thread_local! {
    /// The figure that is drawn on the icon, with what it depends on. Only its thread draws it.
    static DRAWN: RefCell<Option<(String, bool, HICON)>> = const { RefCell::new(None) };
}

/// Shows the page as the user prefers: in the window of wattscope, or in the browser.
fn show_page(tray: &Tray) {
    let own = tray.hub.own_window();
    if own && webview::is_here() {
        window::open(&tray.url, tray.hub.data_dir());
    } else {
        browser::open(&tray.url, own);
    }
}

/// Blocks until the user chooses to exit. `show`: with the page. `welcome` says where the icon is, on
/// the first run.
pub fn run(hub: &'static Hub, url: String, show: bool, welcome: bool) {
    unsafe {
        CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32); // for the window of the page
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
        if show {
            PostMessageW(window, WM_SHOW, 0, 0);
        }
        SetTimer(window, 1, 2000, None);
        RegisterPowerSettingNotification(window, &SCREENS, DEVICE_NOTIFY_WINDOW_HANDLE);

        let mut message: MSG = std::mem::zeroed();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            TranslateMessage(&message);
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

/// Asks it to show its page. False if there is none.
pub fn show_running() -> bool {
    unsafe {
        let window = FindWindowW(wide(WINDOW).as_ptr(), null());
        if window.is_null() {
            return false;
        }
        // Only the program that the user has just opened can put a window in front, and it lets it.
        let mut process = 0;
        GetWindowThreadProcessId(window, &mut process);
        AllowSetForegroundWindow(process);
        PostMessageW(window, WM_SHOW, 0, 0) != 0
    }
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

/// The icon of the program.
fn plain_icon() -> HICON {
    unsafe { LoadIconW(GetModuleHandleW(null()), ICON as *const u16) }
}

/// The watts as an icon, or the one of the program if there is nothing to show or the user prefers
/// it. None if it is the one that is already there.
fn new_icon(hub: &Hub, watts: f64) -> Option<HICON> {
    let shown = watts >= 0.5 && !hub.plain_icon();
    let text = if shown {
        format!("{watts:.0}")
    } else {
        String::new()
    };
    let on_light = registry_number(COLOURS, "SystemUsesLightTheme") == Some(1);
    DRAWN.with_borrow_mut(|drawn| {
        let same = |(t, light, _): &(String, bool, HICON)| *t == text && *light == on_light;
        if drawn.as_ref().is_some_and(same) {
            return None;
        }
        let size = unsafe { GetSystemMetricsForDpi(SM_CXSMICON, GetDpiForSystem()) };
        let figure = shown.then(|| badge::icon(&text, size, on_light)).flatten();
        let old = drawn.replace((text, on_light, figure.unwrap_or(null_mut())));
        if let Some((.., old)) = old.filter(|(.., old)| !old.is_null()) {
            unsafe { DestroyIcon(old) }; // Explorer has its own copy
        }
        Some(figure.unwrap_or_else(plain_icon))
    })
}

/// "≈ 236 a 294 W", or a single figure if both ends are the same.
fn range(r: Range, unit: &str, decimals: usize) -> String {
    let [lo, hi] = [r.lo, r.hi].map(|v| number(v, decimals));
    if lo == hi {
        format!("{lo} {unit}")
    } else {
        say!("≈ {lo} a {hi} {unit}", "≈ {lo} to {hi} {unit}")
    }
}

/// How much today, and what it costs.
fn today(hub: &Hub, now: &Summary) -> String {
    let kwh = |wh: Range| wh * 0.001;
    let energy = if now.energy.hi < 1000.0 {
        range(now.energy, "Wh", 0)
    } else {
        range(kwh(now.energy), "kWh", 2)
    };
    let Some(cost) = now.cost else {
        return say!("Hoy: {energy}", "Today: {energy}");
    };
    let currency = hub.currency();
    let sign = currency_sign(&currency).unwrap_or(currency);
    let decimals = if cost.hi < 10.0 { 2 } else { 0 };
    let [lo, hi] = [cost.lo, cost.hi].map(|c| number(c, decimals));
    let cost = if lo == hi {
        format!("{sign} {lo}")
    } else {
        say!("≈ {sign} {lo} a {hi}", "≈ {sign} {lo} to {hi}")
    };
    say!("Hoy: {energy}, {cost}", "Today: {energy}, {cost}")
}

/// What is happening, in two lines.
fn lines(hub: &Hub, now: &Summary) -> [String; 2] {
    if now.watts <= 0.0 {
        let first = match now.outlet {
            Some(outlet) => {
                let outlet = range(outlet, "W", 0);
                say!("{outlet} en el enchufe", "{outlet} at the outlet")
            }
            None => say!("Sin lecturas", "No readings"),
        };
        return [first, today(hub, now)];
    }
    let watts = number(now.watts, 0);
    let outlet = now
        .outlet
        .filter(|o| o.lo != o.hi)
        .map(|o| range(o, "W", 0));
    let first = match outlet {
        Some(outlet) => say!(
            "{watts} W medidos, {outlet} en el enchufe",
            "{watts} W measured, {outlet} at the outlet"
        ),
        None => say!("{watts} W medidos", "{watts} W measured"),
    };
    [first, today(hub, now)]
}

fn add_icon(window: HWND) {
    let mut data = icon_data(window, NIF_ICON | NIF_MESSAGE | NIF_TIP | NIF_SHOWTIP);
    data.uCallbackMessage = WM_TRAY;
    data.hIcon = plain_icon();
    DRAWN.set(None);
    copy(&mut data.szTip, "wattscope");
    data.Anonymous.uVersion = NOTIFYICON_VERSION_4;
    unsafe {
        Shell_NotifyIconW(NIM_ADD, &data);
        Shell_NotifyIconW(NIM_SETVERSION, &data); // version 4 also reports the keyboard
    }
}

/// What Windows says in `WM_ENDSESSION`. A restart looks the same as turning the PC off.
fn why_it_ends(flags: u32) -> &'static str {
    if flags & ENDSESSION_CLOSEAPP != 0 {
        "closed" // an installer needs the file
    } else if flags & ENDSESSION_LOGOFF != 0 {
        "session"
    } else {
        "off"
    }
}

unsafe extern "system" fn on_message(handle: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let Some(tray) = TRAY.get() else {
        return unsafe { DefWindowProcW(handle, message, w, l) };
    };
    if tray.hub.is_broken() {
        // Only once: a message can come in the middle, and from here on they are all for Windows.
        static LEAVING: AtomicBool = AtomicBool::new(false);
        if !LEAVING.swap(true, Ordering::Relaxed) {
            unsafe { Shell_NotifyIconW(NIM_DELETE, &icon_data(handle, 0)) };
            fault::start_over();
        }
        return unsafe { DefWindowProcW(handle, message, w, l) };
    }
    match message {
        WM_TRAY => match l as u32 & 0xFFFF {
            NIN_SELECT | NIN_KEYSELECT | NIN_BALLOONUSERCLICK => show_page(tray),
            WM_CONTEXTMENU => show_menu(handle, tray.hub),
            _ => {}
        },
        WM_SHOW => show_page(tray),
        WM_COMMAND => match w & 0xFFFF {
            OPEN => show_page(tray),
            AUTOSTART => set_autostart(!autostart()),
            SESSION => tray.hub.change_sessions(|sessions, now| {
                if sessions.is_running() {
                    sessions.finish(now);
                } else {
                    sessions.start(now);
                }
            }),
            STOP_TEST => {
                let _ = tray.hub.trial("stop"); // stopping never fails
            }
            WAIT => {
                let waiting = tray.hub.summary().waiting;
                tray.hub
                    .wait_for_the_end(if waiting { "off" } else { "on" });
            }
            FIGURE => tray
                .hub
                .change_config(|config| config.plain_icon = !config.plain_icon),
            EXIT => {
                unsafe { DestroyWindow(handle) };
            }
            _ => {}
        },
        WM_TIMER => {
            let mut data = icon_data(handle, NIF_TIP | NIF_SHOWTIP);
            let now = tray.hub.summary();
            copy(&mut data.szTip, &lines(tray.hub, &now).join("\n"));
            if let Some(icon) = new_icon(tray.hub, now.figure()) {
                data.uFlags |= NIF_ICON;
                data.hIcon = icon;
            }
            unsafe { Shell_NotifyIconW(NIM_MODIFY, &data) };
            if let Some(notice) = tray.hub.next_notice() {
                let [title, text] = notice.text();
                tell(handle, title, text);
            }
        }
        WM_POWERBROADCAST if w as u32 == PBT_POWERSETTINGCHANGE => {
            let setting = unsafe { &*(l as *const POWERBROADCAST_SETTING) };
            let same = |a: &GUID, b: &GUID| (a.data1, a.data4) == (b.data1, b.data4);
            if same(&setting.PowerSetting, &SCREENS) {
                SCREENS_OFF.store(setting.Data[0] == 0, Ordering::Relaxed); // 0 is off, 1 on and 2 dimmed
            }
            return 1;
        }
        WM_POWERBROADCAST if w as u32 == PBT_APMSUSPEND => {
            tray.hub.say_goodbye("asleep");
            return 1;
        }
        WM_ENDSESSION if w != 0 => {
            tray.hub.say_goodbye(why_it_ends(l as u32));
            window::close();
        }
        WM_DESTROY => {
            tray.hub.say_goodbye("closed");
            window::close();
            unsafe {
                Shell_NotifyIconW(NIM_DELETE, &icon_data(handle, 0));
                PostQuitMessage(0);
            }
        }
        m if m == tray.taskbar_created => add_icon(handle),
        _ => return unsafe { DefWindowProcW(handle, message, w, l) },
    }
    0
}

fn show_menu(window: HWND, hub: &Hub) {
    let now = hub.summary();
    unsafe {
        let menu = CreatePopupMenu();
        let item = |id: usize, text: &str, flags: u32| {
            AppendMenuW(menu, MF_STRING | flags, id, wide(text).as_ptr());
        };
        let line = || AppendMenuW(menu, MF_SEPARATOR, 0, null());
        for text in lines(hub, &now) {
            item(0, &text, MF_GRAYED);
        }
        line();
        item(OPEN, &say!("Abrir wattscope", "Open wattscope"), 0);
        let session = match now.session {
            Some(long) => {
                let long = duration(long);
                say!("Terminar la sesión ({long})", "Finish the session ({long})")
            }
            None => say!("Empezar una sesión", "Start a session"),
        };
        item(SESSION, &session, 0);
        item(
            WAIT,
            &say!("Avisarme cuando termine", "Tell me when it is done"),
            if now.waiting { MF_CHECKED } else { 0 },
        );
        if now.testing {
            item(
                STOP_TEST,
                &say!("Parar la prueba guiada", "Stop the guided test"),
                0,
            );
        }
        line();
        item(
            FIGURE,
            &say!(
                "Mostrar los watts en el ícono",
                "Show the watts on the icon"
            ),
            if hub.plain_icon() { 0 } else { MF_CHECKED },
        );
        item(
            AUTOSTART,
            &say!("Iniciar con Windows", "Start with Windows"),
            if autostart() { MF_CHECKED } else { 0 },
        );
        line();
        item(EXIT, &say!("Salir", "Exit"), 0);
        SetMenuDefaultItem(menu, OPEN as u32, 0);
        let mut at = POINT { x: 0, y: 0 };
        GetCursorPos(&mut at);
        SetForegroundWindow(window); // without this the menu stays open when clicking elsewhere
        TrackPopupMenu(menu, TPM_RIGHTBUTTON, at.x, at.y, 0, window, null());
        DestroyMenu(menu);
    }
}

/// "2 h 5 min"
fn duration(long: Duration) -> String {
    let minutes = long.as_secs() / 60;
    match minutes / 60 {
        0 => format!("{minutes} min"),
        hours => format!("{hours} h {} min", minutes % 60),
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
