//! What is installed in this PC, read without admin rights: RAM modules and motherboard from the
//! SMBIOS table, disks from the storage driver and video adapters from the graphics kernel.

use std::ffi::c_void;

use windows_sys::Wdk::Graphics::Direct3D::{
    D3DKMT_ADAPTER_PERFDATA, D3DKMT_ADAPTERINFO, D3DKMT_ADAPTERREGISTRYINFO, D3DKMT_ENUMADAPTERS2,
    D3DKMT_QUERYADAPTERINFO, D3DKMT_SEGMENTSIZEINFO, D3DKMTEnumAdapters2, D3DKMTQueryAdapterInfo,
    KMTQAITYPE_ADAPTERPERFDATA, KMTQAITYPE_ADAPTERREGISTRYINFO, KMTQAITYPE_GETSEGMENTSIZE,
    KMTQUERYADAPTERINFOTYPE,
};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows_sys::Win32::System::IO::DeviceIoControl;
use windows_sys::Win32::System::Ioctl::{
    IOCTL_STORAGE_QUERY_PROPERTY, NVMeDataTypeIdentify, ProtocolTypeNvme,
    StorageAdapterProtocolSpecificProperty, StorageDeviceProperty,
    StorageDeviceSeekPenaltyProperty,
};
use windows_sys::Win32::System::Registry::HKEY_LOCAL_MACHINE;
use windows_sys::Win32::System::SystemInformation::GetSystemFirmwareTable;

use crate::win::{from_bytes, from_wide, registry_string, wide};

/// CPU model as Windows reports it, e.g. "AMD Ryzen 5 7600 6-Core Processor".
pub fn cpu_name() -> Option<String> {
    registry_string(
        HKEY_LOCAL_MACHINE,
        r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
        "ProcessorNameString",
    )
}

// ---------- SMBIOS: motherboard and RAM ----------

#[derive(Debug, Default, PartialEq)]
pub struct Smbios {
    pub board: Option<String>,
    pub modules: Vec<RamModule>,
}

#[derive(Debug, PartialEq)]
pub struct RamModule {
    pub kind: &'static str,
    pub size_gb: u32,
    /// Configured speed in MT/s, 0 if the firmware does not say.
    pub speed: u16,
    pub part: String,
}

pub fn smbios() -> Smbios {
    const RSMB: u32 = u32::from_be_bytes(*b"RSMB");
    let size = unsafe { GetSystemFirmwareTable(RSMB, 0, std::ptr::null_mut(), 0) };
    let mut buf = vec![0u8; size as usize];
    let read = unsafe { GetSystemFirmwareTable(RSMB, 0, buf.as_mut_ptr(), size) };
    buf.truncate(read as usize);
    // RawSMBIOSData: 8 bytes of header, then the table itself.
    parse_smbios(buf.get(8..).unwrap_or_default())
}

fn parse_smbios(mut table: &[u8]) -> Smbios {
    const BASEBOARD: u8 = 2;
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
}

impl DiskKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::Nvme => "SSD NVMe",
            Self::SataSsd => "SSD SATA",
            Self::Hdd => "HDD",
            Self::Usb => "USB",
        }
    }
}

pub struct Disk {
    /// Windows disk number, the same one the performance counters use.
    pub index: u32,
    pub name: String,
    pub kind: DiskKind,
    /// Maximum power, declared by the NVMe drive itself. It is a ceiling, not a reading.
    pub max_w: Option<f64>,
}

pub fn disks() -> Vec<Disk> {
    const BUS_USB: u32 = 7;
    const BUS_SD: u32 = 12;
    const BUS_MMC: u32 = 13;
    const BUS_VIRTUAL: [u32; 3] = [14, 15, 16]; // virtual disk, file-backed, storage spaces
    const BUS_NVME: u32 = 17;

    (0..64)
        .filter_map(|index| {
            let device = Device::open(index)?;
            // STORAGE_DEVICE_DESCRIPTOR: product id offset at 16, bus type at 28.
            let info = device.query(&[StorageDeviceProperty as u32, 0, 0], 1024)?;
            let bus = u32_at(&info, 28)?;
            let kind = match bus {
                BUS_NVME => DiskKind::Nvme,
                BUS_USB | BUS_SD | BUS_MMC => DiskKind::Usb,
                bus if BUS_VIRTUAL.contains(&bus) => return None,
                _ => match device.query(&[StorageDeviceSeekPenaltyProperty as u32, 0, 0], 12) {
                    Some(seek) if seek[8] == 0 => DiskKind::SataSsd,
                    _ => DiskKind::Hdd,
                },
            };
            let name = match u32_at(&info, 16)? as usize {
                0 => String::new(),
                offset => from_bytes(info.get(offset..)?),
            };
            Some(Disk {
                index,
                name,
                kind,
                max_w: (kind == DiskKind::Nvme)
                    .then(|| device.nvme_identify())
                    .flatten()
                    .and_then(|id| nvme_max_watts(&id)),
            })
        })
        .collect()
}

