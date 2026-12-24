//! Small helpers shared by the modules that talk to Windows.

use std::ffi::c_void;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, LocalFree, SYSTEMTIME};
use windows_sys::Win32::Globalization::{
    GetLocaleInfoEx, GetUserDefaultGeoName, LOCALE_SCURRENCY, LOCALE_SINTLSYMBOL,
};
use windows_sys::Win32::Security::Cryptography::{
    BCRYPT_ECCPUBLIC_BLOB, BCRYPT_ECDSA_P256_ALG_HANDLE, BCRYPT_ECDSA_PUBLIC_P256_MAGIC,
    BCRYPT_SHA256_ALG_HANDLE, BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptDestroyKey, BCryptGenRandom,
    BCryptHash, BCryptImportKeyPair, BCryptVerifySignature,
};
use windows_sys::Win32::Security::{
    AdjustTokenPrivileges, LookupPrivilegeValueW, SE_PRIVILEGE_ENABLED, TOKEN_ADJUST_PRIVILEGES,
    TOKEN_PRIVILEGES,
};
use windows_sys::Win32::System::Performance::{
    PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_RAW_COUNTER_ITEM_W, PdhAddEnglishCounterW,
    PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhGetRawCounterArrayW,
    PdhOpenQueryW,
};
use windows_sys::Win32::System::Power::{
    CallNtPowerInformation, GetPwrCapabilities, GetSystemPowerStatus, PowerGetActiveScheme,
    PowerReadACValueIndex, SYSTEM_BATTERY_STATE, SYSTEM_POWER_CAPABILITIES, SYSTEM_POWER_STATUS,
    SetSuspendState, SystemBatteryState, SystemExecutionState,
};
use windows_sys::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_READ, REG_SZ, RRF_RT_REG_DWORD, RRF_RT_REG_SZ, RegCloseKey,
    RegEnumValueW, RegGetValueW, RegOpenKeyExW,
};
use windows_sys::Win32::System::SystemInformation::{GetLocalTime, GetTickCount};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetSystemTimes, OpenProcessToken};
use windows_sys::Win32::System::Time::{
    FileTimeToSystemTime, GetTimeZoneInformation, SystemTimeToFileTime,
    SystemTimeToTzSpecificLocalTime, TIME_ZONE_INFORMATION, TzSpecificLocalTimeToSystemTime,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows_sys::core::GUID;

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Decodes a NUL-terminated (or full) UTF-16 buffer.
pub fn from_wide(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len]).trim().to_owned()
}

/// Decodes a NUL-terminated (or full) byte buffer.
pub fn from_bytes(buf: &[u8]) -> String {
    let len = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
    String::from_utf8_lossy(&buf[..len]).trim().to_owned()
}

/// Bytes that nobody can guess.
pub fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            bytes.as_mut_ptr(),
            N as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    assert_eq!(status, 0, "Windows gave no random bytes");
    bytes
}

fn digest(bytes: &[u8]) -> [u8; 32] {
    let mut print = [0u8; 32];
    let status = unsafe {
        BCryptHash(
            BCRYPT_SHA256_ALG_HANDLE,
            std::ptr::null(),
            0,
            bytes.as_ptr(),
            bytes.len() as u32,
            print.as_mut_ptr(),
            print.len() as u32,
        )
    };
    assert_eq!(status, 0, "Windows could not work out a SHA-256");
    print
}

