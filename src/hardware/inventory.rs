//! What is installed in this PC, read without admin rights: RAM modules and motherboard from the
//! SMBIOS table, disks from the storage driver and video adapters from the graphics kernel.

use std::ffi::c_void;

use windows_sys::Wdk::Graphics::Direct3D::{
    D3DKMT_ADAPTER_PERFDATA, D3DKMT_ADAPTERADDRESS, D3DKMT_ADAPTERINFO, D3DKMT_ADAPTERREGISTRYINFO,
    D3DKMT_CLOSEADAPTER, D3DKMT_DEVICE_IDS, D3DKMT_ENUMADAPTERS2, D3DKMT_NODE_PERFDATA,
    D3DKMT_QUERY_DEVICE_IDS, D3DKMT_QUERYADAPTERINFO, D3DKMT_SEGMENTSIZEINFO, D3DKMTCloseAdapter,
    D3DKMTEnumAdapters2, D3DKMTQueryAdapterInfo, KMTQAITYPE_ADAPTERADDRESS,
    KMTQAITYPE_ADAPTERPERFDATA, KMTQAITYPE_ADAPTERREGISTRYINFO, KMTQAITYPE_GETSEGMENTSIZE,
    KMTQAITYPE_NODEPERFDATA, KMTQAITYPE_PHYSICALADAPTERDEVICEIDS, KMTQUERYADAPTERINFOTYPE,
};
use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
    CM_GETIDLIST_FILTER_CLASS, CM_GETIDLIST_FILTER_PRESENT, CM_Get_DevNode_PropertyW,
    CM_Get_Device_ID_List_SizeW, CM_Get_Device_ID_ListW, CM_LOCATE_DEVNODE_NORMAL,
    CM_Locate_DevNodeW, CR_SUCCESS,
};
use windows_sys::Win32::Devices::Display::{
    DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME, DISPLAYCONFIG_MODE_INFO,
    DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL,
    DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED,
    DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_TARGET_DEVICE_NAME, DisplayConfigGetDeviceInfo,
    QDC_ONLY_ACTIVE_PATHS, QueryDisplayConfig,
};
use windows_sys::Win32::Devices::Properties::{
    DEVPKEY_Device_Address, DEVPKEY_Device_BusNumber, DEVPKEY_Device_PowerData,
};
use windows_sys::Win32::Foundation::{CloseHandle, DEVPROPKEY, HANDLE, INVALID_HANDLE_VALUE, LUID};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows_sys::Win32::System::IO::DeviceIoControl;
use windows_sys::Win32::System::Ioctl::{
    IOCTL_STORAGE_QUERY_PROPERTY, NVMeDataTypeIdentify, ProtocolTypeNvme,
    StorageAdapterProtocolSpecificProperty, StorageDeviceProperty,
    StorageDeviceSeekPenaltyProperty, StorageDeviceTemperatureProperty,
};
use windows_sys::Win32::System::Registry::HKEY_LOCAL_MACHINE;
use windows_sys::Win32::System::SystemInformation::{
    GetLogicalProcessorInformationEx, GetPhysicallyInstalledSystemMemory, GetSystemFirmwareTable,
    GlobalMemoryStatusEx, MEMORYSTATUSEX, RelationProcessorCore,
};

use crate::win::{Battery, from_bytes, from_wide, registry_string, wide};

/// CPU model as Windows reports it, e.g. "AMD Ryzen 5 7600 6-Core Processor".
pub fn cpu_name() -> Option<String> {
    registry_string(
        HKEY_LOCAL_MACHINE,
        r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
        "ProcessorNameString",
    )
}

/// A core of the processor and the threads that it runs.
#[derive(Clone, Debug, PartialEq)]
pub struct Core {
    /// Their places in the order in which Windows numbers them.
    pub threads: Vec<usize>,
    /// How fast it is next to the other ones: Windows gives a higher number to the faster kinds.
    /// Only the processors that mix several kinds have more than one.
    pub class: u8,
}

/// In the order of their threads. Empty if Windows does not say.
pub fn cores() -> Vec<Core> {
    let mut size = 0;
    unsafe {
        GetLogicalProcessorInformationEx(RelationProcessorCore, std::ptr::null_mut(), &mut size)
    };
    let mut buf = vec![0u64; (size as usize).div_ceil(8)]; // u64 keeps it aligned
    let list = buf.as_mut_ptr();
    if unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, list.cast(), &mut size) }
        == 0
    {
        return Vec::new();
    }
    let bytes = unsafe { std::slice::from_raw_parts(list.cast::<u8>(), size as usize) };
    parse_cores(bytes)
}

/// SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX, one after the other: its size at 4, and of a core, its
/// class at 9 and the mask and group of its threads at 32 and 40.
fn parse_cores(mut list: &[u8]) -> Vec<Core> {
    let mut found: Vec<(u16, u64, u8)> = Vec::new();
    while let Some(size) = u32_at(list, 4).map(|size| size as usize) {
        let Some(item) = list.get(..size).filter(|item| item.len() >= 48) else {
            break;
        };
        let mask = u64::from_le_bytes(item[32..40].try_into().unwrap());
        found.push((u16::from_le_bytes([item[40], item[41]]), mask, item[9]));
        list = &list[size..];
    }
    found.sort_by_key(|(group, mask, _)| (*group, mask.trailing_zeros()));
    // The groups follow one another, each one after the threads of the ones before.
    let before = |group: u16| {
        let earlier = found.iter().filter(|(other, ..)| *other < group);
        earlier.map(|(_, mask, _)| mask.count_ones()).sum::<u32>() as usize
    };
    let all = found.iter().map(|&(group, mask, class)| {
        let bits = (0..64).filter(|bit| mask >> bit & 1 == 1);
        Core {
            threads: bits.map(|bit| before(group) + bit).collect(),
            class,
        }
    });
    all.collect()
}

// ---------- SMBIOS: motherboard and RAM ----------

/// What kind of PC it is. Each one has other things inside, and another way of being fed.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Form {
    #[default]
    Desktop,
    /// It fits in a hand and an external supply feeds it.
    Mini,
    /// Its screen is part of it, and there is no battery.
    AllInOne,
    Laptop,
}

impl Form {
    pub const ALL: [(&'static str, Self); 4] = [
        ("desktop", Self::Desktop),
        ("mini", Self::Mini),
        ("aio", Self::AllInOne),
        ("laptop", Self::Laptop),
    ];

    pub fn id(self) -> &'static str {
        let own = Self::ALL.iter().find(|(_, form)| *form == self);
        own.map_or("", |(id, _)| id)
    }

    /// From the type of chassis that the firmware declares. The cheapest ones leave it blank, and
    /// then what the PC has tells it: a UPS also looks like a battery, but nothing else has a
    /// screen of its own.
    fn of(chassis: u8, own_screen: bool, battery: bool) -> Self {
        match chassis {
            // Portable, laptop, notebook, hand held, sub notebook, tablet, convertible, detachable.
            8 | 9 | 10 | 11 | 14 | 30 | 31 | 32 => Self::Laptop,
            13 => Self::AllInOne,
            35 | 36 => Self::Mini, // mini PC and stick
            _ if own_screen && battery => Self::Laptop,
            _ if own_screen => Self::AllInOne,
            _ => Self::Desktop,
        }
    }
}

#[derive(Debug, Default, PartialEq)]
pub struct Smbios {
    /// Maker and model of the motherboard, and the model alone.
    pub board: Option<String>,
    pub product: Option<String>,
    /// The type of its chassis, as the standard numbers them. 0 if the firmware does not say.
    pub chassis: u8,
    pub form: Form,
    pub modules: Vec<RamModule>,
}

#[derive(Debug, PartialEq)]
pub struct RamModule {
    pub kind: &'static str,
    pub size_gb: u32,
    /// Configured speed in MT/s, 0 if the firmware does not say.
    pub speed: u16,
    pub part: String,
    /// As the firmware names it, e.g. "P0 CHANNEL A/DIMM 1".
    pub slot: String,
}

pub fn smbios() -> Smbios {
    const RSMB: u32 = u32::from_be_bytes(*b"RSMB");
    let size = unsafe { GetSystemFirmwareTable(RSMB, 0, std::ptr::null_mut(), 0) };
    let mut buf = vec![0u8; size as usize];
    let read = unsafe { GetSystemFirmwareTable(RSMB, 0, buf.as_mut_ptr(), size) };
    buf.truncate(read as usize);
    // RawSMBIOSData: 8 bytes of header, then the table itself.
    let mut found = parse_smbios(buf.get(8..).unwrap_or_default());
    found.form = Form::of(found.chassis, has_own_screen(), Battery::read().is_some());
    found
}

fn parse_smbios(mut table: &[u8]) -> Smbios {
    const BASEBOARD: u8 = 2;
    const CHASSIS: u8 = 3;
    const MEMORY_DEVICE: u8 = 17;

    let mut out = Smbios::default();
    while table.len() >= 4 {
        let (kind, len) = (table[0], table[1] as usize);
        if len < 4 || len > table.len() {
            break;
        }
        let (fields, rest) = table.split_at(len);
        // The strings follow the fields, NUL-separated, and end with an empty one.
        let end = rest.windows(2).position(|w| w == [0, 0]);
        let Some(end) = end else { break };
        let strings: Vec<&[u8]> = rest[..end].split(|&b| b == 0).collect();
        let string = |off: usize| {
            let index = *fields.get(off)? as usize;
            let text = from_bytes(strings.get(index.checked_sub(1)?)?);
            (!text.is_empty()).then_some(text)
        };
        let u16_at = |off: usize| {
            fields
                .get(off..off + 2)
                .map_or(0, |b| u16::from_le_bytes([b[0], b[1]]))
        };

        match kind {
            BASEBOARD if out.board.is_none() => {
                let parts: Vec<String> =
                    [string(0x04), string(0x05)].into_iter().flatten().collect();
                out.board = (!parts.is_empty()).then(|| parts.join(" "));
                out.product = string(0x05);
            }
            // The first one is the PC: the others are docks and drawers.
            CHASSIS if out.chassis == 0 => {
                out.chassis = fields.get(0x05).map_or(0, |k| k & 0x7F);
            }
            MEMORY_DEVICE => {
                let size_mb = match u16_at(0x0C) {
                    0 | 0xFFFF => 0, // empty slot or unknown
                    0x7FFF => u32::from(u16_at(0x1C)) | u32::from(u16_at(0x1E)) << 16,
                    kb if kb & 0x8000 != 0 => u32::from(kb & 0x7FFF) / 1024,
                    mb => u32::from(mb),
                };
                if size_mb > 0 {
                    out.modules.push(RamModule {
                        kind: ram_kind(fields.get(0x12).copied().unwrap_or(0)),
                        size_gb: size_mb / 1024,
                        speed: match u16_at(0x20) {
                            0 => u16_at(0x15),
                            configured => configured,
                        },
                        part: string(0x1A).unwrap_or_default(),
                        slot: {
                            let names = [string(0x11), string(0x10)].into_iter().flatten();
                            names.collect::<Vec<_>>().join("/")
                        },
                    });
                }
            }
            _ => {}
        }
        table = &rest[end + 2..];
    }
    out
}

