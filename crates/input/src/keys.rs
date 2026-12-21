//! Global key listener: Raw Input (`WM_INPUT`) on a hidden window, on its own thread
//! (ADR 0017). It replaced a `WH_KEYBOARD_LL` hook, which went silent whenever our own
//! WebView2 window had focus (a click macro clicking into the app locked you in) and which
//! Windows removes without a word when it answers late. Raw Input is posted, not waited
//! on: nothing to time out, nothing to remove.
//!
//! The input thread only does two things: on `Pause` it calls the panic handler right away
//! (safety rule: nothing can block it), and every other key event goes into a channel that
//! a second thread drains.
//!
//! While a folder is open (ADR 0047) a `WH_KEYBOARD_LL` hook on the same thread swallows
//! its keys so the game doesn't get them, and hands them to the engine itself. It exists
//! only while there's something to swallow, so ADR 0017's troubles with hooks stay small.
//!
//! Keys other programs send count like physical ones (G HUB turns G-keys into F13+, ADR
//! 0007); only our own input, marked with `OUR_MARKER`, is skipped.
use engine::{Error, KeyBlocker, Result, hotkey::VK_PAUSE};
use std::sync::{
    OnceLock,
    atomic::{AtomicU32, AtomicU64, Ordering},
    mpsc::{Sender, channel},
};
use windows::{
    Win32::{
        Foundation::{LPARAM, LRESULT, WPARAM},
        System::Threading::{
            GetCurrentProcess, GetCurrentThreadId, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
            ProcessPowerThrottling, SetProcessInformation,
        },
        UI::{
            Input::{
                GetRawInputData, HRAWINPUT, KeyboardAndMouse::GetAsyncKeyState, RAWINPUT,
                RAWINPUTDEVICE, RAWINPUTHEADER, RAWKEYBOARD, RID_INPUT, RIDEV_INPUTSINK,
                RIM_TYPEKEYBOARD, RegisterRawInputDevices,
            },
            WindowsAndMessaging::{
                CallNextHookEx, CreateWindowExW, DispatchMessageW, GetMessageW, HC_ACTION, HHOOK,
                HWND_MESSAGE, KBDLLHOOKSTRUCT, MSG, PostThreadMessageW, RI_KEY_BREAK, RI_KEY_E0,
                SetWindowsHookExW, UnhookWindowsHookEx, WH_KEYBOARD_LL, WINDOW_EX_STYLE,
                WINDOW_STYLE, WM_APP, WM_INPUT, WM_KEYDOWN, WM_SYSKEYDOWN,
            },
        },
    },
    core::w,
};

/// Left/right Shift, Ctrl, Alt and Win.
const MODIFIERS: [u16; 8] = [0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C];

struct Handlers {
    keys: Sender<(u16, bool)>,
    panic: Box<dyn Fn() + Send + Sync>,
}

static HANDLERS: OnceLock<Handlers> = OnceLock::new();

/// Keys to swallow, one bit per VK code; read by the hook, so atomics, no locks.
static BLOCKED: [AtomicU64; 4] = [const { AtomicU64::new(0) }; 4];
/// The key input thread, which installs and removes the hook.
static INPUT_THREAD: AtomicU32 = AtomicU32::new(0);
/// Asks the key input thread to install the hook (wParam 1) or remove it (0).
const WM_HOOK: u32 = WM_APP + 1;

fn blocked(vk: u16) -> bool {
    let vk = usize::from(vk);
    vk < 256 && BLOCKED[vk / 64].load(Ordering::Relaxed) & (1 << (vk % 64)) != 0
}

/// Swallows the keys the engine names (`engine::KeyBlocker`), with a keyboard hook that
/// exists only while there are any. Needs `start_key_listener` to have run.
pub struct KeyHook;

impl KeyBlocker for KeyHook {
    fn set(&self, vks: &[u16]) {
        let mut bits = [0u64; 4];
        for &vk in vks.iter().filter(|&&vk| vk < 256 && vk != VK_PAUSE) {
            bits[usize::from(vk) / 64] |= 1 << (vk % 64);
        }
        for (slot, b) in BLOCKED.iter().zip(bits) {
            slot.store(b, Ordering::Relaxed);
        }
        let on = bits.iter().any(|&b| b != 0);
        // SAFETY: posts a plain message to our own thread; it may have ended (app closing).
        if let Err(e) = unsafe {
            PostThreadMessageW(
                INPUT_THREAD.load(Ordering::Relaxed),
                WM_HOOK,
                WPARAM(usize::from(on)),
                LPARAM(0),
            )
        } {
            tracing::warn!("key hook: {e}");
        }
    }
}

