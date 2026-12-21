//! Keyboard lighting through the Logitech LED SDK that ships with G HUB (PLAN.md Phase 3).
//!
//! The SDK DLL is loaded from the G HUB install at first use, so nothing is bundled. No
//! G HUB, no DLL or no device = every call does nothing (ADR 0005).
use engine::{LightingBackend, hotkey::vk_from_name, light::g_key};
use std::{
    collections::HashMap,
    ffi::{CStr, c_char},
    os::windows::ffi::OsStrExt,
    path::PathBuf,
    sync::{Mutex, PoisonError},
};
use windows::{
    Win32::{
        Foundation::HMODULE,
        System::LibraryLoader::{GetProcAddress, LOAD_WITH_ALTERED_SEARCH_PATH, LoadLibraryExW},
        UI::Input::KeyboardAndMouse::{MAPVK_VK_TO_VSC_EX, MapVirtualKeyW},
    },
    core::{PCSTR, PCWSTR},
};

/// `LogitechLEDLib.h` KeyName values: scan codes (+0x100 when extended), G-keys apart.
const G_1: i32 = 0xFFF1;
const G_LOGO: i32 = 0xFFFF1;
const PAUSE_BREAK: i32 = 0x145;
const VK_PAUSE: u16 = 0x13;

struct Sdk {
    init: unsafe extern "C" fn(*const c_char) -> bool,
    set: unsafe extern "C" fn(i32, i32, i32, i32) -> bool,
    /// Key, start r/g/b %, end r/g/b %, ms per pulse, forever.
    pulse: unsafe extern "C" fn(i32, i32, i32, i32, i32, i32, i32, i32, bool) -> bool,
    stop_key: unsafe extern "C" fn(i32) -> bool,
    shutdown: unsafe extern "C" fn(),
}

/// What a key shows: SDK percentages, and whether it pulses.
type Look = ((i32, i32, i32), bool);

#[derive(Default)]
struct State {
    /// None = not loaded yet; Some(None) = not on this PC.
    sdk: Option<Option<Sdk>>,
    /// Keys we lit. While empty the SDK is shut down, so G HUB shows its own lighting.
    lit: HashMap<i32, Look>,
}

#[derive(Default)]
pub struct Logitech(Mutex<State>);

fn pct(c: u8) -> i32 {
    (i32::from(c) * 100 + 127) / 255
}

/// SAFETY: `sdk` comes from the DLL, which stays loaded for the whole process.
unsafe fn show(sdk: &Sdk, code: i32, ((r, g, b), pulse): Look) -> bool {
    unsafe {
        if pulse {
            // Full colour down to a fifth and back, once a second, until cleared.
            (sdk.pulse)(code, r, g, b, r / 5, g / 5, b / 5, 1000, true)
        } else {
            (sdk.set)(code, r, g, b)
        }
    }
}

impl Logitech {
    /// Takes the key over (starting the SDK for the first one) and shows `look` on it.
    fn take(&self, key: &str, (r, g, b): (u8, u8, u8), pulse: bool) {
        let Some(code) = key_code(key) else { return };
        let look = ((pct(r), pct(g), pct(b)), pulse);
        let mut st = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let State { sdk, lit } = &mut *st;
        let Some(sdk) = sdk.get_or_insert_with(load) else {
            return;
        };
        // SAFETY: as in `show`.
        unsafe {
            if lit.is_empty() && !(sdk.init)(c"Macro tool".as_ptr()) {
                tracing::debug!("Logitech LED SDK did not start (is G HUB running?)");
                return;
            }
            if lit.insert(code, look).is_some() {
                (sdk.stop_key)(code); // a pulse would keep overriding the new colour
            }
            if !show(sdk, code, look) {
                tracing::debug!("Logitech LED SDK did not light {key}");
            }
        }
    }
}

impl LightingBackend for Logitech {
    fn set(&self, key: &str, rgb: (u8, u8, u8)) {
        self.take(key, rgb, false);
    }

    fn pulse(&self, key: &str, rgb: (u8, u8, u8)) {
        self.take(key, rgb, true);
    }

    /// The SDK can't give one key back: its "restore" only knows colours the SDK set, so
    /// the key went dark. Shutting down hands every key back to G HUB's profile; the keys
    /// still lit are then lit again.
    fn clear(&self, key: &str) {
        let Some(code) = key_code(key) else { return };
        let mut st = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let State { sdk, lit } = &mut *st;
        let Some(Some(sdk)) = sdk else { return };
        if lit.remove(&code).is_none() {
            return;
        }
        // SAFETY: as in `show`.
        unsafe {
            (sdk.stop_key)(code);
            (sdk.shutdown)();
            if lit.is_empty() {
                return;
            }
            if !(sdk.init)(c"Macro tool".as_ptr()) {
                tracing::debug!("Logitech LED SDK did not restart");
                lit.clear();
                return;
            }
            for (&code, &look) in lit.iter() {
                show(sdk, code, look);
            }
        }
    }
}