/// In hexadecimal.
pub fn sha256(bytes: &[u8]) -> String {
    let print = digest(bytes);
    print.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Whether the owner of a key signed that text: ECDSA with the curve P-256 and SHA-256. The public key and the
/// signature are two numbers of 32 bytes each, in hexadecimal.
pub fn is_signed(text: &str, signature: &str, public: &str) -> bool {
    let bytes_of = |hex: &str| -> Option<Vec<u8>> {
        let whole = hex.len() == 128 && hex.bytes().all(|b| b.is_ascii_hexdigit());
        let byte = |at| u8::from_str_radix(&hex[at..at + 2], 16).ok();
        whole.then(|| (0..128).step_by(2).filter_map(byte).collect())
    };
    let (Some(signature), Some(point)) = (bytes_of(signature), bytes_of(public)) else {
        return false;
    };
    // What it is, how long each number is, and the numbers.
    let head = [BCRYPT_ECDSA_PUBLIC_P256_MAGIC, 32].map(u32::to_le_bytes);
    let (blob, print) = (
        [head.as_flattened(), &point].concat(),
        digest(text.as_bytes()),
    );
    let (size, mut key) = (blob.len() as u32, std::ptr::null_mut());
    unsafe {
        let ready = BCryptImportKeyPair(
            BCRYPT_ECDSA_P256_ALG_HANDLE,
            std::ptr::null_mut(),
            BCRYPT_ECCPUBLIC_BLOB,
            &mut key,
            blob.as_ptr(),
            size,
            0,
        );
        if ready != 0 {
            return false;
        }
        let nothing = std::ptr::null();
        let status =
            BCryptVerifySignature(key, nothing, print.as_ptr(), 32, signature.as_ptr(), 64, 0);
        BCryptDestroyKey(key);
        status == 0
    }
}

/// How far the clocks of this time zone are from a whole hour of Greenwich, in seconds: 0 almost
/// everywhere, and half an hour in places like India.
pub fn clock_skew() -> u64 {
    let mut zone: TIME_ZONE_INFORMATION = unsafe { std::mem::zeroed() };
    let season = match unsafe { GetTimeZoneInformation(&mut zone) } {
        1 => zone.StandardBias,
        2 => zone.DaylightBias,
        _ => 0,
    };
    // The bias is what has to be added to the local time to get the one of Greenwich, in minutes.
    u64::from((-(zone.Bias + season)).rem_euclid(60).unsigned_abs()) * 60
}

pub const FROM_1601_TO_1970: u64 = 11_644_473_600;

/// Unix time of a moment of Greenwich, as Windows writes it: year, month, day of the week, day,
/// hour, minute, second and milliseconds.
pub fn unix_of(fields: [u16; 8]) -> Option<u64> {
    let [year, month, _, day, hour, minute, second, _] = fields;
    unix_time_of(&SYSTEMTIME {
        wYear: year,
        wMonth: month,
        wDay: day,
        wHour: hour,
        wMinute: minute,
        wSecond: second,
        ..Default::default()
    })
}

fn unix_time_of(utc: &SYSTEMTIME) -> Option<u64> {
    let mut file = FILETIME::default();
    let ok = unsafe { SystemTimeToFileTime(utc, &mut file) } != 0;
    ok.then(|| (ticks(file) / 10_000_000).checked_sub(FROM_1601_TO_1970))?
}

/// Unix time of the first moment of a day, as year, month and day, in this time zone.
pub fn start_of_day([year, month, day]: [u16; 3]) -> Option<u64> {
    let local = SYSTEMTIME {
        wYear: year,
        wMonth: month,
        wDay: day,
        ..Default::default()
    };
    let mut utc = SYSTEMTIME::default();
    let ok = unsafe { TzSpecificLocalTimeToSystemTime(std::ptr::null(), &local, &mut utc) } != 0;
    unix_time_of(&utc).filter(|_| ok)
}

/// How the clocks and the calendar of this time zone were at a Unix time.
fn local_at(time: u64) -> SYSTEMTIME {
    let ticks = (time + FROM_1601_TO_1970) * 10_000_000;
    let file = FILETIME {
        dwLowDateTime: ticks as u32,
        dwHighDateTime: (ticks >> 32) as u32,
    };
    let (mut utc, mut local) = (SYSTEMTIME::default(), SYSTEMTIME::default());
    unsafe {
        FileTimeToSystemTime(&file, &mut utc);
        SystemTimeToTzSpecificLocalTime(std::ptr::null(), &utc, &mut local);
    }
    local
}

/// The hour of the day at a Unix time, and whether it was a Saturday or a Sunday.
pub fn local_hour(time: u64) -> (u8, bool) {
    let local = local_at(time);
    (local.wHour as u8, matches!(local.wDayOfWeek, 0 | 6))
}

/// Unix time of the Monday of some weeks ago, at its first moment. 0 is this week.
pub fn start_of_week(weeks_ago: u64) -> Option<u64> {
    const DAY: u64 = 86_400;
    let today = start_of_today()?;
    let since_monday = u64::from(local_at(today).wDayOfWeek + 6) % 7;
    // From noon, so that a day of 23 or 25 hours does not move it to another one.
    let noon = today + DAY / 2 - (since_monday + 7 * weeks_ago) * DAY;
    let day = local_at(noon);
    start_of_day([day.wYear, day.wMonth, day.wDay])
}

/// The day of a Unix time, like 2026-12-21.
pub fn day_name(time: u64) -> String {
    let day = local_at(time);
    format!("{:04}-{:02}-{:02}", day.wYear, day.wMonth, day.wDay)
}

/// This moment, like 2026-12-21 18:05.
pub fn moment_name() -> String {
    let now = local_time();
    let day = format!("{:04}-{:02}-{:02}", now.wYear, now.wMonth, now.wDay);
    format!("{day} {:02}:{:02}", now.wHour, now.wMinute)
}

/// Puts the PC to sleep, like the menu of Windows does. The programs are not asked.
pub fn suspend() -> bool {
    unsafe {
        let mut token = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES, &mut token) != 0 {
            // Everybody that uses the PC has it, but it is off until it is needed.
            let mut wanted = TOKEN_PRIVILEGES {
                PrivilegeCount: 1,
                ..std::mem::zeroed()
            };
            wanted.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
            let name = wide("SeShutdownPrivilege");
            let luid = &mut wanted.Privileges[0].Luid;
            LookupPrivilegeValueW(std::ptr::null(), name.as_ptr(), luid);
            let none = std::ptr::null_mut();
            AdjustTokenPrivileges(token, 0, &wanted, 0, none, none.cast());
            CloseHandle(token);
        }
        SetSuspendState(0, 0, 0) != 0
    }
}

