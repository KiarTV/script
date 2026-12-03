//! Puts Macro tool's G-key keystrokes into G HUB (ADR 0011): each G-key that has a macro
//! here gets a keystroke card sending its hotkey from `engine::gkeys` (G4 in M2 → Ctrl+F16).
//! Same websocket as `ghub_bank`; `SET /assignment` is the message G HUB's own window sends.
use crate::ghub_bank::{Socket, connect, get, text};
use engine::{Error, Result, gkeys::gkey_hotkey};
use serde_json::{Value, json};
use std::time::Duration;
use tungstenite::{Message, stream::MaybeTlsStream};

/// Sets G HUB's active profile so each (G-key, bank) in `slots` sends our hotkey.
/// Returns how many were set; stops at the first one G HUB refuses.
pub fn set_ghub_gkeys(slots: &[(u8, u8)]) -> Result<usize> {
    let net = |e: tungstenite::Error| Error::Step(format!("G HUB didn't answer: {e}"));
    let mut ws = connect().map_err(net)?;
    if let MaybeTlsStream::Plain(s) = ws.get_ref() {
        // Without this a silent G HUB would hang the command forever.
        s.set_read_timeout(Some(Duration::from_secs(5)))?;
    }
    ws.send(text(get("profile", "/profile/active")))
        .map_err(net)?;
    let profile = reply(&mut ws, "profile").map_err(net)?["payload"]["id"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| Error::Step("G HUB didn't say which profile is active".into()))?;
    for &(g, bank) in slots {
        let msg = assignment(&profile, g, bank)
            .ok_or_else(|| Error::Step(format!("G{g} · M{bank} isn't a G-key")))?;
        let id = msg["msgId"].as_str().unwrap_or_default().to_owned();
        ws.send(text(msg)).map_err(net)?;
        let r = reply(&mut ws, &id).map_err(net)?;
        if r["result"]["code"] != "SUCCESS" {
            return Err(Error::Step(format!(
                "G HUB refused G{g} · M{bank}: {}",
                r["result"]
            )));
        }
    }
    let _ = ws.close(None);
    Ok(slots.len())
}

fn reply(ws: &mut Socket, id: &str) -> std::result::Result<Value, tungstenite::Error> {
    loop {
        if let Message::Text(body) = ws.read()?
            && let Ok(v) = serde_json::from_str::<Value>(body.as_str())
            && v["msgId"] == id
        {
            return Ok(v);
        }
    }
}

/// The `SET /assignment` for one G-key. The card id is fixed per key, so setting it again
/// updates our card instead of adding another one to G HUB.
fn assignment(profile: &str, g: u8, bank: u8) -> Option<Value> {
    let hotkey = gkey_hotkey(g, bank)?;
    let modifiers: &[u8] = match bank {
        2 => &[224], // left Ctrl (HID)
        3 => &[225], // left Shift
        _ => &[],
    };
    let slot = format!("g910_g{g}_m{bank}");
    Some(
        json!({ "msgId": slot, "verb": "SET", "path": "/assignment", "payload": {
        "profile": profile,
        "slotId": slot,
        "updateCard": true,
        "card": {
            "id": format!("4d616372-6f74-6f6f-6c00-0000000000{g}{bank}"),
            "name": format!("Macro tool G{g} M{bank}"),
            "attribute": "MACRO_PLAYBACK",
            "readOnly": false,
            "macro": { "type": "KEYSTROKE", "actionName": hotkey, "keystroke": {
                "code": 103 + u16::from(g), // HID usage: F13 = 0x68
                "modifiers": modifiers,
            } },
        },
    } }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cards_send_the_engine_s_hotkeys() {
        let m = assignment("p1", 4, 2).unwrap();
        assert_eq!(m["payload"]["slotId"], "g910_g4_m2");
        assert_eq!(m["payload"]["profile"], "p1");
        let card = &m["payload"]["card"];
        assert_eq!(card["macro"]["actionName"], "Ctrl+F16");
        assert_eq!(card["macro"]["keystroke"]["code"], 0x6B); // F16
        assert_eq!(card["macro"]["keystroke"]["modifiers"], json!([224]));
        assert_eq!(card["id"], "4d616372-6f74-6f6f-6c00-000000000042");
        let first = assignment("p1", 1, 1).unwrap();
        assert_eq!(first["payload"]["card"]["macro"]["keystroke"]["code"], 0x68); // F13
        assert_eq!(
            assignment("p1", 9, 3).unwrap()["payload"]["card"]["macro"]["keystroke"]["modifiers"],
            json!([225])
        );
        assert!(assignment("p1", 10, 1).is_none());
    }
}
