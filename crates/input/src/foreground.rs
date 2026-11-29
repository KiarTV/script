//! Which program is in front: foreground window → process id → exe name.
use engine::Foreground;
use windows::{
    Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
            QueryFullProcessImageNameW,
        },
        UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    },
    core::PWSTR,
};

pub struct ForegroundWindow;

impl Foreground for ForegroundWindow {
    fn process_name(&self) -> Option<String> {
        // SAFETY: plain Win32 calls with valid out-pointers; the process handle is closed below.
        unsafe {
            let hwnd = GetForegroundWindow();
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 {
                return None;
            }
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            );
            let _ = CloseHandle(process);
            ok.ok()?;
            exe_name(&String::from_utf16_lossy(&buf[..len as usize]))
        }
    }
}

/// "C:\Games\Roblox\RobloxPlayerBeta.exe" → "RobloxPlayerBeta.exe".
fn exe_name(path: &str) -> Option<String> {
    path.rsplit(['\\', '/'])
        .next()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exe_name_from_path() {
        assert_eq!(
            exe_name(r"C:\Games\Roblox\RobloxPlayerBeta.exe").as_deref(),
            Some("RobloxPlayerBeta.exe")
        );
        assert_eq!(exe_name("notepad.exe").as_deref(), Some("notepad.exe"));
        assert_eq!(exe_name(r"C:\dir\"), None);
    }

    #[test]
    fn foreground_does_not_panic() {
        // Headless CI may have no foreground window; it just must not crash.
        let _ = ForegroundWindow.process_name();
    }
}
