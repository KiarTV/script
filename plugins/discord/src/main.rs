//! The Discord plugin (ADR 0035): your voice in Discord (mute, push to talk, deafen,
//! volumes, mic processing, join or leave a call, share the game) through Discord's own local
//! connection, as G HUB does. "Connect" asks Discord once ("Allow Macro tool?"); the login token stays in this
//! plugin's folder (gone with Remove).
//!
//! The connection stays open while the plugin runs: Discord puts voice settings an app
//! changed back the way they were when that app disconnects (RPC docs, SET_VOICE_SETTINGS).
mod rpc;

use base64::Engine as _;
use plugin_sdk::{Choice, Plugin, SettingResult, emit, serve};
use rpc::{Pipe, Rpc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::{SystemTime, UNIX_EPOCH},
};

/// Kiar's Discord app (Developer Portal → Application ID). Public: it names the app, it
/// isn't a secret. Only its owner and the testers added there can use it (Discord's rule).
const CLIENT_ID: &str = "1579641549044584451";
/// Must be listed under OAuth2 → Redirects in the Developer Portal.
const REDIRECT: &str = "http://127.0.0.1";
const SCOPES: [&str; 5] = [
    "rpc",
    "rpc.voice.read",
    "rpc.voice.write",
    "rpc.screenshare.read",
    "rpc.screenshare.write",
];
/// What logins from before 1.2.0 allowed: a silent re-login can't ask for more.
const OLD_SCOPES: [&str; 3] = ["rpc", "rpc.voice.read", "rpc.voice.write"];

