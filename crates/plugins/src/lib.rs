//! Plugins (ADR 0034): signed helper programs from Kiar's store. Each one is installed in
//! `<dir>/<id>/` (`plugin.exe`, `manifest.json`, `manifest.sig`, and `off` while turned
//! off), runs as its own process in a Job object (so it dies with the app), and talks the
//! `plugin_sdk` protocol over its stdin/stdout.
mod job;
mod verify;

pub use plugin_sdk::{Action, Call, Choice, Manifest, Setting, SettingResult};
pub use verify::{KIAR_KEY, sha256_hex, valid_id, verify};

use plugin_sdk::{Out, Request};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap},
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    time::Duration,
};

/// How long a key, step or settings button waits for a plugin's answer.
pub const CALL_TIMEOUT: Duration = Duration::from_secs(5);
/// Settings buttons may do slow work (reading G HUB, asking Discord).
pub const SETTING_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("not installed: {0}")]
    Refused(String),
    #[error("{0}")]
    Plugin(String),
}

pub type OnEvent = dyn Fn(&str, &str, Value) + Send + Sync;
/// Callers waiting for an answer, by request id.
type Pending = HashMap<u64, mpsc::Sender<Result<Value, String>>>;
/// A sent request's id and where its answer comes.
type Waiting = (u64, mpsc::Receiver<Result<Value, String>>);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "why", rename_all = "snake_case")]
pub enum Status {
    Running,
    Off,
    /// The program ended on its own; it starts again with the app.
    Stopped(String),
    /// Its files don't match Kiar's signature: never started.
    Refused(String),
}

/// One installed plugin as the Plugins page shows it.
#[derive(Debug, Clone, Serialize)]
pub struct Info {
    pub id: String,
    /// `None` when it was refused before its manifest could be trusted.
    pub manifest: Option<Manifest>,
    pub status: Status,
    /// A dev build from this repo (`pnpm plugin dev`), unsigned, debug app only (ADR 0036).
    pub dev: bool,
}

struct Proc {
    child: Child,
    stdin: ChildStdin,
    pending: Arc<Mutex<Pending>>,
    /// Set before we stop it on purpose, so the reader doesn't call it a crash.
    quitting: Arc<AtomicBool>,
}

struct Entry {
    manifest: Option<Manifest>,
    status: Status,
    proc: Option<Proc>,
    dev: bool,
}

struct Shared {
    dir: PathBuf,
    key: [u8; 32],
    entries: Mutex<BTreeMap<String, Entry>>,
    next_id: AtomicU64,
    job: Option<job::Job>,
    on_event: Box<OnEvent>,
}

/// The plugin host. Cheap to clone.
#[derive(Clone)]
pub struct Plugins(Arc<Shared>);

impl Plugins {
    /// `on_event(plugin, event, value)` gets each plugin's events, from a reader thread.
    pub fn new(
        dir: PathBuf,
        key: [u8; 32],
        on_event: impl Fn(&str, &str, Value) + Send + Sync + 'static,
    ) -> Self {
        let job = job::Job::new()
            .inspect_err(|e| tracing::warn!("no job object, plugins may outlive the app: {e}"))
            .ok();
        Plugins(Arc::new(Shared {
            dir,
            key,
            entries: Mutex::default(),
            next_id: AtomicU64::new(1),
            job,
            on_event: Box::new(on_event),
        }))
    }

    /// Checks and starts every installed plugin (app start).
    pub fn start_all(&self) {
        let Ok(dirs) = std::fs::read_dir(&self.0.dir) else {
            return; // nothing installed yet
        };
        for d in dirs.flatten().filter(|d| d.path().is_dir()) {
            let id = d.file_name().to_string_lossy().into_owned();
            if valid_id(&id) {
                self.load(&id);
            }
        }
    }

    pub fn list(&self) -> Vec<Info> {
        lock(&self.0.entries)
            .iter()
            .map(|(id, e)| Info {
                id: id.clone(),
                manifest: e.manifest.clone(),
                status: e.status.clone(),
                dev: e.dev,
            })
            .collect()
    }

