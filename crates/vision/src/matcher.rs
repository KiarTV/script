//! Template matching (ADR 0002/0004): zero-mean normalized cross-correlation on grayscale,
//! limited to an area, with a mask from the template's transparent pixels, the template
//! scaled to the current window size, and a downscale so small templates stay fast.
use crate::PxRect;
use image::{GrayImage, Luma, RgbaImage, imageops};
use rayon::prelude::*;

/// Downscale only while the template's short side stays at least this many pixels.
const MIN_SIDE: u32 = 20;

pub struct Template {
    gray: GrayImage,
    mask: Option<GrayImage>,
    /// Width of the window the template was cut from (0 = don't scale).
    captured_width: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Match {
    /// Top-left and size in frame pixels.
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    /// 0..1, higher is more similar.
    pub score: f32,
}

impl Match {
    pub fn center(&self) -> (u32, u32) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }
}

impl Template {
    /// Pixels with alpha < 128 become masked out (ignored while matching).
    pub fn from_rgba(img: &RgbaImage, captured_width: u32) -> Self {
        let gray = imageops::grayscale(img);
        let has_alpha = img.pixels().any(|p| p.0[3] < 255);
        let mask = has_alpha.then(|| {
            GrayImage::from_fn(img.width(), img.height(), |x, y| {
                Luma([if img.get_pixel(x, y).0[3] >= 128 {
                    255
                } else {
                    0
                }])
            })
        });
        Self {
            gray,
            mask,
            captured_width,
        }
    }

    pub fn size(&self) -> (u32, u32) {
        self.gray.dimensions()
    }
}

/// Best match of `tpl` inside `area` of `frame`, or `None` when the template doesn't fit.
/// The caller decides whether the score is good enough.
pub fn best_match(frame: &RgbaImage, tpl: &Template, area: PxRect) -> Option<Match> {
    let scale = if tpl.captured_width > 0 {
        frame.width() as f32 / tpl.captured_width as f32
    } else {
        1.0
    };
    let (tw, th) = tpl.size();
    let (sw, sh) = (
        ((tw as f32) * scale).round() as u32,
        ((th as f32) * scale).round() as u32,
    );
    if sw == 0 || sh == 0 || sw >= area.w || sh >= area.h {
        return None;
    }
    let down = [4u32, 2]
        .into_iter()
        .find(|d| sw.min(sh) / d >= MIN_SIDE)
        .unwrap_or(1);

    let region =
        imageops::grayscale(&imageops::crop_imm(frame, area.x, area.y, area.w, area.h).to_image());
    let region = resize(&region, area.w / down, area.h / down);
    let (mw, mh) = ((sw / down).max(1), (sh / down).max(1));
    if mw >= region.width() || mh >= region.height() {
        return None;
    }
    let small = resize(&tpl.gray, mw, mh);
    let mask = tpl.mask.as_ref().map(|m| resize(m, mw, mh));
    let (bx, by, score) = ccoeff_normed(&region, &small, mask.as_ref())?;
    Some(Match {
        x: area.x + bx * down,
        y: area.y + by * down,
        w: sw,
        h: sh,
        score,
    })
}

/// Zero-mean normalized cross-correlation (OpenCV's TM_CCOEFF_NORMED), optionally masked.
/// Unlike plain NCC it scores a missing picture low instead of ~0.9 on any bright patch.
/// Returns the best top-left and its score in -1..1, or `None` for a flat template.
fn ccoeff_normed(
    img: &GrayImage,
    tpl: &GrayImage,
    mask: Option<&GrayImage>,
) -> Option<(u32, u32, f32)> {
    let (tw, th) = tpl.dimensions();
    let pts: Vec<(usize, f32)> = (0..th)
        .flat_map(|y| (0..tw).map(move |x| (x, y)))
        .filter(|&(x, y)| mask.is_none_or(|m| m.get_pixel(x, y).0[0] >= 128))
        .map(|(x, y)| {
            (
                (y * img.width() + x) as usize,
                f32::from(tpl.get_pixel(x, y).0[0]),
            )
        })
        .collect();
    let n = pts.len() as f32;
    let mean = pts.iter().map(|p| p.1).sum::<f32>() / n;
    let pts: Vec<(usize, f32)> = pts.into_iter().map(|(i, t)| (i, t - mean)).collect();
    let t_var: f32 = pts.iter().map(|p| p.1 * p.1).sum();
    if n == 0.0 || t_var < 1e-3 {
        return None;
    }

    let raw = img.as_raw();
    let stride = img.width() as usize;
    let (cols, rows) = (img.width() - tw + 1, img.height() - th + 1);
    (0..rows)
        .into_par_iter()
        .map(|y| {
            let mut best = (0, y, f32::MIN);
            for x in 0..cols {
                let base = y as usize * stride + x as usize;
                let (mut s_it, mut s_i, mut s_ii) = (0.0f32, 0.0f32, 0.0f32);
                for &(off, t) in &pts {
                    let i = f32::from(raw[base + off]);
                    s_it += i * t;
                    s_i += i;
                    s_ii += i * i;
                }
                let i_var = s_ii - s_i * s_i / n;
                let score = if i_var > 1e-3 {
                    s_it / (t_var * i_var).sqrt()
                } else {
                    0.0
                };
                if score > best.2 {
                    best = (x, y, score);
                }
            }
            best
        })
        .reduce(|| (0, 0, f32::MIN), |a, b| if b.2 > a.2 { b } else { a })
        .into()
}

