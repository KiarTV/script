//! Discord's local RPC (the connection G HUB uses): frames on `\\.\pipe\discord-ipc-N`,
//! each an opcode (u32 LE), a length (u32 LE) and JSON.
//!
//! Every read has a deadline (Discord can be slow or stuck), and the voice settings are
//! kept from Discord's own updates (`VOICE_SETTINGS_UPDATE`, every reply), so a key press
//! needs one message, not a question first.
//!
//! Changes are sent without waiting for Discord's answer, as Elgato's Stream Deck plugin
//! does (`callAndForget("SET_VOICE_SETTINGS", …)`): Discord takes 17–450 ms to answer one
//! (Kiar's log), and nothing waits on that. Its answer is read at the next press: a refusal
//! drops what we guessed, and while changes are on their way, older news is ignored.
use serde_json::{Value, json};
use std::{
    io::{Read, Write},
    time::{Duration, Instant},
};

const HANDSHAKE: u32 = 0;
const FRAME: u32 = 1;
/// How long a command may take before the press gives up (the app waits 5 s in all).
pub const ANSWER: Duration = Duration::from_secs(2);
/// Discord's "Allow?" window waits for a person.
pub const PERSON: Duration = Duration::from_secs(55);
/// Saying hello once took Discord 24 s on a fresh connection (Kiar's log, 2026-12-08).
const HELLO: Duration = Duration::from_secs(30);

/// A pipe that can say how much is waiting, so reads never block past their deadline.
pub trait Pipe: Read + Write {
    fn waiting(&self) -> std::io::Result<usize>;
}

impl Pipe for std::fs::File {
    fn waiting(&self) -> std::io::Result<usize> {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::{Foundation::HANDLE, System::Pipes::PeekNamedPipe};
        let mut n = 0u32;
        // SAFETY: a live pipe handle we own, and only the byte count is written.
        unsafe {
            PeekNamedPipe(
                HANDLE(self.as_raw_handle()),
                None,
                0,
                None,
                Some(&mut n),
                None,
            )
        }
        .map_err(std::io::Error::other)?;
        Ok(n as usize)
    }
}

pub struct Rpc<S> {
    stream: S,
    /// Discord's voice settings as last heard (Null until asked once).
    voice: Value,
    /// Changes sent that Discord hasn't answered yet, and when the last one went.
    pending: usize,
    sent: Instant,
    /// Go Live is on, as `SCREENSHARE_STATE_UPDATE` last said.
    // shortcut: starts as off; a share started before the plugin is known only from Discord's
    // next update. Ask Discord at start if it ever offers a way.
    sharing: bool,
}

impl<S: Pipe> Rpc<S> {
    /// Says hello as our Discord app and waits for READY.
    pub fn open(stream: S, client_id: &str) -> Result<Self, String> {
        let mut rpc = Rpc {
            stream,
            voice: Value::Null,
            pending: 0,
            sent: Instant::now(),
            sharing: false,
        };
        rpc.write(HANDSHAKE, &json!({ "v": 1, "client_id": client_id }))?;
        let ready = rpc.read(Instant::now() + HELLO)?;
        if ready["evt"] != "READY" {
            return Err(format!("Discord said no: {}", message(&ready)));
        }
        Ok(rpc)
    }

    /// Sends a command and returns its `data`, or Discord's error message, within `ANSWER`.
    pub fn command(&mut self, cmd: &str, args: Value) -> Result<Value, String> {
        self.command_for(cmd, args, ANSWER)
    }

    /// The same, waiting up to `wait` (Discord's "Allow?" window).
    pub fn command_for(&mut self, cmd: &str, args: Value, wait: Duration) -> Result<Value, String> {
        let t = Instant::now();
        let nonce = uuid::Uuid::new_v4().to_string();
        let r = self.send(
            json!({ "cmd": cmd, "args": args, "nonce": nonce }),
            &nonce,
            wait,
        );
        let ok = if r.is_ok() { "ok" } else { "failed" };
        eprintln!("discord: {cmd} {ok} in {} ms", t.elapsed().as_millis());
        r
    }

