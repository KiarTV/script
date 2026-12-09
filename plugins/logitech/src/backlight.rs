//! What G HUB lights the G910 with, so the Macros page can show the keyboard as it really
//! looks (ADR 0009). Read from the same settings JSON as the import (`ghub::read_settings`).
//!
//! The profile in use is G HUB's last used one. Its software lighting card points at a
//! per-key effect (`lighting_effects/<id>`: colours per HID usage, per G-key, per logo);
//! without one the profile's firmware card gives one fixed colour or "off".
use crate::ghub::key_name;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};

/// The G910's backlight. Colours are `#rrggbb`; `#000000` is off.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Backlight {
    /// The colour most keys have.
    pub base: String,
    /// Keys whose colour differs from `base`, by our key names (`A`, `F6`, `G1`, `Logo`…).
    pub keys: BTreeMap<String, String>,
}

const OFF: &str = "#000000";

/// From the settings JSON. `None` when the profile uses an effect we can't show (cycle,
/// breathing, screen sampler…).
pub fn backlight(settings_json: &str) -> Option<Backlight> {
    let root: Value = serde_json::from_str(settings_json).ok()?;
    let root = &root;
    let profile = root["profiles/auto_switching/s_last_used_profile"].as_str()?;
    let cards = root["cards"]["cards"].as_array()?;
    let software = cards.iter().find(|c| {
        c["attribute"] == "SOFTWARE_LIGHTING_SETTINGS"
            && c["profileId"] == profile
            && c["softwareLightingSettings"]["devices"]["g910"].is_string()
    });
    if let Some(card) = software {
        let effect = card["softwareLightingSettings"]["effects"][0]["id"].as_str()?;
        return per_key(&root[format!("lighting_effects/{effect}").as_str()]);
    }
    let card_id = root["profiles"]["profiles"]
        .as_array()?
        .iter()
        .find(|p| p["id"] == profile)?["assignments"]
        .as_array()?
        .iter()
        .find(|a| a["slotId"] == "g910_lighting_setting_firmware")?["cardId"]
        .as_str()?;
    let card = cards.iter().find(|c| c["id"] == card_id)?;
    let primary = card["firmwareLightingSettings"]["effects"]
        .as_array()?
        .iter()
        .find(|e| e["zoneType"] == "ZONE_PRIMARY")?;
    let base = match primary["id"].as_str()? {
        "OFF" => OFF.to_owned(),
        "FIXED" => color(&primary["fixedParams"]["color"])?,
        _ => return None,
    };
    Some(Backlight {
        base,
        keys: BTreeMap::new(),
    })
}

fn per_key(effect: &Value) -> Option<Backlight> {
    let slots = effect["fixedInfo"]["lightingSlots"]["infoMap"].as_object()?;
    let mut all: Vec<(String, String)> = Vec::new();
    for (zone, slot) in slots {
        let Some(map) = slot["perKeyMap"]["colorCodeMap"].as_object() else {
            continue;
        };
        for (code, c) in map {
            let (Ok(code), Some(hex)) = (code.parse::<u16>(), color(c)) else {
                continue;
            };
            let name = match zone.as_str() {
                "PERKEY_KEYBOARD" => qwertz_name(code),
                "PERKEY_GKEY" if (1..=9).contains(&code) => Some(format!("G{code}")),
                "PERKEY_BRANDING" if code == 1 => Some("Logo".to_owned()),
                _ => None,
            };
            if let Some(name) = name {
                all.push((name, hex));
            }
        }
    }
    let mut count: HashMap<&str, usize> = HashMap::new();
    for (_, hex) in &all {
        *count.entry(hex).or_default() += 1;
    }
    let base = count
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0)))?
        .0
        .to_owned();
    let keys = all.into_iter().filter(|(_, hex)| *hex != base).collect();
    Some(Backlight { base, keys })
}