fn ram_kind(code: u8) -> &'static str {
    match code {
        0x18 => "DDR3",
        0x1A => "DDR4",
        0x1D => "LPDDR3",
        0x1E => "LPDDR4",
        0x22 => "DDR5",
        0x23 => "LPDDR5",
        _ => "RAM",
    }
}

// ---------- disks ----------

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DiskKind {
    Nvme,
    SataSsd,
    Hdd,
    Usb,
    /// A chip on the motherboard, as in small laptops.
    Emmc,
    Ufs,
    /// A memory card.
    Sd,
}

impl DiskKind {
    /// None for what is not a drive of its own. `standard`: it answers as an NVMe does. `still`:
    /// it has nothing that spins, if it says so.
    fn of(bus: u32, removable: bool, standard: bool, still: bool) -> Option<Self> {
        const USB: u32 = 7;
        const SD: u32 = 12;
        const MMC: u32 = 13;
        const VIRTUAL: [u32; 3] = [14, 15, 16]; // virtual disk, file-backed, storage spaces
        const NVME: u32 = 17;
        const UFS: u32 = 19;
        Some(match bus {
            NVME => Self::Nvme,
            USB => Self::Usb,
            SD | MMC if removable => Self::Sd,
            SD | MMC => Self::Emmc,
            UFS => Self::Ufs,
            bus if VIRTUAL.contains(&bus) => return None,
            // Behind the RAID driver of Intel, as many laptops come, an NVMe says another bus.
            _ if standard => Self::Nvme,
            _ if still => Self::SataSsd,
            _ => Self::Hdd,
        })
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Nvme => "SSD NVMe",
            Self::SataSsd => "SSD SATA",
            Self::Hdd => "HDD",
            Self::Usb => "USB",
            Self::Emmc => "eMMC",
            Self::Ufs => "UFS",
            Self::Sd => "SD",
        }
    }
}

pub struct Disk {
    /// Windows disk number, the same one the performance counters use.
    pub index: u32,
    pub name: String,
    pub kind: DiskKind,
    /// STORAGE_BUS_TYPE, for the report.
    pub bus: u32,
    /// Maximum power, declared by the NVMe drive itself. It is a ceiling, not a reading.
    pub max_w: Option<f64>,
    /// Maximum of its deepest sleep state, also declared by the drive.
    pub sleep_w: Option<f64>,
    /// Only to match it with HWiNFO; it never leaves the program.
    pub serial: String,
}

impl Disk {
    /// Not every driver answers.
    pub fn celsius(&self) -> Option<f64> {
        let query = [StorageDeviceTemperatureProperty as u32, 0, 0];
        let info = Device::disk(self.index)?.query(&query, 1024)?;
        // STORAGE_TEMPERATURE_DATA_DESCRIPTOR: count at 12, first temperature at 26.
        let count = u16::from_le_bytes([info[12], info[13]]);
        let celsius = i16::from_le_bytes([info[26], info[27]]);
        (count > 0 && celsius > 0).then(|| f64::from(celsius))
    }

    /// Whether a sensor name includes the serial number, which each program writes its own way.
    pub fn is_named_in(&self, sensor: &str) -> bool {
        self.serial.len() >= 6 && letters_and_digits(sensor).contains(&self.serial)
    }
}

fn letters_and_digits(text: &str) -> String {
    let kept = text.chars().filter(char::is_ascii_alphanumeric);
    kept.map(|c| c.to_ascii_uppercase()).collect()
}