    /// Asks Discord to tell us about `evt` from now on (e.g. VOICE_SETTINGS_UPDATE).
    pub fn subscribe(&mut self, evt: &str) -> Result<(), String> {
        let nonce = uuid::Uuid::new_v4().to_string();
        let msg = json!({ "cmd": "SUBSCRIBE", "evt": evt, "args": {}, "nonce": nonce });
        self.send(msg, &nonce, ANSWER).map(|_| ())
    }

    /// Discord's voice settings now: what it told us, after reading anything it sent since
    /// (a mute in Discord itself). Asks only the first time.
    pub fn voice(&mut self) -> Result<Value, String> {
        self.drain()?;
        if self.voice.is_null() {
            self.command("GET_VOICE_SETTINGS", json!({}))?;
        }
        Ok(self.voice.clone())
    }

    /// The voice settings as last heard, without asking (Null: never asked).
    pub fn heard(&self) -> &Value {
        &self.voice
    }

    /// Whether Go Live is on now, after reading anything Discord sent since.
    pub fn sharing(&mut self) -> Result<bool, String> {
        self.drain()?;
        Ok(self.sharing)
    }

    /// Sends a change to the voice settings and returns at once (see the top of this file).
    pub fn set(&mut self, args: Value) -> Result<(), String> {
        self.drain()?;
        let nonce = uuid::Uuid::new_v4().to_string();
        self.write(
            FRAME,
            &json!({ "cmd": "SET_VOICE_SETTINGS", "args": args, "nonce": nonce }),
        )?;
        if self.voice.is_object() {
            merge(&mut self.voice, &args); // what Discord will say, so the next press flips it back
        }
        self.pending += 1;
        self.sent = Instant::now();
        Ok(())
    }

    /// Our changes are on their way: whatever Discord says meanwhile is older than them.
    /// (After 2 s an unanswered one counts as lost.)
    fn in_flight(&self) -> bool {
        self.pending > 0 && self.sent.elapsed() < ANSWER
    }

    #[cfg(test)]
    pub fn stream_mut(&mut self) -> &mut S {
        &mut self.stream
    }

    #[cfg(test)]
    pub fn into_inner(self) -> S {
        self.stream
    }

    fn send(&mut self, msg: Value, nonce: &str, wait: Duration) -> Result<Value, String> {
        self.drain()?;
        self.write(FRAME, &msg)?;
        let deadline = Instant::now() + wait;
        loop {
            let mut reply = self.read(deadline)?;
            if reply["nonce"] != nonce {
                continue; // an event, or a reply to a command that gave up waiting
            }
            if reply["evt"] == "ERROR" {
                return Err(message(&reply));
            }
            return Ok(reply["data"].take());
        }
    }

    /// Reads whatever Discord sent meanwhile, keeping its voice settings.
    fn drain(&mut self) -> Result<(), String> {
        while self.stream.waiting().map_err(lost)? > 0 {
            self.read(Instant::now() + ANSWER)?;
        }
        Ok(())
    }

    /// Keeps voice settings from an update or a reply that carries them.
    fn note(&mut self, frame: &Value) {
        if frame["evt"] == "SCREENSHARE_STATE_UPDATE" {
            self.sharing = frame["data"]["active"].as_bool().unwrap_or(false);
            eprintln!(
                "discord: Go Live is {}",
                if self.sharing { "on" } else { "off" }
            );
            return;
        }
        let error = frame["evt"] == "ERROR";
        let get = frame["cmd"] == "GET_VOICE_SETTINGS" && !error;
        if frame["cmd"] == "SET_VOICE_SETTINGS" && frame["nonce"].is_string() {
            self.pending = self.pending.saturating_sub(1);
            if error {
                eprintln!("discord: Discord refused a change: {}", message(frame));
                self.voice = Value::Null; // what we guessed didn't happen: ask again
                return;
            }
        }
        let voice = get
            || (!error && frame["cmd"] == "SET_VOICE_SETTINGS")
            || frame["evt"] == "VOICE_SETTINGS_UPDATE";
        // A GET was sent after our changes, so it's never older than them.
        if !voice || (!get && self.in_flight()) {
            return;
        }
        // Only a full GET starts the cache: a partial update would hide what it lacks.
        if !self.voice.is_object() && !get {
            return;
        }
        merge(&mut self.voice, &frame["data"]);
    }

