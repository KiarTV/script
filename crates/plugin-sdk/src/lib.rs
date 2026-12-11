//! What Macro tool and its plugins say to each other (ADR 0034). A plugin is its own
//! program: Macro tool writes one JSON request per line to its stdin, the plugin answers
//! one JSON line per request on stdout, and may send events on stdout at any time.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{BufRead, Write};

/// `manifest.json`, shipped next to `plugin.exe` and signed (`manifest.sig`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    /// Lowercase letters, digits and `_`; also the plugin's name in scripts.
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    /// sha256 of `plugin.exe`, lowercase hex.
    pub sha256: String,
    /// Takes `light` calls for keyboard keys.
    #[serde(default)]
    pub lighting: bool,
    /// Sends `bank` events (the G-key bank, 1–3).
    #[serde(default)]
    pub bank: bool,
    #[serde(default)]
    pub actions: Vec<Action>,
    #[serde(default)]
    pub settings: Vec<Setting>,
}

/// Something a key, a step or a script can do: `discord.mute()`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Action {
    pub id: String,
    pub label: String,
    /// It turns something on or off: takes `to` (none = flip) and answers the new state.
    #[serde(default)]
    pub switch: bool,
    /// It takes a number (`discord.mic_volume(80)`): the range the app's field allows.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Amount>,
    /// It takes one of a list the plugin gives (`choices`), e.g. a voice channel: the heading
    /// of that list ("Voice channel"). The pick is passed as text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub choose: Option<String>,
    /// The heading it's listed under on the plugin's key page ("Your voice").
    #[serde(default)]
    pub group: String,
    /// One line on what it does.
    #[serde(default)]
    pub hint: String,
}

/// The numbers an action takes, e.g. 0–100 %.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Amount {
    pub min: f64,
    pub max: f64,
    #[serde(default)]
    pub unit: String,
}

/// One entry of an action's list: `value` is passed to the action, `label` shown, under
/// the heading `group` (a server's name).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Choice {
    pub value: String,
    pub label: String,
    #[serde(default)]
    pub group: String,
}

/// A button on the plugin's card in Settings → Plugins.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Setting {
    pub id: String,
    pub label: String,
}

/// What a settings button did: shown in plain words; macros in it are added to the app.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SettingResult {
    pub message: String,
    #[serde(default)]
    pub macros: Vec<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "call", rename_all = "snake_case")]
pub enum Call {
    /// `rgb` none = give the key back to its normal lighting.
    Light {
        key: String,
        rgb: Option<(u8, u8, u8)>,
        #[serde(default)]
        pulse: bool,
    },
    Action {
        action: String,
        to: Option<bool>,
        /// For actions that take a number or text (`choose`).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        value: Option<Value>,
    },
    /// The list an action with `choose` offers.
    Choices { choices: String },
    /// A settings button (named `setting`: `id` is the request's).
    Setting { setting: String },
    /// Macro tool is closing: clean up and exit.
    Stop,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Request {
    pub id: u64,
    #[serde(flatten)]
    pub call: Call,
}

/// One line from the plugin.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Out {
    Reply {
        id: u64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        ok: Option<Value>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        err: Option<String>,
    },
    Event {
        event: String,
        value: Value,
    },
}

/// What a plugin implements. Unused calls answer "not supported".
pub trait Plugin {
    fn light(
        &mut self,
        _key: &str,
        _rgb: Option<(u8, u8, u8)>,
        _pulse: bool,
    ) -> Result<(), String> {
        Ok(())
    }
    /// The new state for switch actions, `None` for others.
    fn action(
        &mut self,
        action: &str,
        _to: Option<bool>,
        _value: Option<Value>,
    ) -> Result<Option<bool>, String> {
        Err(format!("no action {action:?}"))
    }
    /// The list for an action with `choose`.
    fn choices(&mut self, action: &str) -> Result<Vec<Choice>, String> {
        Err(format!("no list for {action:?}"))
    }
    fn setting(&mut self, id: &str) -> Result<SettingResult, String> {
        Err(format!("no setting {id:?}"))
    }
    /// Called once on `stop` before the plugin exits.
    fn stop(&mut self) {}
}

/// Sends an event to Macro tool, from any thread: `emit("bank", 2.into())`.
pub fn emit(event: &str, value: Value) {
    write_line(&Out::Event {
        event: event.into(),
        value,
    });
}

fn write_line(out: &Out) {
    if let Ok(line) = serde_json::to_string(out) {
        let mut so = std::io::stdout().lock();
        let _ = writeln!(so, "{line}");
        let _ = so.flush();
    }
}

/// Answers Macro tool's requests one at a time until `stop` or Macro tool goes away.
pub fn serve(mut plugin: impl Plugin) {
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let Ok(req) = serde_json::from_str::<Request>(&line) else {
            continue; // not ours to answer: Macro tool never sends this
        };
        let stop = req.call == Call::Stop;
        let result = handle(&mut plugin, req.call);
        let (ok, err) = match result {
            Ok(v) => (Some(v), None),
            Err(e) => (None, Some(e)),
        };
        write_line(&Out::Reply {
            id: req.id,
            ok,
            err,
        });
        if stop {
            break;
        }
    }
    plugin.stop();
}

fn handle(p: &mut impl Plugin, call: Call) -> Result<Value, String> {
    let json = |v: Result<Value, serde_json::Error>| v.map_err(|e| e.to_string());
    match call {
        Call::Light { key, rgb, pulse } => p.light(&key, rgb, pulse).map(|()| Value::Null),
        Call::Action { action, to, value } => {
            json(serde_json::to_value(p.action(&action, to, value)?))
        }
        Call::Setting { setting } => json(serde_json::to_value(p.setting(&setting)?)),
        Call::Choices { choices } => json(serde_json::to_value(p.choices(&choices)?)),
        Call::Stop => Ok(Value::Null),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_and_replies_read_as_the_lines_on_the_pipe() {
        let r: Request =
            serde_json::from_str(r#"{"id":3,"call":"action","action":"mute","to":null}"#).unwrap();
        assert_eq!(
            r.call,
            Call::Action {
                action: "mute".into(),
                to: None,
                value: None
            }
        );
        let r: Request = serde_json::from_str(
            r#"{"id":4,"call":"action","action":"mic_volume","to":null,"value":80}"#,
        )
        .unwrap();
        assert!(matches!(r.call, Call::Action { value: Some(v), .. } if v == 80));
        let r: Request = serde_json::from_str(
            r#"{"id":5,"call":"action","action":"join","to":null,"value":"1234567890123456789"}"#,
        )
        .unwrap();
        assert!(
            matches!(r.call, Call::Action { value: Some(v), .. } if v == "1234567890123456789")
        );
        let r: Request =
            serde_json::from_str(r#"{"id":6,"call":"choices","choices":"join"}"#).unwrap();
        assert_eq!(
            r.call,
            Call::Choices {
                choices: "join".into()
            }
        );
        let reply: Out = serde_json::from_str(r#"{"id":3,"ok":true}"#).unwrap();
        assert!(matches!(
            reply,
            Out::Reply {
                id: 3,
                ok: Some(Value::Bool(true)),
                err: None
            }
        ));
        let ev: Out = serde_json::from_str(r#"{"event":"bank","value":2}"#).unwrap();
        assert!(matches!(ev, Out::Event { .. }));
    }
}
