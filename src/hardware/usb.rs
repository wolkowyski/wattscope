//! What hangs from the USB ports: the keyboard, the mouse, the camera. None of them reports what it
//! uses, but each one declares the most that it can take, and the hubs tell it to anybody. The disks
//! and the Bluetooth of the motherboard are counted with their own parts.

use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
    CM_GET_DEVICE_INTERFACE_LIST_PRESENT, CM_GETIDLIST_FILTER_ENUMERATOR,
    CM_Get_Device_Interface_List_SizeW, CM_Get_Device_Interface_ListW, CR_SUCCESS,
};
use windows_sys::Win32::Devices::Usb::{
    GUID_DEVINTERFACE_USB_HUB, IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION,
    IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX, IOCTL_USB_GET_NODE_INFORMATION,
};

use crate::hardware::inventory::{Device, devices};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Usb {
    pub count: usize,
    /// The most that all of them can take together, in watts.
    pub max_w: f64,
}

/// Keeps what there is until something is plugged in or taken out: asking a hub can wake it up, and
/// the list of Windows cannot.
#[derive(Default)]
pub struct Ports {
    seen: Vec<u16>,
    /// The last one to arrive may not have said what it is yet.
    again: bool,
    pub there: Usb,
}

impl Ports {
    /// Tells whether what there is changed.
    pub fn look(&mut self) -> bool {
        let now = devices("USB", CM_GETIDLIST_FILTER_ENUMERATOR);
        let moved = now != self.seen;
        if !moved && !self.again {
            return false;
        }
        (self.seen, self.again) = (now, moved);
        let before = std::mem::replace(&mut self.there, read());
        before != self.there
    }
}

fn read() -> Usb {
    let mut all = Usb::default();
    for hub in hubs().split(|c| *c == 0).filter(|path| !path.is_empty()) {
        let Some(hub) = Device::open(&[hub, &[0]].concat()) else {
            continue;
        };
        // USB_NODE_INFORMATION: the number of ports, after the kind of node and two bytes.
        let mut node = [0; 80];
        if hub.ask(IOCTL_USB_GET_NODE_INFORMATION, &mut node).is_none() {
            continue;
        }
        for watts in (1..=node[6]).filter_map(|port| on_port(&hub, port)) {
            all.count += 1;
            all.max_w += watts;
        }
    }
    all
}

fn hubs() -> Vec<u16> {
    const FLAGS: u32 = CM_GET_DEVICE_INTERFACE_LIST_PRESENT;
    let (class, all, mut size) = (&GUID_DEVINTERFACE_USB_HUB, std::ptr::null(), 0);
    let known = unsafe { CM_Get_Device_Interface_List_SizeW(&mut size, class, all, FLAGS) };
    let mut paths = vec![0; size as usize];
    let read =
        unsafe { CM_Get_Device_Interface_ListW(class, all, paths.as_mut_ptr(), size, FLAGS) };
    if (known, read) == (CR_SUCCESS, CR_SUCCESS) {
        paths
    } else {
        Vec::new()
    }
}

/// The most that what is on a port can take. None if there is nothing, or if it does not count.
fn on_port(hub: &Device, port: u8) -> Option<f64> {
    const CONNECTED: u8 = 1;
    // USB_NODE_CONNECTION_INFORMATION_EX: the speed at 23 and the status at 31.
    let mut info = [0; 400];
    info[0] = port;
    hub.ask(IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX, &mut info)?;
    if info[31] != CONNECTED {
        return None;
    }
    // USB_DESCRIPTOR_REQUEST: the port, what is wanted (the first configuration, up to so many bytes)
    // and the room for the answer.
    const HEAD: usize = 12;
    const ROOM: u16 = 1024;
    let mut asked = [0; HEAD + ROOM as usize];
    asked[0] = port;
    asked[7] = 2; // USB_CONFIGURATION_DESCRIPTOR_TYPE, the high byte of a number that starts at 6
    asked[10..HEAD].copy_from_slice(&ROOM.to_le_bytes());
    let len = hub.ask(IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION, &mut asked)?;
    most_watts(asked.get(HEAD..len)?, info[23])
}

/// From the descriptor of a configuration and those of its interfaces, which come after it.
fn most_watts(descriptor: &[u8], speed: u8) -> Option<f64> {
    const INTERFACE: u8 = 4;
    const SUPER_SPEED: u8 = 3;
    /// Disks, hubs and what talks by radio, which is inside the PC.
    const ELSEWHERE: [u8; 3] = [0x08, 0x09, 0xe0];
    let (own_power, current) = (
        descriptor.get(7)? & 0x40 != 0,
        f64::from(*descriptor.get(8)?),
    );
    let mut rest = descriptor;
    while let [len, kind, ..] = *rest {
        if kind == INTERFACE && ELSEWHERE.contains(rest.get(5)?) {
            return None;
        }
        rest = rest.get(usize::from(len).max(2)..).unwrap_or_default();
    }
    let milliamps = current * if speed >= SUPER_SPEED { 8.0 } else { 2.0 };
    (!own_power).then_some(milliamps / 1000.0 * 5.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A configuration that declares `current`, with one interface of each class.
    fn device(attributes: u8, current: u8, classes: &[u8]) -> Vec<u8> {
        let mut all = vec![9, 2, 0, 0, 1, 1, 0, attributes, current];
        for class in classes {
            all.extend([9, 4, 0, 0, 1, *class, 0, 0, 0]);
            all.extend([7, 5, 0x81, 3, 8, 0, 10]); // where it answers
        }
        all
    }

    #[test]
    fn each_one_declares_the_most_that_it_can_take() {
        let keyboard = device(0xa0, 250, &[3, 3]);
        assert_eq!(most_watts(&keyboard, 1), Some(2.5));
        assert_eq!(most_watts(&device(0x80, 100, &[14]), 3), Some(4.0));
    }

    #[test]
    fn what_is_counted_elsewhere_or_has_its_own_plug_stays_out() {
        for class in [8, 9, 0xe0] {
            assert_eq!(most_watts(&device(0x80, 50, &[class]), 2), None);
        }
        assert_eq!(most_watts(&device(0xc0, 50, &[1]), 2), None);
    }

    #[test]
    fn a_broken_answer_does_no_harm() {
        let whole = device(0x80, 50, &[3]);
        for len in 0..whole.len() {
            let known = most_watts(&whole[..len], 2);
            let says = (9..11).contains(&len) || len >= 15; // the class of the interface is cut in between
            assert_eq!(known.is_some(), says, "{len}");
        }
        assert_eq!(most_watts(&[0; 40], 2), Some(0.0)); // lengths of 0 would never end
    }

    #[test]
    fn this_pc_can_be_asked_without_rights() {
        let mut ports = Ports::default();
        ports.look();
        assert!(ports.there.max_w >= 0.0 && ports.there.max_w < 500.0);
        ports.look();
        assert!(!ports.look(), "nothing was plugged in");
    }
}
