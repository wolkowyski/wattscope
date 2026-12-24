//! The icon of HWiNFO, so that whoever sets it up knows what to look for. It belongs to its author, so
//! wattscope does not bring it: it is read from the copy that is on this PC, if there is one.

use std::path::PathBuf;

use windows_sys::Win32::Foundation::{FreeLibrary, HMODULE};
use windows_sys::Win32::System::LibraryLoader::{
    EnumResourceNamesW, FindResourceW, LOAD_LIBRARY_AS_DATAFILE, LOAD_LIBRARY_AS_IMAGE_RESOURCE,
    LoadLibraryExW, LoadResource, LockResource, SizeofResource,
};

use crate::hardware::running::path_of;
use crate::hardware::sources::{HWINFO, find_program};
use crate::win::wide;

const ICON: u16 = 3;
const GROUP_ICON: u16 = 14;

/// As an .ico file with its biggest picture.
pub fn read() -> Option<Vec<u8>> {
    let open = find_program(HWINFO).and_then(path_of).map(PathBuf::from);
    let usual = std::env::var_os("ProgramFiles")
        .map(|folder| PathBuf::from(folder).join(r"HWiNFO64\HWiNFO64.EXE"));
    let path = open.or(usual).filter(|path| path.is_file())?;
    unsafe {
        // Only as data: nothing in it runs.
        let file = LoadLibraryExW(
            wide(&path.to_string_lossy()).as_ptr(),
            std::ptr::null_mut(),
            LOAD_LIBRARY_AS_DATAFILE | LOAD_LIBRARY_AS_IMAGE_RESOURCE,
        );
        if file.is_null() {
            return None;
        }
        // The first group is the one that Windows shows.
        let mut group: Option<Vec<u8>> = None;
        EnumResourceNamesW(
            file,
            GROUP_ICON as usize as _,
            Some(keep_first),
            &raw mut group as isize,
        );
        let icon = group.and_then(|group| ico(&group, |id| resource(file, id as usize as _, ICON)));
        FreeLibrary(file);
        icon
    }
}

unsafe extern "system" fn keep_first(
    file: HMODULE,
    _: windows_sys::core::PCWSTR,
    name: windows_sys::core::PCWSTR,
    out: isize,
) -> i32 {
    unsafe { *(out as *mut Option<Vec<u8>>) = resource(file, name, GROUP_ICON) };
    0
}

unsafe fn resource(file: HMODULE, name: windows_sys::core::PCWSTR, kind: u16) -> Option<Vec<u8>> {
    unsafe {
        let found = FindResourceW(file, name, kind as usize as _);
        if found.is_null() {
            return None;
        }
        let size = SizeofResource(file, found) as usize;
        let bytes = LockResource(LoadResource(file, found)).cast::<u8>();
        (!bytes.is_null()).then(|| std::slice::from_raw_parts(bytes, size).to_vec())
    }
}

/// `group` lists the pictures as an .ico file does, but with the number of each one in the place of
/// where it is in the file.
fn ico(group: &[u8], picture: impl Fn(u16) -> Option<Vec<u8>>) -> Option<Vec<u8>> {
    const HEAD: usize = 6;
    const LISTED: usize = 14;
    const WRITTEN: u32 = 22; // the head of a file with a single picture
    let (all, _) = group.get(HEAD..)?.as_chunks::<LISTED>();
    // The width is a byte, where 0 stands for 256. Among equal ones, the one with more colours.
    let best = all
        .iter()
        .max_by_key(|entry| (entry[0].wrapping_sub(1), entry[6]))?;
    let picture = picture(u16::from_le_bytes([best[12], best[13]]))?;
    let mut file = vec![0, 0, 1, 0, 1, 0];
    file.extend_from_slice(&best[..8]);
    file.extend_from_slice(&(picture.len() as u32).to_le_bytes());
    file.extend_from_slice(&WRITTEN.to_le_bytes());
    file.extend_from_slice(&picture);
    Some(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_biggest_picture_becomes_a_file() {
        let entry =
            |wide: u8, bits: u8, id: u8| [wide, wide, 0, 0, 1, 0, bits, 0, 9, 9, 0, 0, id, 0];
        let list = [entry(48, 32, 1), entry(0, 8, 2), entry(0, 32, 3)].concat();
        let group = [&[0, 0, 1, 0, 3, 0], &list[..]].concat();
        let file = ico(&group, |id| (id == 3).then(|| vec![7; 5])).unwrap();
        assert_eq!(file[..6], [0, 0, 1, 0, 1, 0]);
        assert_eq!(file[6..14], [0, 0, 0, 0, 1, 0, 32, 0]);
        assert_eq!(file[14..22], [5, 0, 0, 0, 22, 0, 0, 0]);
        assert_eq!(file[22..], [7; 5]);
        assert!(ico(&group, |_| None).is_none());
        assert!(ico(&group[..3], |_| Some(vec![])).is_none());
    }
}
