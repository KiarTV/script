//! Global low-level keyboard hook (WH_KEYBOARD_LL) on its own thread.
//!
//! Windows removes LL hooks that answer slowly, so the callback only does two things: on
//! `Pause` it calls the panic handler right away (safety rule: nothing can block it), and
//! every other key event goes into a channel that a second thread drains.
//!
//! Keys other programs send count like physical ones (G HUB turns G-keys into F13+, ADR
//! 0007); only our own input, marked with `OUR_MARKER`, is skipped.
//!
//! Windows drops events to a hook that answers late, and on Windows 7+ removes such a hook
//! without telling us. So the hook thread runs at top priority, the process opts out of
//! power throttling, the hook is re-installed every few seconds, and each press carries the
//! real modifier state (a missed Ctrl up must not block every other hotkey).
use engine::{Error, Result, hotkey::VK_PAUSE};
use std::sync::{
    OnceLock,
    mpsc::{Sender, channel},
};
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::Threading::{
        GetCurrentProcess, GetCurrentThread, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
        ProcessPowerThrottling, SetProcessInformation, SetThreadPriority,
        THREAD_PRIORITY_TIME_CRITICAL,
    },
    UI::{
        Input::KeyboardAndMouse::GetAsyncKeyState,
        WindowsAndMessaging::{
            CallNextHookEx, DispatchMessageW, GetMessageW, HC_ACTION, HHOOK, KBDLLHOOKSTRUCT,
            LLKHF_UP, MSG, SetTimer, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx,
            WH_KEYBOARD_LL, WM_TIMER,
        },
    },
};

/// How often the hook is re-installed, in case Windows removed it.
const REARM_MS: u32 = 5_000;
/// Left/right Shift, Ctrl, Alt and Win, as the LL hook reports them.
const MODIFIERS: [u16; 8] = [0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C];

struct Handlers {
    keys: Sender<(u16, bool)>,
    panic: Box<dyn Fn() + Send + Sync>,
}

static HANDLERS: OnceLock<Handlers> = OnceLock::new();

/// Starts the hook. `on_key(vk, down)` gets key events, physical or from other programs,
/// never our own. `on_panic` runs on the hook thread the moment `Pause` goes down.
/// Can be called once per process.
pub fn start_keyboard_hook(
    on_key: impl Fn(u16, bool) + Send + 'static,
    on_panic: impl Fn() + Send + Sync + 'static,
) -> Result<()> {
    let (tx, rx) = channel();
    HANDLERS
        .set(Handlers {
            keys: tx,
            panic: Box::new(on_panic),
        })
        .map_err(|_| Error::Input("keyboard hook is already running".to_owned()))?;

    std::thread::Builder::new()
        .name("hotkeys".to_owned())
        .spawn(move || {
            for (vk, down) in rx {
                on_key(vk, down);
            }
        })?;

    no_power_throttling();
    std::thread::Builder::new()
        .name("keyboard hook".to_owned())
        .spawn(|| {
            // SAFETY: the hook proc is a plain extern fn; the message loop runs on this thread,
            // which LL hooks require. The timer posts WM_TIMER to this thread's queue.
            unsafe {
                if let Err(e) = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL)
                {
                    tracing::warn!("hook thread priority not raised: {e}");
                }
                let mut hook = match install() {
                    Ok(h) => h,
                    Err(e) => {
                        tracing::error!("keyboard hook failed: {e}");
                        return;
                    }
                };
                SetTimer(None, 0, REARM_MS, None);
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    if msg.message == WM_TIMER {
                        // Old one off first: two hooks at once would report each key twice.
                        let _ = UnhookWindowsHookEx(hook);
                        match install() {
                            Ok(h) => hook = h,
                            Err(e) => tracing::error!("keyboard hook not re-installed: {e}"),
                        }
                        continue;
                    }
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
        })?;
    Ok(())
}

fn install() -> windows::core::Result<HHOOK> {
    // SAFETY: registers our extern fn for this thread's message loop.
    unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), None, 0) }
}

/// Windows 11 slows background apps (EcoQoS); a slow hook gets removed, so opt out.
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

/// What to report for one key event, given each key's real state just before it
/// (`is_down`). A fresh press first reports the key and every modifier as they really are,
/// so a key-up Windows skipped can't leave anything looking held.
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

/// Our own input (a macro pressing keys) must never trigger hotkeys.
fn is_ours(info: &KBDLLHOOKSTRUCT) -> bool {
    info.dwExtraInfo == crate::send::OUR_MARKER
}

unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for WH_KEYBOARD_LL with HC_ACTION, lparam points to a KBDLLHOOKSTRUCT.
        let info = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        if !is_ours(info)
            && let Some(h) = HANDLERS.get()
        {
            let down = info.flags.0 & LLKHF_UP.0 == 0;
            let vk = info.vkCode as u16;
            if vk == VK_PAUSE {
                if down {
                    (h.panic)();
                }
            } else {
                // The async state here is still from before this event (seen: a missed G1 up
                // made its next press look like auto-repeat; a missed Ctrl up blocked the rest).
                // SAFETY: plain state query.
                let is_down = |k: u16| unsafe { GetAsyncKeyState(i32::from(k)) } < 0;
                for event in events_for(vk, down, is_down) {
                    let _ = h.keys.send(event);
                }
            }
        }
    }
    // SAFETY: always pass the event on; hotkeys are never swallowed (ADR 0003).
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_marked_input_is_skipped() {
        let mut info = KBDLLHOOKSTRUCT::default();
        assert!(!is_ours(&info), "physical keys count");
        info.dwExtraInfo = 0x1234; // e.g. G HUB
        assert!(!is_ours(&info), "other programs' keys count");
        info.dwExtraInfo = crate::send::OUR_MARKER;
        assert!(is_ours(&info));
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
