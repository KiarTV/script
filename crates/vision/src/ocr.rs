//! Reading text off the screen. ADR 0002: crop to the area, upscale 2x, no threshold;
//! Windows OCR then reads outlined game fonts too.
use crate::{Error, PxRect, Result};
use image::{RgbaImage, imageops};
use windows::{
    Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::OcrEngine,
    Security::Cryptography::CryptographicBuffer,
};

pub trait OcrBackend: Send + Sync + 'static {
    /// Text in `img` (already cropped and upscaled), words joined by spaces.
    fn read(&self, img: &RgbaImage) -> Result<String>;
}

/// Crops `area` out of `frame`, upscales it 2x and reads it.
pub fn read_area(ocr: &dyn OcrBackend, frame: &RgbaImage, area: PxRect) -> Result<String> {
    let crop = imageops::crop_imm(frame, area.x, area.y, area.w, area.h).to_image();
    let big = imageops::resize(
        &crop,
        area.w * 2,
        area.h * 2,
        imageops::FilterType::CatmullRom,
    );
    ocr.read(&big)
}

/// Windows OCR with the user's languages. On AtlasOS only de-DE may exist; it reads
/// English game text fine (ADR 0002).
///
/// The engine is created on the thread that reads, never shared: one made on Tauri's main
/// (STA) thread and used from a macro thread returned empty text in the app.
pub struct WindowsOcr;

thread_local! {
    static ENGINE: std::cell::OnceCell<OcrEngine> = const { std::cell::OnceCell::new() };
}

fn create_engine() -> Result<OcrEngine> {
    OcrEngine::TryCreateFromUserProfileLanguages()
        .map_err(|e| Error::Ocr(format!("no OCR language installed: {e}")))
}

impl WindowsOcr {
    /// Checks once that an OCR language exists, so a missing one shows up at startup.
    pub fn new() -> Result<Self> {
        create_engine()?;
        Ok(Self)
    }
}

impl OcrBackend for WindowsOcr {
    fn read(&self, img: &RgbaImage) -> Result<String> {
        let ocr = |e: windows::core::Error| Error::Ocr(e.to_string());
        let mut bgra = img.as_raw().clone();
        for px in bgra.chunks_exact_mut(4) {
            px.swap(0, 2);
        }
        let buffer = CryptographicBuffer::CreateFromByteArray(&bgra).map_err(ocr)?;
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
            &buffer,
            BitmapPixelFormat::Bgra8,
            img.width() as i32,
            img.height() as i32,
        )
        .map_err(ocr)?;
        let engine = ENGINE.with(|cell| match cell.get() {
            Some(e) => Ok(e.clone()),
            None => {
                let e = create_engine()?;
                Ok::<_, Error>(cell.get_or_init(|| e).clone())
            }
        })?;
        let result = engine
            .RecognizeAsync(&bitmap)
            .map_err(ocr)?
            .join()
            .map_err(ocr)?;
        Ok(result.Text().map_err(ocr)?.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Area;
    use std::path::Path;

    #[test]
    fn reads_the_outlined_shop_label() {
        let p =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/event_butterfly_bloom.png");
        let frame = image::open(p).unwrap().to_rgba8();
        let area = Area::Rect {
            x: 18.0 / 1919.0,
            y: 425.0 / 1079.0,
            w: 180.0 / 1919.0,
            h: 68.0 / 1079.0,
        };
        let text = read_area(
            &WindowsOcr::new().unwrap(),
            &frame,
            area.to_px(frame.width(), frame.height()),
        )
        .unwrap();
        assert!(text.contains("Shop"), "{text:?}");
    }
}
