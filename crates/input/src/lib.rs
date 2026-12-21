//! Windows implementations of the engine's platform traits, plus the global key listener.

mod foreground;
mod keys;
mod send;

pub use foreground::ForegroundWindow;
pub use keys::{KeyHook, start_key_listener};
pub use send::EnigoInput;