impl Drop for Logitech {
    fn drop(&mut self) {
        let st = self.0.get_mut().unwrap_or_else(PoisonError::into_inner);
        if let Some(Some(sdk)) = &st.sdk
            && !st.lit.is_empty()
        {
            // SAFETY: as in `take`.
            unsafe { (sdk.shutdown)() };
        }
    }
}

/// Key name → SDK KeyName code.
fn key_code(name: &str) -> Option<i32> {
    if let Some(n) = g_key(name) {
        return Some(G_1 + i32::from(n) - 1);
    }
    if name.trim().eq_ignore_ascii_case("logo") {
        return Some(G_LOGO);
    }
    let vk = vk_from_name(name)?;
    if vk == VK_PAUSE {
        return Some(PAUSE_BREAK); // MapVirtualKey gives Pause's odd E1 sequence
    }
    // SAFETY: plain lookup, no pointers.
    let sc = unsafe { MapVirtualKeyW(u32::from(vk), MAPVK_VK_TO_VSC_EX) };
    // The nav cluster shares scan codes with the numpad; the SDK wants the extended one.
    let nav = matches!(vk, 0x21..=0x28 | 0x2D | 0x2E);
    match sc {
        0 => None,
        _ if nav || sc & 0xFF00 == 0xE000 => Some(0x100 | (sc & 0xFF) as i32),
        _ => Some(sc as i32),
    }
}

fn dll_path() -> Option<PathBuf> {
    let dir = std::env::var_os("ProgramFiles")?;
    let path = PathBuf::from(dir).join(r"LGHUB\sdks\sdk_legacy_led_x64.dll");
    path.is_file().then_some(path)
}

fn load() -> Option<Sdk> {
    let path = dll_path()?;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: `wide` is a NUL-terminated absolute path. Never freed: lives with the process.
    let lib = unsafe { LoadLibraryExW(PCWSTR(wide.as_ptr()), None, LOAD_WITH_ALTERED_SEARCH_PATH) }
        .inspect_err(|e| tracing::warn!("Logitech LED SDK not loaded: {e}"))
        .ok()?;
    // SAFETY: the signatures match LogitechLEDLib.h (x64 has one calling convention).
    let sdk = unsafe {
        Sdk {
            init: proc(lib, c"LogiLedInitWithName")?,
            set: proc(lib, c"LogiLedSetLightingForKeyWithKeyName")?,
            pulse: proc(lib, c"LogiLedPulseSingleKey")?,
            stop_key: proc(lib, c"LogiLedStopEffectsOnKey")?,
            shutdown: proc(lib, c"LogiLedShutdown")?,
        }
    };
    tracing::info!("Logitech LED SDK loaded from {}", path.display());
    Some(sdk)
}

/// # Safety
/// `T` must be the export's real function pointer type.
unsafe fn proc<T: Copy>(lib: HMODULE, name: &CStr) -> Option<T> {
    // SAFETY: `name` is NUL-terminated; the caller vouches for `T`.
    unsafe {
        let f = GetProcAddress(lib, PCSTR(name.as_ptr().cast()))?;
        Some(std::mem::transmute_copy(&f))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_codes_match_the_sdk_header() {
        assert_eq!(key_code("G1"), Some(0xFFF1));
        assert_eq!(key_code("g9"), Some(0xFFF9));
        assert_eq!(key_code("Logo"), Some(0xFFFF1));
        assert_eq!(key_code("Esc"), Some(0x01));
        assert_eq!(key_code("F8"), Some(0x42));
        assert_eq!(key_code("A"), Some(0x1E));
        assert_eq!(key_code("Up"), Some(0x148));
        assert_eq!(key_code("Insert"), Some(0x152));
        assert_eq!(key_code("Pause"), Some(0x145));
        assert_eq!(key_code("Nope"), None);
    }

    #[test]
    fn missing_sdk_is_a_silent_no_op() {
        let l = Logitech(Mutex::new(State {
            sdk: Some(None),
            lit: HashMap::new(),
        }));
        l.set("G1", (255, 0, 0));
        l.pulse("G2", (255, 0, 0));
        l.clear("G1");
    }

    /// Real G910: `cargo test -p lighting -- --ignored --nocapture`, watch G1.
    #[test]
    #[ignore = "needs G HUB and a Logitech RGB keyboard"]
    fn lights_g1_on_real_hardware() {
        let l = Logitech::default();
        l.pulse("G1", (0x2B, 0x59, 0xFF));
        l.set("F8", (0xFF, 0xE1, 0x4D));
        std::thread::sleep(std::time::Duration::from_secs(3));
        l.clear("F8");
        std::thread::sleep(std::time::Duration::from_secs(2));
        l.clear("G1");
        assert!(
            matches!(l.0.lock().unwrap().sdk, Some(Some(_))),
            "SDK not found"
        );
    }
}