#[derive(Serialize, Deserialize)]
struct Token {
    access_token: String,
    /// Unix seconds.
    expires_at: u64,
    /// What the person allowed (none saved before 1.2.0: `OLD_SCOPES`).
    #[serde(default)]
    scopes: Vec<String>,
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

/// Whether the login allows everything this version does (Connect asks again if not).
fn allows_all(me: &Value) -> bool {
    SCOPES.iter().all(|s| allows(me, s))
}

fn allows(me: &Value, scope: &str) -> bool {
    me["scopes"]
        .as_array()
        .is_some_and(|a| a.iter().any(|x| x == scope))
}

/// Asks Discord for a login code (`prompt: none` = silently, if allowed before) and trades it
/// for a token: the one call to discord.com.
fn authorize<S: Pipe>(rpc: &mut Rpc<S>, scopes: &[String], silent: bool) -> Result<Token, String> {
    let (verifier, code_challenge) = pkce();
    let mut args = json!({
        "client_id": CLIENT_ID, "scopes": scopes,
        "code_challenge": code_challenge, "code_challenge_method": "S256",
    });
    if silent {
        args["prompt"] = "none".into();
    }
    // Discord shows its "Allow?" window: a person answers it.
    let wait = if silent { rpc::ANSWER } else { rpc::PERSON };
    let data = rpc.command_for("AUTHORIZE", args, wait)?;
    let code = data["code"].as_str().ok_or("Discord gave no login code")?;
    #[derive(Deserialize)]
    struct Answer {
        access_token: String,
        expires_in: u64,
        #[serde(default)]
        scope: String,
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
        scopes: a.scope.split_whitespace().map(String::from).collect(),
    };
    let json = serde_json::to_vec(&token).map_err(|e| e.to_string())?;
    std::fs::write(token_path(), json).map_err(|e| format!("the login couldn't be saved: {e}"))?;
    Ok(token)
}

/// Logs the open connection in. `ask`: may show Discord's "Allow?" window (Connect only;
/// a key press in a game never does), also to allow what a newer version needs. Answers
/// who's logged in.
fn login<S: Pipe>(rpc: &mut Rpc<S>, ask: bool) -> Result<Value, String> {
    let saved = load_token();
    if let Some(t) = saved.as_ref().filter(|t| t.expires_at > now() + 60)
        && let Ok(me) = rpc.command("AUTHENTICATE", json!({ "access_token": t.access_token }))
        && (!ask || allows_all(&me))
    {
        return Ok(me);
    }
    if saved.is_none() && !ask {
        return Err("press Connect on the Discord plugin first (Settings → Plugins)".into());
    }
    // Silently, Discord only renews what was allowed before.
    let scopes: Vec<String> = match saved {
        Some(t) if !ask && !t.scopes.is_empty() => t.scopes,
        _ if !ask => OLD_SCOPES.map(String::from).to_vec(),
        _ => SCOPES.map(String::from).to_vec(),
    };
    let t = authorize(rpc, &scopes, !ask).map_err(|e| {
        if ask {
            e
        } else {
            format!("{e}. Press Connect on the Discord plugin again")
        }
    })?;
    rpc.command("AUTHENTICATE", json!({ "access_token": t.access_token }))
}

/// Flips (`to` none) or sets Discord's `mute` / `deaf`; answers what it will be (sent
/// without waiting, see rpc.rs).
fn switch<S: Pipe>(rpc: &mut Rpc<S>, field: &str, to: Option<bool>) -> Result<bool, String> {
    let want = match to {
        Some(t) => t, // a hold says what it wants: nothing to look up
        None => !rpc.voice()?[field].as_bool().unwrap_or(false),
    };
    rpc.set(json!({ field: want }))?;
    Ok(want)
}

/// Sets a volume (`by` false) or changes it by `value`, within 0–`max`.
fn volume<S: Pipe>(
    rpc: &mut Rpc<S>,
    side: &str,
    max: f64,
    value: Option<&Value>,
    by: bool,
) -> Result<Option<bool>, String> {
    let value = value
        .and_then(Value::as_f64)
        .ok_or("give it a number, like 80")?;
    let from = if by {
        rpc.voice()?[side]["volume"].as_f64().unwrap_or(0.0)
    } else {
        0.0
    };
    let v = (from + value).clamp(0.0, max);
    rpc.set(json!({ side: { "volume": v } }))?;
    Ok(None)
}

/// Starts (`to` true), stops or flips Go Live of the app in front. Discord only has a flip,
/// so it's sent only when the state has to change. Answers the new state.
fn share<S: Pipe>(
    rpc: &mut Rpc<S>,
    to: Option<bool>,
    front: Option<(u32, String)>,
) -> Result<bool, String> {
    let now = rpc.sharing()?;
    let want = to.unwrap_or(!now);
    if want != now {
        let args = match (want, front) {
            (true, None) => return Err("there's no window in front to share".into()),
            (true, Some((_, name))) if !a_game(&name) => {
                return Err(format!("put the game in front first ({name} is in front)"));
            }
            // Discord shares only in a call, and says "ok" to a toggle outside one.
            (true, Some(_))
                if rpc
                    .command("GET_SELECTED_VOICE_CHANNEL", json!({}))?
                    .is_null() =>
            {
                return Err("join a voice channel first: Discord only shares in a call".into());
            }
            (true, Some((pid, name))) => {
                eprintln!("discord: Go Live with {name} (pid {pid})");
                json!({ "pid": pid })
            }
            (false, _) => json!({}),
        };
        rpc.command("TOGGLE_SCREENSHARE", args)?;
    }
    Ok(want)
}

/// The desktop, Discord itself and this app are never what you mean to stream.
fn a_game(exe: &str) -> bool {
    const NOT: [&str; 9] = [
        "explorer.exe",
        "discord.exe",
        "discordptb.exe",
        "discordcanary.exe",
        "macro tool.exe",
        "macro-tool.exe",
        "searchhost.exe",
        "startmenuexperiencehost.exe",
        "shellexperiencehost.exe",
    ];
    !NOT.contains(&exe.to_lowercase().as_str())
}

/// The process of the window in front and its exe name: the game, when a key is pressed in it.
fn front_app() -> Option<(u32, String)> {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    let mut pid = 0u32;
    // SAFETY: plain Win32 call; only `pid` is written.
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid)) };
    (pid != 0).then(|| (pid, exe_of(pid).unwrap_or_else(|| "?".to_owned())))
}

