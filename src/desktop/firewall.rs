//! Whether the firewall of Windows lets the phones in. It blocks every program that nobody allowed,
//! and with its notices off it does so without a word: the phone waits for a page that never comes.
//!
//! Reading the rules needs no permission. Adding one does, so Windows asks the user, only when they
//! press the button and only for that step: wattscope itself never runs as administrator.

use std::ffi::c_void;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::CloseHandle;
use windows_sys::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize,
};
use windows_sys::Win32::System::Registry::HKEY_LOCAL_MACHINE;
use windows_sys::Win32::System::Threading::{CREATE_NO_WINDOW, WaitForSingleObject};
use windows_sys::Win32::UI::Shell::{SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;
use windows_sys::core::{GUID, HRESULT};

use crate::say;
use crate::win::{registry_strings, wide};

/// Starts the program only to add the rule. It carries the port of the phones.
pub const ALLOW: &str = "--allow-phones";

const RULES: &str =
    r"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules";
/// The networks Windows tells apart, as the bits it uses for them and as its rules name them.
const PUBLIC: i32 = 4;
const NETWORKS: [(i32, &str); 3] = [(1, "Domain"), (2, "Private"), (PUBLIC, "Public")];

/// What the page shows about it.
pub fn state(port: u16) -> &'static str {
    let Some((networks, on)) = policy() else {
        return "unknown";
    };
    let exe = std::env::current_exe().unwrap_or_default();
    let rules = registry_strings(HKEY_LOCAL_MACHINE, RULES);
    if !on || lets_in(&rules, &exe.to_string_lossy(), port, networks) {
        "open"
    } else if networks == PUBLIC {
        "public"
    } else {
        "closed"
    }
}

/// The kinds of the networks that are connected, and whether the firewall is on in any of them.
fn policy() -> Option<(i32, bool)> {
    // Both from netfw.h. Of the whole interface, only its first two properties are needed.
    const POLICY: GUID = GUID::from_u128(0xE2B3C97F_6AE1_41AC_817A_F6F92166D7DD);
    const INTERFACE: GUID = GUID::from_u128(0x98325047_C671_4174_8D81_DEFCD3F03186);
    const RELEASE: usize = 2;
    const CURRENT_PROFILES: usize = 7; // after IUnknown and IDispatch
    const FIREWALL_ENABLED: usize = 8;

    unsafe {
        let ready = CoInitializeEx(null(), COINIT_MULTITHREADED as u32) >= 0;
        let mut policy: *mut c_void = null_mut();
        let created = CoCreateInstance(
            &POLICY,
            null_mut(),
            CLSCTX_INPROC_SERVER,
            &INTERFACE,
            &mut policy,
        );
        let mut answer = None;
        if created >= 0 && !policy.is_null() {
            let methods = *policy.cast::<*const *const c_void>();
            let current: unsafe extern "system" fn(*mut c_void, *mut i32) -> HRESULT =
                std::mem::transmute(*methods.add(CURRENT_PROFILES));
            let enabled: unsafe extern "system" fn(*mut c_void, i32, *mut i16) -> HRESULT =
                std::mem::transmute(*methods.add(FIREWALL_ENABLED));
            let release: unsafe extern "system" fn(*mut c_void) -> u32 =
                std::mem::transmute(*methods.add(RELEASE));
            let mut networks = 0;
            if current(policy, &mut networks) >= 0 {
                let on = NETWORKS.iter().any(|(network, _)| {
                    let mut on = 0;
                    networks & network != 0 && enabled(policy, *network, &mut on) >= 0 && on != 0
                });
                answer = Some((networks, on));
            }
            release(policy);
        }
        if ready {
            CoUninitialize();
        }
        answer
    }
}

/// A rule as Windows stores it: `v2.33|Action=Allow|Dir=In|Protocol=6|LPort=8797|...`
struct Rule<'a>(Vec<(&'a str, &'a str)>);

impl<'a> Rule<'a> {
    fn parse(text: &'a str) -> Self {
        Self(text.split('|').filter_map(|f| f.split_once('=')).collect())
    }

    /// Whether the field has that value; it can be there several times.
    fn is(&self, name: &str, value: &str) -> bool {
        let same = |f: &(&str, &str)| f.0 == name && f.1.eq_ignore_ascii_case(value);
        self.0.iter().any(same)
    }

    /// A field that is not there means "any".
    fn any(&self, name: &str) -> bool {
        self.0.iter().all(|f| f.0 != name)
    }

    /// `LPort=8797`, or `LPort2_10=8000-9000`.
    fn has_port(&self, port: u16) -> bool {
        let mut ports = self
            .0
            .iter()
            .filter(|f| f.0.starts_with("LPort"))
            .peekable();
        ports.peek().is_none()
            || ports.any(|(_, value)| {
                let (from, to) = value.split_once('-').unwrap_or((value, value));
                let ends = (from.parse::<u16>(), to.parse::<u16>());
                matches!(ends, (Ok(from), Ok(to)) if (from..=to).contains(&port))
            })
    }

    /// Its own rules, and the ones that name no program, service, app of the store or user.
    fn is_for(&self, exe: &str) -> bool {
        const OTHERS: [&str; 5] = ["App", "Svc", "AppPkgId", "PFN", "LUOwn"];
        self.is("App", exe) || OTHERS.iter().all(|field| self.any(field))
    }

    fn works_in(&self, networks: i32) -> bool {
        let named =
            |(network, name): &(i32, &str)| networks & network != 0 && self.is("Profile", name);
        self.any("Profile") || NETWORKS.iter().any(named)
    }
}

