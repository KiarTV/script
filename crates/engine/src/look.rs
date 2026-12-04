//! "Test" on a find-picture or read-text step: one look at the window, with the numbers
//! behind it (the best match even below the bar, the text read), so you can tune the %
//! and see that the step works before running the macro (ADR 0023).
use crate::{
    Error, Result,
    model::{Macro, Step, TextMatch},
    runner::Backends,
};
use image::RgbaImage;
use serde::Serialize;
use vision::{Area, area::Preset, matcher::best_match};

/// A box in fractions of the frame (0–1), for drawing over the screenshot.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Spot {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Serialize)]
pub struct Look {
    #[serde(skip)]
    pub frame: RgbaImage,
    /// Where the step looked.
    pub area: Spot,
    /// Pictures: the most similar spot and how similar (0–1), also below the bar.
    /// None when the area is smaller than the picture.
    pub best: Option<Spot>,
    pub score: Option<f32>,
    /// Text: what it read.
    pub text: Option<String>,
    /// Would the step have seen it?
    pub found: bool,
}

pub fn look(b: &Backends, m: &Macro, index: usize, frame: RgbaImage) -> Result<Look> {
    let step = m
        .steps
        .get(index)
        .ok_or_else(|| Error::Step(format!("there is no step {}", index + 1)))?;
    // An empty area means the last watched one, as when the macro runs.
    let watched = m.steps[..index]
        .iter()
        .rev()
        .find_map(|s| match s {
            Step::WatchArea { area } => Some(*area),
            _ => None,
        })
        .unwrap_or(Area::Preset(Preset::WholeScreen));
    let (fw, fh) = frame.dimensions();
    let spot = |x: u32, y: u32, w: u32, h: u32| Spot {
        x: x as f32 / fw as f32,
        y: y as f32 / fh as f32,
        w: w as f32 / fw as f32,
        h: h as f32 / fh as f32,
    };
    match step {
        Step::FindImage {
            template,
            similarity,
            area,
            ..
        } => {
            let px = area.unwrap_or(watched).to_px(fw, fh);
            let tpl = crate::host::load_template(&b.assets, m, template).map_err(Error::Step)?;
            let best = best_match(&frame, &tpl, px);
            Ok(Look {
                area: spot(px.x, px.y, px.w, px.h),
                best: best.map(|h| spot(h.x, h.y, h.w, h.h)),
                score: best.map(|h| h.score),
                text: None,
                found: best.is_some_and(|h| h.score >= *similarity),
                frame,
            })
        }
        Step::ReadText {
            area,
            look_for,
            matching,
            ..
        } => {
            let px = area.unwrap_or(watched).to_px(fw, fh);
            let text = vision::ocr::read_area(b.ocr.as_ref(), &frame, px)?;
            let found = match matching {
                TextMatch::Contains => script::text_contains(&text, look_for),
                TextMatch::Exactly => script::text_equals(&text, look_for),
            };
            Ok(Look {
                area: spot(px.x, px.y, px.w, px.h),
                best: None,
                score: None,
                text: Some(text),
                found,
                frame,
            })
        }
        _ => Err(Error::Step(
            "only picture and text steps can be tested".into(),
        )),
    }
}
