//! The window of wattscope: its page without a browser around it. It lives on the thread of the icon,
//! only while it is open; closing it leaves wattscope measuring.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::{
    DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute,
};
use windows_sys::Win32::Graphics::Gdi::{
    CreateSolidBrush, DeleteObject, FillRect, GetMonitorInfoW, MONITOR_DEFAULTTONEAREST,
    MONITOR_DEFAULTTONULL, MONITORINFO, MonitorFromRect, MonitorFromWindow,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::HiDpi::GetDpiForSystem;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CREATESTRUCTW, CW_USEDEFAULT, CreateWindowExW, DefWindowProcW, DestroyWindow, GWL_STYLE,
    GetClientRect, GetWindowLongPtrW, GetWindowPlacement, IDC_ARROW, IsIconic, LoadCursorW,
    LoadIconW, MINMAXINFO, PostMessageW, RegisterClassW, SIZE_MINIMIZED, SW_RESTORE,
    SW_SHOWMAXIMIZED, SW_SHOWNORMAL, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOZORDER,
    SetForegroundWindow, SetWindowLongPtrW, SetWindowPlacement, SetWindowPos, SetWindowTextW,
    ShowWindow, WINDOWPLACEMENT, WM_CLOSE, WM_DPICHANGED, WM_ERASEBKGND, WM_GETMINMAXINFO, WM_MOVE,
    WM_SETFOCUS, WM_SIZE, WNDCLASSW, WS_OVERLAPPEDWINDOW, WS_POPUP, WS_VISIBLE,
};

use crate::desktop::browser;
use crate::desktop::webview::{Event, View};
use crate::disk;
use crate::win::wide;

const CLASS: &str = "wattscope-window";
/// Resource number in assets/wattscope.rc.
const ICON: usize = 1;
/// Where it was and the colour that it had, to open in the same way.
const FILE: &str = "window.txt";
/// What the page inside it keeps, like the look that each one chose.
const FOLDER: &str = "window";
/// In pixels of a screen at 100 %.
const USUAL: [i32; 2] = [1320, 900];
const LEAST: [i32; 2] = [380, 480];

/// For the one that takes the place of this one, after an update or a failure: with the window.
pub const SHOW: &str = "--show";
static SHOWN: AtomicBool = AtomicBool::new(false);
/// `SHOW` if the window is open.
pub fn if_open() -> Option<&'static str> {
    SHOWN.load(Ordering::Relaxed).then_some(SHOW)
}

thread_local! {
    static OPEN: RefCell<Option<Rc<Window>>> = const { RefCell::new(None) };
}

struct Window {
    handle: HWND,
    home: String,
    dir: PathBuf,
    view: RefCell<Option<View>>,
    /// The colour of the page, `[r, g, b]`, which goes on the bar of the title too.
    paper: RefCell<[u8; 3]>,
    /// How it was before it filled the screen.
    before: RefCell<Option<(isize, WINDOWPLACEMENT)>>,
}

/// Its placement and its colour, as they were the last time.
struct Saved {
    area: RECT,
    maximized: bool,
    paper: [u8; 3],
}

impl Saved {
    fn parse(text: &str) -> Option<Self> {
        let (numbers, paper) = text.trim().split_once('#')?;
        let numbers: Vec<i32> = numbers
            .split_whitespace()
            .map(|n| n.parse().ok())
            .collect::<Option<_>>()?;
        let [left, top, right, bottom, maximized] = numbers[..] else {
            return None;
        };
        (right > left && bottom > top).then_some(Self {
            area: RECT {
                left,
                top,
                right,
                bottom,
            },
            maximized: maximized != 0,
            paper: colour(&format!("#{paper}"))?,
        })
    }

    fn text(&self) -> String {
        let RECT {
            left,
            top,
            right,
            bottom,
        } = self.area;
        let [r, g, b] = self.paper;
        let maximized = i32::from(self.maximized);
        format!("{left} {top} {right} {bottom} {maximized} #{r:02x}{g:02x}{b:02x}\n")
    }
}