pub fn disks() -> Vec<Disk> {
    (0..64)
        .filter_map(|index| {
            let device = Device::disk(index)?;
            // STORAGE_DEVICE_DESCRIPTOR: whether it can be taken out at 10, offsets of the product
            // at 16 and the serial at 24, bus at 28.
            let info = device.query(&[StorageDeviceProperty as u32, 0, 0], 1024)?;
            let bus = u32_at(&info, 28)?;
            let string = |field: usize| match u32_at(&info, field).unwrap_or(0) as usize {
                0 => String::new(),
                offset => from_bytes(info.get(offset..).unwrap_or_default()),
            };
            let name = string(16);
            let identify = device.nvme_identify().unwrap_or_default();
            let standard = !identify.is_empty() || name.starts_with("NVMe");
            let seek = device.query(&[StorageDeviceSeekPenaltyProperty as u32, 0, 0], 12);
            let still = seek.is_some_and(|seek| seek[8] == 0);
            let kind = DiskKind::of(bus, info[10] != 0, standard, still)?;
            Some(Disk {
                index,
                name,
                kind,
                bus,
                max_w: nvme_state(&identify, 0).map(|s| s.0),
                sleep_w: nvme_sleep_watts(&identify),
                // For an NVMe, Windows gives another identifier instead of the serial number.
                serial: letters_and_digits(&match identify.get(4..24) {
                    Some(serial) => from_bytes(serial),
                    None => string(24),
                }),
            })
        })
        .collect()
}

fn u32_at(buf: &[u8], off: usize) -> Option<u32> {
    Some(u32::from_le_bytes(buf.get(off..off + 4)?.try_into().ok()?))
}

/// Maximum watts of a power state and whether the drive sleeps in it, from an NVMe "identify
/// controller" page.
fn nvme_state(identify: &[u8], index: usize) -> Option<(f64, bool)> {
    let last = usize::from(*identify.get(263)?);
    let from = 2048 + index * 32;
    let state = identify.get(from..from + 32).filter(|_| index <= last)?;
    let raw = u16::from_le_bytes([state[0], state[1]]);
    let scale = if state[3] & 1 == 1 { 0.0001 } else { 0.01 };
    (raw > 0).then(|| (f64::from(raw) * scale, state[3] & 2 == 2))
}

fn nvme_sleep_watts(identify: &[u8]) -> Option<f64> {
    let states = (0..32).filter_map(|i| nvme_state(identify, i));
    states.filter(|s| s.1).map(|s| s.0).reduce(f64::min)
}

pub(super) struct Device(HANDLE);

impl Device {
    fn disk(index: u32) -> Option<Self> {
        Self::open(&wide(&format!(r"\\.\PhysicalDrive{index}")))
    }

    /// `path`: with its zero at the end.
    pub(super) fn open(path: &[u16]) -> Option<Self> {
        // Access 0 allows querying properties without admin rights; no data can be read.
        let handle = unsafe {
            CreateFileW(
                path.as_ptr(),
                0,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                std::ptr::null(),
                OPEN_EXISTING,
                0,
                std::ptr::null_mut(),
            )
        };
        (handle != INVALID_HANDLE_VALUE).then_some(Self(handle))
    }

    /// Sends what `both` has and leaves the answer there. Returns how many bytes it is.
    pub(super) fn ask(&self, what: u32, both: &mut [u8]) -> Option<usize> {
        let (at, len, mut written) = (both.as_mut_ptr().cast(), both.len() as u32, 0);
        let none = std::ptr::null_mut();
        let ok = unsafe { DeviceIoControl(self.0, what, at, len, at, len, &mut written, none) };
        (ok != 0).then_some(written as usize)
    }

    /// Runs a STORAGE_PROPERTY_QUERY and returns the bytes it wrote.
    fn query(&self, input: &[u32], out_len: usize) -> Option<Vec<u8>> {
        let mut out = vec![0u8; out_len];
        let mut written = 0u32;
        let ok = unsafe {
            DeviceIoControl(
                self.0,
                IOCTL_STORAGE_QUERY_PROPERTY,
                input.as_ptr().cast(),
                std::mem::size_of_val(input) as u32,
                out.as_mut_ptr().cast(),
                out.len() as u32,
                &mut written,
                std::ptr::null_mut(),
            )
        };
        (ok != 0).then_some(out)
    }

    fn nvme_identify(&self) -> Option<Vec<u8>> {
        const SPECIFIC_LEN: u32 = 40; // size of STORAGE_PROTOCOL_SPECIFIC_DATA
        const PAGE: u32 = 4096;
        const CONTROLLER: u32 = 1;
        let input = [
            StorageAdapterProtocolSpecificProperty as u32,
            0, // PropertyStandardQuery
            ProtocolTypeNvme as u32,
            NVMeDataTypeIdentify as u32,
            CONTROLLER,
            0,
            SPECIFIC_LEN,
            PAGE,
            0,
            0,
            0,
            0,
        ];
        let mut out = self.query(&input, (8 + SPECIFIC_LEN + PAGE) as usize)?;
        Some(out.split_off((8 + SPECIFIC_LEN) as usize))
    }
}

impl Drop for Device {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.0) };
    }
}

// ---------- video adapters ----------

/// A graphics chip of any brand, as the Windows graphics kernel sees it.
pub struct Adapter {
    handle: u32,
    /// Its device, to know whether it sleeps.
    device: Option<u32>,
    pub name: String,
    pub dedicated_bytes: u64,
    pub shared_bytes: u64,
    pub id: LUID,
    /// How the performance counters name it.
    luid: String,
}

