//! Which program is in front: foreground window → process id → exe name.
use engine::Foreground;
use std::sync::{Mutex, PoisonError};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

/// Remembers the last front process, so loops asking every 10 ms read the process list only
/// when another program comes to the front.
#[derive(Default)]
pub struct ForegroundWindow(Mutex<(u32, Option<String>)>);

impl Foreground for ForegroundWindow {
    fn process_name(&self) -> Option<String> {
        let mut pid = 0u32;
        // SAFETY: plain Win32 calls with a valid out-pointer.
        unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid)) };
        if pid == 0 {
            return None;
        }
        let mut last = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if last.0 != pid {
            // The process list, not OpenProcess: games with anti-cheat (ROB RUN) refuse that.
            *last = (pid, vision::capture::process_names().remove(&pid));
        }
        last.1.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn foreground_does_not_panic() {
        // Headless CI may have no foreground window; it just must not crash.
        let _ = ForegroundWindow::default().process_name();
    }

    #[test]
    fn process_list_has_this_test() {
        let me = vision::capture::process_names().remove(&std::process::id());
        assert!(me.is_some_and(|n| n.ends_with(".exe")));
    }
}