fn local_time() -> SYSTEMTIME {
    let mut now = SYSTEMTIME::default();
    unsafe { GetLocalTime(&mut now) };
    now
}

pub fn start_of_month() -> Option<u64> {
    let now = local_time();
    start_of_day([now.wYear, now.wMonth, 1])
}

pub fn start_of_today() -> Option<u64> {
    let now = local_time();
    start_of_day([now.wYear, now.wMonth, now.wDay])
}

/// How the money of a country is written, like "$", if it is the one of this Windows.
pub fn currency_sign(currency: &str) -> Option<String> {
    let ask = |what| {
        let mut text = [0u16; 16];
        unsafe { GetLocaleInfoEx(std::ptr::null(), what, text.as_mut_ptr(), text.len() as i32) };
        from_wide(&text)
    };
    (ask(LOCALE_SINTLSYMBOL) == currency).then(|| ask(LOCALE_SCURRENCY))
}

/// Reads a number from the registry of the user.
pub fn registry_number(key: &str, value: &str) -> Option<u32> {
    let (key, value) = (wide(key), wide(value));
    let (mut number, mut size) = (0u32, size_of::<u32>() as u32);
    let rc = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            (&raw mut number).cast(),
            &mut size,
        )
    };
    (rc == 0).then_some(number)
}

/// The country chosen in Windows, like "AR".
pub fn country() -> Option<String> {
    let mut name = [0u16; 16];
    let length = unsafe { GetUserDefaultGeoName(name.as_mut_ptr(), name.len() as i32) };
    let name = from_wide(&name);
    // A region like "419", Latin America, is not a country.
    (length > 0 && name.len() == 2).then_some(name)
}

/// Whether the PC is on with nobody using it: no key or mouse moved for `after`, and no program
/// asks Windows to stay awake, as a video, a call, a game or a download do.
pub fn is_alone(after: Duration) -> bool {
    if !is_untouched(after) {
        return false;
    }
    let mut asked = 0u32;
    let size = size_of_val(&asked) as u32;
    let state = (&raw mut asked).cast();
    let rc =
        unsafe { CallNtPowerInformation(SystemExecutionState, std::ptr::null(), 0, state, size) };
    rc == 0 && asked == 0
}