/// HID usage → the key's name on Kiar's German board: Y and Z swap places.
fn qwertz_name(usage: u16) -> Option<String> {
    match usage {
        4..=29 => {
            let c = char::from(b'A' + (usage - 4) as u8);
            Some(match c {
                'Y' => "Z".to_owned(),
                'Z' => "Y".to_owned(),
                _ => c.to_string(),
            })
        }
        30..=38 => Some(char::from(b'1' + (usage - 30) as u8).to_string()),
        39 => Some("0".to_owned()),
        _ => key_name(usage, ""),
    }
}

/// G HUB writes colours as `{"hex": "#00a9e0"}` or `{"rgba": {"red": 0..1, …}}`, where a
/// missing channel is 0.
fn color(c: &Value) -> Option<String> {
    if let Some(hex) = c["hex"].as_str() {
        return engine::light::parse_color(hex).map(|(r, g, b)| format!("#{r:02x}{g:02x}{b:02x}"));
    }
    let rgba = c["rgba"].as_object()?;
    let ch = |k: &str| {
        let v = rgba.get(k).and_then(Value::as_f64).unwrap_or(0.0);
        // G HUB mixes 0..1 and 0..255 scales between versions.
        let v = if v > 1.0 { v / 255.0 } else { v };
        (v.clamp(0.0, 1.0) * 255.0).round() as u8
    };
    Some(format!(
        "#{:02x}{:02x}{:02x}",
        ch("red"),
        ch("green"),
        ch("blue")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn profile(cards: Value, effects: Value) -> Value {
        let mut root = json!({
            "profiles/auto_switching/s_last_used_profile": "p1",
            "profiles": { "profiles": [ { "id": "p1", "assignments": [
                { "slotId": "g910_lighting_setting_firmware", "cardId": "fw" } ] } ] },
            "cards": { "cards": cards },
        });
        for (k, v) in effects.as_object().into_iter().flatten() {
            root[k] = v.clone();
        }
        root
    }

    #[test]
    fn per_key_effect_gives_base_and_exceptions() {
        let root = profile(
            json!([{ "id": "sw", "attribute": "SOFTWARE_LIGHTING_SETTINGS", "profileId": "p1",
                "softwareLightingSettings": { "devices": { "g910": "KEYBOARD_RGB_PER_KEY" },
                    "effects": [ { "id": "e1" } ] } }]),
            json!({ "lighting_effects/e1": { "fixedInfo": { "lightingSlots": { "infoMap": {
                "PERKEY_KEYBOARD": { "perKeyMap": { "colorCodeMap": {
                    "4": { "hex": "#00a9e0" }, "28": { "hex": "#00a9e0" }, "29": { "hex": "#FF0000" },
                    "58": { "hex": "#00a9e0" } } } },
                "PERKEY_GKEY": { "perKeyMap": { "colorCodeMap": { "1": { "hex": "#00ff00" } } } },
                "PERKEY_BRANDING": { "perKeyMap": { "colorCodeMap": { "1": { "hex": "#00a9e0" } } } }
            } } } } }),
        );
        let b = backlight(&root.to_string()).unwrap();
        assert_eq!(b.base, "#00a9e0");
        // HID 29 is the key labelled Y on a German board.
        assert_eq!(
            b.keys,
            BTreeMap::from([
                ("Y".into(), "#ff0000".into()),
                ("G1".into(), "#00ff00".into())
            ])
        );
    }

    #[test]
    fn firmware_card_gives_one_colour_or_off() {
        let fw = |effect: Value| {
            profile(
                json!([{ "id": "fw", "firmwareLightingSettings": { "effects": [ effect ] } }]),
                json!({}),
            )
        };
        let fixed = fw(json!({ "id": "FIXED", "zoneType": "ZONE_PRIMARY",
            "fixedParams": { "color": { "rgba": { "alpha": 1, "blue": 1, "green": 0.862745106 } } } }));
        assert_eq!(backlight(&fixed.to_string()).unwrap().base, "#00dcff");
        let off = fw(json!({ "id": "OFF", "zoneType": "ZONE_PRIMARY" }));
        assert_eq!(backlight(&off.to_string()).unwrap().base, OFF);
        let cycle = fw(json!({ "id": "CYCLE", "zoneType": "ZONE_PRIMARY" }));
        assert_eq!(backlight(&cycle.to_string()), None);
    }
}
