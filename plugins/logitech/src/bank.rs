//! Which G-key bank (M1–M3) the G910 is on, from G HUB itself (ADR 0010).
//!
//! The M-keys send no keystroke, but G HUB's agent serves a local websocket
//! (`ws://127.0.0.1:9010`, the one its own window uses). We only read from it: the device
//! list to find the G910, its `mstate` (the bank), and the `mstate/changed` notice.
//! No G HUB = we retry every few seconds and nothing else happens.
use serde_json::{Value, json};
use std::{net::TcpStream, thread, time::Duration};
use tungstenite::{ClientRequestBuilder, Message, http::Uri};

const URL: &str = "ws://127.0.0.1:9010";
const RETRY: Duration = Duration::from_secs(5);

/// Starts a thread that calls `on_bank(1..=3)` with the G910's bank now and on every change.
pub fn watch_ghub_bank(on_bank: impl Fn(u8) + Send + 'static) {
    let spawned = thread::Builder::new()
        .name("ghub-bank".into())
        .spawn(move || {
            loop {
                if let Err(e) = follow(&on_bank) {
                    tracing::debug!("G HUB bank watch: {e}");
                }
                thread::sleep(RETRY);
            }
        });
    if let Err(e) = spawned {
        tracing::warn!("G HUB bank watch not started: {e}");
    }
}

pub(crate) type Socket = tungstenite::WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>;

/// Connects to G HUB's agent the way its own window does.
pub(crate) fn connect() -> Result<Socket, tungstenite::Error> {
    let uri: Uri = URL.parse().map_err(tungstenite::http::Error::from)?;
    let request = ClientRequestBuilder::new(uri)
        .with_header("Origin", "file://")
        .with_sub_protocol("json");
    Ok(tungstenite::connect(request)?.0)
}

fn follow(on_bank: &impl Fn(u8)) -> Result<(), tungstenite::Error> {
    let mut ws = connect()?;
    ws.send(text(get("devices", "/devices/list")))?;
    ws.send(text(
        json!({ "msgId": "changed", "verb": "SUBSCRIBE", "path": "/input/mstate/changed" }),
    ))?;
    let mut g910: Option<String> = None;
    loop {
        let Message::Text(body) = ws.read()? else {
            continue; // pings are answered by `read`
        };
        let Ok(msg) = serde_json::from_str::<Value>(body.as_str()) else {
            continue;
        };
        match on_message(&msg, &mut g910) {
            Step::Bank(b) => on_bank(b),
            Step::Ask(path) => ws.send(text(get("mstate", &path)))?,
            Step::Nothing => {}
        }
    }
}

pub(crate) fn text(m: Value) -> Message {
    Message::text(m.to_string())
}

pub(crate) fn get(id: &str, path: &str) -> Value {
    json!({ "msgId": id, "verb": "GET", "path": path })
}

#[derive(Debug, PartialEq)]
enum Step {
    Bank(u8),
    /// Read the bank at this path.
    Ask(String),
    Nothing,
}

/// One message from G HUB → what to do. A change notice names the device and carries the
/// new bank in `currentMstate` (one notice per M-key press and one per release).
fn on_message(msg: &Value, g910: &mut Option<String>) -> Step {
    let mstate = |id: &str| Step::Ask(format!("/input/{id}/mstate"));
    let bank = |mode: &Value| match mode.as_u64() {
        Some(b @ 1..=3) => Step::Bank(b as u8),
        _ => Step::Nothing,
    };
    match msg["msgId"].as_str() {
        Some("devices") => {
            *g910 = msg["payload"]["deviceInfos"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|d| d["deviceModel"] == "g910")
                .and_then(|d| d["id"].as_str())
                .map(str::to_owned);
            g910.as_deref().map_or(Step::Nothing, mstate)
        }
        Some("mstate") => bank(&msg["payload"]["mode"]),
        _ if msg["path"] == "/input/mstate/changed"
            && msg["payload"]["device"]["deviceModel"] == "g910" =>
        {
            bank(&msg["payload"]["currentMstate"]["mode"])
        }
        _ => Step::Nothing,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_g910_reads_its_bank_then_follows_changes() {
        let mut g910 = None;
        let devices = json!({ "msgId": "devices", "payload": { "deviceInfos": [
            { "id": "dev00000000", "deviceModel": "pro_x2_gaming_wireless_headset" },
            { "id": "dev00000001", "deviceModel": "g910" } ] } });
        assert_eq!(
            on_message(&devices, &mut g910),
            Step::Ask("/input/dev00000001/mstate".into())
        );
        let state =
            json!({ "msgId": "mstate", "payload": { "mode": 2, "state": "INVALID_STATE" } });
        assert_eq!(on_message(&state, &mut g910), Step::Bank(2));
        // As G HUB sends it when M3 is pressed (trimmed).
        let changed = json!({ "verb": "BROADCAST", "path": "/input/mstate/changed", "payload": {
            "device": { "id": "dev00000001", "deviceModel": "g910" },
            "previousMstate": { "mode": 2, "state": "RELEASED" },
            "currentMstate": { "mode": 3, "state": "PRESSED" } } });
        assert_eq!(on_message(&changed, &mut g910), Step::Bank(3));
        let mouse = json!({ "path": "/input/mstate/changed", "payload": {
            "device": { "deviceModel": "g502x_plus" }, "currentMstate": { "mode": 2 } } });
        assert_eq!(on_message(&mouse, &mut g910), Step::Nothing);
        let odd = json!({ "msgId": "mstate", "payload": { "mode": 7 } });
        assert_eq!(on_message(&odd, &mut g910), Step::Nothing);
    }

    #[test]
    fn without_a_g910_nothing_happens() {
        let mut g910 = None;
        let devices = json!({ "msgId": "devices", "payload": { "deviceInfos": [] } });
        assert_eq!(on_message(&devices, &mut g910), Step::Nothing);
        let changed = json!({ "path": "/input/mstate/changed" });
        assert_eq!(on_message(&changed, &mut g910), Step::Nothing);
    }
}
