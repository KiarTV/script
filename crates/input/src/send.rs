//! Input simulation through `enigo` (SendInput on Windows).
use engine::{Error, InputBackend, MouseButton, Result};
use enigo::{Button, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use std::sync::Mutex;

pub struct EnigoInput {
    enigo: Mutex<Enigo>,
}

impl EnigoInput {
    pub fn new() -> Result<Self> {
        let enigo = Enigo::new(&Settings::default()).map_err(|e| Error::Input(e.to_string()))?;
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

impl InputBackend for EnigoInput {
    fn click(&self, button: MouseButton) -> Result<()> {
        let b = match button {
            MouseButton::Left => Button::Left,
            MouseButton::Right => Button::Right,
        };
        self.with(|e| e.button(b, Direction::Click))
    }

    fn key_tap(&self, vk: u16) -> Result<()> {
        // On Windows, Key::Other takes a virtual-key code.
        self.with(|e| e.key(Key::Other(u32::from(vk)), Direction::Click))
    }

    fn type_text(&self, text: &str) -> Result<()> {
        self.with(|e| e.text(text))
    }
}