fn u32_at(buf: &[u8], off: usize) -> Option<u32> {
    Some(u32::from_le_bytes(buf.get(off..off + 4)?.try_into().ok()?))
}

/// Maximum power of power state 0 from an NVMe "identify controller" page.
fn nvme_max_watts(identify: &[u8]) -> Option<f64> {
    let state = identify.get(2048..2048 + 32)?;
    let raw = u16::from_le_bytes([state[0], state[1]]);
    let scale = if state[3] & 1 == 1 { 0.0001 } else { 0.01 };
    (raw > 0).then(|| f64::from(raw) * scale)
}

struct Device(HANDLE);

impl Device {
    fn open(index: u32) -> Option<Self> {
        let path = wide(&format!(r"\\.\PhysicalDrive{index}"));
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

/// A dedicated video card of any brand, as the Windows graphics kernel sees it.
pub struct Adapter {
    handle: u32,
    pub name: String,
}

impl Adapter {
    /// Power as a fraction of the card's limit. It is what drivers report to Windows itself, so it
    /// needs no vendor library, but it only becomes watts if the limit is known.
    pub fn power_fraction(&self) -> Option<f64> {
        let perf: D3DKMT_ADAPTER_PERFDATA = query_adapter(self.handle, KMTQAITYPE_ADAPTERPERFDATA)?;
        (perf.Power > 0).then(|| f64::from(perf.Power) / 1000.0)
    }
}

pub fn dedicated_gpus() -> Vec<Adapter> {
    // Integrated GPUs only reserve a little memory, and the CPU package already includes them.
    const MIN_DEDICATED_BYTES: u64 = 1536 << 20;

    let mut infos = [D3DKMT_ADAPTERINFO::default(); 32];
    let mut list = D3DKMT_ENUMADAPTERS2 {
        NumAdapters: infos.len() as u32,
        pAdapters: infos.as_mut_ptr(),
    };
    if unsafe { D3DKMTEnumAdapters2(&mut list) } != 0 {
        return Vec::new();
    }
    // Adapter handles stay open on purpose: they are sampled until the process ends.
    infos[..list.NumAdapters as usize]
        .iter()
        .filter_map(|info| {
            let memory: D3DKMT_SEGMENTSIZEINFO =
                query_adapter(info.hAdapter, KMTQAITYPE_GETSEGMENTSIZE)?;
            if memory.DedicatedVideoMemorySize < MIN_DEDICATED_BYTES {
                return None;
            }
            let registry: Box<D3DKMT_ADAPTERREGISTRYINFO> = Box::new(query_adapter(
                info.hAdapter,
                KMTQAITYPE_ADAPTERREGISTRYINFO,
            )?);
            Some(Adapter {
                handle: info.hAdapter,
                name: from_wide(&registry.AdapterString),
            })
        })
        .collect()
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
    fn smbios_reads_board_and_skips_empty_ram_slots() {
        let mut table = structure(2, 8, &[(4, &[1]), (5, &[2])], &["Gigabyte", "B650"]);
        table.extend(structure(17, 0x22, &[], &[])); // empty slot
        table.extend(structure(
            17,
            0x22,
            &[
                (0x0C, &16384u16.to_le_bytes()),
                (0x12, &[0x22]),
                (0x15, &4800u16.to_le_bytes()),
                (0x1A, &[2]),
                (0x20, &6400u16.to_le_bytes()),
            ],
            &["Kingston", "KF556C40-16 "],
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
        assert_eq!(
            smbios.modules,
            [
                RamModule {
                    kind: "DDR5",
                    size_gb: 16,
                    speed: 6400,
                    part: "KF556C40-16".into()
                },
                RamModule {
                    kind: "DDR4",
                    size_gb: 64,
                    speed: 0,
                    part: String::new()
                },
            ]
        );
    }

    #[test]
    fn smbios_survives_a_truncated_table() {
        let table = structure(17, 0x22, &[(0x0C, &16384u16.to_le_bytes())], &["Kingston"]);
        for len in 0..table.len() {
            parse_smbios(&table[..len]);
        }
    }

    #[test]
    fn nvme_power_uses_the_scale_bit() {
        let mut page = vec![0u8; 4096];
        page[2048..2050].copy_from_slice(&500u16.to_le_bytes());
        assert_eq!(nvme_max_watts(&page), Some(5.0));
        page[2051] = 1;
        assert!((nvme_max_watts(&page).unwrap() - 0.05).abs() < 1e-9);
        assert_eq!(nvme_max_watts(&[0; 4096]), None);
    }
}
