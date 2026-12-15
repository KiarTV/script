//! Window capture with Windows Graphics Capture (ADR 0004): one session per window keeps
//! its latest frame; `grab` returns that frame cropped to the client area.
use crate::{Error, Result};
use image::RgbaImage;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, PoisonError},
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::{
        Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute},
        Gdi::ClientToScreen,
    },
    UI::WindowsAndMessaging::GetClientRect,
};
use windows_capture::{
    capture::{CaptureControl, Context, GraphicsCaptureApiHandler},
    frame::Frame,
    graphics_capture_api::InternalCaptureControl,
    settings::{
        ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
        MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
    },
    window::Window,
};

/// Which window to capture.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// The first visible window of this program (e.g. "RobloxPlayerBeta.exe").
    Process(String),
    /// Whatever window is in front.
    Foreground,
}

/// A captured client area. `origin` is its top-left corner on screen, for clicking.
pub struct Captured {
    pub image: RgbaImage,
    pub origin: (i32, i32),
}

pub trait CaptureBackend: Send + Sync + 'static {
    fn grab(&self, target: &Target) -> Result<Captured>;
}

type Latest = Arc<Mutex<Option<RgbaImage>>>;
type BoxError = Box<dyn std::error::Error + Send + Sync>;

struct Session {
    latest: Latest,
    control: CaptureControl<Handler, BoxError>,
}

#[derive(Default)]
pub struct WgcCapture {
    sessions: Mutex<HashMap<isize, Session>>,
}

/// How long `grab` waits for a new session's first frame.
const FIRST_FRAME: Duration = Duration::from_millis(1500);

impl CaptureBackend for WgcCapture {
    fn grab(&self, target: &Target) -> Result<Captured> {
        let window = find_window(target)?;
        let hwnd = HWND(window.as_raw_hwnd());
        let latest = {
            let mut sessions = self.sessions.lock().unwrap_or_else(PoisonError::into_inner);
            let key = hwnd.0 as isize;
            if sessions.get(&key).is_none_or(|s| s.control.is_finished()) {
                sessions.insert(key, start_session(window)?);
            }
            sessions
                .get(&key)
                .map(|s| s.latest.clone())
                .ok_or_else(|| Error::Capture("session lost".into()))?
        };

        let start = Instant::now();
        let frame = loop {
            if let Some(f) = latest
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
            {
                break f;
            }
            if start.elapsed() > FIRST_FRAME {
                return Err(Error::Capture(
                    "the window sent no picture (is it minimized?)".into(),
                ));
            }
            std::thread::sleep(Duration::from_millis(5));
        };
        crop_to_client(hwnd, frame)
    }
}

fn find_window(target: &Target) -> Result<Window> {
    match target {
        Target::Foreground => {
            Window::foreground().map_err(|e| Error::NoWindow(format!("the front window ({e})")))
        }
        Target::Process(name) => {
            let exes = process_names();
            Window::enumerate()
                .map_err(|e| Error::Capture(e.to_string()))?
                .into_iter()
                .find(|w| {
                    w.process_id()
                        .ok()
                        .and_then(|p| exes.get(&p))
                        .is_some_and(|p| p.eq_ignore_ascii_case(name))
                })
                .ok_or_else(|| Error::NoWindow(name.clone()))
        }
    }
}

/// Process id → exe name ("ROB RUN.exe") from the system's process list. Unlike opening
/// the process (what `Window::process_name` does), this also works for games whose
/// anti-cheat refuses that, so they can be picked and matched.
pub fn process_names() -> HashMap<u32, String> {
    use windows::Win32::{
        Foundation::CloseHandle,
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
            TH32CS_SNAPPROCESS,
        },
    };
    let mut names = HashMap::new();
    // SAFETY: a snapshot handle we close below and an entry with dwSize set, as the API asks.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return names;
        };
        let mut e = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snap, &mut e).is_ok();
        while more {
            let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(260);
            names.insert(
                e.th32ProcessID,
                String::from_utf16_lossy(&e.szExeFile[..len]),
            );
            more = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    names
}

/// Windows' own shell windows: never what a macro is for, so the picker leaves them out.
const SHELL: &[&str] = &[
    "explorer.exe",
    "TextInputHost.exe",
    "ApplicationFrameHost.exe",
    "SystemSettings.exe",
];

