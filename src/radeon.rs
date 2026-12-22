//! The power of the Radeon cards, read with ADL: the library that AMD publishes and its driver
//! installs. Like NVML, it is loaded at runtime and needs no permissions.
//!
//! Nobody has tried this on a real card yet: whatever does not look right is left out, and then the
//! card is estimated like before.

use std::ffi::{c_int, c_void};

use windows_sys::Win32::System::LibraryLoader::{
    GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW,
};
use windows_sys::Win32::System::Memory::{GetProcessHeap, HeapAlloc};

use crate::win::{from_bytes, wide};

/// What a card says of itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum RadeonWatts {
    /// All of the card. Only the newer ones tell it.
    Board(f64),
    /// Only its chip: the memory and the regulators are not in it.
    Chip(f64),
}

pub struct Radeon {
    context: *mut c_void,
    query: Query,
    /// The number that the driver gives to each card, and its name.
    cards: Vec<(c_int, String)>,
}

type Query = unsafe extern "C" fn(*mut c_void, c_int, *mut Log) -> c_int;

// From adl_defines.h and adl_structures.h of the ADL SDK.
const OK: c_int = 0;
const VENDOR: c_int = 1002;
const MAX_PATH: usize = 256;
const SENSORS: usize = 256;
const ASIC_POWER: usize = 23;
const BOARD_POWER: usize = 73;

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Sensor {
    supported: c_int,
    value: c_int,
}

/// `ADLPMLogDataOutput`.
#[repr(C)]
struct Log {
    size: c_int,
    sensors: [Sensor; SENSORS],
}

/// `AdapterInfo`, as it is on Windows.
#[repr(C)]
#[derive(Clone, Copy)]
struct AdapterInfo {
    size: c_int,
    index: c_int,
    udid: [u8; MAX_PATH],
    bus: c_int,
    device: c_int,
    function: c_int,
    vendor: c_int,
    name: [u8; MAX_PATH],
    display: [u8; MAX_PATH],
    present: c_int,
    exists: c_int,
    driver_path: [u8; MAX_PATH],
    driver_path_ext: [u8; MAX_PATH],
    pnp: [u8; MAX_PATH],
    os_index: c_int,
}

/// ADL asks for memory for what it returns in lists, and nothing used here does.
unsafe extern "C" fn allocate(size: c_int) -> *mut c_void {
    unsafe { HeapAlloc(GetProcessHeap(), 0, size.max(0) as usize) }
}

impl Radeon {
    pub fn open() -> Result<Self, String> {
        unsafe {
            let lib = LoadLibraryExW(
                wide("atiadlxx.dll").as_ptr(),
                std::ptr::null_mut(),
                LOAD_LIBRARY_SEARCH_SYSTEM32,
            );
            if lib.is_null() {
                return Err("atiadlxx.dll not found (no AMD driver?)".into());
            }
            let sym = |name: &[u8]| {
                GetProcAddress(lib, name.as_ptr())
                    .ok_or_else(|| format!("missing symbol {}", from_bytes(name)))
            };
            type Allocate = unsafe extern "C" fn(c_int) -> *mut c_void;
            let create: unsafe extern "C" fn(Allocate, c_int, *mut *mut c_void) -> c_int =
                std::mem::transmute(sym(b"ADL2_Main_Control_Create\0")?);
            let count: unsafe extern "C" fn(*mut c_void, *mut c_int) -> c_int =
                std::mem::transmute(sym(b"ADL2_Adapter_NumberOfAdapters_Get\0")?);
            let info: unsafe extern "C" fn(*mut c_void, *mut AdapterInfo, c_int) -> c_int =
                std::mem::transmute(sym(b"ADL2_Adapter_AdapterInfo_Get\0")?);
            let query: Query = std::mem::transmute(sym(b"ADL2_New_QueryPMLogData_Get\0")?);

            let mut context = std::ptr::null_mut();
            let rc = create(allocate, 1, &mut context); // 1: only the ones that are there
            if rc != OK {
                return Err(format!("ADL2_Main_Control_Create failed: {rc}"));
            }
            let mut total = 0;
            if count(context, &mut total) != OK || !(1..=256).contains(&total) {
                return Err("ADL sees no cards".into());
            }
            let mut all = vec![std::mem::zeroed::<AdapterInfo>(); total as usize];
            let bytes = std::mem::size_of_val(all.as_slice()) as c_int;
            let rc = info(context, all.as_mut_ptr(), bytes);
            if rc != OK {
                return Err(format!("ADL2_Adapter_AdapterInfo_Get failed: {rc}"));
            }
            let mut this = Self {
                context,
                query,
                cards: one_by_card(&all),
            };
            let mut cards = std::mem::take(&mut this.cards);
            cards.retain(|(index, _)| this.read(*index).is_some());
            if cards.is_empty() {
                return Err("no AMD card reports its power".into());
            }
            this.cards = cards;
            Ok(this)
        }
    }