    /// Dev builds (ADR 0036): runs `<dir>/<id>/` (what `pnpm plugin dev` writes: the newest
    /// `*.exe` and `manifest.json`) **unsigned**, in place of the installed plugin (in its
    /// folder, so it keeps its login), and restarts it whenever a new build lands. Gone (no manifest) → the installed one again.
    /// Only the debug app calls this: a release app never runs an unsigned plugin.
    pub fn watch_dev(&self, dir: PathBuf) {
        let host = self.clone();
        std::thread::spawn(move || {
            let mut seen: HashMap<String, std::time::SystemTime> = HashMap::new();
            loop {
                let now = dev_builds(&dir);
                for (id, stamp) in &now {
                    if seen.get(id) != Some(stamp) {
                        host.load_dev(id, &dir.join(id));
                    }
                }
                for id in seen.keys().filter(|id| !now.contains_key(*id)) {
                    tracing::info!("plugin {id}: dev build gone, back to the installed one");
                    host.stop(id);
                    // Swapped in one step: the list never misses the plugin meanwhile.
                    if host.0.dir.join(id).is_dir() {
                        host.load_installed(id);
                    } else {
                        lock(&host.0.entries).remove(id);
                    }
                    (host.0.on_event)(id, "stopped", Value::Null);
                }
                seen = now;
                std::thread::sleep(Duration::from_millis(500));
            }
        });
    }

    /// Checks the package, replaces any older version and starts it (unless turned off).
    pub fn install(&self, manifest: &[u8], sig: &[u8], exe: &[u8]) -> Result<Manifest, Error> {
        let m = verify(&self.0.key, manifest, sig, exe)?;
        let dir = self.0.dir.join(&m.id);
        // An older version Kiar once signed is still signed: never go back to one (a
        // swapped store file could otherwise bring back a fixed bug).
        let installed = std::fs::read(dir.join("manifest.json")).ok();
        if let Some(old) = installed.and_then(|b| serde_json::from_slice::<Manifest>(&b).ok())
            && version_key(&m.version) < version_key(&old.version)
        {
            return Err(Error::Refused(format!(
                "{} is older than the installed {}",
                m.version, old.version
            )));
        }
        self.stop(&m.id);
        std::fs::create_dir_all(&dir)?;
        std::fs::write(dir.join("plugin.exe"), exe)?;
        std::fs::write(dir.join("manifest.json"), manifest)?;
        std::fs::write(dir.join("manifest.sig"), sig)?;
        self.load(&m.id);
        Ok(m)
    }

    /// Installs from a folder `scripts/plugin.mjs pack` made (Kiar's testing before publishing).
    pub fn install_folder(&self, folder: &Path) -> Result<Manifest, Error> {
        let read = |name: &str| std::fs::read(folder.join(name));
        self.install(
            &read("manifest.json")?,
            &read("manifest.sig")?,
            &read("plugin.exe")?,
        )
    }

    pub fn set_on(&self, id: &str, on: bool) -> Result<(), Error> {
        let off = self.installed(id)?.join("off");
        if on {
            if off.exists() {
                std::fs::remove_file(off)?;
            }
            self.load(id);
        } else {
            std::fs::write(off, b"")?;
            self.stop(id);
            if let Some(e) = lock(&self.0.entries).get_mut(id) {
                e.status = Status::Off;
            }
        }
        Ok(())
    }

    pub fn remove(&self, id: &str) -> Result<(), Error> {
        let dir = self.installed(id)?;
        self.stop(id);
        lock(&self.0.entries).remove(id);
        std::fs::remove_dir_all(dir)?;
        Ok(())
    }

    /// Presses one of the plugin's Settings buttons.
    pub fn setting(&self, id: &str, setting: &str) -> Result<SettingResult, Error> {
        let v = self.call(
            id,
            Call::Setting {
                setting: setting.into(),
            },
            SETTING_TIMEOUT,
        )?;
        serde_json::from_value(v)
            .map_err(|e| Error::Plugin(format!("{id} answered something odd: {e}")))
    }