/// What the rules decide for a program that listens on a port. A rule that blocks beats the ones
/// that allow, and without any the answer is no.
fn lets_in(rules: &[String], exe: &str, port: u16, networks: i32) -> bool {
    let rules = rules.iter().map(|text| Rule::parse(text)).filter(|rule| {
        rule.is("Active", "TRUE")
            && rule.is("Dir", "In")
            && (rule.any("Protocol") || rule.is("Protocol", "6"))
            && rule.is_for(exe)
            && rule.has_port(port)
            && rule.works_in(networks)
    });
    let rules: Vec<Rule> = rules.collect();
    let has = |action| rules.iter().any(|rule| rule.is("Action", action));
    has("Allow") && !has("Block")
}

/// Asks the user for permission, with the window of Windows, and waits for the rule to be there.
pub fn ask(port: u16) -> Result<(), String> {
    const PATIENCE_MS: u32 = 20_000;
    let refused = || {
        say!(
            "Windows no agregó el permiso. Podés probar de nuevo.",
            "Windows did not add the permission. You can try again."
        )
    };
    let exe = std::env::current_exe().map_err(|_| refused())?;
    let (verb, exe) = (wide("runas"), wide(&exe.to_string_lossy()));
    let arguments = wide(&format!("{ALLOW} {port}"));
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: verb.as_ptr(),
        lpFile: exe.as_ptr(),
        lpParameters: arguments.as_ptr(),
        nShow: SW_HIDE,
        ..Default::default()
    };
    unsafe {
        if ShellExecuteExW(&mut info) == 0 || info.hProcess.is_null() {
            return Err(refused());
        }
        WaitForSingleObject(info.hProcess, PATIENCE_MS);
        CloseHandle(info.hProcess);
    }
    if state(port) == "closed" {
        return Err(refused());
    }
    Ok(())
}

/// Runs as administrator. The rule is as small as it can be: this program, this port, private
/// networks, and only from the same network or from the private one of Tailscale.
pub fn allow(port: u16) {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let program = format!("program={}", exe.display());
    let netsh = |arguments: &[&str]| {
        let _ = Command::new("netsh")
            .args(["advfirewall", "firewall"])
            .args(arguments)
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    };
    // Whoever once answered "Cancel" to Windows has a rule that blocks, and it would win.
    netsh(&["delete", "rule", "name=all", "dir=in", &program]);
    netsh(&[
        "add",
        "rule",
        "name=wattscope",
        "description=Lets phones of this network look at wattscope",
        "dir=in",
        "action=allow",
        &program,
        "protocol=TCP",
        &format!("localport={port}"),
        "profile=private",
        "remoteip=localsubnet,100.64.0.0/10",
    ]);
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = r"C:\Tools\my apps\wattscope.exe";
    const PRIVATE: i32 = 2;

    fn decides(rules: &[&str], networks: i32) -> bool {
        let rules: Vec<String> = rules.iter().map(|r| r.to_string()).collect();
        lets_in(&rules, EXE, 8797, networks)
    }

    #[test]
    fn without_a_rule_of_its_own_nobody_comes_in() {
        let others = [
            r"v2.33|Action=Allow|Active=TRUE|Dir=In|Protocol=6|App=C:\other.exe|Name=Other|",
            r"v2.33|Action=Allow|Active=TRUE|Dir=In|Protocol=6|LPort=8787|Name=Another port|",
            r"v2.33|Action=Allow|Active=TRUE|Dir=In|Svc=upnphost|Name=A service|",
            r"v2.33|Action=Allow|Active=TRUE|Dir=In|Profile=Private|Name=Store|PFN=Microsoft.WindowsStore_8wekyb3d8bbwe|LUOwn=S-1-5-21-1|Edge=TRUE|",
            r"v2.33|Action=Allow|Active=FALSE|Dir=In|App=C:\Tools\my apps\wattscope.exe|",
            r"v2.33|Action=Allow|Active=TRUE|Dir=Out|App=C:\Tools\my apps\wattscope.exe|",
        ];
        assert!(!decides(&others, PRIVATE));
    }

    #[test]
    fn its_rule_works_in_the_networks_it_names() {
        let own = r"v2.33|Action=Allow|Active=TRUE|Dir=In|Protocol=6|Profile=Private|LPort=8797|RA4=LocalSubnet|RA4=100.64.0.0/255.192.0.0|App=c:\tools\MY APPS\wattscope.exe|Name=wattscope|";
        assert!(decides(&[own], PRIVATE) && decides(&[own], PRIVATE | PUBLIC));
        assert!(!decides(&[own], PUBLIC));
        // By range of ports, for any program and in any network.
        let range = "v2.33|Action=Allow|Active=TRUE|Dir=In|Protocol=6|LPort2_10=8000-9000|";
        assert!(decides(&[range], PUBLIC));
    }

    #[test]
    fn a_rule_that_blocks_wins() {
        let allow = r"v2.33|Action=Allow|Active=TRUE|Dir=In|App=C:\Tools\my apps\wattscope.exe|";
        let block = r"v2.33|Action=Block|Active=TRUE|Dir=In|Protocol=6|Profile=Private|App=C:\Tools\my apps\wattscope.exe|";
        assert!(!decides(&[block, allow], PRIVATE) && !decides(&[allow, block], PRIVATE));
        assert!(decides(&[allow, block], PUBLIC));
    }
}