/// `#rrggbb`
fn colour(text: &str) -> Option<[u8; 3]> {
    let digits = text.strip_prefix('#')?;
    let whole = digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit());
    let digits = whole.then_some(digits)?;
    let whole = u32::from_str_radix(digits, 16).ok()?;
    let [_, r, g, b] = whole.to_be_bytes();
    Some([r, g, b])
}

/// Opens it, or brings it to the front if it is open. `home`: the address of the page, without the
/// slash. It goes to the browser if Windows cannot show it here.
pub fn open(home: &str, dir: &Path) {
    if let Some(window) = OPEN.with_borrow(Clone::clone) {
        unsafe {
            if IsIconic(window.handle) != 0 {
                ShowWindow(window.handle, SW_RESTORE);
            }
            SetForegroundWindow(window.handle);
        }
        return;
    }
    let saved = std::fs::read_to_string(dir.join(FILE)).ok();
    let saved = saved.as_deref().and_then(Saved::parse);
    let paper = saved.as_ref().map_or([0x12, 0x18, 0x1d], |s| s.paper);
    let Some(handle) = create() else {
        return browser::show(home);
    };
    let window = Rc::new(Window {
        handle,
        home: home.into(),
        dir: dir.into(),
        view: RefCell::new(None),
        paper: RefCell::new(paper),
        before: RefCell::new(None),
    });
    window.dye();
    OPEN.set(Some(window.clone()));
    SHOWN.store(true, Ordering::Relaxed);
    place(handle, saved.as_ref());
    View::open(handle, &dir.join(FOLDER), move |view| window.ready(view));
}

/// Closes it, if it is open.
pub fn close() {
    if let Some(window) = OPEN.take() {
        SHOWN.store(false, Ordering::Relaxed);
        window.save();
        if let Some(view) = window.view.take() {
            view.close();
        }
        unsafe { DestroyWindow(window.handle) };
    }
}

fn create() -> Option<HWND> {
    unsafe {
        let (class, instance) = (wide(CLASS), GetModuleHandleW(null()));
        RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(on_message),
            hInstance: instance,
            hIcon: LoadIconW(instance, ICON as *const u16),
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            lpszClassName: class.as_ptr(),
            ..std::mem::zeroed()
        }); // it fails if it was registered before, and that is fine
        let [w, h] = USUAL.map(|side| side * GetDpiForSystem() as i32 / 96);
        let handle = CreateWindowExW(
            0,
            class.as_ptr(),
            wide("wattscope").as_ptr(),
            WS_OVERLAPPEDWINDOW,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            w,
            h,
            null_mut(),
            null_mut(),
            instance,
            null::<CREATESTRUCTW>().cast(),
        );
        (!handle.is_null()).then_some(handle)
    }
}

/// Where it was the last time, unless that monitor is gone.
fn place(handle: HWND, saved: Option<&Saved>) {
    unsafe {
        let Some(saved) =
            saved.filter(|s| !MonitorFromRect(&s.area, MONITOR_DEFAULTTONULL).is_null())
        else {
            ShowWindow(handle, SW_SHOWNORMAL);
            return;
        };
        let show = if saved.maximized {
            SW_SHOWMAXIMIZED
        } else {
            SW_SHOWNORMAL
        };
        SetWindowPlacement(
            handle,
            &WINDOWPLACEMENT {
                length: size_of::<WINDOWPLACEMENT>() as u32,
                showCmd: show as u32,
                rcNormalPosition: saved.area,
                ..std::mem::zeroed()
            },
        );
        SetForegroundWindow(handle);
    }
}