    /// The list an action with `choose` offers (a plugin may have to ask another app).
    pub fn choices(&self, id: &str, action: &str) -> Result<Vec<Choice>, Error> {
        let call = Call::Choices {
            choices: action.into(),
        };
        let v = self.call(id, call, SETTING_TIMEOUT)?;
        serde_json::from_value(v)
            .map_err(|e| Error::Plugin(format!("{id} answered something odd: {e}")))
    }

    /// Sends `call` and waits up to `timeout` for the answer.
    pub fn call(&self, id: &str, call: Call, timeout: Duration) -> Result<Value, Error> {
        let (req_id, rx) = self
            .send(id, call, true)?
            .ok_or_else(|| Error::Plugin(format!("the {id} plugin isn't running")))?;
        match rx.recv_timeout(timeout) {
            Ok(r) => r.map_err(Error::Plugin),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                // No one waits for it any more: a late answer is dropped, not kept forever.
                if let Some(p) = lock(&self.0.entries).get(id).and_then(|e| e.proc.as_ref()) {
                    lock(&p.pending).remove(&req_id);
                }
                Err(Error::Plugin(format!(
                    "the {id} plugin didn't answer in time"
                )))
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                Err(Error::Plugin(format!("the {id} plugin stopped")))
            }
        }
    }

    /// Sends `call` without waiting (key lights must never hold up a macro).
    pub fn tell(&self, id: &str, call: Call) {
        if let Err(e) = self.send(id, call, false) {
            tracing::debug!("plugin {id}: {e}");
        }
    }

    /// Ids of running plugins that take `light` calls.
    pub fn lighting(&self) -> Vec<String> {
        self.running_where(|m| m.lighting)
    }

    /// Asks every plugin to close (app exit). The job object ends any that don't.
    pub fn stop_all(&self) {
        let ids: Vec<String> = lock(&self.0.entries).keys().cloned().collect();
        for id in ids {
            self.stop(&id);
        }
    }

    fn running_where(&self, f: impl Fn(&Manifest) -> bool) -> Vec<String> {
        lock(&self.0.entries)
            .iter()
            .filter(|(_, e)| e.status == Status::Running && e.manifest.as_ref().is_some_and(&f))
            .map(|(id, _)| id.clone())
            .collect()
    }

    fn installed(&self, id: &str) -> Result<PathBuf, Error> {
        let dir = self.0.dir.join(id);
        if valid_id(id) && dir.is_dir() {
            Ok(dir)
        } else {
            Err(Error::Plugin(format!("no plugin {id:?} is installed")))
        }
    }

    fn send(&self, id: &str, call: Call, answer: bool) -> Result<Option<Waiting>, Error> {
        let req_id = self.0.next_id.fetch_add(1, Ordering::Relaxed);
        let line = serde_json::to_string(&Request { id: req_id, call })
            .map_err(|e| Error::Plugin(e.to_string()))?;
        let mut entries = lock(&self.0.entries);
        let proc = entries
            .get_mut(id)
            .and_then(|e| e.proc.as_mut())
            .ok_or_else(|| Error::Plugin(format!("the {id} plugin isn't running")))?;
        let rx = answer.then(|| {
            let (tx, rx) = mpsc::channel();
            lock(&proc.pending).insert(req_id, tx);
            (req_id, rx)
        });
        writeln!(proc.stdin, "{line}").and_then(|()| proc.stdin.flush())?;
        Ok(rx)
    }

    fn load_dev(&self, id: &str, folder: &Path) {
        self.stop(id);
        let manifest = std::fs::read(folder.join("manifest.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<Manifest>(&b).ok())
            .filter(|m| m.id == id);
        let (status, proc) = match (&manifest, newest_exe(folder)) {
            // In the installed plugin's folder when there is one: same login, same data.
            (Some(_), Some(exe)) => match self.spawn(id, &exe, &self.work_dir(id, folder)) {
                Ok(p) => (Status::Running, Some(p)),
                Err(e) => (Status::Stopped(format!("couldn't start: {e}")), None),
            },
            _ => (Status::Stopped("the dev build is incomplete".into()), None),
        };
        tracing::info!("plugin {id}: dev build {status:?}");
        lock(&self.0.entries).insert(
            id.to_owned(),
            Entry {
                manifest,
                status,
                proc,
                dev: true,
            },
        );
        (self.0.on_event)(id, "started", Value::Null);
    }

    /// Reads the plugin's files, checks them and starts it unless it's turned off.
    fn load(&self, id: &str) {
        if lock(&self.0.entries).get(id).is_some_and(|e| e.dev) {
            return; // a dev build stands in for it until it's gone
        }
        self.load_installed(id);
    }

    fn load_installed(&self, id: &str) {
        self.stop(id);
        let dir = self.0.dir.join(id);
        let read = |name: &str| std::fs::read(dir.join(name));
        let checked = (|| -> Result<Manifest, Error> {
            let m = verify(
                &self.0.key,
                &read("manifest.json")?,
                &read("manifest.sig")?,
                &read("plugin.exe")?,
            )?;
            if m.id != id {
                return Err(Error::Refused("it's in another plugin's folder".into()));
            }
            Ok(m)
        })();
        let (manifest, status, proc) = match checked {
            Err(e) => {
                tracing::warn!("plugin {id} refused: {e}");
                let why = match e {
                    Error::Refused(why) => why,
                    other => other.to_string(),
                };
                (None, Status::Refused(why), None)
            }
            Ok(m) if dir.join("off").exists() => (Some(m), Status::Off, None),
            Ok(m) => match self.spawn(id, &dir.join("plugin.exe"), &dir) {
                Ok(p) => (Some(m), Status::Running, Some(p)),
                Err(e) => (
                    Some(m),
                    Status::Stopped(format!("couldn't start: {e}")),
                    None,
                ),
            },
        };
        lock(&self.0.entries).insert(
            id.to_owned(),
            Entry {
                manifest,
                status,
                proc,
                dev: false,
            },
        );
    }

    fn work_dir(&self, id: &str, dev: &Path) -> PathBuf {
        let installed = self.0.dir.join(id);
        if installed.is_dir() {
            installed
        } else {
            dev.to_owned()
        }
    }

    fn spawn(&self, id: &str, exe: &Path, cwd: &Path) -> Result<Proc, Error> {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut child = Command::new(exe)
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        if let Some(job) = &self.0.job {
            job.add(&child);
        }
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            let _ = child.kill();
            return Err(Error::Plugin("no pipes to the plugin".into()));
        };
        let pending: Arc<Mutex<Pending>> = Arc::default();
        let quitting = Arc::new(AtomicBool::new(false));
        let (shared, pid, pend, quit) = (
            self.0.clone(),
            id.to_owned(),
            pending.clone(),
            quitting.clone(),
        );
        std::thread::spawn(move || read_out(&shared, &pid, stdout, &pend, &quit));
        let pid = id.to_owned();
        std::thread::spawn(move || {
            // The plugin's own log lines carry their level already.
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                tracing::info!(plugin = %pid, "{line}");
            }
        });
        Ok(Proc {
            child,
            stdin,
            pending,
            quitting,
        })
    }

    /// Asks a running plugin to close, waits a moment, then ends it.
    fn stop(&self, id: &str) {
        let proc = lock(&self.0.entries)
            .get_mut(id)
            .and_then(|e| e.proc.take());
        let Some(mut p) = proc else { return };
        p.quitting.store(true, Ordering::Relaxed);
        if let Ok(line) = serde_json::to_string(&Request {
            id: 0,
            call: Call::Stop,
        }) {
            let _ = writeln!(p.stdin, "{line}").and_then(|()| p.stdin.flush());
        }
        for _ in 0..20 {
            if matches!(p.child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = p.child.kill();
        let _ = p.child.wait();
    }
}

/// Dev builds in `dir`: id → when its manifest was last written (it's written last).
fn dev_builds(dir: &Path) -> HashMap<String, std::time::SystemTime> {
    let Ok(dirs) = std::fs::read_dir(dir) else {
        return HashMap::new();
    };
    dirs.flatten()
        .filter_map(|d| {
            let id = d.file_name().to_string_lossy().into_owned();
            let stamp = d
                .path()
                .join("manifest.json")
                .metadata()
                .ok()?
                .modified()
                .ok()?;
            valid_id(&id).then_some((id, stamp))
        })
        .collect()
}

/// Each build is a new file: Windows can't overwrite an exe that's running.
fn newest_exe(folder: &Path) -> Option<PathBuf> {
    std::fs::read_dir(folder)
        .ok()?
        .flatten()
        .map(|d| d.path())
        .filter(|p| p.extension().is_some_and(|e| e == "exe"))
        .max_by_key(|p| p.metadata().and_then(|m| m.modified()).ok())
}

/// One plugin's stdout: answers go to whoever waits for them, events to `on_event`.
fn read_out(
    shared: &Shared,
    id: &str,
    stdout: std::process::ChildStdout,
    pending: &Mutex<Pending>,
    quitting: &AtomicBool,
) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        match serde_json::from_str::<Out>(&line) {
            Ok(Out::Reply { id: req, ok, err }) => {
                if let Some(tx) = lock(pending).remove(&req) {
                    let _ = tx.send(match err {
                        Some(e) => Err(e),
                        None => Ok(ok.unwrap_or(Value::Null)),
                    });
                }
            }
            Ok(Out::Event { event, value }) => (shared.on_event)(id, &event, value),
            Err(_) => tracing::debug!(plugin = %id, "not a protocol line: {line}"),
        }
    }
    lock(pending).clear(); // waiting callers see "stopped"
    if !quitting.load(Ordering::Relaxed) {
        tracing::warn!("plugin {id} stopped on its own");
        if let Some(e) = lock(&shared.entries).get_mut(id) {
            e.proc = None;
            e.status =
                Status::Stopped("it stopped on its own; it starts again with the app".into());
        }
        (shared.on_event)(id, "stopped", Value::Null);
    }
}