fn resize(img: &GrayImage, w: u32, h: u32) -> GrayImage {
    if img.dimensions() == (w, h) {
        return img.clone();
    }
    imageops::resize(img, w, h, imageops::FilterType::Triangle)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Area;
    use std::path::{Path, PathBuf};

    fn fixture(name: &str) -> RgbaImage {
        let p = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../fixtures")
            .join(name);
        image::open(&p)
            .unwrap_or_else(|e| panic!("{}: {e}", p.display()))
            .to_rgba8()
    }

    /// Draws the match box onto the frame so a failing test can be checked by eye.
    fn overlay(frame: &RgbaImage, m: &Match, name: &str) -> PathBuf {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/vision-debug");
        std::fs::create_dir_all(&dir).unwrap();
        let mut img = frame.clone();
        let rect = imageproc::rect::Rect::at(m.x as i32, m.y as i32).of_size(m.w, m.h);
        imageproc::drawing::draw_hollow_rect_mut(&mut img, rect, image::Rgba([255, 0, 255, 255]));
        let path = dir.join(name);
        img.save(&path).unwrap();
        path
    }

    fn round_cut(img: &RgbaImage) -> RgbaImage {
        let (w, h) = img.dimensions();
        let (cx, cy, r) = (w as f32 / 2.0, h as f32 / 2.0, w.min(h) as f32 / 2.0 - 1.0);
        let mut out = img.clone();
        for (x, y, p) in out.enumerate_pixels_mut() {
            let (dx, dy) = (x as f32 + 0.5 - cx, y as f32 + 0.5 - cy);
            if dx * dx + dy * dy > r * r {
                p.0[3] = 0;
            }
        }
        out
    }

    #[test]
    fn shop_button_found_in_another_screenshot() {
        let frame = fixture("chat_no_background.png");
        let tpl = Template::from_rgba(&fixture("templates/shop_button.png"), frame.width());
        let area = Area::Rect {
            x: 0.0,
            y: 0.25,
            w: 0.33,
            h: 0.5,
        }
        .to_px(frame.width(), frame.height());
        let m = best_match(&frame, &tpl, area).unwrap();
        let path = overlay(&frame, &m, "shop.png");
        assert!(
            m.x.abs_diff(18) <= 4 && m.y.abs_diff(425) <= 4,
            "{m:?}, see {}",
            path.display()
        );
        assert!(m.score > 0.9, "{m:?}");
    }

    #[test]
    fn round_icon_needs_its_mask() {
        let frame = fixture("chat_no_background.png");
        let tpl = Template::from_rgba(
            &round_cut(&fixture("templates/settings_gear.png")),
            frame.width(),
        );
        let area = Area::Rect {
            x: 0.0,
            y: 0.0,
            w: 0.25,
            h: 0.25,
        }
        .to_px(frame.width(), frame.height());
        let m = best_match(&frame, &tpl, area).unwrap();
        let path = overlay(&frame, &m, "gear.png");
        assert!(
            m.x.abs_diff(270) <= 4 && m.y.abs_diff(36) <= 4,
            "{m:?}, see {}",
            path.display()
        );
    }

    #[test]
    fn template_is_scaled_to_a_smaller_window() {
        // The same scene at 2/3 size, like a 1280-wide window.
        let big = fixture("chat_no_background.png");
        let frame = imageops::resize(&big, 1280, 720, imageops::FilterType::Triangle);
        let tpl = Template::from_rgba(&fixture("templates/shop_button.png"), big.width());
        let area = Area::Rect {
            x: 0.0,
            y: 0.25,
            w: 0.33,
            h: 0.5,
        }
        .to_px(frame.width(), frame.height());
        let m = best_match(&frame, &tpl, area).unwrap();
        overlay(&frame, &m, "shop-scaled.png");
        assert!(m.x.abs_diff(12) <= 4 && m.y.abs_diff(283) <= 4, "{m:?}");
        assert!(m.score > 0.9, "{m:?}");
    }

    #[test]
    fn missing_picture_scores_low() {
        let frame = fixture("chat_no_background.png");
        let tpl = Template::from_rgba(&fixture("templates/shop_button.png"), frame.width());
        // The top right has no Shop button.
        let area = Area::Rect {
            x: 0.6,
            y: 0.4,
            w: 0.4,
            h: 0.4,
        }
        .to_px(frame.width(), frame.height());
        let m = best_match(&frame, &tpl, area).unwrap();
        println!("missing picture best score: {:.3}", m.score);
        assert!(m.score < 0.6, "{m:?}");
    }

    #[test]
    fn template_bigger_than_area_is_none() {
        let frame = fixture("chat_no_background.png");
        let tpl = Template::from_rgba(&fixture("templates/shop_button.png"), frame.width());
        assert!(
            best_match(
                &frame,
                &tpl,
                PxRect {
                    x: 0,
                    y: 0,
                    w: 50,
                    h: 50
                }
            )
            .is_none()
        );
    }
}