impl Drop for Adapter {
    fn drop(&mut self) {
        let close = D3DKMT_CLOSEADAPTER {
            hAdapter: self.handle,
        };
        unsafe { D3DKMTCloseAdapter(&close) };
    }
}

/// What drivers of any brand report to Windows itself, so it needs no vendor library.
#[derive(Default)]
pub struct AdapterState {
    /// Power as a fraction of the card's limit: it only becomes watts if the limit is known.
    pub power_fraction: Option<f64>,
    pub celsius: Option<f64>,
    pub fan_rpm: Option<f64>,
    /// Current and maximum clock of the 3D engine.
    pub mhz: Option<f64>,
    pub max_mhz: Option<f64>,
}

impl Adapter {
    pub fn state(&self) -> AdapterState {
        let some = |value: f64| (value > 0.0).then_some(value);
        let mut out = AdapterState::default();
        let perf: Option<D3DKMT_ADAPTER_PERFDATA> =
            query_adapter(self.handle, KMTQAITYPE_ADAPTERPERFDATA);
        if let Some(perf) = perf {
            out.power_fraction = some(f64::from(perf.Power) / 1000.0);
            out.celsius = some(f64::from(perf.Temperature) / 10.0);
            out.fan_rpm = some(f64::from(perf.FanRPM));
        }
        // It is asked with zeros: node 0, which is the 3D engine.
        let node: Option<D3DKMT_NODE_PERFDATA> =
            query_adapter(self.handle, KMTQAITYPE_NODEPERFDATA);
        if let Some(node) = node {
            out.mhz = some(node.Frequency as f64 / 1e6);
            out.max_mhz = some(node.MaxFrequency as f64 / 1e6);
        }
        out
    }

    fn ids(&self) -> Option<D3DKMT_DEVICE_IDS> {
        let ids: Option<D3DKMT_QUERY_DEVICE_IDS> =
            query_adapter(self.handle, KMTQAITYPE_PHYSICALADAPTERDEVICEIDS);
        ids.map(|ids| ids.DeviceIds)
    }

    /// Who made the card, which is not always who made its chip.
    pub fn maker(&self) -> Option<&'static str> {
        maker_of(self.ids()?.SubVendorID)
    }

    /// How awake Windows says that it is, from 0, which is on, to 3, which is off. This is asked to
    /// Windows and not to the card, so it does not wake it up.
    pub fn sleep(&self) -> Option<u32> {
        // CM_POWER_DATA: the latest DEVICE_POWER_STATE at 4, where 1 is D0.
        let data = property(self.device?, &DEVPKEY_Device_PowerData)?;
        u32_at(&data, 4)?.checked_sub(1)
    }

    /// Whether a counter instance such as "luid_0x00000000_0x0001448F_phys_0" is of this card.
    pub fn owns(&self, instance: &str) -> bool {
        instance.to_ascii_lowercase().contains(&self.luid)
    }
}

/// From the public list of PCI identifiers, https://pci-ids.ucw.cz.
fn maker_of(id: u32) -> Option<&'static str> {
    Some(match id {
        0x1002 => "AMD",
        0x1028 => "Dell",
        0x103c => "HP",
        0x1043 => "ASUS",
        0x10b0 => "Gainward",
        0x10de => "NVIDIA",
        0x1458 => "Gigabyte",
        0x1462 => "MSI",
        0x148c => "PowerColor",
        0x1569 => "Palit",
        0x1682 | 0x1eae => "XFX",
        0x172f => "Sparkle",
        0x174b | 0x1da2 => "Sapphire",
        0x17aa => "Lenovo",
        0x1849 => "ASRock",
        0x196e => "PNY",
        0x19da => "Zotac",
        0x1b4c => "Galax",
        0x3842 => "EVGA",
        0x7377 => "Colorful",
        0x8086 => "Intel",
        _ => return None,
    })
}

/// The names of the monitors that are connected, except the screen that is part of the PC. Two equal
/// ones get a number.
pub fn monitors() -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for (name, _) in screens().into_iter().filter(|(_, own)| !own) {
        let name = if name.is_empty() { "Monitor" } else { &name };
        names.push(one_more(&names, &name.replace(['|', ';'], " ")));
    }
    names
}

/// A screen that is on and is part of the PC, as in a laptop.
pub fn has_own_screen() -> bool {
    screens().iter().any(|(_, own)| *own)
}

