//! Windows implementations of the engine's platform traits, plus the global key listener.

mod foreground;
mod ghub_bank;
mod ghub_keys;
mod keys;
mod send;

pub use foreground::ForegroundWindow;
pub use ghub_bank::watch_ghub_bank;
pub use ghub_keys::set_ghub_gkeys;
pub use keys::start_key_listener;
pub use send::EnigoInput;