/// A process's exe name from the system's process list. Not OpenProcess: games whose
/// anti-cheat refuses that (ROB RUN) would read as "?". Same as `vision::capture::process_names`.
fn exe_of(pid: u32) -> Option<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    // SAFETY: a snapshot handle we close below and an entry with dwSize set, as the API asks.
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut e = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut found = None;
        let mut more = Process32FirstW(snap, &mut e).is_ok();
        while more && found.is_none() {
            if e.th32ProcessID == pid {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(260);
                found = Some(String::from_utf16_lossy(&e.szExeFile[..len]));
            }
            more = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
        found
    }
}

/// Every voice and stage channel of every server, for "Join a channel".
fn channels<S: Pipe>(rpc: &mut Rpc<S>) -> Result<Vec<Choice>, String> {
    let guilds = rpc.command("GET_GUILDS", json!({}))?;
    let mut out = Vec::new();
    for g in guilds["guilds"].as_array().into_iter().flatten() {
        let data = rpc.command("GET_CHANNELS", json!({ "guild_id": g["id"] }))?;
        let group = g["name"].as_str().unwrap_or_default();
        // 2 = voice, 13 = stage.
        let voice = data["channels"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|c| c["type"] == 2 || c["type"] == 13);
        out.extend(voice.filter_map(|c| {
            Some(Choice {
                value: c["id"].as_str()?.to_owned(),
                label: c["name"].as_str().unwrap_or_default().to_owned(),
                group: group.to_owned(),
            })
        }));
    }
    if out.is_empty() {
        return Err("Discord shows no voice channels".into());
    }
    Ok(out)
}

/// Joining can take Discord a moment: longer than a quick change, within the app's 5 s.
const JOIN_WAIT: std::time::Duration = std::time::Duration::from_secs(4);

/// One action of plugin.json on an open connection.
fn act<S: Pipe>(
    rpc: &mut Rpc<S>,
    action: &str,
    to: Option<bool>,
    value: Option<&Value>,
) -> Result<Option<bool>, String> {
    match action {
        "mute" => switch(rpc, "mute", to).map(Some),
        "deafen" => switch(rpc, "deaf", to).map(Some),
        // On = talking = not muted.
        "talk" => switch(rpc, "mute", to.map(|t| !t)).map(|muted| Some(!muted)),
        "noise_suppression" | "echo_cancellation" => switch(rpc, action, to).map(Some),
        "auto_gain" => switch(rpc, "automatic_gain_control", to).map(Some),
        "ptt_mode" => {
            let now = rpc.voice()?["mode"]["type"] == "PUSH_TO_TALK";
            let want = to.unwrap_or(!now);
            let kind = if want {
                "PUSH_TO_TALK"
            } else {
                "VOICE_ACTIVITY"
            };
            rpc.set(json!({ "mode": { "type": kind } }))?;
            Ok(Some(want))
        }
        "mic_volume" => volume(rpc, "input", 100.0, value, false),
        "mic_volume_by" => volume(rpc, "input", 100.0, value, true),
        "sound_volume" => volume(rpc, "output", 200.0, value, false),
        "sound_volume_by" => volume(rpc, "output", 200.0, value, true),
        "leave" => rpc
            .command("SELECT_VOICE_CHANNEL", json!({ "channel_id": null }))
            .map(|_| None),
        "join" => {
            let id = value
                .and_then(Value::as_str)
                .ok_or("pick a voice channel first")?;
            // force: also from another call.
            let args = json!({ "channel_id": id, "force": true });
            rpc.command_for("SELECT_VOICE_CHANNEL", args, JOIN_WAIT)
                .map(|_| None)
        }
        "share_game" => share(rpc, to, front_app()).map(Some),
        other => Err(format!("no action {other:?}")),
    }
}

/// The one connection to Discord, kept open: Discord puts back what we set when it closes
/// (see the top of this file), and a second connection once took Discord 24 s to greet.
/// `me` is who's logged in on it (none yet: Connect logs in on this same connection).
struct Link {
    rpc: Rpc<std::fs::File>,
    me: Option<Value>,
}

/// Shared with the thread that connects at start.
#[derive(Default)]
struct Discord {
    link: Arc<Mutex<Option<Link>>>,
}

