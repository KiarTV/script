//! Import from Logitech G HUB (ADR 0008): its macros live as JSON in one row of
//! `%LOCALAPPDATA%\LGHUB\settings.db`. We copy the database first and only ever read it.
//!
//! A G HUB "sequence" macro becomes a macro with one Luau step: key and mouse presses with
//! their delays. Toggle sequences become toggle hotkeys that loop, held ones hold hotkeys
//! that loop, simple ones run once. G-key assignments become the G-key's hotkey
//! (`gkeys`), so the macro is on its key right away.
use crate::{
    Error, Macro, Result,
    gkeys::gkey_hotkey,
    model::{HotkeyMode, Light, Step, Trigger},
};
use serde_json::Value;
use std::{collections::HashSet, fmt::Write, path::Path};

/// What an import did, for the import screen.
#[derive(Debug, Default, serde::Serialize)]
pub struct Report {
    pub imported: Vec<Macro>,
    /// (macro name, why it was left out)
    pub skipped: Vec<(String, String)>,
    /// G-keys to set in G HUB: (label like "G4 · M1", keystroke like "F16").
    pub g_hub_keys: Vec<(String, String)>,
}

/// Reads the G HUB settings JSON from a copy of its database (G HUB keeps the file open).
pub fn read_settings(lghub_dir: &Path, scratch: &Path) -> Result<String> {
    copy_settings(lghub_dir, scratch)?;
    let sql = |e: rusqlite::Error| Error::Step(format!("G HUB settings could not be read: {e}"));
    let conn = rusqlite::Connection::open(scratch.join("settings.db")).map_err(sql)?;
    let blob: Vec<u8> = conn
        .query_row("SELECT file FROM data ORDER BY _id DESC LIMIT 1", [], |r| {
            r.get(0)
        })
        .map_err(sql)?;
    drop(conn);
    let _ = std::fs::remove_dir_all(scratch);
    String::from_utf8(blob).map_err(|e| Error::Step(format!("G HUB settings aren't text: {e}")))
}

/// Copies G HUB's settings database (with its WAL files) into `to`: for reading, and as the
/// backup taken before we change G-key assignments (ADR 0011).
pub fn copy_settings(lghub_dir: &Path, to: &Path) -> Result<()> {
    let db = lghub_dir.join("settings.db");
    if !db.exists() {
        return Err(Error::Step(format!(
            "no G HUB settings at {} (is G HUB installed?)",
            db.display()
        )));
    }
    std::fs::create_dir_all(to)?;
    for name in ["settings.db", "settings.db-wal", "settings.db-shm"] {
        let from = lghub_dir.join(name);
        if from.exists() {
            std::fs::copy(&from, to.join(name))?;
        }
    }
    Ok(())
}

/// Macros that type secrets stay in G HUB (Kiar's call): our files can be shared later.
fn looks_secret(name: &str) -> bool {
    let n = name.to_lowercase();
    ["password", "passwort", "pin", "login"]
        .iter()
        .any(|w| n.split(|c: char| !c.is_alphanumeric()).any(|t| t == *w))
}