/// No key or mouse moved for `after`.
pub fn is_untouched(after: Duration) -> bool {
    let mut last = LASTINPUTINFO {
        cbSize: size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if unsafe { GetLastInputInfo(&mut last) } == 0 {
        return false;
    }
    let idle = unsafe { GetTickCount() }.wrapping_sub(last.dwTime);
    u128::from(idle) >= after.as_millis()
}

/// Whether this PC knows how to sleep, in any of the ways that Windows calls so.
pub fn can_sleep() -> bool {
    let mut able: SYSTEM_POWER_CAPABILITIES = unsafe { std::mem::zeroed() };
    let known = unsafe { GetPwrCapabilities(&mut able) } != 0;
    known && [able.SystemS1, able.SystemS2, able.SystemS3, able.AoAc].contains(&1)
}

/// After how many seconds without using it Windows puts the PC to sleep while it is plugged in: 0
/// is never.
pub fn sleeps_after() -> Option<u32> {
    /// `GUID_SLEEP_SUBGROUP` and `GUID_STANDBY_TIMEOUT`.
    const SLEEP: GUID = GUID::from_u128(0x238c9fa8_0aad_41ed_83f4_97be242c8f20);
    const AFTER: GUID = GUID::from_u128(0x29f6c1db_86da_48c5_9fdb_f2b67b1f44da);
    let (mut plan, mut seconds) = (std::ptr::null_mut(), 0);
    unsafe {
        if PowerGetActiveScheme(std::ptr::null_mut(), &mut plan) != 0 {
            return None;
        }
        let none = std::ptr::null_mut();
        let rc = PowerReadACValueIndex(none, plan, &SLEEP, &AFTER, &mut seconds);
        LocalFree(plan.cast());
        (rc == 0).then_some(seconds)
    }
}

/// Whether it runs on a battery right now.
pub fn on_battery() -> bool {
    let mut status = SYSTEM_POWER_STATUS::default();
    unsafe { GetSystemPowerStatus(&mut status) != 0 && status.ACLineStatus == 0 }
}

/// How much the processor worked since the last time it was asked, from 0 to 1.
#[derive(Default)]
pub struct Work {
    /// Resting and in all, in ticks of all of its threads.
    last: Option<[u64; 2]>,
}

impl Work {
    pub fn read(&mut self) -> Option<f64> {
        let [mut idle, mut kernel, mut user] = [FILETIME::default(); 3];
        if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0 {
            return None;
        }
        // What rests is also counted as work of the kernel.
        let [idle, kernel, user] = [idle, kernel, user].map(ticks);
        self.since([idle, kernel + user])
    }

    fn since(&mut self, now: [u64; 2]) -> Option<f64> {
        let last = self.last.replace(now)?;
        let [idle, all] = [0, 1].map(|i| now[i].saturating_sub(last[i]) as f64);
        (all > 0.0).then(|| (1.0 - idle / all).clamp(0.0, 1.0))
    }
}

pub fn ticks(time: FILETIME) -> u64 {
    u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime)
}

/// Whether Windows turned the screens off to save power. The window of the tray is told about it.
pub static SCREENS_OFF: AtomicBool = AtomicBool::new(false);

/// The battery of a laptop.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Battery {
    /// What it gives, which is all that the laptop uses. None while it is plugged in.
    pub watts: Option<f64>,
    /// What goes into it while it charges.
    pub charging: Option<f64>,
    /// How full it is, from 0 to 100.
    pub percent: f64,
}

impl Battery {
    /// None without a battery.
    pub fn read() -> Option<Self> {
        let mut state = SYSTEM_BATTERY_STATE::default();
        let status = unsafe {
            CallNtPowerInformation(
                SystemBatteryState,
                std::ptr::null(),
                0,
                (&raw mut state).cast(),
                std::mem::size_of::<SYSTEM_BATTERY_STATE>() as u32,
            )
        };
        if status == 0 { Self::of(&state) } else { None }
    }

    fn of(state: &SYSTEM_BATTERY_STATE) -> Option<Self> {
        if state.BatteryPresent == 0 || state.MaxCapacity == 0 {
            return None;
        }
        // Milliwatts, below zero while it gives them. Windows says 0x80000000 when it does not know.
        let rate = state.Rate as i32;
        let away = state.Discharging != 0 && state.AcOnLine == 0;
        let known = rate != i32::MIN;
        let charges = known && state.Charging != 0 && rate > 0;
        let percent = f64::from(state.RemainingCapacity) / f64::from(state.MaxCapacity) * 100.0;
        Some(Self {
            watts: (known && away && rate < 0).then(|| -f64::from(rate) / 1000.0),
            charging: charges.then(|| f64::from(rate) / 1000.0),
            percent: percent.min(100.0),
        })
    }
}