    fn write(&mut self, op: u32, body: &Value) -> Result<(), String> {
        let body = body.to_string();
        let len = u32::try_from(body.len()).map_err(|e| e.to_string())?;
        let mut frame = Vec::with_capacity(8 + body.len());
        frame.extend_from_slice(&op.to_le_bytes());
        frame.extend_from_slice(&len.to_le_bytes());
        frame.extend_from_slice(body.as_bytes());
        self.stream
            .write_all(&frame)
            .and_then(|()| self.stream.flush())
            .map_err(lost)
    }

    /// One frame, waiting at most until `deadline` for it to start.
    fn read(&mut self, deadline: Instant) -> Result<Value, String> {
        while self.stream.waiting().map_err(lost)? < 8 {
            if Instant::now() >= deadline {
                return Err(format!("{SLOW} in time"));
            }
            std::thread::sleep(Duration::from_millis(1));
        }
        let mut head = [0u8; 8];
        self.stream.read_exact(&mut head).map_err(lost)?;
        let len = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
        if len > 1 << 20 {
            return Err("Discord sent something too big".into());
        }
        let mut body = vec![0; len];
        self.stream.read_exact(&mut body).map_err(lost)?;
        let frame: Value = serde_json::from_slice(&body)
            .map_err(|e| format!("Discord sent something odd: {e}"))?;
        self.note(&frame);
        Ok(frame)
    }
}

/// How errors start when the pipe itself broke (Discord closed or restarted).
pub const LOST: &str = "the connection to Discord broke";
/// How errors start when Discord is there but didn't answer.
pub const SLOW: &str = "Discord didn't answer";

fn lost(e: std::io::Error) -> String {
    format!("{LOST}: {e}")
}

/// `src` over `dst`, object by object (`{input: {volume}}` keeps the input device).
fn merge(dst: &mut Value, src: &Value) {
    match (dst, src) {
        (Value::Object(d), Value::Object(s)) => {
            for (k, v) in s {
                merge(d.entry(k.clone()).or_insert(Value::Null), v);
            }
        }
        (d, s) => *d = s.clone(),
    }
}

fn message(v: &Value) -> String {
    v["data"]["message"]
        .as_str()
        .or(v["message"].as_str())
        .unwrap_or("no reason given")
        .to_owned()
}