/// Converts G HUB's settings JSON. `existing` are ids already in Macro tool: those are
/// skipped, so importing twice never overwrites your edits.
pub fn import(settings_json: &str, existing: &HashSet<String>) -> Result<Report> {
    let root: Value = serde_json::from_str(settings_json)?;
    let mut report = Report::default();
    let cards = root["cards"]["cards"]
        .as_array()
        .cloned()
        .unwrap_or_default();

    for card in &cards {
        let macro_ = &card["macro"];
        if macro_["type"] != "SEQUENCE" || card["readOnly"] == true {
            continue;
        }
        let (Some(id), Some(name)) = (card["id"].as_str(), card["name"].as_str()) else {
            continue;
        };
        let skip = |report: &mut Report, why: &str| {
            report.skipped.push((name.to_owned(), why.to_owned()));
        };
        if looks_secret(name) {
            skip(
                &mut report,
                "it looks like it types a password; it stays in G HUB",
            );
            continue;
        }
        if existing.contains(id) {
            skip(&mut report, "already imported");
            continue;
        }
        let seq = &macro_["sequence"];
        let Some((kind, comps)) = [
            ("toggleSequence", HotkeyMode::Toggle),
            ("heldSequence", HotkeyMode::Hold),
            ("simpleSequence", HotkeyMode::Once),
            ("pressSequence", HotkeyMode::Once),
        ]
        .into_iter()
        .find_map(|(k, mode)| {
            seq[k]["components"]
                .as_array()
                .filter(|c| !c.is_empty())
                .map(|c| (mode, c))
        }) else {
            skip(&mut report, "it has no steps");
            continue;
        };
        let default_delay = (seq["useDefaultDelay"] == true)
            .then(|| seq["defaultDelay"].as_u64())
            .flatten();
        let code = luau_of(name, comps, default_delay);

        let slot = assigned_g_key(&root, id);
        let keys = slot
            .and_then(|(g, bank)| gkey_hotkey(g, bank))
            .unwrap_or_default();
        if let Some((g, bank)) = slot {
            let label = format!("G{g} · M{bank}");
            if !report.g_hub_keys.iter().any(|(l, _)| *l == label) {
                report.g_hub_keys.push((label, keys.clone()));
            }
        }
        let mut m = Macro::new(name);
        m.id = id.to_owned();
        m.enabled = slot.is_some();
        m.trigger = Trigger::Hotkey { keys, mode: kind };
        m.steps = vec![Step::Luau { code }];
        m.light = match (slot, macro_["color"]["hex"].as_str()) {
            (Some((g, _)), Some(hex)) => Some(Light {
                key: format!("G{g}"),
                color: hex.to_uppercase(),
            }),
            _ => None,
        };
        m.derive_permissions();
        report.imported.push(m);
    }
    report.g_hub_keys.sort();
    Ok(report)
}

/// The first G910 G-key this card is assigned to, in any profile ("g910_g4_m1" → (4, 1)).
fn assigned_g_key(root: &Value, card_id: &str) -> Option<(u8, u8)> {
    let mut slots: Vec<(u8, u8)> = root["profiles"]["profiles"]
        .as_array()?
        .iter()
        .flat_map(|p| p["assignments"].as_array().cloned().unwrap_or_default())
        .filter(|a| a["cardId"] == card_id)
        .filter_map(|a| {
            let slot = a["slotId"].as_str()?;
            let rest = slot.strip_prefix("g910_g")?;
            let (g, bank) = rest.split_once("_m")?;
            Some((g.parse().ok()?, bank.parse().ok()?))
        })
        .collect();
    slots.sort_by_key(|&(g, bank)| (bank, g));
    slots.first().copied()
}

/// G HUB key events → `key.down`/`key.up`, mouse buttons → `mouse.down`/`mouse.up`,
/// delays → `wait`. Anything we can't do becomes a comment, so nothing is silently lost.
fn luau_of(name: &str, comps: &[Value], default_delay: Option<u64>) -> String {
    let mut out = format!("-- Imported from G HUB: {}\n", one_line(name));
    for (i, c) in comps.iter().enumerate() {
        if let Some(ms) = c["delay"]["durationMs"].as_u64() {
            let _ = writeln!(out, "wait({ms})");
            continue;
        }
        let dir = |v: &Value| if v["isDown"] == true { "down" } else { "up" };
        if let Some(k) = c.get("keyboard") {
            let usage = k["hidUsage"]
                .as_str()
                .and_then(|u| u.parse().ok())
                .unwrap_or(0);
            let shown = k["displayName"].as_str().unwrap_or("?");
            match key_name(usage, shown) {
                Some(key) => {
                    let _ = writeln!(out, "key.{}({key:?})", dir(k));
                }
                None => {
                    let _ = writeln!(out, "-- key {shown:?} {} (not supported yet)", dir(k));
                }
            }
        } else if let Some(b) = c["mouse"].get("button") {
            match b["hidUsage"].as_str() {
                Some("1") => {
                    let _ = writeln!(out, "mouse.{}(\"left\")", dir(b));
                }
                Some("2") => {
                    let _ = writeln!(out, "mouse.{}(\"right\")", dir(b));
                }
                other => {
                    let n = one_line(other.unwrap_or("?"));
                    let _ = writeln!(out, "-- mouse button {n} {} (not supported yet)", dir(b));
                }
            }
        } else {
            let what = one_line(c["name"].as_str().unwrap_or("an action"));
            let _ = writeln!(out, "-- G HUB {what} (only G HUB can do this)");
        }
        if let Some(ms) = default_delay
            && comps.get(i + 1).is_some_and(|n| n.get("delay").is_none())
        {
            let _ = writeln!(out, "wait({ms})");
        }
    }
    out
}

