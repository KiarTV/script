//! Hotkeys as text ("Ctrl+Alt+C") and as virtual-key codes. Windows VK numbers are plain
//! data here; the key listener lives in the `input` crate.
use crate::{Error, Result};

/// The panic key. No macro may bind it (CLAUDE.md safety rules).
pub const VK_PAUSE: u16 = 0x13;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Mods {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hotkey {
    pub mods: Mods,
    pub vk: u16,
}

/// Named keys besides A-Z, 0-9 and F1-F24.
const NAMED: &[(&str, u16)] = &[
    ("Space", 0x20),
    ("Enter", 0x0D),
    ("Tab", 0x09),
    ("Esc", 0x1B),
    ("Backspace", 0x08),
    ("Insert", 0x2D),
    ("Delete", 0x2E),
    ("Home", 0x24),
    ("End", 0x23),
    ("PageUp", 0x21),
    ("PageDown", 0x22),
    ("Left", 0x25),
    ("Up", 0x26),
    ("Right", 0x27),
    ("Down", 0x28),
    ("Pause", VK_PAUSE),
    // For key.down/up in scripts (imported G HUB macros hold modifiers). As hotkeys these
    // words are modifiers, so `Hotkey::parse` never looks them up here.
    ("Ctrl", 0x11),
    ("Shift", 0x10),
    ("Alt", 0x12),
    // German layout keys G HUB macros use: the extra ISO key left of Y, and Ö.
    ("<", 0xE2),
    ("Ö", 0xC0),
];

/// Key name → VK code, case-insensitive. Covers keys a macro can bind or press.
pub fn vk_from_name(name: &str) -> Option<u16> {
    let upper = name.trim().to_ascii_uppercase();
    let bytes = upper.as_bytes();
    if bytes.len() == 1 && (bytes[0].is_ascii_uppercase() || bytes[0].is_ascii_digit()) {
        return Some(u16::from(bytes[0])); // VK codes for A-Z and 0-9 equal their ASCII codes.
    }
    if let Some(n) = upper.strip_prefix('F').and_then(|n| n.parse::<u16>().ok())
        && (1..=24).contains(&n)
    {
        return Some(0x70 + n - 1);
    }
    if let Some(n) = upper
        .strip_prefix("NUM")
        .and_then(|n| n.parse::<u16>().ok())
        && n <= 9
    {
        return Some(0x60 + n);
    }
    NAMED
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(&upper))
        .map(|&(_, vk)| vk)
}

pub fn name_from_vk(vk: u16) -> Option<String> {
    match vk {
        0x30..=0x39 | 0x41..=0x5A => Some(char::from(vk as u8).to_string()),
        0x60..=0x69 => Some(format!("Num{}", vk - 0x60)),
        0x70..=0x87 => Some(format!("F{}", vk - 0x70 + 1)),
        _ => NAMED
            .iter()
            .find(|&&(_, v)| v == vk)
            .map(|(k, _)| (*k).to_owned()),
    }
}

/// Which modifier a VK code is, including the left/right variants the key listener reports.
pub fn modifier_of(vk: u16) -> Option<fn(&mut Mods) -> &mut bool> {
    match vk {
        0x11 | 0xA2 | 0xA3 => Some(|m| &mut m.ctrl),
        0x12 | 0xA4 | 0xA5 => Some(|m| &mut m.alt),
        0x10 | 0xA0 | 0xA1 => Some(|m| &mut m.shift),
        0x5B | 0x5C => Some(|m| &mut m.win),
        _ => None,
    }
}

/// Which keys are down right now, fed by raw key events.
#[derive(Debug, Default)]
pub struct HotkeyState {
    pressed: std::collections::HashSet<u16>,
}

impl HotkeyState {
    /// Records the event. Returns the modifiers held at that moment, or `None` when there's
    /// nothing to match: an auto-repeat of a held key, or a modifier key itself.
    pub fn update(&mut self, vk: u16, down: bool) -> Option<Mods> {
        if down {
            if !self.pressed.insert(vk) {
                return None;
            }
        } else {
            self.pressed.remove(&vk);
        }
        if modifier_of(vk).is_some() {
            return None;
        }
        let mut mods = Mods::default();
        for &k in &self.pressed {
            if let Some(field) = modifier_of(k) {
                *field(&mut mods) = true;
            }
        }
        Some(mods)
    }
}