/// The ones that are on, and whether each one is part of the PC.
fn screens() -> Vec<(String, bool)> {
    const INSIDE: [i32; 4] = [
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED,
    ];
    let mut paths = [DISPLAYCONFIG_PATH_INFO::default(); 32];
    let mut modes = [DISPLAYCONFIG_MODE_INFO::default(); 96];
    let (mut path_count, mut mode_count) = (paths.len() as u32, modes.len() as u32);
    let status = unsafe {
        QueryDisplayConfig(
            QDC_ONLY_ACTIVE_PATHS,
            &mut path_count,
            paths.as_mut_ptr(),
            &mut mode_count,
            modes.as_mut_ptr(),
            std::ptr::null_mut(),
        )
    };
    if status != 0 {
        return Vec::new();
    }
    let read = |path: &DISPLAYCONFIG_PATH_INFO| {
        let mut target = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
        target.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
        target.header.size = std::mem::size_of_val(&target) as u32;
        target.header.adapterId = path.targetInfo.adapterId;
        target.header.id = path.targetInfo.id;
        let status = unsafe { DisplayConfigGetDeviceInfo(&mut target.header) };
        (status == 0).then(|| {
            let name = from_wide(&target.monitorFriendlyDeviceName);
            (name, INSIDE.contains(&target.outputTechnology))
        })
    };
    paths[..path_count as usize]
        .iter()
        .filter_map(read)
        .collect()
}

/// `name`, or `name 2` and so on if it is already there.
fn one_more(names: &[String], name: &str) -> String {
    let all = std::iter::once(name.to_string()).chain((2..).map(|n| format!("{name} {n}")));
    let mut free = all.filter(|each| !names.contains(each));
    free.next().unwrap()
}

/// The ones that are not inside the processor, whose watts already include those.
pub fn dedicated_gpus() -> Vec<Adapter> {
    let reserved = reserved_memory();
    let all = adapters().into_iter();
    all.filter(|a| is_dedicated(&a.name, a.dedicated_bytes, reserved))
        .collect()
}

/// The one inside the processor, if it has one and it is on.
pub fn integrated_gpu() -> Option<Adapter> {
    const MAKERS: [u32; 2] = [0x1002, 0x8086]; // AMD and Intel: the rest only exist in software
    let reserved = reserved_memory();
    let mut all = adapters().into_iter();
    all.find(|a| {
        let real = a.ids().is_some_and(|ids| MAKERS.contains(&ids.VendorID));
        real && !is_dedicated(&a.name, a.dedicated_bytes, reserved)
    })
}

/// `reserved`: the RAM that Windows cannot use. A graphics chip inside the processor takes its own
/// memory from there, a little or many gigabytes, as the BIOS says. The name decides too, because
/// there are other reasons to reserve memory: AMD calls the ones of its processors "Radeon Graphics"
/// or "Radeon 780M Graphics".
fn is_dedicated(name: &str, memory: u64, reserved: u64) -> bool {
    const LEAST: u64 = 960 << 20; // an old card of 1 GB says a little less
    let inside = name.ends_with("Graphics") && memory <= reserved + reserved / 20;
    memory >= LEAST && !inside
}

/// Installed in the PC and out of reach for Windows.
pub fn reserved_memory() -> u64 {
    let mut kilobytes = 0;
    let known = unsafe { GetPhysicallyInstalledSystemMemory(&mut kilobytes) } != 0;
    let mut status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    let seen = unsafe { GlobalMemoryStatusEx(&mut status) } != 0;
    if known && seen {
        (kilobytes * 1024).saturating_sub(status.ullTotalPhys)
    } else {
        0
    }
}

/// Every one that Windows sees, also the ones that only exist in software.
pub fn adapters() -> Vec<Adapter> {
    let mut infos = [D3DKMT_ADAPTERINFO::default(); 32];
    let mut list = D3DKMT_ENUMADAPTERS2 {
        NumAdapters: infos.len() as u32,
        pAdapters: infos.as_mut_ptr(),
    };
    if unsafe { D3DKMTEnumAdapters2(&mut list) } != 0 {
        return Vec::new();
    }
    let devices = display_devices();
    infos[..list.NumAdapters as usize]
        .iter()
        .filter_map(|info| {
            let memory: D3DKMT_SEGMENTSIZEINFO =
                query_adapter(info.hAdapter, KMTQAITYPE_GETSEGMENTSIZE)?;
            let registry: Box<D3DKMT_ADAPTERREGISTRYINFO> = Box::new(query_adapter(
                info.hAdapter,
                KMTQAITYPE_ADAPTERREGISTRYINFO,
            )?);
            let place: Option<D3DKMT_ADAPTERADDRESS> =
                query_adapter(info.hAdapter, KMTQAITYPE_ADAPTERADDRESS);
            let device = place.and_then(|place| {
                let own = (
                    place.BusNumber,
                    place.DeviceNumber << 16 | place.FunctionNumber,
                );
                let mut all = devices.iter();
                all.find(|(at, _)| *at == own).map(|(_, device)| *device)
            });
            Some(Adapter {
                handle: info.hAdapter,
                device,
                name: from_wide(&registry.AdapterString),
                dedicated_bytes: memory.DedicatedVideoMemorySize,
                shared_bytes: memory.SharedSystemMemorySize,
                id: info.AdapterLuid,
                luid: format!(
                    "luid_0x{:08x}_0x{:08x}",
                    info.AdapterLuid.HighPart, info.AdapterLuid.LowPart
                ),
            })
        })
        .collect()
}