/// Reads a string value from the registry.
pub fn registry_string(root: HKEY, key: &str, value: &str) -> Option<String> {
    let (key, value) = (wide(key), wide(value));
    let mut buf = [0u16; 1024];
    let mut size = std::mem::size_of_val(&buf) as u32;
    let rc = unsafe {
        RegGetValueW(
            root,
            key.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &mut size,
        )
    };
    (rc == 0).then(|| from_wide(&buf))
}

/// Every string value under a key of the registry.
pub fn registry_strings(root: HKEY, key: &str) -> Vec<String> {
    const NO_MORE_ITEMS: u32 = 259;
    let mut handle = std::ptr::null_mut();
    if unsafe { RegOpenKeyExW(root, wide(key).as_ptr(), 0, KEY_READ, &mut handle) } != 0 {
        return Vec::new();
    }
    let (mut name, mut data) = ([0u16; 1024], vec![0u16; 16 * 1024]);
    let mut found = Vec::new();
    for index in 0.. {
        let (mut name_length, mut size) = (name.len() as u32, size_of_val(&data[..]) as u32);
        let mut kind = 0;
        let rc = unsafe {
            RegEnumValueW(
                handle,
                index,
                name.as_mut_ptr(),
                &mut name_length,
                std::ptr::null(),
                &mut kind,
                data.as_mut_ptr().cast(),
                &mut size,
            )
        };
        if rc == NO_MORE_ITEMS {
            break;
        }
        // One that does not fit is skipped: it is not one of the short ones that are read here.
        if rc == 0 && kind == REG_SZ {
            found.push(from_wide(&data[..size as usize / 2]));
        }
    }
    unsafe { RegCloseKey(handle) };
    found
}

/// One performance counter with a `(*)` wildcard: every read returns all its instances.
pub struct CounterArray {
    query: *mut c_void,
    counter: *mut c_void,
}

impl CounterArray {
    const MORE_DATA: u32 = 0x8000_07D2; // PDH_MORE_DATA

    /// `path` is always the English name, so it works on any Windows language.
    pub fn open(path: &str) -> Result<Self, String> {
        let mut this = Self {
            query: std::ptr::null_mut(),
            counter: std::ptr::null_mut(),
        };
        unsafe {
            let rc = PdhOpenQueryW(std::ptr::null(), 0, &mut this.query);
            if rc != 0 {
                return Err(format!("PdhOpenQueryW failed: {rc:#x}"));
            }
            let rc = PdhAddEnglishCounterW(this.query, wide(path).as_ptr(), 0, &mut this.counter);
            if rc != 0 {
                return Err(format!("{path} not available: {rc:#x}"));
            }
        }
        this.collect(); // rate counters need a first sample
        Ok(this)
    }

    /// Takes a new sample; `formatted` and `raw` read from the latest one.
    pub fn collect(&self) -> bool {
        unsafe { PdhCollectQueryData(self.query) == 0 }
    }

    /// Computed value per instance, e.g. mW averaged since the previous sample.
    pub fn formatted(&self) -> Vec<(String, f64)> {
        self.items(
            |size, count, items: *mut PDH_FMT_COUNTERVALUE_ITEM_W| unsafe {
                PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, size, count, items)
            },
            |item| {
                let value = item.FmtValue;
                (value.CStatus <= 1)
                    .then_some((item.szName, unsafe { value.Anonymous.doubleValue }))
            },
        )
    }

    /// Raw accumulated value per instance.
    pub fn raw(&self) -> Vec<(String, f64)> {
        self.items(
            |size, count, items: *mut PDH_RAW_COUNTER_ITEM_W| unsafe {
                PdhGetRawCounterArrayW(self.counter, size, count, items)
            },
            |item| {
                (item.RawValue.CStatus <= 1)
                    .then_some((item.szName, item.RawValue.FirstValue as f64))
            },
        )
    }

    fn items<T>(
        &self,
        fetch: impl Fn(*mut u32, *mut u32, *mut T) -> u32,
        decode: impl Fn(&T) -> Option<(*mut u16, f64)>,
    ) -> Vec<(String, f64)> {
        /// The first one tells the size, and there can be more of them a moment later.
        const TRIES: usize = 4;
        let mut size = 0;
        for _ in 0..TRIES {
            // The names live after the items in the same buffer; u64 keeps both aligned.
            let mut buf = vec![0u64; (size as usize).div_ceil(8)];
            let (items, mut count) = (buf.as_mut_ptr().cast::<T>(), 0);
            let items = if size == 0 {
                std::ptr::null_mut()
            } else {
                items
            };
            match fetch(&mut size, &mut count, items) {
                0 if !items.is_null() => {
                    return unsafe { std::slice::from_raw_parts(items, count as usize) }
                        .iter()
                        .filter_map(&decode)
                        .map(|(name, value)| (unsafe { from_pwstr(name) }, value))
                        .collect();
                }
                Self::MORE_DATA => {}
                _ => break,
            }
        }
        Vec::new()
    }
}

