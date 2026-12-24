//! Draws a few digits as an icon, so that the watts can be read next to the clock without opening
//! anything.

use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{RECT, SIZE};
use windows_sys::Win32::Graphics::Gdi::{
    ANTIALIASED_QUALITY, BITMAPINFO, BITMAPINFOHEADER, CreateBitmap, CreateCompatibleDC,
    CreateDIBSection, CreateFontW, DIB_RGB_COLORS, DT_CENTER, DT_NOCLIP, DT_SINGLELINE, DT_VCENTER,
    DeleteDC, DeleteObject, DrawTextW, FW_SEMIBOLD, GdiFlush, GetTextExtentPoint32W, HDC,
    SelectObject, SetBkMode, SetTextColor, TRANSPARENT,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{CreateIconIndirect, HICON, ICONINFO};

use crate::win::wide;

/// Comes with Windows, and is as narrow as it gets.
const FONT: &str = "Bahnschrift SemiBold Condensed";
const BLACK_TEXT: u32 = 0x001B_1F22;
const WHITE_TEXT: u32 = 0x00FF_FFFF;

/// `size` in pixels. `on_light`: the taskbar is light. The caller has to destroy it.
pub fn icon(text: &str, size: i32, on_light: bool) -> Option<HICON> {
    unsafe {
        let dc = CreateCompatibleDC(null_mut());
        let about = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: size,
                biHeight: -size, // from the top down
                biPlanes: 1,
                biBitCount: 32,
                ..std::mem::zeroed()
            },
            ..std::mem::zeroed()
        };
        let mut bits = null_mut();
        let colour = CreateDIBSection(dc, &about, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        if bits.is_null() {
            DeleteDC(dc);
            return None;
        }
        let before = SelectObject(dc, colour);
        write(dc, text, size);
        GdiFlush();
        // White over black: what each pixel has of white is what the text covers of it.
        let ink = if on_light { BLACK_TEXT } else { WHITE_TEXT };
        let pixels = std::slice::from_raw_parts_mut(bits.cast::<u32>(), (size * size) as usize);
        for pixel in pixels {
            *pixel = ink | (*pixel & 0xFF) << 24;
        }
        SelectObject(dc, before);
        let mask = CreateBitmap(size, size, 1, 1, null());
        let icon = CreateIconIndirect(&ICONINFO {
            fIcon: 1,
            hbmMask: mask,
            hbmColor: colour,
            ..std::mem::zeroed()
        });
        DeleteObject(mask);
        DeleteObject(colour);
        DeleteDC(dc);
        (!icon.is_null()).then_some(icon)
    }
}

/// As big as any figure with as many digits fits, so that it does not change size all the time.
unsafe fn write(dc: HDC, text: &str, size: i32) {
    let text = wide(text);
    let length = text.len() as i32 - 1;
    let widest = vec![u16::from(b'8'); text.len()];
    unsafe {
        SetTextColor(dc, WHITE_TEXT);
        SetBkMode(dc, TRANSPARENT as i32);
        for height in (size / 2..=size * 5 / 4).rev() {
            let font = CreateFontW(
                -height,
                0,
                0,
                0,
                FW_SEMIBOLD as i32,
                0,
                0,
                0,
                0,
                0,
                0,
                ANTIALIASED_QUALITY as u32,
                0,
                wide(FONT).as_ptr(),
            );
            let before = SelectObject(dc, font);
            let mut extent = SIZE::default();
            GetTextExtentPoint32W(dc, widest.as_ptr(), length, &mut extent);
            let fits = extent.cx <= size || height == size / 2;
            if fits {
                let mut room = RECT {
                    left: 0,
                    top: 0,
                    right: size,
                    bottom: size,
                };
                let how = DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOCLIP;
                DrawTextW(dc, text.as_ptr(), length, &mut room, how);
            }
            SelectObject(dc, before);
            DeleteObject(font);
            if fits {
                return;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::DestroyIcon;

    #[test]
    fn any_figure_becomes_an_icon() {
        for (text, size) in [("7", 16), ("215", 16), ("1024", 20), ("", 32)] {
            let icon = icon(text, size, false).unwrap();
            unsafe { DestroyIcon(icon) };
        }
    }
}