/// A program with a window, for picking "Only in window".
#[derive(Debug, serde::Serialize)]
pub struct Program {
    /// The exe name `Target::Process` and "Only in window" match on.
    pub exe: String,
    /// Its window's title, to recognise it by.
    pub title: String,
}

/// Programs with a capturable window now: sorted, once each, this app and the Windows
/// shell left out.
pub fn window_programs() -> Result<Vec<Program>> {
    let me = std::process::id();
    let exes = process_names();
    let mut programs: Vec<Program> = Window::enumerate()
        .map_err(|e| Error::Capture(e.to_string()))?
        .into_iter()
        .filter_map(|w| {
            let pid = w.process_id().ok().filter(|&p| p != me)?;
            let exe = exes.get(&pid)?.clone();
            let title = w.title().unwrap_or_default();
            Some(Program { exe, title })
        })
        .filter(|p| !SHELL.iter().any(|s| s.eq_ignore_ascii_case(&p.exe)))
        .collect();
    programs.sort_by_key(|p| p.exe.to_lowercase());
    programs.dedup_by(|a, b| a.exe.eq_ignore_ascii_case(&b.exe));
    Ok(programs)
}

fn start_session(window: Window) -> Result<Session> {
    let latest: Latest = Arc::default();
    let settings = Settings::new(
        window,
        CursorCaptureSettings::WithoutCursor,
        DrawBorderSettings::WithoutBorder,
        SecondaryWindowSettings::Default,
        MinimumUpdateIntervalSettings::Default,
        DirtyRegionSettings::Default,
        ColorFormat::Rgba8,
        latest.clone(),
    );
    let control =
        Handler::start_free_threaded(settings).map_err(|e| Error::Capture(e.to_string()))?;
    Ok(Session { latest, control })
}

struct Handler {
    latest: Latest,
    packed: Vec<u8>,
}

impl GraphicsCaptureApiHandler for Handler {
    type Flags = Latest;
    type Error = BoxError;

    fn new(ctx: Context<Self::Flags>) -> std::result::Result<Self, Self::Error> {
        Ok(Self {
            latest: ctx.flags,
            packed: Vec::new(),
        })
    }

    fn on_frame_arrived(
        &mut self,
        frame: &mut Frame,
        _: InternalCaptureControl,
    ) -> std::result::Result<(), Self::Error> {
        let buffer = frame.buffer()?;
        let (w, h) = (buffer.width(), buffer.height());
        let bytes = buffer.as_nopadding_buffer(&mut self.packed).to_vec();
        if let Some(img) = RgbaImage::from_raw(w, h, bytes) {
            *self.latest.lock().unwrap_or_else(PoisonError::into_inner) = Some(img);
        }
        Ok(())
    }
}

/// WGC captures the whole window (title bar and borders). Areas are fractions of the
/// client area, so cut the frame down to it.
fn crop_to_client(hwnd: HWND, frame: RgbaImage) -> Result<Captured> {
    let mut bounds = RECT::default();
    let mut client = RECT::default();
    let mut origin = POINT::default();
    // SAFETY: plain Win32 queries on a window handle with valid out-pointers.
    unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&raw mut bounds).cast(),
            size_of::<RECT>() as u32,
        )
        .map_err(|e| Error::Capture(e.to_string()))?;
        GetClientRect(hwnd, &mut client).map_err(|e| Error::Capture(e.to_string()))?;
        if !ClientToScreen(hwnd, &mut origin).as_bool() {
            return Err(Error::Capture("window position unknown".into()));
        }
    }
    let dx = (origin.x - bounds.left).max(0) as u32;
    let dy = (origin.y - bounds.top).max(0) as u32;
    let w = (client.right as u32).min(frame.width().saturating_sub(dx));
    let h = (client.bottom as u32).min(frame.height().saturating_sub(dy));
    if w == 0 || h == 0 {
        return Err(Error::Capture(
            "the window has no visible area (is it minimized?)".into(),
        ));
    }
    let image = image::imageops::crop_imm(&frame, dx, dy, w, h).to_image();
    Ok(Captured {
        image,
        origin: (origin.x, origin.y),
    })
}
