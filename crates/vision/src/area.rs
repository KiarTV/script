//! Where on the window to look. Always fractions of the window's client area, never
//! pixels, so macros survive resolution changes (CLAUDE.md).
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Preset {
    Middle,
    TopLeft,
    TopRight,
    BottomRight,
    WholeScreen,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Area {
    Preset(Preset),
    /// Fractions 0..1 of the client area.
    Rect {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
    },
}

/// A rectangle in frame pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PxRect {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

impl Preset {
    /// Same boxes as the mockup's area picker (docs/design, `RECT`), except the whole screen.
    pub fn fractions(self) -> (f32, f32, f32, f32) {
        match self {
            Preset::Middle => (0.28, 0.26, 0.44, 0.48),
            Preset::TopLeft => (0.0, 0.0, 0.4, 0.35),
            Preset::TopRight => (0.6, 0.0, 0.4, 0.35),
            Preset::BottomRight => (0.6, 0.62, 0.4, 0.38),
            Preset::WholeScreen => (0.0, 0.0, 1.0, 1.0),
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Some(
            match name.to_ascii_lowercase().replace([' ', '-'], "_").as_str() {
                "middle" => Preset::Middle,
                "top_left" => Preset::TopLeft,
                "top_right" => Preset::TopRight,
                "bottom_right" => Preset::BottomRight,
                "whole_screen" | "whole_window" | "anywhere" => Preset::WholeScreen,
                _ => return None,
            },
        )
    }
}

impl Default for Area {
    fn default() -> Self {
        Area::Preset(Preset::WholeScreen)
    }
}

impl Area {
    pub fn fractions(self) -> (f32, f32, f32, f32) {
        match self {
            Area::Preset(p) => p.fractions(),
            Area::Rect { x, y, w, h } => (x, y, w, h),
        }
    }

    /// The area in pixels of a `width` x `height` frame. Clamped to the frame and at least
    /// 1x1, so a bad custom rect can't crash a crop.
    pub fn to_px(self, width: u32, height: u32) -> PxRect {
        let (x, y, w, h) = self.fractions();
        let clamp = |v: f32| v.clamp(0.0, 1.0);
        let (x0, y0) = (clamp(x), clamp(y));
        let (x1, y1) = (clamp(x + w).max(x0), clamp(y + h).max(y0));
        let px = |f: f32, size: u32| ((f * size as f32).round() as u32).min(size.saturating_sub(1));
        let (left, top) = (px(x0, width), px(y0, height));
        let right = ((x1 * width as f32).round() as u32).clamp(left + 1, width.max(left + 1));
        let bottom = ((y1 * height as f32).round() as u32).clamp(top + 1, height.max(top + 1));
        PxRect {
            x: left,
            y: top,
            w: right - left,
            h: bottom - top,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presets_and_rects_map_to_pixels() {
        let whole = Area::Preset(Preset::WholeScreen).to_px(1920, 1080);
        assert_eq!(
            whole,
            PxRect {
                x: 0,
                y: 0,
                w: 1920,
                h: 1080
            }
        );
        // fish_macro.py REEL_REGION (0.30, 0.76) - (0.62, 0.86)
        let reel = Area::Rect {
            x: 0.30,
            y: 0.76,
            w: 0.32,
            h: 0.10,
        }
        .to_px(1920, 1080);
        assert_eq!(
            reel,
            PxRect {
                x: 576,
                y: 821,
                w: 614,
                h: 108
            }
        );
    }

    #[test]
    fn bad_rects_are_clamped() {
        let r = Area::Rect {
            x: 0.9,
            y: -1.0,
            w: 5.0,
            h: 0.0,
        }
        .to_px(100, 100);
        assert_eq!(
            r,
            PxRect {
                x: 90,
                y: 0,
                w: 10,
                h: 1
            }
        );
    }

    #[test]
    fn json_shapes() {
        let a: Area = serde_json::from_str(r#""top_right""#).unwrap();
        assert_eq!(a, Area::Preset(Preset::TopRight));
        let r: Area = serde_json::from_str(r#"{"x":0.1,"y":0.2,"w":0.3,"h":0.4}"#).unwrap();
        assert_eq!(
            r,
            Area::Rect {
                x: 0.1,
                y: 0.2,
                w: 0.3,
                h: 0.4
            }
        );
        assert_eq!(Preset::from_name("Top right"), Some(Preset::TopRight));
    }
}
