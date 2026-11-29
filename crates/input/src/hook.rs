//! Global low-level keyboard hook (WH_KEYBOARD_LL) on its own thread.
//!
//! Windows removes LL hooks that answer slowly, so the callback only does two things: on
//! `Pause` it calls the panic handler right away (safety rule: nothing can block it), and
//! every other physical key event goes into a channel that a second thread drains.
use engine::{Error, Result, hotkey::VK_PAUSE};
use std::sync::{
    OnceLock,
    mpsc::{Sender, channel},
};
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_INJECTED,
        LLKHF_UP, MSG, SetWindowsHookExW, TranslateMessage, WH_KEYBOARD_LL,
    },
};

struct Handlers {
    keys: Sender<(u16, bool)>,
    panic: Box<dyn Fn() + Send + Sync>,
}

static HANDLERS: OnceLock<Handlers> = OnceLock::new();

/// Starts the hook. `on_key(vk, down)` gets physical key events (never our own injected
/// ones). `on_panic` runs on the hook thread the moment `Pause` goes down.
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

unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for WH_KEYBOARD_LL with HC_ACTION, lparam points to a KBDLLHOOKSTRUCT.
        let info = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        let injected = info.flags.0 & LLKHF_INJECTED.0 != 0;
        if !injected && let Some(h) = HANDLERS.get() {
            let down = info.flags.0 & LLKHF_UP.0 == 0;
            let vk = info.vkCode as u16;
            if vk == VK_PAUSE {
                if down {
                    (h.panic)();
                }
            } else {
                let _ = h.keys.send((vk, down));
            }
        }
    }
    // SAFETY: always pass the event on; hotkeys are never swallowed (ADR 0003).
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