impl Window {
    /// The page can go in now, or it never will.
    fn ready(self: &Rc<Self>, view: Option<View>) {
        let still =
            OPEN.with_borrow(|open| open.as_ref().is_some_and(|open| Rc::ptr_eq(open, self)));
        let Some(view) = view else {
            if still {
                close();
                browser::show(&self.home); // better in the browser than nowhere
            }
            return;
        };
        if !still {
            return view.close(); // it was closed meanwhile
        }
        // It does not hold the window: the window holds the page.
        let window = Rc::downgrade(self);
        view.show(&self.home, *self.paper.borrow(), move |event| {
            if let Some(window) = window.upgrade() {
                window.hear(event);
            }
        });
        *self.view.borrow_mut() = Some(view);
        self.fit();
        self.with_view(View::focus);
    }

    fn hear(&self, event: Event) {
        match event {
            Event::Title(title) => {
                unsafe { SetWindowTextW(self.handle, wide(&title).as_ptr()) };
            }
            Event::Message(text) => {
                if let Some(paper) = colour(&text) {
                    *self.paper.borrow_mut() = paper;
                    self.dye();
                }
            }
            Event::Outside(address) => {
                if ["https://", "http://"]
                    .iter()
                    .any(|start| address.starts_with(start))
                {
                    browser::show(&address);
                }
            }
            Event::FullScreen(on) => self.fill_screen(on),
            Event::Broken(false) => self.with_view(|view| view.go(&self.home)),
            Event::Broken(true) => {
                // It cannot be closed from what it calls back.
                unsafe { PostMessageW(self.handle, WM_CLOSE, 0, 0) };
            }
        }
    }

    fn with_view(&self, run: impl Fn(&View)) {
        if let Some(view) = &*self.view.borrow() {
            run(view);
        }
    }

    /// The page takes all of the window.
    fn fit(&self) {
        let mut area = RECT::default();
        unsafe { GetClientRect(self.handle, &mut area) };
        self.with_view(|view| view.fill(area));
    }

    /// The bar of the title goes in the colour of the page.
    fn dye(&self) {
        let [r, g, b] = *self.paper.borrow();
        let dark = u32::from(r) * 3 + u32::from(g) * 6 + u32::from(b) < 1280; // how the eye weighs them
        let ink: u32 = if dark { 0xe8e4dd } else { 0x3a2818 };
        let set = |what: i32, value: u32| unsafe {
            DwmSetWindowAttribute(self.handle, what as u32, (&raw const value).cast(), 4)
        };
        set(DWMWA_USE_IMMERSIVE_DARK_MODE, u32::from(dark));
        set(DWMWA_CAPTION_COLOR, u32::from_le_bytes([r, g, b, 0]));
        set(DWMWA_TEXT_COLOR, ink);
    }

    /// The page asked for the whole screen, or gave it back.
    fn fill_screen(&self, on: bool) {
        let mut before = self.before.borrow_mut();
        unsafe {
            if on && before.is_none() {
                let mut at = WINDOWPLACEMENT {
                    length: size_of::<WINDOWPLACEMENT>() as u32,
                    ..std::mem::zeroed()
                };
                GetWindowPlacement(self.handle, &mut at);
                let mut screen = MONITORINFO {
                    cbSize: size_of::<MONITORINFO>() as u32,
                    ..std::mem::zeroed()
                };
                GetMonitorInfoW(
                    MonitorFromWindow(self.handle, MONITOR_DEFAULTTONEAREST),
                    &mut screen,
                );
                *before = Some((GetWindowLongPtrW(self.handle, GWL_STYLE), at));
                SetWindowLongPtrW(self.handle, GWL_STYLE, (WS_POPUP | WS_VISIBLE) as isize);
                let RECT {
                    left,
                    top,
                    right,
                    bottom,
                } = screen.rcMonitor;
                SetWindowPos(
                    self.handle,
                    null_mut(),
                    left,
                    top,
                    right - left,
                    bottom - top,
                    SWP_NOZORDER | SWP_FRAMECHANGED,
                );
            } else if !on && let Some((style, at)) = before.take() {
                SetWindowLongPtrW(self.handle, GWL_STYLE, style);
                SetWindowPlacement(self.handle, &at);
                SetWindowPos(
                    self.handle,
                    null_mut(),
                    at.rcNormalPosition.left,
                    at.rcNormalPosition.top,
                    at.rcNormalPosition.right - at.rcNormalPosition.left,
                    at.rcNormalPosition.bottom - at.rcNormalPosition.top,
                    SWP_NOZORDER | SWP_FRAMECHANGED | SWP_NOACTIVATE,
                );
            }
        }
    }

