//! Windows implementations of the engine's platform traits, plus the keyboard hook.

mod foreground;
mod ghub_bank;
mod ghub_keys;
mod hook;
mod send;

pub use foreground::ForegroundWindow;
pub use ghub_bank::watch_ghub_bank;
pub use ghub_keys::set_ghub_gkeys;
pub use hook::start_keyboard_hook;
pub use send::EnigoInput;
