//! The Discord plugin (ADR 0035): your voice in Discord (mute, push to talk, deafen,
//! volumes, mic processing, leave the call) through Discord's own local connection, as G HUB
//! does. "Connect" asks Discord once ("Allow Macro tool?"); the login token stays in this
//! plugin's folder (gone with Remove).
//!
//! The connection stays open while the plugin runs: Discord puts voice settings an app
//! changed back the way they were when that app disconnects (RPC docs, SET_VOICE_SETTINGS).
mod rpc;

use base64::Engine as _;
use plugin_sdk::{Plugin, SettingResult, serve};
use rpc::Rpc;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::{SystemTime, UNIX_EPOCH},
};

/// Kiar's Discord app (Developer Portal → Application ID). Public: it names the app, it
/// isn't a secret. Only its owner and the testers added there can use it (Discord's rule).
const CLIENT_ID: &str = "1579641549044584451";
/// Must be listed under OAuth2 → Redirects in the Developer Portal.
const REDIRECT: &str = "http://127.0.0.1";
const SCOPES: [&str; 3] = ["rpc", "rpc.voice.read", "rpc.voice.write"];

#[derive(Serialize, Deserialize)]
struct Token {
    access_token: String,
    /// Unix seconds.
    expires_at: u64,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn token_path() -> PathBuf {
    std::env::current_dir()
        .unwrap_or_default()
        .join("token.json")
}

fn load_token() -> Option<Token> {
    serde_json::from_slice(&std::fs::read(token_path()).ok()?).ok()
}

/// PKCE (RFC 7636, S256): no client secret anywhere, the verifier never leaves this PC.
fn pkce() -> (String, String) {
    let verifier = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    (verifier.clone(), challenge(&verifier))
}

fn challenge(verifier: &str) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// Asks Discord for a login code (`prompt: none` = silently, if allowed before) and trades it
/// for a token: the one call to discord.com.
fn authorize<S: Read + Write>(rpc: &mut Rpc<S>, silent: bool) -> Result<Token, String> {
    let (verifier, code_challenge) = pkce();
    let mut args = json!({
        "client_id": CLIENT_ID, "scopes": SCOPES,
        "code_challenge": code_challenge, "code_challenge_method": "S256",
    });
    if silent {
        args["prompt"] = "none".into();
    }
    let data = rpc.command("AUTHORIZE", args)?;
    let code = data["code"].as_str().ok_or("Discord gave no login code")?;
    #[derive(Deserialize)]
    struct Answer {
        access_token: String,
        expires_in: u64,
    }
    let form = [
        ("client_id", CLIENT_ID),
        ("grant_type", "authorization_code"),
        ("code", code),
        ("code_verifier", &verifier),
        ("redirect_uri", REDIRECT),
    ];
    let t = std::time::Instant::now();
    let a: Answer = ureq::post("https://discord.com/api/oauth2/token")
        .send_form(form)
        .and_then(|mut r| r.body_mut().read_json())
        .map_err(|e| format!("Discord's login didn't work: {e}"))?;
    eprintln!(
        "discord: token exchange with discord.com in {} ms",
        t.elapsed().as_millis()
    );
    let token = Token {
        access_token: a.access_token,
        expires_at: now() + a.expires_in,
    };
    let json = serde_json::to_vec(&token).map_err(|e| e.to_string())?;
    std::fs::write(token_path(), json).map_err(|e| format!("the login couldn't be saved: {e}"))?;
    Ok(token)
}

/// A connection Discord trusts. `ask`: may show Discord's "Allow?" window (Connect only;
/// a key press in a game never does).
fn session(ask: bool) -> Result<(Rpc<std::fs::File>, Value), String> {
    if CLIENT_ID.is_empty() {
        return Err("this Discord plugin has no Discord app set yet".into());
    }
    let mut rpc = rpc::connect(CLIENT_ID)?;
    let saved = load_token();
    if let Some(t) = saved.as_ref().filter(|t| t.expires_at > now() + 60)
        && let Ok(me) = rpc.command("AUTHENTICATE", json!({ "access_token": t.access_token }))
    {
        return Ok((rpc, me));
    }
    if saved.is_none() && !ask {
        return Err("press Connect on the Discord plugin first (Settings → Plugins)".into());
    }
    let t = authorize(&mut rpc, !ask).map_err(|e| {
        if ask {
            e
        } else {
            format!("{e}. Press Connect on the Discord plugin again")
        }
    })?;
    let me = rpc.command("AUTHENTICATE", json!({ "access_token": t.access_token }))?;
    Ok((rpc, me))
}

/// Flips (`to` none) or sets Discord's `mute` / `deaf`; answers what it is now.
fn switch<S: Read + Write>(
    rpc: &mut Rpc<S>,
    field: &str,
    to: Option<bool>,
) -> Result<bool, String> {
    let now_on = rpc.command("GET_VOICE_SETTINGS", json!({}))?[field]
        .as_bool()
        .unwrap_or(false);
    let want = to.unwrap_or(!now_on);
    let set = rpc.command("SET_VOICE_SETTINGS", json!({ field: want }))?;
    Ok(set[field].as_bool().unwrap_or(want))
}

/// Sets a volume (`by` false) or changes it by `value`, within 0–`max`.
fn volume<S: Read + Write>(
    rpc: &mut Rpc<S>,
    side: &str,
    max: f64,
    value: Option<f64>,
    by: bool,
) -> Result<Option<bool>, String> {
    let value = value.ok_or("give it a number, like 80")?;
    let from = if by {
        rpc.command("GET_VOICE_SETTINGS", json!({}))?[side]["volume"]
            .as_f64()
            .unwrap_or(0.0)
    } else {
        0.0
    };
    let v = (from + value).clamp(0.0, max);
    rpc.command("SET_VOICE_SETTINGS", json!({ side: { "volume": v } }))?;
    Ok(None)
}

/// One action of plugin.json on an open connection.
fn act<S: Read + Write>(
    rpc: &mut Rpc<S>,
    action: &str,
    to: Option<bool>,
    value: Option<f64>,
) -> Result<Option<bool>, String> {
    match action {
        "mute" => switch(rpc, "mute", to).map(Some),
        "deafen" => switch(rpc, "deaf", to).map(Some),
        // On = talking = not muted.
        "talk" => switch(rpc, "mute", to.map(|t| !t)).map(|muted| Some(!muted)),
        "noise_suppression" | "echo_cancellation" => switch(rpc, action, to).map(Some),
        "auto_gain" => switch(rpc, "automatic_gain_control", to).map(Some),
        "ptt_mode" => {
            let now =
                rpc.command("GET_VOICE_SETTINGS", json!({}))?["mode"]["type"] == "PUSH_TO_TALK";
            let want = to.unwrap_or(!now);
            let kind = if want {
                "PUSH_TO_TALK"
            } else {
                "VOICE_ACTIVITY"
            };
            let set = rpc.command("SET_VOICE_SETTINGS", json!({ "mode": { "type": kind } }))?;
            Ok(Some(
                set["mode"]["type"]
                    .as_str()
                    .map_or(want, |t| t == "PUSH_TO_TALK"),
            ))
        }
        "mic_volume" => volume(rpc, "input", 100.0, value, false),
        "mic_volume_by" => volume(rpc, "input", 100.0, value, true),
        "sound_volume" => volume(rpc, "output", 200.0, value, false),
        "sound_volume_by" => volume(rpc, "output", 200.0, value, true),
        "leave" => rpc
            .command("SELECT_VOICE_CHANNEL", json!({ "channel_id": null }))
            .map(|_| None),
        other => Err(format!("no action {other:?}")),
    }
}

/// The open connection, kept so Discord keeps what we set (see the top of this file), and
/// so a key press costs two quick messages instead of a new login. Shared with the thread
/// that connects at start.
#[derive(Default)]
struct Discord {
    rpc: Arc<Mutex<Option<Rpc<std::fs::File>>>>,
}

impl Discord {
    fn slot(&self) -> MutexGuard<'_, Option<Rpc<std::fs::File>>> {
        self.rpc.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Plugin for Discord {
    fn action(
        &mut self,
        action: &str,
        to: Option<bool>,
        value: Option<f64>,
    ) -> Result<Option<bool>, String> {
        let t = std::time::Instant::now();
        let mut slot = self.slot();
        eprintln!(
            "discord: {action} waited {} ms for the connection",
            t.elapsed().as_millis()
        );
        if let Some(rpc) = slot.as_mut() {
            match act(rpc, action, to, value) {
                Err(e) if e.starts_with(rpc::LOST) => {} // Discord restarted: connect again
                r => return r,
            }
        }
        eprintln!("discord: {action} needs a new connection");
        let (mut rpc, _) = session(false)?;
        let r = act(&mut rpc, action, to, value);
        *slot = Some(rpc);
        r
    }

    fn setting(&mut self, id: &str) -> Result<SettingResult, String> {
        if id != "connect" {
            return Err(format!("no setting {id:?}"));
        }
        let t = std::time::Instant::now();
        let (rpc, me) = session(true)?;
        eprintln!("discord: Connect done in {} ms", t.elapsed().as_millis());
        *self.slot() = Some(rpc);
        let name = me["user"]["global_name"]
            .as_str()
            .or(me["user"]["username"].as_str())
            .unwrap_or("you");
        Ok(SettingResult {
            message: format!("Connected to Discord as {name}."),
            macros: Vec::new(),
        })
    }
}

fn main() {
    let discord = Discord::default();
    // Connect right away (if Connect was done before), so the first key press is quick too.
    // A press meanwhile waits for this; without Discord or a login it gives up at once.
    let early = discord.rpc.clone();
    std::thread::spawn(move || {
        let mut slot = early.lock().unwrap_or_else(PoisonError::into_inner);
        if slot.is_none() {
            *slot = session(false).ok().map(|(rpc, _)| rpc);
        }
    });
    serve(discord);
}

#[cfg(test)]
mod tests {
    use super::*;
    use rpc::tests::FakeDiscord;
    use std::{cell::Cell, rc::Rc};

