//! Input simulation through `enigo` (SendInput on Windows).
use engine::{Button, Error, InputBackend, Press, Result};
use enigo::{Coordinate, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use std::sync::Mutex;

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

    fn type_text(&self, text: &str) -> Result<()> {
        self.with(|e| e.text(text))
    }
}
