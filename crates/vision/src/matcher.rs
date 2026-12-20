//! Template matching (ADR 0002/0004): zero-mean normalized cross-correlation on grayscale,
//! limited to an area, with a mask from the template's transparent pixels, the template
//! scaled to the current window size, and a coarse-to-fine search so it stays fast: a pass
//! on a downscaled copy picks candidates, each is then refined at full size.
use crate::PxRect;
use image::{GrayImage, Luma, RgbaImage, imageops};
use rayon::prelude::*;
use std::ops::Range;

/// The coarse pass downscales while the template's short side stays at least this big.
const COARSE_SIDE: u32 = 8;
/// Coarse candidates refined at full size.
const CANDIDATES: usize = 8;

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
    let down = [8u32, 4, 2]
        .into_iter()
        .find(|d| sw.min(sh) / d >= COARSE_SIDE)
        .unwrap_or(1);

    let full =
        imageops::grayscale(&imageops::crop_imm(frame, area.x, area.y, area.w, area.h).to_image());
    let tpl_full = resize(&tpl.gray, sw, sh);
    let mask_full = tpl.mask.as_ref().map(|m| resize(m, sw, sh));
    let (cols, rows) = (area.w - sw + 1, area.h - sh + 1);

    let starts = if down == 1 {
        vec![(0..cols, 0..rows)]
    } else {
        let region = resize(&full, area.w / down, area.h / down);
        let (mw, mh) = ((sw / down).max(1), (sh / down).max(1));
        if mw >= region.width() || mh >= region.height() {
            return None;
        }
        let small = resize(&tpl.gray, mw, mh);
        let mask = tpl.mask.as_ref().map(|m| resize(m, mw, mh));
        let (cw, ch) = (region.width() - mw + 1, region.height() - mh + 1);
        let mut coarse = ccoeff_rows(&region, &small, mask.as_ref(), 0..cw, 0..ch)?;
        coarse.sort_by(|a, b| b.2.total_cmp(&a.2));
        // Keep the best few that aren't the same spot seen from a neighbouring row.
        let mut picked: Vec<(u32, u32)> = Vec::new();
        for (x, y, _) in coarse {
            if picked.len() == CANDIDATES {
                break;
            }
            if picked
                .iter()
                .all(|&(px, py)| px.abs_diff(x) > mw / 2 || py.abs_diff(y) > mh / 2)
            {
                picked.push((x, y));
            }
        }
        let near =
            |c: u32, max: u32| (c * down).saturating_sub(down)..(c * down + down + 1).min(max);
        picked
            .into_iter()
            .map(|(x, y)| (near(x, cols), near(y, rows)))
            .collect()
    };

    let (bx, by, score) = starts
        .into_iter()
        .filter_map(|(xs, ys)| ccoeff_rows(&full, &tpl_full, mask_full.as_ref(), xs, ys))
        .flatten()
        .max_by(|a, b| a.2.total_cmp(&b.2))?;
    Some(Match {
        x: area.x + bx,
        y: area.y + by,
        w: sw,
        h: sh,
        score,
    })
}

/// Zero-mean normalized cross-correlation (OpenCV's TM_CCOEFF_NORMED), optionally masked,
/// for top-left positions `xs` x `ys`. Unlike plain NCC it scores a missing picture low
/// instead of ~0.9 on any bright patch. Returns the best (x, y, score in -1..1) of each row,
/// or `None` for a flat template.
fn ccoeff_rows(
    img: &GrayImage,
    tpl: &GrayImage,
    mask: Option<&GrayImage>,
    xs: Range<u32>,
    ys: Range<u32>,
) -> Option<Vec<(u32, u32, f32)>> {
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
    let n_px = pts.len() as u64;
    let n = n_px as f32;
    let mean = pts.iter().map(|p| p.1).sum::<f32>() / n;
    let pts: Vec<(usize, f32)> = pts.into_iter().map(|(i, t)| (i, t - mean)).collect();
    let t_var: f32 = pts.iter().map(|p| p.1 * p.1).sum();
    if n == 0.0 || t_var < 1e-3 {
        return None;
    }

    let raw = img.as_raw();
    let stride = img.width() as usize;
    Some(
        ys.into_par_iter()
            .map(|y| {
                let mut best = (0, y, f32::MIN);
                for x in xs.clone() {
                    let base = y as usize * stride + x as usize;
                    let (mut s_it, mut s_i, mut s_ii) = (0.0f32, 0u64, 0u64);
                    for &(off, t) in &pts {
                        let i = raw[base + off];
                        s_it += f32::from(i) * t;
                        s_i += u64::from(i);
                        s_ii += u64::from(i) * u64::from(i);
                    }
                    // Exact integers: in f32, s_ii - s_i²/n on a near-flat patch (camera
                    // swinging) was rounding noise and gave "141% similar".
                    let i_var = (n_px * s_ii - s_i * s_i) as f32 / n;
                    let score = if i_var > 1e-3 {
                        (s_it / (t_var * i_var).sqrt()).min(1.0)
                    } else {
                        0.0
                    };
                    if score > best.2 {
                        best = (x, y, score);
                    }
                }
                best
            })
            .collect(),
    )
}

fn resize(img: &GrayImage, w: u32, h: u32) -> GrayImage {
    if img.dimensions() == (w, h) {
        return img.clone();
    }
    imageops::resize(img, w, h, imageops::FilterType::Triangle)
}

