//! Global low-level keyboard hook (WH_KEYBOARD_LL) on its own thread.
//!
//! Windows removes LL hooks that answer slowly, so the callback only does two things: on
//! `Pause` it calls the panic handler right away (safety rule: nothing can block it), and
//! every other key event goes into a channel that a second thread drains.
//!
//! Keys other programs send count like physical ones (G HUB turns G-keys into F13+, ADR
//! 0007); only our own input, marked with `OUR_MARKER`, is skipped.
use engine::{Error, Result, hotkey::VK_PAUSE};
use std::sync::{
    OnceLock,
    mpsc::{Sender, channel},
};
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    UI::{
        Input::KeyboardAndMouse::GetAsyncKeyState,
        WindowsAndMessaging::{
            CallNextHookEx, DispatchMessageW, GetMessageW, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_UP,
            MSG, SetWindowsHookExW, TranslateMessage, WH_KEYBOARD_LL,
        },
    },
};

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

    std::thread::Builder::new()
        .name("keyboard hook".to_owned())
        .spawn(|| {
            // SAFETY: the hook proc is a plain extern fn; the message loop runs on this thread,
            // which LL hooks require.
            unsafe {
                if let Err(e) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), None, 0) {
                    tracing::error!("keyboard hook failed: {e}");
                    return;
                }
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
        })?;
    Ok(())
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
                // Windows sometimes skips this hook, so a key-up can go missing (seen with G1)
                // and the key would look held, its next press taken for auto-repeat. The async
                // state here is still from before this event: up means a fresh press, say so first.
                // SAFETY: plain state query.
                if down && unsafe { GetAsyncKeyState(i32::from(vk)) } >= 0 {
                    let _ = h.keys.send((vk, false));
                }
                let _ = h.keys.send((vk, down));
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
}
