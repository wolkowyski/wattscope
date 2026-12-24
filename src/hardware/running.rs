//! Which programs are open, which one is in front, and how much of the processor and of the video
//! cards each one takes. It only reads names: never the title of a window or what is inside it.
//! Nothing here runs until the user asks for it.

use std::collections::HashMap;
use std::ffi::c_void;
use std::path::Path;

use windows_sys::Wdk::System::SystemInformation::{
    NtQuerySystemInformation, SystemProcessInformation,
};
use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, STATUS_INFO_LENGTH_MISMATCH};
use windows_sys::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
use windows_sys::Win32::System::SystemInformation::GetSystemWindowsDirectoryW;
use windows_sys::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows_sys::Win32::System::WindowsProgramming::SYSTEM_PROCESS_INFORMATION;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, GetForegroundWindow, GetWindowThreadProcessId,
};

use crate::hardware::inventory::Adapter;
use crate::win::{CounterArray, from_wide, wide};

/// What Windows itself runs goes together: its desktop, its services and its drivers.
pub const WINDOWS: &str = "windows";
/// Windows draws the frame of the apps of its Store in another program.
const STORE_FRAME: &str = "applicationframehost.exe";
/// What draws the pages that other programs show in their windows, this one among them.
const WEBVIEW: &str = "msedgewebview2.exe";
/// With the PC locked nobody uses it.
const LOCKED: [&str; 2] = ["lockapp.exe", "logonui.exe"];

/// The name of its file, in lower case, tells one program from another.
#[derive(Clone, Debug, PartialEq)]
pub struct Program {
    pub exe: String,
    path: String,
}

impl Program {
    fn new(path: String) -> Self {
        let exe = Path::new(&path).file_name().unwrap_or_default();
        Self {
            exe: exe.to_string_lossy().to_lowercase(),
            path,
        }
    }

    #[cfg(test)]
    pub fn named(exe: &str) -> Self {
        Self::new(exe.into())
    }

    pub fn of_windows() -> Self {
        Self {
            exe: WINDOWS.into(),
            path: String::new(),
        }
    }

    /// As people know it: what its file says about itself, or the name of the file.
    pub fn name(&self) -> String {
        if self.exe == WINDOWS {
            return "Windows".into();
        }
        let said = ["FileDescription", "ProductName"]
            .into_iter()
            .find_map(|field| version_text(&self.path, field));
        let file = Path::new(&self.path).file_stem().unwrap_or_default();
        said.unwrap_or_else(|| file.to_string_lossy().into())
    }
}

/// A text of the properties of a file, if it has it.
fn version_text(path: &str, field: &str) -> Option<String> {
    let path = wide(path);
    let mut ignored = 0;
    let size = unsafe { GetFileVersionInfoSizeW(path.as_ptr(), &mut ignored) };
    if size == 0 {
        return None;
    }
    let mut data = vec![0u8; size as usize];
    if unsafe { GetFileVersionInfoW(path.as_ptr(), 0, size, data.as_mut_ptr().cast()) } == 0 {
        return None;
    }
    let value = |name: &str| {
        let (mut found, mut length) = (std::ptr::null_mut(), 0u32);
        let name = wide(name);
        let ok =
            unsafe { VerQueryValueW(data.as_ptr().cast(), name.as_ptr(), &mut found, &mut length) };
        (ok != 0 && length > 0 && !found.is_null()).then_some((found, length as usize))
    };
    // Each language has its own texts; the first one is the main one.
    let (languages, bytes) = value(r"\VarFileInfo\Translation")?;
    let count = bytes / size_of::<[u16; 2]>();
    let languages = unsafe { std::slice::from_raw_parts(languages.cast::<[u16; 2]>(), count) };
    languages.iter().find_map(|[language, page]| {
        let (text, length) = value(&format!(
            r"\StringFileInfo\{language:04x}{page:04x}\{field}"
        ))?;
        let text = from_wide(unsafe { std::slice::from_raw_parts(text.cast::<u16>(), length) });
        (!text.is_empty()).then_some(text)
    })
}

fn is_file(path: &Option<String>, exe: &str) -> bool {
    let end = path.as_ref().and_then(|p| p.rsplit('\\').next());
    end.is_some_and(|name| name.eq_ignore_ascii_case(exe))
}

/// A program that is open and its share, from 0 to 1, of what the processor and the dedicated
/// video cards worked since the previous look.
pub type Share = (Program, [f64; 2]);

