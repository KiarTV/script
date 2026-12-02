//! G-keys reach us as keystrokes G HUB sends (ADR 0007): G1–G9 in bank M1 send F13–F21,
//! M2 adds Ctrl, M3 adds Shift. The UI mirrors this table in
//! `ui/src/features/macros/keyboard.ts`; keep the two in sync.

/// The hotkey a G-key sends in a bank, e.g. G4 in M2 → "Ctrl+F16".
pub fn gkey_hotkey(g: u8, bank: u8) -> Option<String> {
    if !(1..=9).contains(&g) {
        return None;
    }
    let prefix = match bank {
        1 => "",
        2 => "Ctrl+",
        3 => "Shift+",
        _ => return None,
    };
    Some(format!("{prefix}F{}", 12 + g))
}

/// The G-key and bank behind a hotkey, if it is one of ours.
pub fn gkey_of(hotkey: &str) -> Option<(u8, u8)> {
    (1..=3)
        .flat_map(|bank| (1..=9).map(move |g| (g, bank)))
        .find(|&(g, bank)| gkey_hotkey(g, bank).is_some_and(|h| h.eq_ignore_ascii_case(hotkey)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hotkey::Hotkey;

    #[test]
    fn table_round_trips_and_parses() {
        assert_eq!(gkey_hotkey(1, 1).as_deref(), Some("F13"));
        assert_eq!(gkey_hotkey(4, 2).as_deref(), Some("Ctrl+F16"));
        assert_eq!(gkey_hotkey(9, 3).as_deref(), Some("Shift+F21"));
        assert_eq!(gkey_hotkey(10, 1), None);
        for bank in 1..=3 {
            for g in 1..=9 {
                let h = gkey_hotkey(g, bank).unwrap();
                assert_eq!(gkey_of(&h), Some((g, bank)));
                assert_eq!(Hotkey::parse(&h).unwrap().to_string(), h);
            }
        }
        assert_eq!(gkey_of("F8"), None);
    }
}
