//! Spike 2: windows-capture grabs one window at >= 30 fps.
//! Usage: cargo run --release --bin capture -- "<part of the window title>"
//! Windows Graphics Capture only sends a frame when the window changes, so point it at
//! something that moves (Roblox, or a playing video).
use std::time::Instant;
use windows_capture::{
    capture::{Context, GraphicsCaptureApiHandler},
    frame::Frame,
    graphics_capture_api::InternalCaptureControl,
    settings::{
        ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
        MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
    },
    window::Window,
};

const SECONDS: f64 = 5.0;

struct Counter {
    start: Instant,
    frames: u32,
    bytes: usize,
    size: (u32, u32),
}

impl GraphicsCaptureApiHandler for Counter {
    type Flags = ();
    type Error = Box<dyn std::error::Error + Send + Sync>;

    fn new(_ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
        Ok(Self {
            start: Instant::now(),
            frames: 0,
            bytes: 0,
            size: (0, 0),
        })
    }

    fn on_frame_arrived(
        &mut self,
        frame: &mut Frame,
        control: InternalCaptureControl,
    ) -> Result<(), Self::Error> {
        // Copy the pixels to the CPU like the real app will, so the number includes that cost.
        self.size = (frame.width(), frame.height());
        self.bytes = frame.buffer()?.as_raw_buffer().len();
        self.frames += 1;
        let secs = self.start.elapsed().as_secs_f64();
        if secs >= SECONDS {
            let fps = f64::from(self.frames) / secs;
            println!(
                "{} frames of {}x{} ({} bytes each) in {secs:.2} s = {fps:.1} fps",
                self.frames, self.size.0, self.size.1, self.bytes
            );
            println!(
                "capture spike: {}",
                if fps >= 30.0 {
                    "PASS"
                } else {
                    "FAIL (is the window moving?)"
                }
            );
            control.stop();
        }
        Ok(())
    }
}

fn main() -> anyhow::Result<()> {
    let name = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "Roblox".to_owned());
    let window = Window::from_contains_name(&name)
        .map_err(|e| anyhow::anyhow!("no window matching {name:?}: {e}"))?;
    println!(
        "capturing {:?} for {SECONDS} s ...",
        window.title().unwrap_or_default()
    );

    let settings = Settings::new(
        window,
        CursorCaptureSettings::WithoutCursor,
        DrawBorderSettings::Default,
        SecondaryWindowSettings::Default,
        MinimumUpdateIntervalSettings::Default,
        DirtyRegionSettings::Default,
        ColorFormat::Bgra8,
        (),
    );
    Counter::start(settings).map_err(|e| anyhow::anyhow!("capture failed: {e}"))?;
    Ok(())
}
