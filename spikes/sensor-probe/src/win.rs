//! Small helpers shared by the modules that talk to Windows.

use std::ffi::c_void;

use windows_sys::Win32::System::Performance::{
    PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_RAW_COUNTER_ITEM_W, PdhAddEnglishCounterW,
    PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhGetRawCounterArrayW,
    PdhOpenQueryW,
};
use windows_sys::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};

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

/// Reads a string value under HKEY_LOCAL_MACHINE.
pub fn registry_string(key: &str, value: &str) -> Option<String> {
    let (key, value) = (wide(key), wide(value));
    let mut buf = [0u16; 256];
    let mut size = std::mem::size_of_val(&buf) as u32;
    let rc = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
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
        let (mut size, mut count) = (0u32, 0u32);
        if fetch(&mut size, &mut count, std::ptr::null_mut()) != Self::MORE_DATA {
            return Vec::new();
        }
        // The names live after the items in the same buffer; u64 keeps both aligned.
        let mut buf = vec![0u64; (size as usize).div_ceil(8)];
        let items = buf.as_mut_ptr().cast::<T>();
        if fetch(&mut size, &mut count, items) != 0 {
            return Vec::new();
        }
        unsafe { std::slice::from_raw_parts(items, count as usize) }
            .iter()
            .filter_map(&decode)
            .map(|(name, value)| (unsafe { from_pwstr(name) }, value))
            .collect()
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