/// The names of the devices that are plugged in, with a zero after each one. `by`: whether `which` is
/// a class or who lists them.
pub(super) fn devices(which: &str, by: u32) -> Vec<u16> {
    let (which, flags, mut size) = (wide(which), by | CM_GETIDLIST_FILTER_PRESENT, 0);
    let known = unsafe { CM_Get_Device_ID_List_SizeW(&mut size, which.as_ptr(), flags) };
    let mut names = vec![0u16; size as usize];
    if known != CR_SUCCESS
        || unsafe { CM_Get_Device_ID_ListW(which.as_ptr(), names.as_mut_ptr(), size, flags) }
            != CR_SUCCESS
    {
        return Vec::new();
    }
    names
}

/// The graphics devices that are plugged in, each with its bus and its place on it.
fn display_devices() -> Vec<((u32, u32), u32)> {
    const DISPLAY: &str = "{4d36e968-e325-11ce-bfc1-08002be10318}"; // GUID_DEVCLASS_DISPLAY
    let names = devices(DISPLAY, CM_GETIDLIST_FILTER_CLASS);
    let number = |device, key| u32_at(&property(device, key)?, 0);
    let names = names.split(|c| *c == 0).filter(|name| !name.is_empty());
    let read = |name: &[u16]| {
        let (name, mut device) = ([name, &[0]].concat(), 0);
        let found =
            unsafe { CM_Locate_DevNodeW(&mut device, name.as_ptr(), CM_LOCATE_DEVNODE_NORMAL) };
        let bus = number(device, &DEVPKEY_Device_BusNumber).filter(|_| found == CR_SUCCESS)?;
        Some(((bus, number(device, &DEVPKEY_Device_Address)?), device))
    };
    names.filter_map(read).collect()
}

/// What Windows keeps about a device. The ones that are read here are short.
fn property(device: u32, key: &DEVPROPKEY) -> Option<Vec<u8>> {
    let mut value = vec![0u8; 256];
    let (mut kind, mut size) = (0, value.len() as u32);
    let rc = unsafe {
        CM_Get_DevNode_PropertyW(device, key, &mut kind, value.as_mut_ptr(), &mut size, 0)
    };
    value.truncate(size as usize);
    (rc == CR_SUCCESS).then_some(value)
}