struct Process {
    pid: u32,
    /// The one that started it.
    parent: u32,
    /// When it was started: Windows gives the number of a closed one to another.
    born: u64,
    /// Work done so far, in cycles of the processor.
    cycles: u64,
}

pub struct Running {
    /// Where Windows is, like `C:\Windows\`.
    system: String,
    list: Vec<u64>,
    known: HashMap<u32, (Process, Program)>,
    engines: Option<CounterArray>,
}

impl Running {
    pub fn open() -> Self {
        let mut folder = [0u16; 260];
        unsafe { GetSystemWindowsDirectoryW(folder.as_mut_ptr(), folder.len() as u32) };
        Self {
            system: format!(r"{}\", from_wide(&folder)).to_lowercase(),
            list: vec![0; 64 * 1024],
            known: HashMap::new(),
            engines: CounterArray::open(r"\GPU Engine(*)\Utilization Percentage").ok(),
        }
    }

    /// The program of the window that is being used, if somebody can be using one.
    pub fn front(&self) -> Option<Program> {
        let window = unsafe { GetForegroundWindow() };
        if window.is_null() {
            return None;
        }
        let pid = owner(window);
        let mut path = path_of(pid);
        if is_file(&path, STORE_FRAME) {
            path = app_inside(window, pid).and_then(path_of).or(path);
        }
        let locked = LOCKED.iter().any(|exe| is_file(&path, exe));
        (!locked).then(|| self.program(path))
    }

    fn program(&self, path: Option<String>) -> Program {
        // The ones that Windows does not let us ask about are its own.
        let other = path.filter(|p| !p.to_lowercase().starts_with(&self.system));
        other.map_or_else(Program::of_windows, Program::new)
    }

    /// Whose work a new process is.
    fn program_of(&self, process: &Process) -> Program {
        let path = path_of(process.pid);
        // Windows lists the ones that were opened before first, so the one that started it is known.
        let host = self.known.get(&process.parent);
        let host = host.filter(|(host, _)| host.born <= process.born && is_file(&path, WEBVIEW));
        host.map_or_else(|| self.program(path), |(_, program)| program.clone())
    }

    /// Every open program, once, with its share since the previous look.
    pub fn look(&mut self, cards: &[Option<Adapter>]) -> Vec<Share> {
        let first = self.known.is_empty();
        let video = self.video(cards);
        let mut before = std::mem::take(&mut self.known);
        let mut open: HashMap<String, Share> = HashMap::new();
        for process in processes(&mut self.list) {
            let known = before.remove(&process.pid);
            let known = known.filter(|(old, _)| old.born == process.born);
            // What it did before the first look is not known; what a new one did, is.
            let start = match &known {
                Some((old, _)) => old.cycles,
                None if first => process.cycles,
                None => 0,
            };
            let program = known.map_or_else(|| self.program_of(&process), |(_, program)| program);
            let work = process.cycles.saturating_sub(start) as f64;
            let drawing = video.get(&process.pid).copied().unwrap_or(0.0);
            let entry = open.entry(program.exe.clone());
            let (_, share) = entry.or_insert_with(|| (program.clone(), [0.0; 2]));
            share[0] += work;
            share[1] += drawing;
            self.known.insert(process.pid, (process, program));
        }
        let mut open: Vec<Share> = open.into_values().collect();
        for part in 0..2 {
            let total: f64 = open.iter().map(|(_, share)| share[part]).sum();
            for (_, share) in &mut open {
                share[part] = if total > 0.0 {
                    share[part] / total
                } else {
                    0.0
                };
            }
        }
        open
    }

    /// How busy each process keeps the dedicated cards. Only drawing and computing: next to them,
    /// what a card uses to play a video or to copy memory is little.
    fn video(&self, cards: &[Option<Adapter>]) -> HashMap<u32, f64> {
        let mut busy = HashMap::new();
        let Some(engines) = &self.engines else {
            return busy;
        };
        engines.collect();
        for (instance, percent) in engines.formatted() {
            let ours = || cards.iter().flatten().any(|card| card.owns(&instance));
            if let Some(pid) = drawing_process(&instance).filter(|_| percent > 0.0 && ours()) {
                *busy.entry(pid).or_default() += percent;
            }
        }
        busy
    }
}

/// The process of an instance like `pid_18_luid_0x0_0x1_phys_0_eng_3_engtype_3D`, if that engine
/// draws or computes.
fn drawing_process(instance: &str) -> Option<u32> {
    let (_, kind) = instance.rsplit_once("engtype_")?;
    let kind = kind.to_ascii_lowercase();
    if !["3d", "compute", "cuda"].iter().any(|k| kind.contains(k)) {
        return None;
    }
    instance
        .strip_prefix("pid_")?
        .split('_')
        .next()?
        .parse()
        .ok()
}

/// Everything that is open, without asking each process: Windows gives the whole list at once.
/// `list` is room that is used again every time.
fn processes(list: &mut Vec<u64>) -> Vec<Process> {
    // `Reserved1` keeps these three, at the same place since Windows 7.
    const CYCLES: usize = 16;
    const BORN: usize = 24;
    loop {
        let (size, mut needed) = (size_of_val(&list[..]) as u32, 0);
        let room = list.as_mut_ptr().cast::<c_void>();
        let status =
            unsafe { NtQuerySystemInformation(SystemProcessInformation, room, size, &mut needed) };
        if status == STATUS_INFO_LENGTH_MISMATCH && needed > size {
            list.resize(needed as usize / 8 * 5 / 4, 0); // more can open meanwhile
            continue;
        }
        if status != 0 {
            return Vec::new();
        }
        break;
    }
    let mut found = Vec::new();
    let mut at = list.as_ptr().cast::<u8>();
    loop {
        // Each entry says how far the next one is, and Windows keeps them aligned.
        let entry = unsafe { &*at.cast::<SYSTEM_PROCESS_INFORMATION>() };
        let field = |from: usize| {
            let bytes = entry.Reserved1[from..from + 8].try_into();
            u64::from_le_bytes(bytes.unwrap_or_default())
        };
        let pid = entry.UniqueProcessId as usize as u32;
        // The first one is the time when the processor had nothing to do.
        if pid != 0 {
            found.push(Process {
                pid,
                parent: entry.Reserved2 as usize as u32,
                born: field(BORN),
                cycles: field(CYCLES),
            });
        }
        if entry.NextEntryOffset == 0 {
            return found;
        }
        at = unsafe { at.add(entry.NextEntryOffset as usize) };
    }
}

/// The file of a process. None for the ones of the system, which no user can ask about.
pub fn path_of(pid: u32) -> Option<String> {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if process.is_null() {
        return None;
    }
    let mut path = [0u16; 1024];
    let mut length = path.len() as u32;
    let ok = unsafe { QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut length) };
    unsafe { CloseHandle(process) };
    (ok != 0).then(|| from_wide(&path[..length as usize]))
}

