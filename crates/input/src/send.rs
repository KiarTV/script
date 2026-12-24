//! Input simulation through `enigo` (SendInput on Windows).
use engine::{Button, Error, InputBackend, Press, Result};
use enigo::{Coordinate, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use std::sync::Mutex;
use windows::Win32::Media::{TIMERR_NOERROR, timeBeginPeriod, timeEndPeriod};
use windows::Win32::System::Threading::{
    GetCurrentProcess, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
    PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, PROCESS_POWER_THROTTLING_STATE,
    ProcessPowerThrottling, SetProcessInformation,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{VK_RETURN, VK_TAB, VkKeyScanW};

/// Stamped into `dwExtraInfo` of every event we send, so the keyboard hook can skip our
/// own input but still see keys other programs send (G HUB turning G-keys into F13+).
pub(crate) const OUR_MARKER: usize = 0x4D54_4F4F; // "MTOO"

pub struct EnigoInput {
    enigo: Mutex<Enigo>,
}

impl EnigoInput {
    pub fn new() -> Result<Self> {
        let settings = Settings {
            windows_dw_extra_info: Some(OUR_MARKER),
            ..Settings::default()
        };
        let enigo = Enigo::new(&settings).map_err(|e| Error::Input(e.to_string()))?;
        keep_timer_in_background();
        Ok(Self {
            enigo: Mutex::new(enigo),
        })
    }

    fn with<T>(&self, f: impl FnOnce(&mut Enigo) -> enigo::InputResult<T>) -> Result<T> {
        let mut enigo = self
            .enigo
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        f(&mut enigo).map_err(|e| Error::Input(e.to_string()))
    }
}

/// Windows 11 ignores a hidden or minimized app's 1 ms timer, and Macro tool sits in the
/// tray while the game is in front. This keeps it.
fn keep_timer_in_background() {
    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION,
        StateMask: 0,
    };
    // SAFETY: `state` lives through the call and its size is passed.
    let r = unsafe {
        SetProcessInformation(
            GetCurrentProcess(),
            ProcessPowerThrottling,
            std::ptr::from_ref(&state).cast(),
            std::mem::size_of_val(&state) as u32,
        )
    };
    // Older Windows doesn't know it, and doesn't need it.
    if let Err(e) = r {
        tracing::debug!("timer power throttling not changed: {e}");
    }
}

fn direction(p: Press) -> Direction {
    match p {
        Press::Down => Direction::Press,
        Press::Up => Direction::Release,
        Press::Tap => Direction::Click,
    }
}

impl InputBackend for EnigoInput {
    fn move_to(&self, x: i32, y: i32) -> Result<()> {
        self.with(|e| e.move_mouse(x, y, Coordinate::Abs))
    }

    fn button(&self, button: Button, press: Press) -> Result<()> {
        let b = match button {
            Button::Left => enigo::Button::Left,
            Button::Right => enigo::Button::Right,
        };
        self.with(|e| e.button(b, direction(press)))
    }

    fn key(&self, vk: u16, press: Press) -> Result<()> {
        // On Windows, Key::Other takes a virtual-key code.
        self.with(|e| e.key(Key::Other(u32::from(vk)), direction(press)))
    }

    fn fine_timer(&self, on: bool) {
        // SAFETY: plain calls; begin and end are paired by the engine.
        let r = unsafe {
            if on {
                timeBeginPeriod(1)
            } else {
                timeEndPeriod(1)
            }
        };
        if r != TIMERR_NOERROR {
            tracing::warn!("1 ms timer ({on}) failed: {r}");
        }
    }

    fn type_text(&self, text: &str, as_text: bool) -> Result<()> {
        if as_text {
            return self.with(|e| e.text(text));
        }
        // Real key presses, like typing on the keyboard: games that read keys directly (ARK
        // and other Unreal games) misread the Unicode packets enigo's text() sends.
        self.with(|e| {
            for c in text.chars() {
                match key_for(c) {
                    Some((vk, mods)) => tap_with(e, vk, mods)?,
                    // '\r' of a "\r\n" pair: the '\n' already pressed Enter.
                    None if c == '\r' => {}
                    // No key for it on this layout (emoji, other scripts): send it as text.
                    None => e.text(c.encode_utf8(&mut [0; 4]))?,
                }
            }
            Ok(())
        })
    }
}

/// Shift, Ctrl and Alt bits as `VkKeyScanW` returns them (Ctrl+Alt is AltGr, e.g. '@' on QWERTZ).
const SHIFT: u8 = 1;
const CTRL: u8 = 2;
const ALT: u8 = 4;

/// The virtual key and modifiers that type `c` on the current keyboard layout.
fn key_for(c: char) -> Option<(u16, u8)> {
    match c {
        '\n' => return Some((VK_RETURN.0, 0)),
        '\t' => return Some((VK_TAB.0, 0)),
        '\r' => return None,
        _ => {}
    }
    let mut buf = [0u16; 2];
    let [unit] = c.encode_utf16(&mut buf) else {
        return None;
    };
    // SAFETY: plain lookup in the thread's keyboard layout; no pointers.
    let r = unsafe { VkKeyScanW(*unit) };
    if r == -1 {
        return None;
    }
    let [vk, mods] = r.to_le_bytes();
    Some((u16::from(vk), mods))
}

fn tap_with(e: &mut Enigo, vk: u16, mods: u8) -> enigo::InputResult<()> {
    let held: Vec<Key> = [(SHIFT, Key::Shift), (CTRL, Key::Control), (ALT, Key::Alt)]
        .into_iter()
        .filter(|(bit, _)| mods & bit != 0)
        .map(|(_, k)| k)
        .collect();
    let mut result = Ok(());
    for k in &held {
        result = result.and(e.key(*k, Direction::Press));
    }
    result = result.and(e.key(Key::Other(u32::from(vk)), Direction::Click));
    // Always let go of the modifiers, even after a failed press.
    for k in held.iter().rev() {
        result = result.and(e.key(*k, Direction::Release));
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn characters_map_to_real_keys_with_their_modifiers() {
        assert_eq!(key_for('a'), Some((u16::from(b'A'), 0)));
        assert_eq!(key_for('A'), Some((u16::from(b'A'), SHIFT)));
        assert_eq!(key_for('5'), Some((u16::from(b'5'), 0)));
        assert_eq!(key_for('\n'), Some((VK_RETURN.0, 0)));
        assert_eq!(key_for('\r'), None);
        assert_eq!(key_for('😀'), None);
    }
}