    /// Only when it closes: a window is moved many times.
    fn save(&self) {
        let mut at = WINDOWPLACEMENT {
            length: size_of::<WINDOWPLACEMENT>() as u32,
            ..unsafe { std::mem::zeroed() }
        };
        match &*self.before.borrow() {
            Some((_, before)) => at = *before,
            None => {
                unsafe { GetWindowPlacement(self.handle, &mut at) };
            }
        }
        let saved = Saved {
            area: at.rcNormalPosition,
            maximized: at.showCmd == SW_SHOWMAXIMIZED as u32,
            paper: *self.paper.borrow(),
        };
        let _ = disk::save(&self.dir.join(FILE), &saved.text()); // it only means opening in the usual place
    }
}

unsafe extern "system" fn on_message(handle: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    // None while it is being created, and when it is on its way out.
    let window = OPEN.with_borrow(|open| open.clone().filter(|open| open.handle == handle));
    let Some(window) = window else {
        return unsafe { DefWindowProcW(handle, message, w, l) };
    };
    match message {
        WM_SIZE => {
            let hidden = w as u32 == SIZE_MINIMIZED;
            window.with_view(|view| view.see(!hidden));
            if !hidden {
                window.fit();
            }
        }
        WM_MOVE => window.with_view(View::moved),
        WM_SETFOCUS => window.with_view(View::focus),
        WM_DPICHANGED => {
            let area = unsafe { &*(l as *const RECT) }; // the one that Windows proposes
            unsafe {
                SetWindowPos(
                    handle,
                    null_mut(),
                    area.left,
                    area.top,
                    area.right - area.left,
                    area.bottom - area.top,
                    SWP_NOZORDER | SWP_NOACTIVATE,
                )
            };
        }
        WM_GETMINMAXINFO => {
            let info = unsafe { &mut *(l as *mut MINMAXINFO) };
            let [x, y] = LEAST.map(|side| side * unsafe { GetDpiForSystem() } as i32 / 96);
            (info.ptMinTrackSize.x, info.ptMinTrackSize.y) = (x, y);
        }
        WM_ERASEBKGND => {
            let [r, g, b] = *window.paper.borrow();
            let mut area = RECT::default();
            unsafe {
                GetClientRect(handle, &mut area);
                let brush = CreateSolidBrush(u32::from_le_bytes([r, g, b, 0]));
                FillRect(w as _, &area, brush);
                DeleteObject(brush);
            }
            return 1;
        }
        WM_CLOSE => close(),
        _ => return unsafe { DefWindowProcW(handle, message, w, l) },
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_opens_where_it_was() {
        let text = "-1200 40 120 940 1 #12181d\n";
        let saved = Saved::parse(text).unwrap();
        assert_eq!((saved.area.left, saved.area.bottom), (-1200, 940));
        assert_eq!((saved.maximized, saved.paper), (true, [0x12, 0x18, 0x1d]));
        assert_eq!(saved.text(), text);
        for wrong in [
            "",
            "1 2 3",
            "0 0 0 0 0 #12181d",
            "0 0 9 9 0 #12",
            "a b c d 0 #12181d",
        ] {
            assert!(Saved::parse(wrong).is_none(), "{wrong}");
        }
    }

    #[test]
    fn only_a_colour_is_a_colour() {
        assert_eq!(colour("#e8ebe9"), Some([0xe8, 0xeb, 0xe9]));
        for wrong in ["e8ebe9", "#fff", "#gggggg", "#+12345", "#12345é", ""] {
            assert_eq!(colour(wrong), None, "{wrong}");
        }
    }
}
