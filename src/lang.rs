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

/// A figure as it is written in the current language: `1.234,5` or `1,234.5`.
pub fn number(value: f64, decimals: usize) -> String {
    number_in(current(), value, decimals)
}

pub fn number_in(lang: Lang, value: f64, decimals: usize) -> String {
    let (group, point) = match lang {
        Lang::Spanish => (".", ","),
        Lang::English => (",", "."),
    };
    let text = format!("{value:.decimals$}");
    let (whole, rest) = text.split_once('.').unwrap_or((&text, ""));
    let digits = whole.trim_start_matches('-').len();
    let mut out = String::new();
    for (i, c) in whole.chars().enumerate() {
        let left = whole.len() - i;
        if left < digits && left % 3 == 0 {
            out += group;
        }
        out.push(c);
    }
    if !rest.is_empty() {
        out += point;
        out += rest;
    }
    out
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_figure_follows_the_language() {
        // Only this test reads the language, so changing it does not disturb the rest.
        choose(Some(Lang::Spanish));
        assert_eq!(number(1234567.891, 2), "1.234.567,89");
        assert_eq!([number(-1234.0, 0), number(999.5, 1)], ["-1.234", "999,5"]);
        choose(Some(Lang::English));
        assert_eq!([number(1234.0, 1), number(12.0, 0)], ["1,234.0", "12"]);
        choose(Some(Lang::Spanish));
    }
}
