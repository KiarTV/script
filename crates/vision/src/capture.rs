//! Window capture with Windows Graphics Capture (ADR 0004): one session per window keeps
//! its latest frame; `grab` returns that frame cropped to the client area.
use crate::{Error, PxRect, Result};
use image::RgbaImage;
use std::{
    collections::HashMap,
    sync::{Arc, Condvar, Mutex, PoisonError},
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

/// The colours at a few spots of one frame (ADR 0046).
pub struct Sample {
    /// Grows with every new frame; pass it back to wait for the next one.
    pub frame: u64,
    pub colors: Vec<[u8; 3]>,
    /// Client area size and screen origin, for clicks.
    pub size: (u32, u32),
    pub origin: (i32, i32),
}

pub trait CaptureBackend: Send + Sync + 'static {
    fn grab(&self, target: &Target) -> Result<Captured>;

    /// The colours at `spots` (window fractions) in the first frame newer than `after`,
    /// without copying the frame. Waits up to `timeout` for one; `None` if none came.
    /// The default takes a whole `grab` and counts every call as a new frame.
    fn sample(
        &self,
        target: &Target,
        spots: &[(f32, f32)],
        after: u64,
        _timeout: Duration,
    ) -> Result<Option<Sample>> {
        let c = self.grab(target)?;
        let (w, h) = c.image.dimensions();
        let colors = spots
            .iter()
            .map(|&(x, y)| {
                let p = c.image.get_pixel(px(x, w), px(y, h)).0;
                [p[0], p[1], p[2]]
            })
            .collect();
        Ok(Some(Sample {
            frame: after + 1,
            colors,
            size: (w, h),
            origin: c.origin,
        }))
    }
}

/// A window fraction → the pixel it falls on.
pub fn px(f: f32, size: u32) -> u32 {
    ((f.clamp(0.0, 1.0) * size as f32) as u32).min(size.saturating_sub(1))
}

/// The newest frame and its number; `new` wakes `sample` when one arrives.
#[derive(Default)]
struct Frames {
    latest: Mutex<(u64, Option<RgbaImage>)>,
    new: Condvar,
}

type Latest = Arc<Frames>;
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
        let (hwnd, latest) = self.session(target)?;
        let start = Instant::now();
        let frame = loop {
            if let Some(f) = lock(&latest.latest).1.clone() {
                break f;
            }
            if start.elapsed() > FIRST_FRAME {
                return Err(no_picture());
            }
            std::thread::sleep(Duration::from_millis(5));
        };
        crop_to_client(hwnd, frame)
    }

    fn sample(
        &self,
        target: &Target,
        spots: &[(f32, f32)],
        after: u64,
        timeout: Duration,
    ) -> Result<Option<Sample>> {
        let (hwnd, latest) = self.session(target)?;
        let guard = lock(&latest.latest);
        let (guard, _) = latest
            .new
            .wait_timeout_while(guard, timeout, |(n, f)| *n <= after || f.is_none())
            .unwrap_or_else(PoisonError::into_inner);
        let (n, Some(frame)) = &*guard else {
            return if after == 0 {
                Err(no_picture())
            } else {
                Ok(None)
            };
        };
        if *n <= after {
            return Ok(None);
        }
        let (PxRect { x: dx, y: dy, w, h }, origin) =
            client_box(hwnd, frame.width(), frame.height())?;
        let colors = spots
            .iter()
            .map(|&(x, y)| {
                let p = frame.get_pixel(dx + px(x, w), dy + px(y, h)).0;
                [p[0], p[1], p[2]]
            })
            .collect();
        Ok(Some(Sample {
            frame: *n,
            colors,
            size: (w, h),
            origin,
        }))
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn no_picture() -> Error {
    Error::Capture("the window sent no picture (is it minimized?)".into())
}

impl WgcCapture {
    /// The target's window and its capture session's frames, starting one if needed.
    fn session(&self, target: &Target) -> Result<(HWND, Latest)> {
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
        Ok((hwnd, latest))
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
    let settings = |interval| {
        Settings::new(
            window,
            CursorCaptureSettings::WithoutCursor,
            DrawBorderSettings::WithoutBorder,
            SecondaryWindowSettings::Default,
            interval,
            DirtyRegionSettings::Default,
            ColorFormat::Rgba8,
            latest.clone(),
        )
    };
    // Every frame the game draws, not Windows' default pace, so pixel watches react a
    // frame sooner (ADR 0046). Older Windows can't set it: the default then.
    let fast = MinimumUpdateIntervalSettings::Custom(Duration::from_millis(1));
    let control = Handler::start_free_threaded(settings(fast))
        .or_else(|_| Handler::start_free_threaded(settings(MinimumUpdateIntervalSettings::Default)))
        .map_err(|e| Error::Capture(e.to_string()))?;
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
            let mut latest = lock(&self.latest.latest);
            *latest = (latest.0 + 1, Some(img));
            self.latest.new.notify_all();
        }
        Ok(())
    }
}

/// WGC captures the whole window (title bar and borders). Areas are fractions of the
/// client area, so cut the frame down to it.
fn crop_to_client(hwnd: HWND, frame: RgbaImage) -> Result<Captured> {
    let (PxRect { x: dx, y: dy, w, h }, origin) = client_box(hwnd, frame.width(), frame.height())?;
    let image = image::imageops::crop_imm(&frame, dx, dy, w, h).to_image();
    Ok(Captured { image, origin })
}

/// Where the client area sits in a `fw`×`fh` window frame, and its top-left corner on
/// screen.
fn client_box(hwnd: HWND, fw: u32, fh: u32) -> Result<(PxRect, (i32, i32))> {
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
    let w = (client.right as u32).min(fw.saturating_sub(dx));
    let h = (client.bottom as u32).min(fh.saturating_sub(dy));
    if w == 0 || h == 0 {
        return Err(Error::Capture(
            "the window has no visible area (is it minimized?)".into(),
        ));
    }
    Ok((PxRect { x: dx, y: dy, w, h }, (origin.x, origin.y)))
}