/// Swallows a blocked key and reports it to the engine itself: a key a hook swallows never
/// reaches Raw Input. Must answer fast, or Windows removes the hook (ADR 0017).
unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for HC_ACTION, lParam points at the event's KBDLLHOOKSTRUCT.
        let k = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        let vk = k.vkCode as u16;
        if k.dwExtraInfo != crate::send::OUR_MARKER && vk != VK_PAUSE && blocked(vk) {
            let msg = wparam.0 as u32;
            let down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
            if let Some(h) = HANDLERS.get() {
                let _ = h.keys.send((vk, down));
            }
            return LRESULT(1);
        }
    }
    // SAFETY: passes the event on unchanged, as hooks must.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// Starts listening. `on_key(vk, down)` gets key events, physical or from other programs,
/// never our own. `on_panic` runs on the input thread the moment `Pause` goes down.
/// Call it once per process, after the Tauri event loop exists: Windows keeps one keyboard
/// Raw Input registration per process, and ours must be the last (tao registers one too).
pub fn start_key_listener(
    on_key: impl Fn(u16, bool) + Send + 'static,
    on_panic: impl Fn() + Send + Sync + 'static,
) -> Result<()> {
    let (tx, rx) = channel();
    HANDLERS
        .set(Handlers {
            keys: tx,
            panic: Box::new(on_panic),
        })
        .map_err(|_| Error::Input("key listener is already running".to_owned()))?;

    std::thread::Builder::new()
        .name("hotkeys".to_owned())
        .spawn(move || {
            for (vk, down) in rx {
                on_key(vk, down);
            }
        })?;

    no_power_throttling();
    let (ready_tx, ready) = channel();
    std::thread::Builder::new()
        .name("key input".to_owned())
        .spawn(move || {
            // SAFETY: a message-only window owned by this thread; its messages (WM_INPUT
            // among them) are pumped by the loop below.
            unsafe {
                INPUT_THREAD.store(GetCurrentThreadId(), Ordering::Relaxed);
                let started = listen_window();
                let ok = started.is_ok();
                let _ = ready_tx.send(started);
                if !ok {
                    return;
                }
                let mut hook: Option<HHOOK> = None;
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    if msg.message == WM_INPUT {
                        on_raw_input(HRAWINPUT(msg.lParam.0 as _));
                    }
                    if msg.message == WM_HOOK {
                        match (msg.wParam.0 != 0, hook) {
                            (true, None) => {
                                match SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), None, 0) {
                                    Ok(h) => hook = Some(h),
                                    Err(e) => tracing::warn!("key hook not installed: {e}"),
                                }
                            }
                            (false, Some(h)) => {
                                let _ = UnhookWindowsHookEx(h);
                                hook = None;
                            }
                            _ => {}
                        }
                    }
                    // Lets the window's default procedure free the input (Raw Input docs).
                    DispatchMessageW(&msg);
                }
            }
        })?;
    ready
        .recv()
        .map_err(|_| Error::Input("key listener thread ended".to_owned()))?
        .map_err(|e| Error::Input(format!("key listener: {e}")))
}

/// A hidden message-only window that gets every keyboard's input, focused or not.
unsafe fn listen_window() -> windows::core::Result<()> {
    // SAFETY: creates a window of the built-in STATIC class; registers it for Raw Input.
    unsafe {
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            w!("STATIC"),
            w!("macro-tool keys"),
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            None,
            None,
        )?;
        let keyboard = RAWINPUTDEVICE {
            usUsagePage: 0x01, // generic desktop
            usUsage: 0x06,     // keyboard
            dwFlags: RIDEV_INPUTSINK,
            hwndTarget: hwnd,
        };
        RegisterRawInputDevices(&[keyboard], size_of::<RAWINPUTDEVICE>() as u32)
    }
}

unsafe fn on_raw_input(handle: HRAWINPUT) {
    let mut raw = RAWINPUT::default();
    let mut size = size_of::<RAWINPUT>() as u32;
    // SAFETY: a keyboard RAWINPUT fits the buffer; anything else leaves dwType unmatched.
    let read = unsafe {
        GetRawInputData(
            handle,
            RID_INPUT,
            Some(std::ptr::from_mut(&mut raw).cast()),
            &mut size,
            size_of::<RAWINPUTHEADER>() as u32,
        )
    };
    if read == u32::MAX || raw.header.dwType != RIM_TYPEKEYBOARD.0 {
        return;
    }
    // SAFETY: dwType says the union holds keyboard data.
    let kb = unsafe { raw.data.keyboard };
    let (Some(vk), Some(h)) = (vk_of(&kb), HANDLERS.get()) else {
        return;
    };
    if kb.ExtraInformation as usize == crate::send::OUR_MARKER {
        return; // our own macro's keys never trigger hotkeys
    }
    let down = u32::from(kb.Flags) & RI_KEY_BREAK == 0;
    if vk == VK_PAUSE {
        if down {
            (h.panic)();
        }
        return;
    }
    // SAFETY: plain state query.
    let is_down = |k: u16| unsafe { GetAsyncKeyState(i32::from(k)) } < 0;
    for event in events_for(vk, down, is_down) {
        let _ = h.keys.send(event);
    }
}

