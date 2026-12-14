//! Keyboard lighting (PLAN.md Phase 3): key names and colours. The device code lives in
//! the `lighting` crate behind [`crate::LightingBackend`].
use crate::hotkey::vk_from_name;

/// A running macro's key pulses in the lens blue, unless Settings or the macro picks
/// another colour.
pub const RUN_COLOR: (u8, u8, u8) = (0x2B, 0x59, 0xFF);
/// A G-key whose running macro is on another bank than the current one (the highlight
/// yellow), so the LED doesn't say the current bank's macro runs (ADR 0024).
pub const OTHER_BANK_COLOR: (u8, u8, u8) = (0xFF, 0xE1, 0x4D);
/// A plugin key that's on (Discord muted), unless Settings → Plugins or the key picks
/// another light: steady red (ADR 0035).
pub const PLUGIN_ON: Lit = ((0xFF, 0x00, 0x00), false);
/// A lit key's colour and whether it pulses.
pub type Lit = ((u8, u8, u8), bool);

/// `#RRGGBB` → (r, g, b).
pub fn parse_color(s: &str) -> Option<(u8, u8, u8)> {
    let hex = s.trim().strip_prefix('#')?;
    if hex.len() != 6 || !hex.is_ascii() {
        return None;
    }
    let part = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).ok();
    Some((part(0)?, part(2)?, part(4)?))
}

/// The G-key number for `G1`..`G9`.
pub fn g_key(name: &str) -> Option<u8> {
    let n: u8 = name
        .trim()
        .to_ascii_uppercase()
        .strip_prefix('G')?
        .parse()
        .ok()?;
    (1..=9).contains(&n).then_some(n)
}

/// Keys a macro may light: any key it can bind, `G1`..`G9`, or `Logo`.
pub fn is_light_key(name: &str) -> bool {
    vk_from_name(name).is_some()
        || g_key(name).is_some()
        || name.trim().eq_ignore_ascii_case("logo")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colors() {
        assert_eq!(parse_color("#2B59FF"), Some((0x2B, 0x59, 0xFF)));
        assert_eq!(parse_color("#2b59ff"), Some((0x2B, 0x59, 0xFF)));
        for bad in ["2B59FF", "#2B59F", "#GG0000", "#ééé", ""] {
            assert_eq!(parse_color(bad), None, "{bad}");
        }
    }

    #[test]
    fn keys() {
        for ok in ["G1", "g9", "F8", "A", "Logo", "Space"] {
            assert!(is_light_key(ok), "{ok}");
        }
        for bad in ["G0", "G10", "Gx", "Nope", ""] {
            assert!(!is_light_key(bad), "{bad}");
        }
    }
}
