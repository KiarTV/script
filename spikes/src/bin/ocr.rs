//! Spike 1: Windows OCR (Windows.Media.Ocr) reads text from fixture PNGs on AtlasOS.
//! Part 1 reads whole frames. Part 2 reads cropped areas, raw 2x and with the
//! preprocessing fish_macro.py uses for Tesseract (gray, 2x, threshold 200, inverted).
use image::{DynamicImage, imageops};
use std::{
    path::{Path, PathBuf},
    time::Instant,
};
use windows::{
    Graphics::Imaging::BitmapDecoder,
    Media::Ocr::OcrEngine,
    Storage::{FileAccessMode, StorageFile},
    core::HSTRING,
};

fn main() -> anyhow::Result<()> {
    let langs = OcrEngine::AvailableRecognizerLanguages()?;
    let tags: Vec<String> = langs
        .into_iter()
        .map(|l| l.LanguageTag().map(|t| t.to_string()))
        .collect::<Result<_, _>>()?;
    println!("OCR languages: {tags:?}");
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()?;
    println!(
        "engine language: {}",
        engine.RecognizerLanguage()?.LanguageTag()?
    );

    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures");
    let tmp = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/ocr_tmp");
    std::fs::create_dir_all(&tmp)?;

    println!("\n## Part 1: whole frame");
    let frames: [(&str, &[&str]); 2] = [
        (
            "event_butterfly_bloom.png",
            &["BUTTERFLY BLOOM", "Slow Mode", "Shop"],
        ),
        (
            "chat_no_background.png",
            &["spawned in", "Slow Mode", "Shop"],
        ),
    ];
    for (file, expected) in frames {
        let (text, ms) = ocr_file(&engine, &fixtures.join(file))?;
        println!("\n== {file}: OCR {ms:.1} ms");
        report(&text, expected);
        println!("  text: {text}");
    }

    println!("\n## Part 2: cropped areas");
    let frame = image::open(fixtures.join("event_butterfly_bloom.png"))?;
    // name, (x, y, w, h), expected
    let areas = [
        ("banner", (500, 140, 940, 80), "BUTTERFLY BLOOM"),
        ("egg_reset", (800, 285, 320, 50), "EGG RESET"),
        ("shop", (18, 425, 180, 68), "Shop"),
        ("slow_mode", (130, 595, 140, 35), "Slow Mode"),
    ];
    let mut area_hits = 0;
    for (name, (x, y, w, h), want) in areas {
        let crop = frame.crop_imm(x, y, w, h);
        let raw2x = crop.resize_exact(w * 2, h * 2, imageops::FilterType::CatmullRom);
        let mut gray = raw2x.to_luma8();
        for p in gray.pixels_mut() {
            p.0[0] = if p.0[0] > 200 { 0 } else { 255 };
        }
        let mut best = false;
        for (variant, img) in [("raw2x", raw2x), ("thresh", DynamicImage::ImageLuma8(gray))] {
            let path: PathBuf = tmp.join(format!("{name}_{variant}.png"));
            img.save(&path)?;
            let (text, ms) = ocr_file(&engine, &path)?;
            let ok = text.to_lowercase().contains(&want.to_lowercase());
            best |= ok;
            println!(
                "  {name:<10} {variant:<6} {ms:5.1} ms  {} {want:?}  -> {text:?}",
                if ok { "PASS" } else { "FAIL" }
            );
        }
        area_hits += usize::from(best);
    }
    println!("\nareas read: {area_hits}/{}", areas.len());
    Ok(())
}

/// OCRs a PNG. Timing covers the second OCR call only (the engine is reused in the app).
fn ocr_file(engine: &OcrEngine, path: &Path) -> anyhow::Result<(String, f64)> {
    let path = std::path::absolute(path)?;
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.as_os_str()))?.join()?;
    let stream = file.OpenAsync(FileAccessMode::Read)?.join()?;
    let bitmap = BitmapDecoder::CreateAsync(&stream)?
        .join()?
        .GetSoftwareBitmapAsync()?
        .join()?;
    engine.RecognizeAsync(&bitmap)?.join()?;
    let t = Instant::now();
    let text = engine.RecognizeAsync(&bitmap)?.join()?.Text()?.to_string();
    Ok((text, t.elapsed().as_secs_f64() * 1000.0))
}

fn report(text: &str, expected: &[&str]) {
    for want in expected {
        let ok = text.to_lowercase().contains(&want.to_lowercase());
        println!("  {} {want:?}", if ok { "PASS" } else { "FAIL" });
    }
}