/// The VK code the engine expects. Raw Input names Shift/Ctrl/Alt without a side, so the
/// side comes from the scan code or the E0 prefix. None for filler events (VK 0xFF, the
/// fake Shifts some keyboards send around arrow keys with E0).
fn vk_of(kb: &RAWKEYBOARD) -> Option<u16> {
    let e0 = u32::from(kb.Flags) & RI_KEY_E0 != 0;
    Some(match kb.VKey {
        0xFF => return None,
        0x10 if e0 => return None,
        0x10 if kb.MakeCode == 0x36 => 0xA1,
        0x10 => 0xA0,
        0x11 if e0 => 0xA3,
        0x11 => 0xA2,
        0x12 if e0 => 0xA5,
        0x12 => 0xA4,
        vk => vk,
    })
}

/// Windows 11 slows background apps (EcoQoS): late hotkeys and loose macro timing.
fn no_power_throttling() {
    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        StateMask: 0,
    };
    // SAFETY: passes a correctly sized struct for ProcessPowerThrottling.
    let r = unsafe {
        SetProcessInformation(
            GetCurrentProcess(),
            ProcessPowerThrottling,
            std::ptr::from_ref(&state).cast(),
            std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        )
    };
    if let Err(e) = r {
        tracing::warn!("power throttling still on: {e}");
    }
}

/// What to report for one key event, given each key's real state (`is_down`). A fresh
/// press first reports the key and every modifier as they really are, so a key-up we
/// never saw (e.g. released on the lock screen) can't leave anything looking held.
fn events_for(vk: u16, down: bool, is_down: impl Fn(u16) -> bool) -> Vec<(u16, bool)> {
    let mut out = Vec::new();
    if down && !is_down(vk) {
        out.push((vk, false));
        if !MODIFIERS.contains(&vk) {
            out.extend(MODIFIERS.iter().map(|&m| (m, is_down(m))));
        }
    }
    out.push((vk, down));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(vk: u16, make: u16, e0: bool) -> RAWKEYBOARD {
        RAWKEYBOARD {
            VKey: vk,
            MakeCode: make,
            Flags: if e0 { RI_KEY_E0 as u16 } else { 0 },
            ..Default::default()
        }
    }

    #[test]
    fn modifiers_get_their_side() {
        assert_eq!(vk_of(&key(0x10, 0x2A, false)), Some(0xA0), "left Shift");
        assert_eq!(vk_of(&key(0x10, 0x36, false)), Some(0xA1), "right Shift");
        assert_eq!(vk_of(&key(0x11, 0x1D, false)), Some(0xA2), "left Ctrl");
        assert_eq!(vk_of(&key(0x11, 0x1D, true)), Some(0xA3), "right Ctrl");
        assert_eq!(vk_of(&key(0x12, 0x38, true)), Some(0xA5), "AltGr");
        assert_eq!(vk_of(&key(0x7C, 0x64, false)), Some(0x7C), "F13 as is");
    }

    #[test]
    fn filler_events_are_dropped() {
        assert_eq!(vk_of(&key(0xFF, 0, false)), None);
        assert_eq!(
            vk_of(&key(0x10, 0x2A, true)),
            None,
            "fake Shift around arrows"
        );
    }

    #[test]
    fn a_missed_ctrl_up_heals_on_the_next_press() {
        let mut state = engine::hotkey::HotkeyState::default();
        let _ = state.update(0xA2, true); // Ctrl down, its up never reached us
        // F13 pressed fresh, Ctrl really up: F13 must match with no modifiers.
        let mut mods = None;
        for (vk, down) in events_for(0x7C, true, |_| false) {
            mods = state.update(vk, down);
        }
        assert_eq!(mods, Some(engine::hotkey::Mods::default()));
    }

    #[test]
    fn a_held_key_repeating_adds_nothing() {
        assert_eq!(events_for(0x41, true, |_| true), vec![(0x41, true)]);
        assert_eq!(events_for(0x41, false, |_| true), vec![(0x41, false)]);
    }
}