/// The first pixel in `area` (rows top to bottom, each left to right) whose red, green and
/// blue each differ from `rgb` by at most `tolerance`, and how many pixels in a row from
/// there (inside the area) match too: `(x, y, width)`.
pub fn find_color(
    frame: &RgbaImage,
    area: PxRect,
    rgb: [u8; 3],
    tolerance: u8,
) -> Option<(u32, u32, u32)> {
    let (x1, y1) = (
        (area.x + area.w).min(frame.width()),
        (area.y + area.h).min(frame.height()),
    );
    let close = |x, y| {
        let p = frame.get_pixel(x, y).0;
        (0..3).all(|i| p[i].abs_diff(rgb[i]) <= tolerance)
    };
    let (x, y) = (area.y..y1)
        .flat_map(|y| (area.x..x1).map(move |x| (x, y)))
        .find(|&(x, y)| close(x, y))?;
    let w = (x..x1).take_while(|&x| close(x, y)).count() as u32;
    Some((x, y, w))
}

/// Whether watched spots match (ADR 0046). A spot with a colour matches when it is within
/// `tolerance` of it; one without, when it is no longer within `tolerance` of how it
/// looked at the start (`was`). `any`: one spot is enough, else all of them.
pub fn spots_match(
    now: &[[u8; 3]],
    want: &[Option<[u8; 3]>],
    was: &[[u8; 3]],
    tolerance: u8,
    any: bool,
) -> bool {
    let close = |a: [u8; 3], b: [u8; 3]| (0..3).all(|i| a[i].abs_diff(b[i]) <= tolerance);
    let mut hits = now
        .iter()
        .zip(want.iter().zip(was))
        .map(|(&c, (w, &old))| w.map_or(!close(c, old), |w| close(c, w)));
    if any {
        hits.any(|h| h)
    } else {
        hits.all(|h| h)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Area;

    #[test]
    fn spots_match_by_colour_or_by_change() {
        let (red, dark) = ([200, 30, 30], [10, 10, 10]);
        // A set colour, within tolerance.
        assert!(spots_match(
            &[[210, 25, 40]],
            &[Some(red)],
            &[dark],
            16,
            false
        ));
        assert!(!spots_match(&[dark], &[Some(red)], &[dark], 16, false));
        // No colour: fires once it differs from the start.
        assert!(!spots_match(&[[15, 12, 9]], &[None], &[dark], 16, false));
        assert!(spots_match(&[red], &[None], &[dark], 16, false));
        // All or any.
        let two = [red, dark];
        assert!(!spots_match(&two, &[Some(red), Some(red)], &two, 16, false));
        assert!(spots_match(&two, &[Some(red), Some(red)], &two, 16, true));
    }

    #[test]
    fn find_color_takes_the_first_close_pixel_inside_the_area() {
        let mut img = RgbaImage::from_pixel(20, 10, image::Rgba([63, 48, 34, 255]));
        img.put_pixel(2, 5, image::Rgba([213, 175, 83, 255])); // left of the area
        img.put_pixel(12, 5, image::Rgba([210, 178, 80, 255])); // close enough
        img.put_pixel(15, 5, image::Rgba([213, 175, 83, 255]));
        let area = PxRect {
            x: 5,
            y: 4,
            w: 15,
            h: 3,
        };
        img.put_pixel(16, 5, image::Rgba([213, 175, 83, 255]));
        img.put_pixel(17, 5, image::Rgba([213, 175, 83, 255]));
        img.put_pixel(19, 5, image::Rgba([213, 175, 83, 255])); // after a gap: not counted
        assert_eq!(find_color(&img, area, [213, 175, 83], 5), Some((12, 5, 1)));
        assert_eq!(find_color(&img, area, [213, 175, 83], 0), Some((15, 5, 3)));
        let short = PxRect { w: 11, ..area }; // ends at x 16
        assert_eq!(find_color(&img, short, [213, 175, 83], 0), Some((15, 5, 1)));
        assert_eq!(find_color(&img, area, [255, 255, 255], 30), None);
    }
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
    fn thin_text_template_found_on_whole_screen() {
        // "Hold to Cast" is 192x36: the coarse pass shrinks it to a few pixels high.
        let tpl_img = fixture("templates/hold_to_cast.png");
        let mut frame = fixture("chat_no_background.png");
        imageops::overlay(&mut frame, &tpl_img, 1131, 617);
        let tpl = Template::from_rgba(&tpl_img, 0);
        let m = best_match(
            &frame,
            &tpl,
            Area::default().to_px(frame.width(), frame.height()),
        )
        .unwrap();
        let path = overlay(&frame, &m, "hold-to-cast.png");
        assert!((m.x, m.y) == (1131, 617), "{m:?}, see {}", path.display());
        assert!(m.score > 0.99, "{m:?}");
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
    fn near_flat_patch_never_scores_above_one() {
        // A blurred, almost flat game frame: big sums, tiny variance (gave "141% similar").
        let checker = |x: u32, y: u32| ((x / 6 + y / 6) % 2) as u8;
        let img = GrayImage::from_fn(330, 330, |x, y| Luma([254 + checker(x, y)]));
        let tpl = GrayImage::from_fn(300, 300, |x, y| Luma([checker(x, y) * 200]));
        let rows = ccoeff_rows(&img, &tpl, None, 0..31, 0..31).unwrap();
        let worst = rows.iter().map(|r| r.2).fold(f32::MIN, f32::max);
        assert!(worst <= 1.0, "score {worst}");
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