/// G HUB text goes into `--` comments; a line break would end the comment and run the rest.
fn one_line(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect()
}

/// HID keyboard usage → our key name. Letters and digits use G HUB's display name, which
/// already follows the keyboard layout (QWERTZ Y/Z).
pub(crate) fn key_name(usage: u16, shown: &str) -> Option<String> {
    let named = match usage {
        40 => "Enter",
        41 => "Esc",
        42 => "Backspace",
        43 => "Tab",
        44 => "Space",
        73 => "Insert",
        74 => "Home",
        75 => "PageUp",
        76 => "Delete",
        77 => "End",
        78 => "PageDown",
        79 => "Right",
        80 => "Left",
        81 => "Down",
        82 => "Up",
        51 => "Ö",
        100 => "<",
        224 | 228 => "Ctrl",
        225 | 229 => "Shift",
        226 => "Alt",
        58..=69 => return Some(format!("F{}", usage - 57)),
        89..=97 => return Some(format!("Num{}", usage - 88)),
        98 => "Num0",
        4..=39
            if shown.chars().count() == 1 && shown.chars().all(|c| c.is_ascii_alphanumeric()) =>
        {
            return Some(shown.to_ascii_uppercase());
        }
        _ => return None,
    };
    Some(named.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hotkey::vk_from_name;

    /// A made-up G HUB file in the real shape (not Kiar's data).
    const SAMPLE: &str = r##"{
      "cards": { "cards": [
        { "id": "11111111-0000-4000-8000-000000000001", "name": "E spam", "attribute": "MACRO_PLAYBACK",
          "macro": { "type": "SEQUENCE", "color": { "hex": "#f82f25" }, "sequence": {
            "heldSequence": { "components": [
              { "delay": { "durationMs": 10 } },
              { "keyboard": { "displayName": "E", "hidUsage": "8", "isDown": true } },
              { "delay": { "durationMs": 20 } },
              { "keyboard": { "displayName": "E", "hidUsage": "8" } } ] },
            "toggleSequence": {}, "simpleSequence": {} } } },
        { "id": "11111111-0000-4000-8000-000000000002", "name": "Click spam", "attribute": "MACRO_PLAYBACK",
          "macro": { "type": "SEQUENCE", "sequence": { "toggleSequence": { "components": [
              { "mouse": { "button": { "hidUsage": "1", "isDown": true } } },
              { "mouse": { "button": { "hidUsage": "1" } } },
              { "mouse": { "button": { "hidUsage": "5", "isDown": true } } },
              { "name": "DPI_CYCLE", "type": "MOUSE", "mouseMacro": { "action": "DPI_CYCLE" } } ] } } } },
        { "id": "11111111-0000-4000-8000-000000000003", "name": "Chat hello", "attribute": "MACRO_PLAYBACK",
          "macro": { "type": "SEQUENCE", "sequence": { "useDefaultDelay": true, "defaultDelay": 50,
            "simpleSequence": { "components": [
              { "keyboard": { "displayName": "UMSCHALT", "hidUsage": "225", "isDown": true } },
              { "keyboard": { "displayName": "H", "hidUsage": "11", "isDown": true } },
              { "keyboard": { "displayName": "EINGABE", "hidUsage": "40", "isDown": true } } ] } } } },
        { "id": "11111111-0000-4000-8000-000000000004", "name": "Password", "attribute": "MACRO_PLAYBACK",
          "macro": { "type": "SEQUENCE", "sequence": { "simpleSequence": { "components": [
              { "keyboard": { "displayName": "A", "hidUsage": "4", "isDown": true } } ] } } } },
        { "id": "11111111-0000-4000-8000-000000000005", "name": "Empty", "attribute": "MACRO_PLAYBACK",
          "macro": { "type": "SEQUENCE", "sequence": { "simpleSequence": {} } } },
        { "id": "PRESET_X", "name": "Preset", "readOnly": true, "attribute": "MACRO_PLAYBACK",
          "macro": { "type": "SEQUENCE", "sequence": {} } },
        { "id": "a", "name": "OBS", "macro": { "type": "ACTION" } }
      ] },
      "profiles": { "profiles": [ { "name": "Desktop", "assignments": [
        { "cardId": "11111111-0000-4000-8000-000000000001", "slotId": "g910_g4_m2" },
        { "cardId": "11111111-0000-4000-8000-000000000001", "slotId": "g910_g4_m1" },
        { "cardId": "11111111-0000-4000-8000-000000000002", "slotId": "g502hero_g4_m1" }
      ] } ] }
    }"##;

    fn run() -> Report {
        import(SAMPLE, &HashSet::new()).unwrap()
    }

    #[test]
    fn names_with_line_breaks_stay_inside_comments() {
        let comps: Vec<Value> = serde_json::from_str(
            r#"[{"name":"DPI\nmouse.down(\"left\")"},{"mouse":{"button":{"hidUsage":"5\rx()","isDown":true}}}]"#,
        )
        .unwrap();
        let code = luau_of("Evil\nkey.down(\"A\")", &comps, None);
        assert!(code.lines().all(|l| l.starts_with("--")), "{code}");
    }

    #[test]
    fn imports_own_sequences_and_skips_the_rest() {
        let r = run();
        let names: Vec<_> = r.imported.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(names, ["E spam", "Click spam", "Chat hello"]);
        let skipped: Vec<_> = r.skipped.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(skipped, ["Password", "Empty"]);
    }

    #[test]
    fn g_key_assignment_becomes_its_hotkey_and_turns_it_on() {
        let r = run();
        let e = &r.imported[0];
        assert_eq!(e.id, "11111111-0000-4000-8000-000000000001");
        assert!(e.enabled);
        // M1 wins over M2; held → hold + loop.
        assert_eq!(
            e.trigger,
            Trigger::Hotkey {
                keys: "F16".into(),
                mode: HotkeyMode::Hold
            }
        );
        assert_eq!(
            e.light.as_ref().map(|l| (l.key.as_str(), l.color.as_str())),
            Some(("G4", "#F82F25"))
        );
        assert_eq!(r.g_hub_keys, [("G4 · M1".to_owned(), "F16".to_owned())]);
        // Mouse G-keys aren't the keyboard's: not assigned, so off.
        assert!(!r.imported[1].enabled);
        assert_eq!(
            r.imported[1].trigger,
            Trigger::Hotkey {
                keys: String::new(),
                mode: HotkeyMode::Toggle
            }
        );
    }

    #[test]
    fn steps_become_luau_and_nothing_is_silently_dropped() {
        let r = run();
        let code = |i: usize| match &r.imported[i].steps[0] {
            Step::Luau { code } => code.clone(),
            other => panic!("{other:?}"),
        };
        assert!(code(0).contains("wait(10)\nkey.down(\"E\")\nwait(20)\nkey.up(\"E\")"));
        let click = code(1);
        assert!(click.contains("mouse.down(\"left\")\nmouse.up(\"left\")"));
        assert!(click.contains("-- mouse button 5 down (not supported yet)"));
        assert!(click.contains("-- G HUB DPI_CYCLE (only G HUB can do this)"));
        // Default delay between events, and German names mapped.
        assert!(code(2).contains(
            "key.down(\"Shift\")\nwait(50)\nkey.down(\"H\")\nwait(50)\nkey.down(\"Enter\")"
        ));
        assert!(
            matches!(
                r.imported[2].trigger,
                Trigger::Hotkey {
                    mode: HotkeyMode::Once,
                    ..
                }
            ),
            "simple runs once"
        );
    }

    #[test]
    fn every_key_name_it_writes_can_be_pressed() {
        for usage in [
            4, 11, 30, 39, 40, 42, 43, 44, 51, 59, 79, 82, 100, 224, 225, 226,
        ] {
            let shown = match usage {
                4 => "A",
                11 => "H",
                30 => "1",
                39 => "0",
                _ => "?",
            };
            let name = key_name(usage, shown).unwrap();
            assert!(vk_from_name(&name).is_some(), "{usage} → {name}");
        }
    }

    #[test]
    fn importing_twice_keeps_your_edits() {
        let first = run();
        let have: HashSet<_> = first.imported.iter().map(|m| m.id.clone()).collect();
        let again = import(SAMPLE, &have).unwrap();
        assert!(again.imported.is_empty());
        assert!(
            again
                .skipped
                .iter()
                .any(|(_, why)| why == "already imported")
        );
    }

    #[test]
    fn secrets_are_recognised_by_word() {
        assert!(looks_secret("Password"));
        assert!(looks_secret("steam login"));
        assert!(!looks_secret("Spinning top"));
    }
}