impl engine::PluginBackend for Plugins {
    fn actions(&self) -> Vec<(String, String)> {
        lock(&self.0.entries)
            .iter()
            .filter(|(_, e)| e.status == Status::Running)
            .flat_map(|(id, e)| {
                let acts = e.manifest.iter().flat_map(|m| m.actions.iter());
                acts.map(|a| (id.clone(), a.id.clone()))
            })
            .collect()
    }

    fn action(
        &self,
        plugin: &str,
        action: &str,
        to: Option<bool>,
        value: Option<serde_json::Value>,
    ) -> Result<Option<bool>, String> {
        let call = Call::Action {
            action: action.into(),
            to,
            value,
        };
        let v = self
            .call(plugin, call, CALL_TIMEOUT)
            .map_err(|e| e.to_string())?;
        Ok(v.as_bool())
    }
}

/// Lights keys through every running plugin that does lighting (Logitech, Wooting…).
pub struct PluginLighting(pub Plugins);

impl engine::LightingBackend for PluginLighting {
    fn set(&self, key: &str, rgb: (u8, u8, u8)) {
        self.light(key, Some(rgb), false);
    }
    fn pulse(&self, key: &str, rgb: (u8, u8, u8)) {
        self.light(key, Some(rgb), true);
    }
    fn clear(&self, key: &str) {
        self.light(key, None, false);
    }
}

impl PluginLighting {
    fn light(&self, key: &str, rgb: Option<(u8, u8, u8)>, pulse: bool) {
        for id in self.0.lighting() {
            self.0.tell(
                &id,
                Call::Light {
                    key: key.into(),
                    rgb,
                    pulse,
                },
            );
        }
    }
}

/// "1.10.2" → [1, 10, 2], for comparing versions; a part that isn't a number counts as 0.
fn version_key(v: &str) -> Vec<u64> {
    v.split('.')
        .map(|p| p.trim().parse().unwrap_or(0))
        .collect()
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}