/// The connection, logged in: opens and logs in only what's missing.
fn ready(slot: &mut Option<Link>, ask: bool) -> Result<&mut Link, String> {
    if CLIENT_ID.is_empty() {
        return Err("this Discord plugin has no Discord app set yet".into());
    }
    let link = match slot {
        Some(l) => l,
        None => slot.insert(Link {
            rpc: rpc::connect(CLIENT_ID)?,
            me: None,
        }),
    };
    // Connect also asks again when this version needs more than was allowed.
    if link.me.as_ref().is_none_or(|me| ask && !allows_all(me)) {
        let me = login(&mut link.rpc, ask)?;
        // Mutes in Discord itself reach us, so a press never has to ask first.
        if let Err(e) = link.rpc.subscribe("VOICE_SETTINGS_UPDATE") {
            eprintln!("discord: no voice updates: {e}");
        }
        if allows(&me, "rpc.screenshare.read")
            && let Err(e) = link.rpc.subscribe("SCREENSHARE_STATE_UPDATE")
        {
            eprintln!("discord: no screen share updates: {e}");
        }
        link.me = Some(me);
    }
    Ok(link)
}

/// The switches whose light follows Discord itself, not only our presses.
const FOLLOWED: [&str; 3] = ["mute", "deafen", "share_game"];

/// What each `FOLLOWED` switch is now, after reading what Discord sent. None = not known yet.
fn states<S: Pipe>(rpc: &mut Rpc<S>) -> Result<[Option<bool>; 3], String> {
    let sharing = rpc.sharing()?;
    let voice = rpc.heard();
    Ok([
        voice["mute"].as_bool(),
        voice["deaf"].as_bool(),
        Some(sharing),
    ])
}

/// Tells Macro tool when a switch changes in Discord (a share that ended with the call), so
/// its key's light doesn't wait for the next press. Without a connection all are off.
fn follow(link: &Mutex<Option<Link>>) {
    let mut last = [false; 3];
    loop {
        std::thread::sleep(std::time::Duration::from_millis(250));
        // Busy with a press or Connect: next time.
        let Ok(mut slot) = link.try_lock() else {
            continue;
        };
        let now = match slot.as_mut().map(|l| states(&mut l.rpc)) {
            None => [Some(false); 3],
            Some(Ok(now)) => now,
            Some(Err(e)) => {
                eprintln!("discord: {e}");
                if e.starts_with(rpc::LOST) {
                    *slot = None; // the next press connects again
                }
                continue;
            }
        };
        drop(slot);
        for ((action, last), now) in FOLLOWED.iter().zip(&mut last).zip(now) {
            if let Some(on) = now.filter(|on| on != last) {
                *last = on;
                emit("switch", json!({ "action": action, "on": on }));
            }
        }
    }
}

impl Discord {
    fn slot(&self) -> MutexGuard<'_, Option<Link>> {
        self.link.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Runs `f` on the logged-in connection; if Discord restarted, once more on a new one.
    fn with<T>(&self, ask: bool, f: impl Fn(&mut Link) -> Result<T, String>) -> Result<T, String> {
        let mut slot = self.slot();
        let r = ready(&mut slot, ask).and_then(&f);
        match r {
            Err(e) if e.starts_with(rpc::LOST) => {
                eprintln!("discord: {e}; connecting again");
                *slot = None;
                let r = ready(&mut slot, ask).and_then(&f);
                if r.as_ref().is_err_and(|e| e.starts_with(rpc::LOST)) {
                    *slot = None;
                }
                r
            }
            r => r,
        }
    }
}

impl Plugin for Discord {
    fn action(
        &mut self,
        action: &str,
        to: Option<bool>,
        value: Option<Value>,
    ) -> Result<Option<bool>, String> {
        self.with(false, |l| {
            let me = l.me.as_ref().unwrap_or(&Value::Null);
            if action == "share_game" && !allows(me, "rpc.screenshare.write") {
                return Err(
                    "press Connect on the Discord plugin again to allow screen sharing".into(),
                );
            }
            act(&mut l.rpc, action, to, value.as_ref())
        })
    }