fn owner(window: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    pid
}

/// The process of the app that is inside a frame, whose own process is `frame`.
fn app_inside(window: HWND, frame: u32) -> Option<u32> {
    unsafe extern "system" fn look(child: HWND, found: LPARAM) -> i32 {
        let found = unsafe { &mut *(found as *mut (u32, u32)) };
        let pid = owner(child);
        if pid != found.0 {
            found.1 = pid;
        }
        i32::from(found.1 == 0) // goes on until there is one
    }
    let mut found = (frame, 0);
    unsafe { EnumChildWindows(window, Some(look), &raw mut found as LPARAM) };
    (found.1 != 0).then_some(found.1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_engines_that_draw_or_compute_count() {
        let process = |kind: &str| {
            drawing_process(&format!("pid_18_luid_0x0_0x1_phys_0_eng_3_engtype_{kind}"))
        };
        assert_eq!((process("3D"), process("Compute_0")), (Some(18), Some(18)));
        assert_eq!((process("VideoDecode"), process("Copy")), (None, None));
    }

    /// The fields that Windows does not document have to be where they are read.
    #[test]
    fn this_very_program_is_seen_working() {
        let mut running = Running::open();
        assert!(
            running
                .look(&[])
                .iter()
                .all(|(_, share)| *share == [0.0; 2])
        );
        let until = std::time::Instant::now() + std::time::Duration::from_millis(300);
        while std::time::Instant::now() < until {
            std::hint::spin_loop();
        }
        let open = running.look(&[]);
        let own = path_of(std::process::id()).unwrap();
        let (program, share) = open.iter().find(|(p, _)| p.path == own).unwrap();
        assert!(share[0] > 0.01, "{share:?}");
        assert!(program.exe.starts_with("wattscope") && program.exe.ends_with(".exe"));
        let total: f64 = open.iter().map(|(_, share)| share[0]).sum();
        assert!((total - 1.0).abs() < 1e-9);
        assert!(open.iter().any(|(p, _)| *p == Program::of_windows()));
    }
}