    pub fn names(&self) -> impl Iterator<Item = &String> {
        self.cards.iter().map(|(_, name)| name)
    }

    /// Of the card that Windows calls so, and of which there are `before` equal ones before it.
    pub fn watts(&self, name: &str, before: usize) -> Option<RadeonWatts> {
        let mut same = self.cards.iter().filter(|(_, own)| own == name);
        self.read(same.nth(before)?.0)
    }

    fn read(&self, index: c_int) -> Option<RadeonWatts> {
        let mut log = Log {
            size: std::mem::size_of::<Log>() as c_int,
            sensors: [Sensor::default(); SENSORS],
        };
        let rc = unsafe { (self.query)(self.context, index, &mut log) };
        (rc == OK).then(|| power(&log.sensors))?
    }
}

/// A card has a number for each of its outputs: the first one of each is enough.
fn one_by_card(all: &[AdapterInfo]) -> Vec<(c_int, String)> {
    let mut found: Vec<(&AdapterInfo, String)> = Vec::new();
    for a in all.iter().filter(|a| a.vendor == VENDOR && a.exists != 0) {
        if !found
            .iter()
            .any(|(b, _)| b.bus == a.bus && b.device == a.device)
        {
            found.push((a, from_bytes(&a.name)));
        }
    }
    found.into_iter().map(|(a, name)| (a.index, name)).collect()
}

/// The whole card if it tells it, or else only its chip. Nothing that a card cannot use.
fn power(sensors: &[Sensor; SENSORS]) -> Option<RadeonWatts> {
    let watts = |i: usize| {
        let Sensor { supported, value } = sensors[i];
        (supported != 0 && (1..1500).contains(&value)).then_some(f64::from(value))
    };
    let board = watts(BOARD_POWER).map(RadeonWatts::Board);
    board.or_else(|| watts(ASIC_POWER).map(RadeonWatts::Chip))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_structures_are_the_ones_of_the_library() {
        // Sizes worked out from the C headers of the SDK, with their 256 letters for each text.
        assert_eq!(std::mem::size_of::<AdapterInfo>(), 9 * 4 + 6 * 256);
        assert_eq!(std::mem::size_of::<Log>(), 4 + 256 * 8);
    }

    #[test]
    fn the_whole_card_comes_before_its_chip() {
        let mut sensors = [Sensor::default(); SENSORS];
        assert_eq!(power(&sensors), None);
        let on = |value| Sensor {
            supported: 1,
            value,
        };
        sensors[ASIC_POWER] = on(203);
        assert_eq!(power(&sensors), Some(RadeonWatts::Chip(203.0)));
        sensors[BOARD_POWER] = on(250);
        assert_eq!(power(&sensors), Some(RadeonWatts::Board(250.0)));
        sensors[BOARD_POWER] = on(65_535); // what some of them say instead of nothing
        assert_eq!(power(&sensors), Some(RadeonWatts::Chip(203.0)));
    }

    #[test]
    fn each_card_counts_once() {
        let mut one: AdapterInfo = unsafe { std::mem::zeroed() };
        (one.vendor, one.exists, one.bus) = (VENDOR, 1, 3);
        one.name[..9].copy_from_slice(b"Radeon RX");
        let other_output = AdapterInfo { index: 1, ..one };
        let intel = AdapterInfo {
            vendor: 8086,
            bus: 0,
            ..one
        };
        let second = AdapterInfo {
            index: 4,
            bus: 9,
            ..one
        };
        let found = one_by_card(&[one, other_output, intel, second]);
        assert_eq!(
            found,
            [(0, "Radeon RX".to_string()), (4, "Radeon RX".into())]
        );
    }
}
