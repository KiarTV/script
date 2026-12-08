//! Discord's local RPC (the connection G HUB uses): frames on `\\.\pipe\discord-ipc-N`,
//! each an opcode (u32 LE), a length (u32 LE) and JSON.
use serde_json::{Value, json};
use std::io::{Read, Write};

const HANDSHAKE: u32 = 0;
const FRAME: u32 = 1;

pub struct Rpc<S> {
    stream: S,
}

impl<S: Read + Write> Rpc<S> {
    /// Says hello as our Discord app and waits for READY.
    pub fn open(stream: S, client_id: &str) -> Result<Self, String> {
        let mut rpc = Rpc { stream };
        rpc.write(HANDSHAKE, &json!({ "v": 1, "client_id": client_id }))?;
        let ready = rpc.read()?;
        if ready["evt"] != "READY" {
            return Err(format!("Discord said no: {}", message(&ready)));
        }
        Ok(rpc)
    }

    /// Sends a command and returns its `data`, or Discord's error message.
    pub fn command(&mut self, cmd: &str, args: Value) -> Result<Value, String> {
        let t = std::time::Instant::now();
        let r = self.command_inner(cmd, args);
        // Timings for Kiar's log (shortcut: measuring before the link is rebuilt, ADR 0035).
        let ok = if r.is_ok() { "ok" } else { "failed" };
        eprintln!("discord: {cmd} {ok} in {} ms", t.elapsed().as_millis());
        r
    }

    fn command_inner(&mut self, cmd: &str, args: Value) -> Result<Value, String> {
        let nonce = uuid::Uuid::new_v4().to_string();
        self.write(FRAME, &json!({ "cmd": cmd, "args": args, "nonce": nonce }))?;
        loop {
            let mut reply = self.read()?;
            if reply["nonce"] != nonce.as_str() {
                continue; // an event we didn't ask for
            }
            if reply["evt"] == "ERROR" {
                return Err(message(&reply));
            }
            return Ok(reply["data"].take());
        }
    }

    #[cfg(test)]
    pub fn into_inner(self) -> S {
        self.stream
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

    fn read(&mut self) -> Result<Value, String> {
        let mut head = [0u8; 8];
        self.stream.read_exact(&mut head).map_err(lost)?;
        let len = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
        if len > 1 << 20 {
            return Err("Discord sent something too big".into());
        }
        let mut body = vec![0; len];
        self.stream.read_exact(&mut body).map_err(lost)?;
        serde_json::from_slice(&body).map_err(|e| format!("Discord sent something odd: {e}"))
    }
}

/// How errors start when the pipe itself broke (Discord closed or restarted).
pub const LOST: &str = "the connection to Discord broke";

fn lost(e: std::io::Error) -> String {
    format!("{LOST}: {e}")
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
    for n in 0..10 {
        let pipe = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(format!(r"\\.\pipe\discord-ipc-{n}"));
        if let Ok(f) = pipe {
            let t = std::time::Instant::now();
            let rpc = Rpc::open(f, client_id);
            eprintln!(
                "discord: pipe {n} opened, hello answered in {} ms",
                t.elapsed().as_millis()
            );
            return rpc;
        }
    }
    Err("Discord isn't running".into())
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
                if let Some(n) = msg.get("nonce") {
                    reply["nonce"] = n.clone();
                }
                self.inbox.push(msg);
                let body = reply.to_string();
                self.out.extend(FRAME.to_le_bytes());
                self.out.extend((body.len() as u32).to_le_bytes());
                self.out.extend(body.bytes());
            }
            Ok(b.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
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
}
