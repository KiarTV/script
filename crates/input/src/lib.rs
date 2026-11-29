//! Windows implementations of the engine's platform traits, plus the keyboard hook.

mod foreground;
mod hook;
mod send;

pub use foreground::ForegroundWindow;
pub use hook::start_keyboard_hook;
pub use send::EnigoInput;