/// Discord's desktop app, on the first pipe that answers.
pub fn connect(client_id: &str) -> Result<Rpc<std::fs::File>, String> {
    let mut denied = false;
    for n in 0..10 {
        let pipe = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(format!(r"\\.\pipe\discord-ipc-{n}"));
        match pipe {
            Ok(f) => {
                let t = Instant::now();
                let rpc = Rpc::open(f, client_id);
                eprintln!(
                    "discord: pipe {n} opened, hello answered in {} ms",
                    t.elapsed().as_millis()
                );
                return rpc;
            }
            // An elevated Discord makes its pipe admin-only.
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => denied = true,
            Err(_) => {}
        }
    }
    Err(if denied {
        "Discord runs as administrator. Close it and start it normally".into()
    } else {
        "Discord isn't running".into()
    })
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::{collections::VecDeque, io};

    /// Discord's side of the pipe: answers each frame from a script.
    pub struct FakeDiscord {
        pub inbox: Vec<Value>,
        out: VecDeque<u8>,
        answer: Box<dyn FnMut(&Value) -> Value>,
        buf: Vec<u8>,
    }

    impl FakeDiscord {
        /// Something Discord sends on its own (a mute in Discord itself).
        pub fn push(&mut self, event: Value) {
            let body = event.to_string();
            self.out.extend(FRAME.to_le_bytes());
            self.out.extend((body.len() as u32).to_le_bytes());
            self.out.extend(body.bytes());
        }

        pub fn new(answer: impl FnMut(&Value) -> Value + 'static) -> Self {
            FakeDiscord {
                inbox: Vec::new(),
                out: VecDeque::new(),
                answer: Box::new(answer),
                buf: Vec::new(),
            }
        }
    }

    impl Write for FakeDiscord {
        fn write(&mut self, b: &[u8]) -> io::Result<usize> {
            self.buf.extend_from_slice(b);
            while self.buf.len() >= 8 {
                let len = u32::from_le_bytes([self.buf[4], self.buf[5], self.buf[6], self.buf[7]])
                    as usize;
                if self.buf.len() < 8 + len {
                    break;
                }
                let msg: Value = serde_json::from_slice(&self.buf[8..8 + len]).unwrap();
                self.buf.drain(..8 + len);
                let mut reply = (self.answer)(&msg);
                if reply.get("nonce").is_none()
                    && let Some(n) = msg.get("nonce")
                {
                    reply["nonce"] = n.clone();
                }
                if reply.get("cmd").is_none()
                    && let Some(c) = msg.get("cmd")
                {
                    reply["cmd"] = c.clone(); // as Discord does
                }
                self.inbox.push(msg);
                self.push(reply);
            }
            Ok(b.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    impl Pipe for FakeDiscord {
        fn waiting(&self) -> io::Result<usize> {
            Ok(self.out.len())
        }
    }

    impl Read for FakeDiscord {
        fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
            let n = b.len().min(self.out.len());
            for (i, byte) in self.out.drain(..n).enumerate() {
                b[i] = byte;
            }
            Ok(n)
        }
    }

    #[test]
    fn frames_round_trip_and_errors_come_back_as_messages() {
        let fake = FakeDiscord::new(|m| match m["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("GET_VOICE_SETTINGS") => json!({ "data": { "mute": true } }),
            _ => json!({ "evt": "ERROR", "data": { "message": "Not authenticated" } }),
        });
        let mut rpc = Rpc::open(fake, "123").unwrap();
        assert_eq!(
            rpc.command("GET_VOICE_SETTINGS", json!({})).unwrap()["mute"],
            true
        );
        assert_eq!(
            rpc.command("SET_VOICE_SETTINGS", json!({})).unwrap_err(),
            "Not authenticated"
        );
        assert_eq!(rpc.stream.inbox[0], json!({ "v": 1, "client_id": "123" }));
    }

    #[test]
    fn changes_go_out_at_once_and_older_news_never_undoes_them() {
        let fake = FakeDiscord::new(|m| match m["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            Some("GET_VOICE_SETTINGS") => json!({ "data": { "mute": false, "deaf": false } }),
            Some("SET_VOICE_SETTINGS") if m["args"]["deaf"] == true => {
                json!({ "evt": "ERROR", "data": { "message": "locked by another app" } })
            }
            _ => json!({ "data": m["args"] }),
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        rpc.voice().unwrap();
        rpc.set(json!({ "mute": true })).unwrap();
        assert_eq!(rpc.voice["mute"], true, "guessed before Discord answers");
        // News from before our change arrives while it's on its way: ignored.
        rpc.note(&json!({ "evt": "VOICE_SETTINGS_UPDATE", "data": { "mute": false } }));
        assert_eq!(rpc.voice().unwrap()["mute"], true);
        assert_eq!(rpc.pending, 0, "its answer was read");
        // Discord refuses: the guess goes, and the next look asks again.
        rpc.set(json!({ "deaf": true })).unwrap();
        assert_eq!(rpc.voice().unwrap()["deaf"], false);
        let gets = rpc
            .stream
            .inbox
            .iter()
            .filter(|m| m["cmd"] == "GET_VOICE_SETTINGS");
        assert_eq!(gets.count(), 2);
    }

    #[test]
    fn a_silent_discord_gives_up_at_the_deadline() {
        let fake = FakeDiscord::new(|m| match m["cmd"].as_str() {
            None => json!({ "evt": "READY" }),
            _ => json!({}), // answers, but never with our nonce
        });
        let mut rpc = Rpc::open(fake, "1").unwrap();
        rpc.stream.answer = Box::new(|_| json!({ "evt": "SOMETHING_ELSE", "nonce": null }));
        let t = Instant::now();
        let e = rpc
            .command_for("GET_VOICE_SETTINGS", json!({}), Duration::from_millis(50))
            .unwrap_err();
        assert!(e.starts_with(SLOW), "{e}");
        assert!(t.elapsed() < Duration::from_millis(500));
    }
}
