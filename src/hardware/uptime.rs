//! When this PC was off or asleep, as Windows itself wrote it down. Nothing is saved here: the log
//! of Windows goes back weeks or months, also to before wattscope was installed.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use windows_sys::Win32::System::EventLog::{
    EVT_HANDLE, EVT_VARIANT, EvtClose, EvtCreateRenderContext, EvtNext, EvtQuery,
    EvtQueryChannelPath, EvtQueryForwardDirection, EvtRender, EvtRenderContextValues,
    EvtRenderEventValues, EvtVarTypeBinary, EvtVarTypeFileTime, EvtVarTypeUInt16, EvtVarTypeUInt32,
};

use crate::json;
use crate::win::{unix_of, wide};

/// Reading it takes a fraction of a second, and it changes when the PC goes away.
const FRESH: Duration = Duration::from_secs(300);

/// What happened, from what the log says.
#[derive(Clone, Copy, Debug, PartialEq)]
enum What {
    /// Windows started from nothing.
    Start,
    /// It is about to turn off, or to restart.
    Stop,
    /// It goes to sleep. True if it keeps nothing on: hibernated, or turned off with the fast
    /// start of Windows, which is the same for the PC.
    Sleep(bool),
    /// It is back, with a clock that may still have the time when it fell asleep.
    Wake,
    /// The clock was put right after that.
    Clock,
    /// The last time began without a goodbye, and it was still there at that moment.
    Cut(u64),
}