    fn choices(&mut self, action: &str) -> Result<Vec<Choice>, String> {
        if action != "join" {
            return Err(format!("no list for {action:?}"));
        }
        self.with(false, |l| channels(&mut l.rpc))
    }

    fn setting(&mut self, id: &str) -> Result<SettingResult, String> {
        if id != "connect" {
            return Err(format!("no setting {id:?}"));
        }
        let t = std::time::Instant::now();
        let me = self.with(true, |l| Ok(l.me.clone().unwrap_or_default()))?;
        eprintln!("discord: Connect done in {} ms", t.elapsed().as_millis());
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
    // Connect right away, so the first key press is quick too, and Connect finds the
    // connection open. A press meanwhile waits for this; without Discord it gives up at once.
    let early = discord.link.clone();
    std::thread::spawn(move || {
        let mut slot = early.lock().unwrap_or_else(PoisonError::into_inner);
        if let Err(e) = ready(&mut slot, false) {
            eprintln!("discord: not logged in at start: {e}");
        }
        drop(slot);
        follow(&early);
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
        assert_eq!(
            act(&mut rpc, "mic_volume_by", None, Some(&json!(10.0))),
            Ok(None)
        );
        assert_eq!(
            act(&mut rpc, "sound_volume", None, Some(&json!(250.0))),
            Ok(None)
        );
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

    #[test]
    fn join_moves_you_to_the_picked_channel_and_lists_only_voice_channels() {
        let fake = FakeDiscord::new(|msg| match msg["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("SELECT_VOICE_CHANNEL") => json!({ "data": { "id": msg["args"]["channel_id"] } }),
            Some("GET_GUILDS") => json!({ "data": { "guilds": [
                { "id": "1", "name": "Friends" }, { "id": "2", "name": "Work" }
            ] } }),
            Some("GET_CHANNELS") if msg["args"]["guild_id"] == "1" => {
                json!({ "data": { "channels": [
                { "id": "1100000000000000001", "name": "general", "type": 0 },
                { "id": "1100000000000000002", "name": "Gaming", "type": 2 },
                { "id": "1100000000000000003", "name": "Stage", "type": 13 }
            ] } })
            }
            Some("GET_CHANNELS") => json!({ "data": { "channels": [] } }),
            _ => json!({ "evt": "ERROR", "data": { "message": "?" } }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        let id = json!("1100000000000000002");
        assert_eq!(act(&mut rpc, "join", None, Some(&id)), Ok(None));
        assert!(act(&mut rpc, "join", None, None).is_err());
        assert!(act(&mut rpc, "join", None, Some(&json!(5))).is_err());
        let list = channels(&mut rpc).unwrap();
        let names: Vec<(&str, &str)> = list
            .iter()
            .map(|c| (c.group.as_str(), c.label.as_str()))
            .collect();
        assert_eq!(names, [("Friends", "Gaming"), ("Friends", "Stage")]);
        assert_eq!(list[0].value, "1100000000000000002");
        let join = rpc
            .into_inner()
            .inbox
            .into_iter()
            .find(|m| m["cmd"] == "SELECT_VOICE_CHANNEL")
            .unwrap();
        assert_eq!(
            join["args"],
            json!({ "channel_id": "1100000000000000002", "force": true })
        );
    }

    #[test]
    fn share_flips_go_live_only_when_it_has_to_and_follows_discord() {
        let fake = FakeDiscord::new(|msg| match msg["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("TOGGLE_SCREENSHARE") => json!({ "data": null }),
            Some("GET_SELECTED_VOICE_CHANNEL") => json!({ "data": { "id": "1" } }),
            _ => json!({ "evt": "ERROR", "data": { "message": "?" } }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        let update =
            |active| json!({ "evt": "SCREENSHARE_STATE_UPDATE", "data": { "active": active } });
        let game = || Some((42, "RobloxPlayerBeta.exe".to_owned()));
        assert_eq!(share(&mut rpc, None, game()), Ok(true)); // off → on
        rpc.stream_mut().push(update(true));
        assert_eq!(share(&mut rpc, Some(true), game()), Ok(true)); // already on
        assert_eq!(share(&mut rpc, None, game()), Ok(false)); // on → off
        rpc.stream_mut().push(update(false));
        assert_eq!(share(&mut rpc, Some(false), game()), Ok(false)); // already off
        assert!(share(&mut rpc, Some(true), None).is_err()); // nothing in front
        assert_eq!(
            share(&mut rpc, None, Some((7, "explorer.exe".into()))),
            Err("put the game in front first (explorer.exe is in front)".into())
        ); // the desktop is no game
        let toggles: Vec<Value> = rpc
            .into_inner()
            .inbox
            .into_iter()
            .filter(|m| m["cmd"] == "TOGGLE_SCREENSHARE")
            .map(|m| m["args"].clone())
            .collect();
        assert_eq!(toggles, [json!({ "pid": 42 }), json!({})]);
    }

    #[test]
    fn share_needs_a_call() {
        let fake = FakeDiscord::new(|msg| match msg["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("GET_SELECTED_VOICE_CHANNEL") => json!({ "data": null }),
            _ => json!({ "data": null }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        assert_eq!(
            share(&mut rpc, None, Some((42, "game.exe".into()))),
            Err("join a voice channel first: Discord only shares in a call".into())
        );
        let sent = rpc.into_inner().inbox;
        assert!(sent.iter().all(|m| m["cmd"] != "TOGGLE_SCREENSHARE"));
    }

    #[test]
    fn states_follow_discord_without_a_press() {
        let fake = FakeDiscord::new(|msg| match msg["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            _ => json!({ "data": { "mute": true, "deaf": false } }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        let share =
            |active| json!({ "evt": "SCREENSHARE_STATE_UPDATE", "data": { "active": active } });
        rpc.stream_mut().push(share(true));
        assert_eq!(states(&mut rpc), Ok([None, None, Some(true)])); // voice never asked
        rpc.voice().unwrap();
        rpc.stream_mut().push(share(false)); // left the call
        rpc.stream_mut()
            .push(json!({ "evt": "VOICE_SETTINGS_UPDATE", "data": { "mute": false } }));
        assert_eq!(
            states(&mut rpc),
            Ok([Some(false), Some(false), Some(false)])
        );
    }

    #[test]
    fn connect_asks_again_only_when_screen_sharing_isnt_allowed_yet() {
        let old = json!({ "scopes": OLD_SCOPES });
        let new = json!({ "scopes": SCOPES });
        assert!(!allows_all(&old) && !allows(&old, "rpc.screenshare.write"));
        assert!(allows_all(&new) && allows(&new, "rpc.screenshare.write"));
        assert!(!allows(&Value::Null, "rpc"));
    }

    #[test]
    fn a_press_asks_discord_once_then_follows_its_updates() {
        let fake = FakeDiscord::new(|msg| match msg["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("GET_VOICE_SETTINGS") => json!({ "data": { "mute": false } }),
            Some("SET_VOICE_SETTINGS") => json!({ "data": msg["args"] }),
            _ => json!({ "evt": "ERROR", "data": { "message": "?" } }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        assert_eq!(switch(&mut rpc, "mute", None), Ok(true));
        assert_eq!(switch(&mut rpc, "mute", None), Ok(false));
        // Kiar mutes in Discord itself: the next press unmutes, it doesn't mute twice.
        rpc.stream_mut()
            .push(json!({ "evt": "VOICE_SETTINGS_UPDATE", "data": { "mute": true } }));
        assert_eq!(switch(&mut rpc, "mute", None), Ok(false));
        let sent = rpc.into_inner().inbox;
        let gets = sent
            .iter()
            .filter(|m| m["cmd"] == "GET_VOICE_SETTINGS")
            .count();
        assert_eq!(gets, 1, "one question, then Discord's own updates");
        let sets: Vec<&Value> = sent
            .iter()
            .filter(|m| m["cmd"] == "SET_VOICE_SETTINGS")
            .map(|m| &m["args"]["mute"])
            .collect();
        assert_eq!(sets, [&json!(true), &json!(false), &json!(false)]);
    }
}
