//! What wattscope itself takes from the PC, as Windows counts it. A program that shows what the
//! others use has to show its own share too.

use windows_sys::Win32::Foundation::FILETIME;
use windows_sys::Win32::System::ProcessStatus::{
    K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2,
};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcess, GetProcessIoCounters, GetProcessTimes, IO_COUNTERS,
};

use crate::collector::unix_time;
use crate::json;
use crate::win::{FROM_1601_TO_1970, ticks};

const TICKS_PER_MS: f64 = 10_000.0;

/// Milliseconds of processor and since it was opened.
fn times() -> Option<[f64; 2]> {
    let [mut opened, mut closed, mut kernel, mut user] = [FILETIME::default(); 4];
    let done = unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut opened,
            &mut closed,
            &mut kernel,
            &mut user,
        )
    };
    let [opened, kernel, user] = [opened, kernel, user].map(|t| ticks(t) as f64 / TICKS_PER_MS);
    let now = unix_time().as_secs_f64() + FROM_1601_TO_1970 as f64;
    (done != 0).then_some([kernel + user, now * 1000.0 - opened])
}

/// Bytes of RAM that nobody else shares, which is what the Task Manager shows. An older Windows only
/// tells the ones that it has with the shared ones.
fn memory() -> Option<f64> {
    let mut all = PROCESS_MEMORY_COUNTERS_EX2::default();
    let ask = |all: &mut PROCESS_MEMORY_COUNTERS_EX2, size: usize| {
        let place = std::ptr::from_mut(all).cast::<PROCESS_MEMORY_COUNTERS>();
        unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), place, size as u32) != 0 }
    };
    if ask(&mut all, size_of::<PROCESS_MEMORY_COUNTERS_EX2>()) {
        return Some(all.PrivateWorkingSetSize as f64);
    }
    ask(&mut all, size_of::<PROCESS_MEMORY_COUNTERS>()).then_some(all.WorkingSetSize as f64)
}

/// Bytes written to files since it was opened.
fn written() -> Option<f64> {
    let mut all = IO_COUNTERS::default();
    let done = unsafe { GetProcessIoCounters(GetCurrentProcess(), &mut all) };
    (done != 0).then_some(all.WriteTransferCount as f64)
}

/// `[milliseconds of processor, milliseconds open, bytes of RAM, bytes written]`
pub fn json() -> String {
    let [worked, open] = times().map_or([None; 2], |both| both.map(Some));
    let all = [worked, open, memory(), written()];
    json::list(all.iter().map(|value| json::number(*value, 0)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_tells_what_this_process_uses() {
        let mut busy = 0u64;
        for n in 0..5_000_000u64 {
            busy = std::hint::black_box(busy.wrapping_add(n));
        }
        let [worked, open] = times().unwrap();
        assert!(worked >= 0.0 && open > 0.0 && open < 3_600_000.0);
        assert!((1e5..1e10).contains(&memory().unwrap()));

        let before = written().unwrap();
        let path = std::env::temp_dir().join(format!("wattscope-own-{}", std::process::id()));
        std::fs::write(&path, vec![0; 200_000]).unwrap();
        std::fs::remove_file(path).unwrap();
        assert!(written().unwrap() - before >= 200_000.0);
        assert_eq!(json().matches(',').count(), 3);
    }
}