impl Hotkey {
    pub fn parse(text: &str) -> Result<Self> {
        let mut mods = Mods::default();
        let mut key = None;
        for part in text.split('+').map(str::trim) {
            let flag = match part.to_ascii_lowercase().as_str() {
                "ctrl" | "control" => &mut mods.ctrl,
                "alt" => &mut mods.alt,
                "shift" => &mut mods.shift,
                "win" => &mut mods.win,
                "" => return Err(Error::Hotkey(format!("{text:?} has an empty key"))),
                _ => {
                    if key.is_some() {
                        return Err(Error::Hotkey(format!(
                            "{text:?} has more than one main key"
                        )));
                    }
                    key = Some(
                        vk_from_name(part)
                            .ok_or_else(|| Error::Hotkey(format!("{part:?} is not a key")))?,
                    );
                    continue;
                }
            };
            *flag = true;
        }
        let vk =
            key.ok_or_else(|| Error::Hotkey(format!("{text:?} needs a main key, like C or F8")))?;
        if vk == VK_PAUSE {
            return Err(Error::Hotkey(
                "Pause is the panic key and stops all macros".to_owned(),
            ));
        }
        Ok(Self { mods, vk })
    }
}

impl std::fmt::Display for Hotkey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let m = self.mods;
        for (on, name) in [
            (m.ctrl, "Ctrl+"),
            (m.alt, "Alt+"),
            (m.shift, "Shift+"),
            (m.win, "Win+"),
        ] {
            if on {
                f.write_str(name)?;
            }
        }
        f.write_str(&name_from_vk(self.vk).unwrap_or_else(|| format!("0x{:02X}", self.vk)))
    }
}

/// Presses one key ("E", "Ctrl") or a combo ("Ctrl+A"): its modifiers are held around the
/// key. Scripts' `key.press` and rebound keys (`Macro::sends`) both come through here.
pub fn press_keys(
    input: &dyn crate::InputBackend,
    name: &str,
    press: crate::Press,
) -> std::result::Result<(), String> {
    use crate::Press;
    let (mods, vk) = match vk_from_name(name) {
        Some(vk) => (Vec::new(), vk),
        None => {
            let h = Hotkey::parse(name).map_err(|e| e.to_string())?;
            let m = h.mods;
            let mods: Vec<u16> = [
                (m.ctrl, 0x11),
                (m.alt, 0x12),
                (m.shift, 0x10),
                (m.win, 0x5B),
            ]
            .into_iter()
            .filter_map(|(on, vk)| on.then_some(vk))
            .collect();
            (mods, h.vk)
        }
    };
    let mut result = Ok(());
    if press != Press::Up {
        for &m in &mods {
            result = result.and(input.key(m, Press::Down));
        }
    }
    result = result.and(input.key(vk, press));
    // Let go of the modifiers even after a failed press, or Ctrl stays stuck down.
    if press != Press::Down {
        for &m in mods.iter().rev() {
            result = result.and(input.key(m, Press::Up));
        }
    }
    result.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_prints() {
        for text in ["Ctrl+Alt+C", "F8", "Shift+Num5", "Win+Space", "Ctrl+F24"] {
            assert_eq!(Hotkey::parse(text).unwrap().to_string(), text);
        }
        let h = Hotkey::parse("alt + ctrl + c").unwrap();
        assert_eq!(h.to_string(), "Ctrl+Alt+C");
        assert_eq!(h.vk, 0x43);
    }

    #[test]
    fn modifier_and_german_keys_can_be_pressed_but_stay_modifiers_in_hotkeys() {
        assert_eq!(vk_from_name("ctrl"), Some(0x11));
        assert_eq!(vk_from_name("Ö"), Some(0xC0));
        assert_eq!(Hotkey::parse("Shift+<").unwrap().to_string(), "Shift+<");
        assert!(Hotkey::parse("Ctrl+Alt").is_err(), "still needs a main key");
    }

    #[test]
    fn rejects_bad_input() {
        for text in ["", "Ctrl+", "Ctrl+Alt", "C+D", "Ctrl+Banana", "F25"] {
            assert!(Hotkey::parse(text).is_err(), "{text:?} should fail");
        }
    }

    #[test]
    fn pause_cannot_be_bound() {
        assert!(Hotkey::parse("Pause").is_err());
        assert!(Hotkey::parse("Ctrl+Pause").is_err());
    }
}