    #[test]
    fn pkce_matches_the_rfc_example() {
        // RFC 7636, appendix B.
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let (v, c) = pkce();
        assert!((43..=128).contains(&v.len()) && c == challenge(&v));
    }

    #[test]
    fn switch_flips_or_sets_and_answers_the_new_state() {
        let muted = Rc::new(Cell::new(false));
        let m = muted.clone();
        let fake = FakeDiscord::new(move |msg| match msg["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("GET_VOICE_SETTINGS") => json!({ "data": { "mute": m.get(), "deaf": false } }),
            Some("SET_VOICE_SETTINGS") => {
                m.set(msg["args"]["mute"].as_bool().unwrap());
                json!({ "data": { "mute": m.get() } })
            }
            _ => json!({ "evt": "ERROR", "data": { "message": "?" } }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        assert_eq!(switch(&mut rpc, "mute", None), Ok(true));
        assert_eq!(switch(&mut rpc, "mute", None), Ok(false));
        assert_eq!(switch(&mut rpc, "mute", Some(false)), Ok(false));
        assert_eq!(switch(&mut rpc, "mute", Some(true)), Ok(true));
        assert!(muted.get());
    }

    #[test]
    fn talk_unmutes_volumes_stay_in_range_and_leave_leaves() {
        let fake = FakeDiscord::new(|msg| match msg["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("GET_VOICE_SETTINGS") => {
                json!({ "data": { "mute": true, "input": { "volume": 95.0 } } })
            }
            Some("SET_VOICE_SETTINGS") => json!({ "data": msg["args"] }),
            Some("SELECT_VOICE_CHANNEL") => json!({ "data": null }),
            _ => json!({ "evt": "ERROR", "data": { "message": "?" } }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        assert_eq!(act(&mut rpc, "talk", Some(true), None), Ok(Some(true)));
        assert_eq!(act(&mut rpc, "mic_volume_by", None, Some(10.0)), Ok(None));
        assert_eq!(act(&mut rpc, "sound_volume", None, Some(250.0)), Ok(None));
        assert!(act(&mut rpc, "mic_volume", None, None).is_err());
        assert_eq!(act(&mut rpc, "leave", None, None), Ok(None));
        assert!(act(&mut rpc, "nope", None, None).is_err());
        let sent: Vec<Value> = rpc.into_inner().inbox;
        let sets: Vec<&Value> = sent
            .iter()
            .filter(|m| m["cmd"] == "SET_VOICE_SETTINGS")
            .map(|m| &m["args"])
            .collect();
        assert_eq!(
            sets,
            [
                &json!({ "mute": false }),
                &json!({ "input": { "volume": 100.0 } }),
                &json!({ "output": { "volume": 200.0 } }),
            ]
        );
        assert!(
            sent.iter()
                .any(|m| m["cmd"] == "SELECT_VOICE_CHANNEL" && m["args"]["channel_id"].is_null())
        );
    }
}
