//! The language of what the program itself says: the tray menu, its notices and the errors. The
//! page has its own texts and follows the same choice.

use std::sync::atomic::{AtomicBool, Ordering};

use windows_sys::Win32::Globalization::GetUserDefaultUILanguage;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Lang {
    Spanish,
    English,
}

impl Lang {
    pub const ALL: [(&'static str, Self); 2] = [("es", Self::Spanish), ("en", Self::English)];

    pub fn id(self) -> &'static str {
        if self == Self::English { "en" } else { "es" }
    }

    /// The one Windows uses, when nobody chose another.
    fn of_windows() -> Self {
        const PRIMARY: u16 = 0x3FF;
        const SPANISH: u16 = 0x0A;
        if unsafe { GetUserDefaultUILanguage() } & PRIMARY == SPANISH {
            Self::Spanish
        } else {
            Self::English
        }
    }
}

static ENGLISH: AtomicBool = AtomicBool::new(false);

pub fn choose(choice: Option<Lang>) {
    let lang = choice.unwrap_or_else(Lang::of_windows);
    ENGLISH.store(lang == Lang::English, Ordering::Relaxed);
}

pub fn current() -> Lang {
    if ENGLISH.load(Ordering::Relaxed) {
        Lang::English
    } else {
        Lang::Spanish
    }
}

/// `format!` in both languages: only the one in use is written.
#[macro_export]
macro_rules! say {
    ($es:literal, $en:literal $(,)?) => {
        if $crate::lang::current() == $crate::lang::Lang::English {
            format!($en)
        } else {
            format!($es)
        }
    };
}
