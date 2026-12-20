//! Seeing the screen: window capture, template matching and OCR (PLAN.md §2).
//! Matching and areas are pure and tested on `fixtures/`; capture and OCR are Windows
//! implementations behind `CaptureBackend` and `OcrBackend`.

pub mod area;
pub mod capture;
pub mod matcher;
pub mod ocr;

pub use area::{Area, PxRect};
pub use capture::{CaptureBackend, Captured, Sample, Target, WgcCapture};
pub use matcher::{Match, Template};
pub use ocr::{OcrBackend, WindowsOcr};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("no window found for {0}")]
    NoWindow(String),
    #[error("screen capture failed: {0}")]
    Capture(String),
    #[error("text reading failed: {0}")]
    Ocr(String),
    #[error("picture could not be read: {0}")]
    Image(#[from] image::ImageError),
}

pub type Result<T> = std::result::Result<T, Error>;
