//! Spike 3: imageproc NCC template matching inside a region of a 1920x1080 frame, < 30 ms.
//! Templates are cut from event_butterfly_bloom.png and searched in chat_no_background.png,
//! a different screenshot, so this is not a pixel-identical match.
use image::{GrayImage, Luma, imageops};
use imageproc::template_matching::{
    MatchTemplateMethod, find_extremes, match_template, match_template_parallel,
    match_template_with_mask, match_template_with_mask_parallel,
};
use std::{path::Path, time::Instant};

struct Case {
    template: &'static str,
    /// Search region in frame pixels: x, y, w, h.
    region: (u32, u32, u32, u32),
    /// Where the template was cut from (same spot in both screenshots).
    expected: (u32, u32),
    /// Ignore the template's corners (round icon on a see-through background).
    round_mask: bool,
}

const RUNS: u32 = 10;
const METHOD: MatchTemplateMethod = MatchTemplateMethod::CrossCorrelationNormalized;

fn main() -> anyhow::Result<()> {
    let fx = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures");
    let frame = image::open(fx.join("chat_no_background.png"))?.to_luma8();
    println!("frame {}x{}", frame.width(), frame.height());

    let cases = [
        // Bobber-sized: 42x42 gear in the top-left quarter, plain and with a round mask.
        Case {
            template: "settings_gear.png",
            region: (0, 0, 480, 270),
            expected: (270, 36),
            round_mask: false,
        },
        Case {
            template: "settings_gear.png",
            region: (0, 0, 480, 270),
            expected: (270, 36),
            round_mask: true,
        },
        // Large: 180x68 Shop button in the left third, middle half.
        Case {
            template: "shop_button.png",
            region: (0, 270, 640, 540),
            expected: (18, 425),
            round_mask: false,
        },
    ];

    let mut all_ok = true;
    for case in &cases {
        let tpl = image::open(fx.join("templates").join(case.template))?.to_luma8();
        let mask = case
            .round_mask
            .then(|| round_mask(tpl.width(), tpl.height()));
        println!(
            "\n== {} ({}x{}){} in region {:?}",
            case.template,
            tpl.width(),
            tpl.height(),
            if case.round_mask { " round mask" } else { "" },
            case.region
        );
        let mut case_ok = false;
        for scale in [1u32, 2, 4] {
            for parallel in [false, true] {
                let (found, score, ms) =
                    time_match(&frame, &tpl, mask.as_ref(), case.region, scale, parallel);
                let located = found.0.abs_diff(case.expected.0) <= 2 * scale
                    && found.1.abs_diff(case.expected.1) <= 2 * scale
                    && score >= 0.85;
                let fast = ms < 30.0;
                case_ok |= located && fast;
                println!(
                    "  scale 1/{scale} {:<8} found {found:?} score {score:.3} {ms:8.2} ms  {}{}",
                    if parallel { "parallel" } else { "single" },
                    if located { "located" } else { "MISSED" },
                    if fast { "" } else { " (slow)" },
                );
            }
        }
        println!(
            "  -> {}",
            if case_ok {
                "PASS (some setting finds it in < 30 ms)"
            } else {
                "FAIL"
            }
        );
        // The unmasked gear is expected to fail; it's there to show why masks are needed.
        if case.round_mask || case.template != "settings_gear.png" {
            all_ok &= case_ok;
        }
    }
    println!("\nmatch spike: {}", if all_ok { "PASS" } else { "FAIL" });
    Ok(())
}

/// Returns (top-left in frame pixels, NCC score, mean ms over RUNS). Timing includes the
/// region crop and downscale, since the real app does that on every frame.
fn time_match(
    frame: &GrayImage,
    tpl: &GrayImage,
    mask: Option<&GrayImage>,
    region: (u32, u32, u32, u32),
    scale: u32,
    parallel: bool,
) -> ((u32, u32), f32, f64) {
    let small_tpl = downscale(tpl, scale);
    let small_mask = mask.map(|m| downscale(m, scale));
    let (x, y, w, h) = region;
    let mut result = ((0, 0), 0.0);
    let t = Instant::now();
    for _ in 0..RUNS {
        let area = downscale(&imageops::crop_imm(frame, x, y, w, h).to_image(), scale);
        let scores = match (&small_mask, parallel) {
            (None, false) => match_template(&area, &small_tpl, METHOD),
            (None, true) => match_template_parallel(&area, &small_tpl, METHOD),
            (Some(m), false) => match_template_with_mask(&area, &small_tpl, METHOD, m),
            (Some(m), true) => match_template_with_mask_parallel(&area, &small_tpl, METHOD, m),
        };
        let best = find_extremes(&scores);
        let (bx, by) = best.max_value_location;
        result = ((x + bx * scale, y + by * scale), best.max_value);
    }
    (
        result.0,
        result.1,
        t.elapsed().as_secs_f64() * 1000.0 / f64::from(RUNS),
    )
}

fn downscale(img: &GrayImage, scale: u32) -> GrayImage {
    if scale == 1 {
        return img.clone();
    }
    imageops::resize(
        img,
        img.width() / scale,
        img.height() / scale,
        imageops::FilterType::Triangle,
    )
}

/// White inside the inscribed circle, black outside.
fn round_mask(w: u32, h: u32) -> GrayImage {
    let (cx, cy, r) = (w as f32 / 2.0, h as f32 / 2.0, w.min(h) as f32 / 2.0 - 1.0);
    GrayImage::from_fn(w, h, |x, y| {
        let (dx, dy) = (x as f32 + 0.5 - cx, y as f32 + 0.5 - cy);
        Luma([if dx * dx + dy * dy <= r * r { 255 } else { 0 }])
    })
}