impl Drop for CounterArray {
    fn drop(&mut self) {
        unsafe { PdhCloseQuery(self.query) };
    }
}

unsafe fn from_pwstr(p: *const u16) -> String {
    let len = (0..).take_while(|&i| unsafe { *p.add(i) } != 0).count();
    String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(p, len) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_print_of_some_bytes_is_the_one_of_the_standard() {
        let print = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert_eq!(sha256(b"abc"), print); // the example of FIPS 180
    }

    #[test]
    fn only_who_has_the_key_signs() {
        // The example of RFC 6979, A.2.5.
        let key = "60fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6\
                   7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299";
        let signature = "efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716\
                         f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8";
        assert!(is_signed("sample", signature, key));
        assert!(!is_signed("Sample", signature, key));
        assert!(!is_signed(
            "sample",
            &signature.replace("efd4", "efd5"),
            key
        ));
        assert!(
            !is_signed("sample", signature, &"11".repeat(64)),
            "not a key"
        );
        for wrong in [
            "",
            "ab",
            &"zz".repeat(64),
            &"00".repeat(64),
            &"é".repeat(64),
        ] {
            assert!(!is_signed("sample", wrong, key), "{wrong}");
        }
    }

    #[test]
    fn a_battery_only_counts_while_it_gives() {
        let on = SYSTEM_BATTERY_STATE {
            BatteryPresent: 1,
            Discharging: 1,
            MaxCapacity: 50_000,
            RemainingCapacity: 40_000,
            Rate: -12_345_i32 as u32,
            ..Default::default()
        };
        let read = Battery::of(&on).unwrap();
        assert_eq!((read.watts, read.percent), (Some(12.345), 80.0));
        let unknown = SYSTEM_BATTERY_STATE {
            Rate: 0x8000_0000,
            ..on
        };
        assert_eq!(Battery::of(&unknown).unwrap().watts, None);
        assert_eq!(Battery::of(&unknown).unwrap().charging, None);
        let plugged = SYSTEM_BATTERY_STATE {
            AcOnLine: 1,
            Charging: 1,
            Discharging: 0,
            Rate: 30_000,
            ..on
        };
        let read = Battery::of(&plugged).unwrap();
        assert_eq!((read.watts, read.charging), (None, Some(30.0)));
        assert_eq!(Battery::of(&SYSTEM_BATTERY_STATE::default()), None);
    }

    #[test]
    fn weeks_begin_on_monday_and_hours_follow_the_clocks() {
        let (this, last) = (start_of_week(0).unwrap(), start_of_week(1).unwrap());
        assert_eq!(local_at(this).wDayOfWeek, 1);
        assert_eq!(local_hour(this), (0, false));
        assert!(local_hour(this + 5 * 86_400 + 7200).1, "Saturday");
        assert!((6 * 86_400..8 * 86_400).contains(&(this - last)));
        assert!(this <= start_of_today().unwrap());
    }

    #[test]
    fn the_work_of_the_processor_is_what_did_not_rest() {
        let mut work = Work::default();
        assert_eq!(work.since([100, 400]), None); // since when?
        assert_eq!(work.since([400, 800]), Some(0.25));
        assert_eq!(work.since([400, 800]), None);
    }
}