/// `T` must be the plain C struct that `kind` documents.
fn query_adapter<T: Copy>(handle: u32, kind: KMTQUERYADAPTERINFOTYPE) -> Option<T> {
    let mut data: T = unsafe { std::mem::zeroed() };
    let mut query = D3DKMT_QUERYADAPTERINFO {
        hAdapter: handle,
        Type: kind,
        pPrivateDriverData: (&raw mut data).cast::<c_void>(),
        PrivateDriverDataSize: std::mem::size_of::<T>() as u32,
    };
    (unsafe { D3DKMTQueryAdapterInfo(&mut query) } == 0).then_some(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn structure(kind: u8, len: usize, set: &[(usize, &[u8])], strings: &[&str]) -> Vec<u8> {
        let mut s = vec![0u8; len];
        (s[0], s[1]) = (kind, len as u8);
        for (off, bytes) in set {
            s[*off..off + bytes.len()].copy_from_slice(bytes);
        }
        for text in strings {
            s.extend(text.as_bytes());
            s.push(0);
        }
        s.extend(if strings.is_empty() {
            &[0u8, 0][..]
        } else {
            &[0u8][..]
        });
        s
    }

    #[test]
    fn equal_monitors_get_a_number() {
        let mut names: Vec<String> = Vec::new();
        for name in ["LG", "Dell", "LG", "LG"] {
            names.push(one_more(&names, name));
        }
        assert_eq!(names, ["LG", "Dell", "LG 2", "LG 3"]);
    }

    #[test]
    fn smbios_reads_board_and_skips_empty_ram_slots() {
        let mut table = structure(2, 8, &[(4, &[1]), (5, &[2])], &["Gigabyte", "B650"]);
        table.extend(structure(3, 9, &[(5, &[0x8A])], &[])); // notebook, with the lock bit
        table.extend(structure(17, 0x22, &[], &[])); // empty slot
        table.extend(structure(
            17,
            0x22,
            &[
                (0x0C, &16384u16.to_le_bytes()),
                (0x10, &[4, 3]),
                (0x12, &[0x22]),
                (0x15, &4800u16.to_le_bytes()),
                (0x1A, &[2]),
                (0x20, &6400u16.to_le_bytes()),
            ],
            &["Kingston", "KF556C40-16 ", "BANK A", "DIMM 1"],
        ));
        // 64 GB does not fit in the 16-bit field, so it uses the extended one.
        table.extend(structure(
            17,
            0x22,
            &[
                (0x0C, &0x7FFFu16.to_le_bytes()),
                (0x12, &[0x1A]),
                (0x1C, &65536u32.to_le_bytes()),
            ],
            &[],
        ));

        let smbios = parse_smbios(&table);
        assert_eq!(smbios.board.as_deref(), Some("Gigabyte B650"));
        assert_eq!(smbios.product.as_deref(), Some("B650"));
        assert_eq!(smbios.chassis, 10);
        assert_eq!(
            smbios.modules,
            [
                RamModule {
                    kind: "DDR5",
                    size_gb: 16,
                    speed: 6400,
                    part: "KF556C40-16".into(),
                    slot: "BANK A/DIMM 1".into()
                },
                RamModule {
                    kind: "DDR4",
                    size_gb: 64,
                    speed: 0,
                    part: String::new(),
                    slot: String::new()
                },
            ]
        );
    }

    #[test]
    fn a_pc_is_what_its_chassis_says_or_what_it_has() {
        assert_eq!(Form::of(10, false, false), Form::Laptop); // with its lid closed
        assert_eq!(Form::of(13, true, false), Form::AllInOne);
        assert_eq!(Form::of(35, false, false), Form::Mini);
        assert_eq!(Form::of(2, true, true), Form::Laptop, "a blank firmware");
        assert_eq!(Form::of(3, false, true), Form::Desktop, "with a UPS");
    }

    #[test]
    fn each_core_has_its_threads_whatever_its_kind() {
        let item = |mask: u64, group: u16, class: u8| {
            let mut item = vec![0u8; 48];
            item[4] = 48;
            item[9] = class;
            item[32..40].copy_from_slice(&mask.to_le_bytes());
            item[40..42].copy_from_slice(&group.to_le_bytes());
            item
        };
        let core = |threads: &[usize], class| Core {
            threads: threads.into(),
            class,
        };
        // Two fast ones with two threads each, and two efficient ones with a single one.
        let list = [item(0b1100, 0, 1), item(0b11, 0, 1)].concat();
        let list = [list, item(1 << 4, 0, 0), item(1 << 5, 0, 0)].concat();
        assert_eq!(
            parse_cores(&list),
            [
                core(&[0, 1], 1),
                core(&[2, 3], 1),
                core(&[4], 0),
                core(&[5], 0)
            ]
        );
        // With more than 64 threads, Windows splits them in groups.
        let list = [item(0b11, 1, 0), item(0b11, 0, 0)].concat();
        assert_eq!(parse_cores(&list), [core(&[0, 1], 0), core(&[2, 3], 0)]);
        assert!(parse_cores(&list[..30]).is_empty());
    }

    #[test]
    fn smbios_survives_a_truncated_table() {
        let table = structure(17, 0x22, &[(0x0C, &16384u16.to_le_bytes())], &["Kingston"]);
        for len in 0..table.len() {
            parse_smbios(&table[..len]);
        }
    }

    #[test]
    fn a_disk_is_what_it_is_and_not_what_its_bus_says() {
        let of = DiskKind::of;
        assert_eq!(of(17, false, true, true), Some(DiskKind::Nvme));
        let raid = 8;
        assert_eq!(of(raid, false, true, true), Some(DiskKind::Nvme));
        assert_eq!(of(raid, false, false, true), Some(DiskKind::SataSsd));
        assert_eq!(of(11, false, false, false), Some(DiskKind::Hdd));
        assert_eq!(of(12, false, false, true), Some(DiskKind::Emmc));
        assert_eq!(of(12, true, false, true), Some(DiskKind::Sd));
        assert_eq!(of(7, true, true, true), Some(DiskKind::Usb));
        assert_eq!(of(14, false, false, true), None);
    }

    #[test]
    fn graphics_inside_the_processor_are_not_a_card() {
        const GB: u64 = 1 << 30;
        let few = GB / 5;
        assert!(is_dedicated("NVIDIA GeForce RTX 3090", 24 * GB, few));
        assert!(is_dedicated("AMD Radeon RX 6600", 8 * GB, 8 * GB)); // half of the RAM is lost
        assert!(is_dedicated("Radeon (TM) RX 480 Graphics", 8 * GB, few));
        assert!(is_dedicated("NVIDIA GeForce GT 710", GB - (9 << 20), few));
        // From 512 MB to most of the RAM, as the BIOS says.
        for (gigabytes, name) in [
            (2, "AMD Radeon(TM) Graphics"),
            (4, "AMD Radeon 780M Graphics"),
            (96, "AMD Radeon(TM) 8060S Graphics"),
        ] {
            let memory = gigabytes * GB;
            assert!(!is_dedicated(name, memory, memory + few), "{name}");
        }
        assert!(!is_dedicated("Intel(R) UHD Graphics 770", GB / 8, few));
        assert!(!is_dedicated("Microsoft Basic Render Driver", 0, few));
    }

    #[test]
    fn nvme_power_uses_the_scale_bit() {
        let mut page = vec![0u8; 4096];
        page[2048..2050].copy_from_slice(&500u16.to_le_bytes());
        page[2080..2082].copy_from_slice(&3000u16.to_le_bytes());
        page[2083] = 3; // 0.1 mW units, and it sleeps
        assert_eq!(nvme_state(&page, 0), Some((5.0, false)));
        assert_eq!(nvme_sleep_watts(&page), None, "it declares a single state");
        page[263] = 1;
        assert!((nvme_sleep_watts(&page).unwrap() - 0.3).abs() < 1e-9);
        assert_eq!(nvme_state(&[0; 4096], 0), None);
        assert_eq!(nvme_state(&[], 0), None);
    }
}