/// `(from, to, kind)` in Unix time: `off`, `asleep`, or `cut` if it lost its power or froze.
type Gap = (u64, u64, &'static str);

/// Follows the events in the order in which they were written, which is not always the one of their
/// times.
fn gaps(events: &[(u64, What)]) -> Vec<Gap> {
    let mut found: Vec<Gap> = Vec::new();
    let mut add = |from: u64, to: u64, kind| {
        if to > from {
            found.push((from, to, kind));
        }
    };
    let mut stopped = None; // since when it is off
    let mut slept: Option<(u64, &'static str)> = None;
    let mut woke = None; // by the clock that may be late
    let mut started = None; // a start that nobody announced
    for &(at, what) in events {
        // Nothing put the clock right, so it was right.
        if let (Some(back), true) = (woke, !matches!(what, What::Clock | What::Wake)) {
            if let Some((from, kind)) = slept.take() {
                add(from, back, kind);
            }
            woke = None;
        }
        match what {
            What::Stop => stopped = Some(at),
            What::Start => {
                if let Some((from, kind)) = slept.take() {
                    add(from, at, kind); // it did not come back from there
                } else if let Some(from) = stopped {
                    add(from, at, "off");
                } else {
                    started = Some(at);
                }
                stopped = None;
            }
            What::Cut(last) => {
                if let Some(at) = started.take() {
                    add(last, at, "cut");
                }
            }
            What::Sleep(deep) => slept = Some((at, if deep { "off" } else { "asleep" })),
            What::Wake => woke = Some(at),
            What::Clock => {
                if let Some((from, kind)) = slept.take() {
                    add(from, at, kind);
                }
                woke = None;
            }
        }
    }
    if let (Some(back), Some((from, kind))) = (woke, slept) {
        add(from, back, kind);
    }
    found.sort_unstable();
    found
}

struct Events(EVT_HANDLE);

impl Drop for Events {
    fn drop(&mut self) {
        unsafe { EvtClose(self.0) };
    }
}

/// The events that matter, and the moment of the oldest one that the log still has.
fn read() -> Option<(u64, Vec<(u64, What)>)> {
    // Starting and stopping, the clock after sleeping, sleeping and waking up, the same for the
    // laptops that sleep like phones do, and a last time that ended without a goodbye.
    const QUERY: &str = "*[System[Provider[@Name='Microsoft-Windows-Kernel-General'] and (EventID=12 or EventID=13)]] \
        or *[System[Provider[@Name='Microsoft-Windows-Kernel-General'] and EventID=1] and EventData[Data[@Name='Reason']=2]] \
        or *[System[Provider[@Name='Microsoft-Windows-Kernel-Power'] and (EventID=42 or EventID=107 or EventID=506 or EventID=507)]] \
        or *[System[Provider[@Name='EventLog'] and EventID=6008]]";
    let oldest = each("*", 1).first()?.0;
    let events = each(QUERY, usize::MAX);
    let events = events.into_iter().filter_map(|(at, id, state, bytes)| {
        let what = match id {
            12 => What::Start,
            13 => What::Stop,
            1 => What::Clock,
            42 => What::Sleep(state.is_some_and(|state| state > 4)), // PowerSystemHibernate is 5
            506 => What::Sleep(false),
            107 | 507 => What::Wake,
            6008 => What::Cut(last_moment(&bytes)?),
            _ => return None,
        };
        Some((at, what))
    });
    Some((oldest, events.collect()))
}

/// The second SYSTEMTIME of the event of a bad ending: when it was last seen on, in the time of
/// Greenwich.
fn last_moment(bytes: &[u8]) -> Option<u64> {
    let (fields, _) = bytes.get(16..32)?.as_chunks::<2>();
    let fields: Vec<u16> = fields.iter().map(|b| u16::from_le_bytes(*b)).collect();
    unix_of(fields.try_into().ok()?)
}

/// When it was written, which one it is, the state that it was going to and its raw bytes.
type Event = (u64, u16, Option<u32>, Vec<u8>);

/// The first `most` events of the log of the system that a query finds, in order.
fn each(query: &str, most: usize) -> Vec<Event> {
    const FROM_1601_TO_1970: u64 = 11_644_473_600;
    const PATHS: [&str; 4] = [
        "Event/System/TimeCreated/@SystemTime",
        "Event/System/EventID",
        "Event/EventData/Data[@Name='TargetState']",
        "Event/EventData/Binary",
    ];
    let paths = PATHS.map(wide);
    let paths = paths.each_ref().map(|path| path.as_ptr());
    let flags = EvtQueryChannelPath | EvtQueryForwardDirection;
    let (context, results) = unsafe {
        (
            Events(EvtCreateRenderContext(
                paths.len() as u32,
                paths.as_ptr(),
                EvtRenderContextValues,
            )),
            Events(EvtQuery(
                Default::default(),
                wide("System").as_ptr(),
                wide(query).as_ptr(),
                flags,
            )),
        )
    };
    let mut found = Vec::new();
    let mut buf = vec![0u64; 1024]; // u64 keeps the values aligned
    let mut batch = [0isize; 64];
    while found.len() < most {
        let mut count = 0;
        let wanted = batch.len().min(most - found.len()) as u32;
        let more = unsafe { EvtNext(results.0, wanted, batch.as_mut_ptr(), 1000, 0, &mut count) };
        if more == 0 {
            break;
        }
        for event in &batch[..count as usize] {
            let event = Events(*event as EVT_HANDLE);
            let (mut used, mut values) = (0, 0);
            let done = unsafe {
                EvtRender(
                    context.0,
                    event.0,
                    EvtRenderEventValues,
                    (buf.len() * 8) as u32,
                    buf.as_mut_ptr().cast(),
                    &mut used,
                    &mut values,
                )
            };
            if done == 0 || (values as usize) < PATHS.len() {
                continue; // it would not fit: none of these is that long
            }
            let values =
                unsafe { std::slice::from_raw_parts(buf.as_ptr().cast::<EVT_VARIANT>(), 4) };
            let is = |i: usize, kind: i32| values[i].Type == kind as u32;
            let (at, id) = (values[0].Anonymous, values[1].Anonymous);
            if !is(0, EvtVarTypeFileTime) || !is(1, EvtVarTypeUInt16) {
                continue;
            }
            let at = unsafe { at.FileTimeVal } / 10_000_000;
            let state = is(2, EvtVarTypeUInt32).then(|| unsafe { values[2].Anonymous.UInt32Val });
            let bytes = if is(3, EvtVarTypeBinary) {
                let from = unsafe { values[3].Anonymous.BinaryVal };
                unsafe { std::slice::from_raw_parts(from, values[3].Count as usize) }.to_vec()
            } else {
                Vec::new()
            };
            found.push((
                at.saturating_sub(FROM_1601_TO_1970),
                unsafe { id.UInt16Val },
                state,
                bytes,
            ));
        }
    }
    found
}

/// `{"since", "gaps": [[from, to, kind]]}`: from when the log knows, and when the PC was not on.
pub fn json() -> String {
    static KEPT: Mutex<Option<(Instant, String)>> = Mutex::new(None);
    let mut kept = KEPT.lock().unwrap();
    if let Some((_, text)) = kept.as_ref().filter(|(at, _)| at.elapsed() < FRESH) {
        return text.clone();
    }
    let Some((since, events)) = read() else {
        return "null".into();
    };
    let gaps = gaps(&events);
    let gaps = gaps
        .iter()
        .map(|(from, to, kind)| format!("[{from},{to},{}]", json::text(kind)));
    let text = format!(r#"{{"since":{since},"gaps":{}}}"#, json::list(gaps));
    *kept = Some((Instant::now(), text.clone()));
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_goodbye_ends_with_the_next_start() {
        let events = [
            (100, What::Start), // before that, the log does not know
            (500, What::Stop),
            (900, What::Start),
            // A power cut: the start comes without a goodbye, and then the log says until when.
            (2000, What::Start),
            (2010, What::Cut(1700)),
        ];
        assert_eq!(gaps(&events), [(500, 900, "off"), (1700, 2000, "cut")]);
    }

    #[test]
    fn sleeping_ends_when_the_clock_is_put_right() {
        let night = [
            (100, What::Sleep(false)),
            (101, What::Wake), // still with the time when it fell asleep
            (30_000, What::Clock),
            // A laptop that sleeps like a phone keeps its clock.
            (40_000, What::Sleep(false)),
            (45_000, What::Wake),
            (50_000, What::Sleep(true)),
            (50_001, What::Wake),
            (90_000, What::Clock),
        ];
        let expected = [
            (100, 30_000, "asleep"),
            (40_000, 45_000, "asleep"),
            (50_000, 90_000, "off"),
        ];
        assert_eq!(gaps(&night), expected);
        // Its battery ran out while it slept.
        let empty = [(100, What::Sleep(false)), (9000, What::Start)];
        assert_eq!(gaps(&empty), [(100, 9000, "asleep")]);
        let last = [(100, What::Sleep(false)), (200, What::Wake)];
        assert_eq!(gaps(&last), [(100, 200, "asleep")]);
    }

    #[test]
    fn a_bad_ending_says_when_it_was_last_seen() {
        // As Windows wrote it on the development PC after a power cut, on 2026-12-22.
        let hex = "EA070C00020016000D0039001D007200EA070C0002001600100039001D007200";
        let byte = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).unwrap();
        let bytes: Vec<u8> = (0..hex.len()).step_by(2).map(byte).collect();
        assert_eq!(last_moment(&bytes), Some(1_797_958_649)); // 16:57:29 in Greenwich
        assert_eq!(last_moment(&bytes[..20]), None);
    }
}
