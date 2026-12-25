//! Runs macros: matches hotkeys against raw key events, runs each active macro's Luau on
//! its own worker thread, and stops them through a flag that wakes a waiting script at once.
use crate::{
    Error, Result, codegen,
    host::MacroHost,
    hotkey::{Hotkey, HotkeyState},
    light::Lit,
    model::{HotkeyMode, Macro, PluginKey, Trigger},
};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{
        Arc, Condvar, Mutex, MutexGuard, PoisonError, Weak,
        atomic::{AtomicU8, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

pub use script::{Button, Press};

/// Esc closes an open folder (ADR 0047).
const VK_ESC: u16 = 0x1B;

/// Sends input to the OS. Windows implementation: `input::EnigoInput`.
pub trait InputBackend: Send + Sync + 'static {
    /// Moves the cursor to absolute screen pixels.
    fn move_to(&self, x: i32, y: i32) -> Result<()>;
    fn button(&self, button: Button, press: Press) -> Result<()>;
    fn key(&self, vk: u16, press: Press) -> Result<()>;
    /// Real key presses, or Unicode text when `as_text` (see `Action::TypeText`).
    fn type_text(&self, text: &str, as_text: bool) -> Result<()>;
    /// Windows wakes sleeping threads every ~15.6 ms unless the app asks for 1 ms, which
    /// `spam` does while it runs (ADR 0048). Each `true` is matched by a `false`.
    fn fine_timer(&self, _on: bool) {}
}

/// Tells which program is in front. Windows implementation: `input::ForegroundWindow`.
pub trait Foreground: Send + Sync + 'static {
    fn process_name(&self) -> Option<String>;
}

/// Lights keyboard keys. Logitech implementation: `lighting::Logitech`. Without a
/// device or SDK every call does nothing.
pub trait LightingBackend: Send + Sync + 'static {
    /// `key` already passed [`crate::light::is_light_key`].
    fn set(&self, key: &str, rgb: (u8, u8, u8));
    /// Pulses the key until `clear`. Backends that can't pulse light it steady.
    fn pulse(&self, key: &str, rgb: (u8, u8, u8)) {
        self.set(key, rgb);
    }
    /// Gives the key back to its normal lighting.
    fn clear(&self, key: &str);
}

/// Actions of installed plugins (ADR 0034). Implementation: `plugins::Plugins`.
pub trait PluginBackend: Send + Sync + 'static {
    /// (plugin id, action id) of every running plugin: scripts get `<plugin>.<action>(on?)`.
    fn actions(&self) -> Vec<(String, String)>;
    /// `to` none flips a switch action; `value` for actions that take a number. The new
    /// state for switch actions, else `None`.
    fn action(
        &self,
        plugin: &str,
        action: &str,
        to: Option<bool>,
        value: Option<serde_json::Value>,
    ) -> std::result::Result<Option<bool>, String>;
}

/// Swallows keys so the game doesn't get them: an open folder's keys (ADR 0047). Windows
/// implementation: `input::KeyHook`. Swallowed keys still reach `Engine::key_event`.
pub trait KeyBlocker: Send + Sync + 'static {
    /// The keys to swallow from now on; empty = none.
    fn set(&self, vks: &[u16]);
}

/// Blocks nothing (tests, and where there's no hook).
pub struct NoBlocker;

impl KeyBlocker for NoBlocker {
    fn set(&self, _: &[u16]) {}
}

/// No plugins installed (tests, and before the plugin host is up).
pub struct NoPlugins;

impl PluginBackend for NoPlugins {
    fn actions(&self) -> Vec<(String, String)> {
        Vec::new()
    }
    fn action(
        &self,
        plugin: &str,
        _: &str,
        _: Option<bool>,
        _: Option<serde_json::Value>,
    ) -> std::result::Result<Option<bool>, String> {
        Err(format!("the {plugin} plugin isn't installed"))
    }
}

/// Everything platform-specific the engine needs.
pub struct Backends {
    pub input: Arc<dyn InputBackend>,
    pub foreground: Arc<dyn Foreground>,
    pub capture: Arc<dyn vision::CaptureBackend>,
    pub ocr: Arc<dyn vision::OcrBackend>,
    pub lighting: Arc<dyn LightingBackend>,
    pub plugins: Arc<dyn PluginBackend>,
    pub blocker: Arc<dyn KeyBlocker>,
    /// Where templates live: `<assets>/<macro id>/<name>.png`.
    pub assets: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EngineEvent {
    Started {
        id: String,
    },
    Stopped {
        id: String,
    },
    Error {
        id: String,
        message: String,
        line: Option<u32>,
    },
    /// Test-run results: "found hold_to_cast.png (94% similar)".
    Trace {
        id: String,
        line: String,
    },
    Notify {
        id: String,
        text: String,
    },
    /// The running macro is on card `n` (from 1) of its steps (ADR 0025).
    Step {
        id: String,
        n: u32,
    },
}

#[derive(Default)]
pub(crate) struct StopFlag {
    stopped: Mutex<bool>,
    wake: Condvar,
}

impl StopFlag {
    pub(crate) fn stop(&self) {
        *lock(&self.stopped) = true;
        self.wake.notify_all();
    }
    pub(crate) fn is_stopped(&self) -> bool {
        *lock(&self.stopped)
    }
    /// Sleeps up to `d`; returns true as soon as the flag is set.
    pub(crate) fn wait(&self, d: Duration) -> bool {
        let guard = lock(&self.stopped);
        let (guard, _) = self
            .wake
            .wait_timeout_while(guard, d, |s| !*s)
            .unwrap_or_else(PoisonError::into_inner);
        *guard
    }
}

struct Armed {
    m: Macro,
    hotkey: Option<Hotkey>,
}

pub(crate) struct Inner {
    macros: Mutex<HashMap<String, Armed>>,
    running: Mutex<HashMap<String, Arc<StopFlag>>>,
    keys: Mutex<HotkeyState>,
    /// Hotkeys don't start macros until then: the editor is recording a hotkey.
    hotkeys_paused: Mutex<Option<std::time::Instant>>,
    /// G HUB's current G-key bank, 0 = unknown.
    bank: AtomicU8,
    /// The pulse colour for macros without their own (Settings).
    run_color: Mutex<(u8, u8, u8)>,
    /// Keys lit for running macros and plugin keys: colour, pulsing (`refresh_lights`).
    run_lit: Mutex<HashMap<String, Lit>>,
    /// Plugin-key macros whose switch the plugin last said is on (ADR 0035).
    plugin_on: Mutex<HashSet<String>>,
    /// Each plugin's light for its keys that are on, from Settings → Plugins.
    plugin_light: Mutex<HashMap<String, Lit>>,
    /// The folder macro whose layer is open, and its key (ADR 0047).
    open: Mutex<Option<(String, u16)>>,
    /// Slot keys picked from a folder and still down → their slot macro: they stay
    /// swallowed and still reach that macro until let go (hold, rebinds).
    held: Mutex<HashMap<u16, String>>,
    /// Plugin-key presses, done one after another off the key hook's thread.
    plugin_jobs: mpsc::Sender<PluginJob>,
    /// What each macro's scripts `remember`, by macro id, until the app closes (ADR 0028).
    pub(crate) memory: Mutex<HashMap<String, HashMap<String, script::Memo>>>,
    pub(crate) backends: Backends,
    pub(crate) sink: Box<dyn Fn(EngineEvent) + Send + Sync>,
}

impl Inner {
    pub(crate) fn find_by_name(&self, name: &str) -> Option<Macro> {
        lock(&self.macros)
            .values()
            .find(|a| a.m.name == name)
            .map(|a| a.m.clone())
    }
}

#[derive(Clone)]
pub struct Engine {
    inner: Arc<Inner>,
}

impl Engine {
    pub fn new(backends: Backends, sink: impl Fn(EngineEvent) + Send + Sync + 'static) -> Self {
        let (plugin_jobs, jobs) = mpsc::channel();
        let inner = Arc::new(Inner {
            macros: Mutex::default(),
            running: Mutex::default(),
            keys: Mutex::default(),
            hotkeys_paused: Mutex::default(),
            bank: AtomicU8::new(0),
            run_color: Mutex::new(crate::light::RUN_COLOR),
            run_lit: Mutex::default(),
            plugin_on: Mutex::default(),
            plugin_light: Mutex::default(),
            open: Mutex::default(),
            held: Mutex::default(),
            plugin_jobs,
            memory: Mutex::default(),
            backends,
            sink: Box::new(sink),
        });
        let weak = Arc::downgrade(&inner);
        // Ends when the engine is dropped (the sender goes with it).
        thread::spawn(move || plugin_worker(&weak, &jobs));
        Self { inner }
    }

    /// Adds or replaces a macro. A running copy is stopped, since its definition changed.
    pub fn upsert(&self, m: Macro) -> Result<()> {
        let hotkey = match &m.trigger {
            // No key yet: allowed, it just never fires (ADR 0008: on a key = on).
            Trigger::Hotkey { keys, .. } if keys.trim().is_empty() => None,
            Trigger::Hotkey { keys, .. } => Some(Hotkey::parse(keys)?),
            _ => None,
        };
        if let Some(l) = &m.light
            && crate::light::parse_color(&l.color).is_none()
        {
            return Err(Error::Step(format!(
                "the key colour must look like #2B59FF, not {:?}",
                l.color
            )));
        }
        if let Some(to) = &m.sends {
            Hotkey::parse(to)?;
        }
        self.stop(&m.id);
        lock(&self.inner.macros).insert(m.id.clone(), Armed { m, hotkey });
        Ok(())
    }

    pub fn remove(&self, id: &str) {
        self.stop(id);
        lock(&self.inner.macros).remove(id);
        if lock(&self.inner.open)
            .as_ref()
            .is_some_and(|(f, _)| f == id)
        {
            self.set_open(None);
        }
        if lock(&self.inner.plugin_on).remove(id) {
            refresh_lights(&self.inner);
        }
    }

    pub fn get(&self, id: &str) -> Option<Macro> {
        lock(&self.inner.macros).get(id).map(|a| a.m.clone())
    }

    pub fn list(&self) -> Vec<Macro> {
        let mut all: Vec<Macro> = lock(&self.inner.macros)
            .values()
            .map(|a| a.m.clone())
            .collect();
        all.sort_by_key(|m| m.name.to_lowercase());
        all
    }

    /// Arms or disarms a macro's trigger. Disabling also stops it.
    pub fn set_enabled(&self, id: &str, enabled: bool) -> Result<Macro> {
        let m = {
            let mut macros = lock(&self.inner.macros);
            let armed = macros
                .get_mut(id)
                .ok_or_else(|| Error::NotFound(id.to_owned()))?;
            armed.m.enabled = enabled;
            armed.m.clone()
        };
        if !enabled {
            self.stop(id);
        }
        Ok(m)
    }

    /// Presses start no macro for `ms` (0 = from now on they do again), while the editor
    /// records a hotkey. It ends by itself so a lost "done" can't leave hotkeys dead.
    /// Releases still count (a held macro stops) and the panic key never goes through here.
    pub fn pause_hotkeys(&self, ms: u64) {
        let until = (ms > 0)
            .then(|| std::time::Instant::now() + std::time::Duration::from_millis(ms.min(30_000)));
        *lock(&self.inner.hotkeys_paused) = until;
    }

    /// Feeds one physical key event (from the key listener) into the hotkey matcher.
    pub fn key_event(&self, vk: u16, down: bool) {
        let Some(mods) = lock(&self.inner.keys).update(vk, down) else {
            return; // key repeat or a modifier: nothing to match
        };
        if down && lock(&self.inner.hotkeys_paused).is_some_and(|t| std::time::Instant::now() < t) {
            return;
        }
        let Some(slot) = self.folder_event(vk, down, mods) else {
            return; // a folder opened or closed: the key does nothing else
        };
        let mut todo = Vec::new();
        let mut rebinds = Vec::new();
        let (mut bound, mut hits) = (false, Vec::new());
        let macros = lock(&self.inner.macros);
        // Keys a rebind sends never set off a rebind themselves: two can't loop.
        let sent: Vec<Hotkey> = macros
            .values()
            .filter_map(|a| Hotkey::parse(a.m.sends.as_deref()?).ok())
            .collect();
        for armed in macros.values() {
            // A slot only answers through its open folder (or while still held from it);
            // folder keys themselves run nothing.
            let in_play = match &slot {
                Some(id) => &armed.m.id == id,
                None => armed.m.in_folder.is_none() && armed.m.folder.is_none(),
            };
            if !in_play {
                continue;
            }
            let (Some(hk), Trigger::Hotkey { mode, .. }) = (armed.hotkey, &armed.m.trigger) else {
                continue;
            };
            if !armed.m.enabled || hk.vk != vk {
                continue;
            }
            bound = true;
            if let Some(to) = &armed.m.sends {
                // Mirrors the key: down with it (with its modifiers), up with it.
                if (!down || hk.mods == mods) && !sent.contains(&hk) {
                    hits.push(armed.m.name.clone());
                    rebinds.push(to.clone());
                }
                continue;
            }
            let op = match (down, mode) {
                (true, _) if hk.mods != mods => None,
                (true, HotkeyMode::Toggle) => Some(Op::Toggle),
                (true, HotkeyMode::Hold) => Some(Op::Start(false)),
                (true, HotkeyMode::Once) => Some(Op::Start(true)),
                (false, HotkeyMode::Hold) => Some(Op::Stop),
                (false, _) => None,
            };
            if let Some(op) = op {
                hits.push(armed.m.name.clone());
                if let Some(key) = &armed.m.plugin_key {
                    // Hold: on while the key is down. Toggle/Once: the plugin flips it.
                    let to = match op {
                        Op::Start(false) => Some(true),
                        Op::Stop => Some(false),
                        _ => None,
                    };
                    let job = (
                        armed.m.id.clone(),
                        key.clone(),
                        to,
                        std::time::Instant::now(),
                    );
                    let _ = self.inner.plugin_jobs.send(job);
                } else {
                    todo.push((armed.m.id.clone(), op));
                }
            }
        }
        drop(macros);
        let press = if down { Press::Down } else { Press::Up };
        for to in rebinds {
            if let Err(e) =
                crate::hotkey::press_keys(self.inner.backends.input.as_ref(), &to, press)
            {
                tracing::warn!(%to, %e, "rebound key");
            }
        }
        // Only keys a macro sits on are logged, never ordinary typing.
        if bound && down {
            let key = crate::hotkey::name_from_vk(vk).unwrap_or_else(|| format!("vk {vk}"));
            tracing::info!(%key, ?mods, ?hits, "hotkey pressed");
        }
        for (id, op) in todo {
            let result = match op {
                Op::Toggle if self.is_running(&id) => {
                    self.stop(&id);
                    Ok(())
                }
                Op::Toggle => self.start(&id, false),
                Op::Start(one_pass) => self.start(&id, one_pass),
                Op::Stop => {
                    self.stop(&id);
                    Ok(())
                }
            };
            if let Err(e) = result {
                (self.inner.sink)(EngineEvent::Error {
                    id,
                    message: e.to_string(),
                    line: None,
                });
            }
        }
    }

    /// Folders (ADR 0047), before ordinary hotkeys. `None`: the event opened or closed a
    /// folder and does nothing else. `Some(Some(id))`: it belongs to that slot macro only.
    /// `Some(None)`: match it as usual.
    fn folder_event(
        &self,
        vk: u16,
        down: bool,
        mods: crate::hotkey::Mods,
    ) -> Option<Option<String>> {
        if !down {
            let slot = lock(&self.inner.held).remove(&vk);
            if slot.is_some() {
                self.block();
            }
            return Some(slot);
        }
        let open = lock(&self.inner.open).clone();
        let (folder, slot) = {
            let macros = lock(&self.inner.macros);
            let hit = |a: &&Armed| a.m.enabled && a.hotkey == Some(Hotkey { mods, vk });
            let folder = macros
                .values()
                .filter(|a| a.m.folder.is_some())
                .find(hit)
                .map(|a| a.m.id.clone());
            let slot = open.as_ref().and_then(|(f, _)| {
                macros
                    .values()
                    .filter(|a| a.m.in_folder.as_ref() == Some(f) && a.m.folder.is_none())
                    .find(hit)
                    .map(|a| a.m.id.clone())
            });
            (folder, slot)
        };
        match (folder, &open) {
            // Its own key again closes it; another folder's key switches to that one.
            (Some(f), Some((o, _))) if &f == o => self.set_open(None),
            (Some(f), _) => self.set_open(Some((f, vk))),
            (None, Some(_)) if vk == VK_ESC => self.set_open(None),
            (None, Some(_)) => match slot {
                Some(id) => {
                    // Picked: the folder closes, the key stays this slot's until let go.
                    lock(&self.inner.held).insert(vk, id.clone());
                    self.set_open(None);
                    return Some(Some(id));
                }
                None => return Some(None),
            },
            (None, None) => return Some(None),
        }
        None
    }

    fn set_open(&self, folder: Option<(String, u16)>) {
        *lock(&self.inner.open) = folder;
        self.block();
        refresh_lights(&self.inner);
    }

    /// Tells the blocker which keys to swallow: the open folder's key, Esc and its slots'
    /// keys, and slot keys still held. Never the panic key (no macro can bind it).
    fn block(&self) {
        let mut vks: Vec<u16> = lock(&self.inner.held).keys().copied().collect();
        let open = lock(&self.inner.open).clone();
        if let Some((f, vk)) = open {
            vks.extend([vk, VK_ESC]);
            vks.extend(
                lock(&self.inner.macros)
                    .values()
                    .filter(|a| a.m.enabled && a.m.in_folder.as_ref() == Some(&f))
                    .filter_map(|a| a.hotkey.map(|h| h.vk)),
            );
        }
        vks.retain(|&v| v != crate::hotkey::VK_PAUSE);
        vks.sort_unstable();
        vks.dedup();
        self.inner.backends.blocker.set(&vks);
    }

    /// Starts a macro on its own thread. `one_pass` runs the loop body once ("once"
    /// hotkeys) and reports what it saw as trace events. Starting a running macro does
    /// nothing.
    pub fn start(&self, id: &str, one_pass: bool) -> Result<()> {
        self.launch(id, one_pass, one_pass)
    }

    /// Test run: runs as its hotkey would start it (looping until stopped, unless it's a
    /// "once" macro), with the trace on for the editor's log.
    pub fn test_run(&self, id: &str) -> Result<()> {
        let once = self.get(id).is_some_and(|m| {
            matches!(
                m.trigger,
                Trigger::Hotkey {
                    mode: HotkeyMode::Once,
                    ..
                }
            )
        });
        self.launch(id, once, true)
    }

    fn launch(&self, id: &str, one_pass: bool, tracing: bool) -> Result<()> {
        let m = self.get(id).ok_or_else(|| Error::NotFound(id.to_owned()))?;
        let flag = {
            let mut running = lock(&self.inner.running);
            if running.contains_key(id) {
                return Ok(());
            }
            let flag = Arc::new(StopFlag::default());
            running.insert(id.to_owned(), flag.clone());
            flag
        };
        let inner = self.inner.clone();
        thread::Builder::new()
            .name(format!("macro {}", m.name))
            .spawn(move || work(&inner, &m, &flag, one_pass, tracing))?;
        Ok(())
    }

    pub fn stop(&self, id: &str) {
        if let Some(flag) = lock(&self.inner.running).remove(id) {
            flag.stop();
        }
    }

    /// The panic path: stops every running macro. Called straight from the key listener thread.
    pub fn stop_all(&self) {
        for (_, flag) in lock(&self.inner.running).drain() {
            flag.stop();
        }
        // Nothing stays swallowed past the panic key.
        lock(&self.inner.held).clear();
        if lock(&self.inner.open).take().is_some() {
            refresh_lights(&self.inner);
        }
        self.inner.backends.blocker.set(&[]);
    }

    /// G HUB switched G-key bank (M1–M3): running G-key macros change colour (ADR 0024).
    pub fn set_bank(&self, bank: u8) {
        self.inner.bank.store(bank, Ordering::Relaxed);
        refresh_lights(&self.inner);
    }

    /// The pulse colour for macros without their own (Settings, ADR 0024).
    pub fn set_run_color(&self, rgb: (u8, u8, u8)) {
        *lock(&self.inner.run_color) = rgb;
        refresh_lights(&self.inner);
    }

    /// The light of `plugin`'s keys that are on and have none of their own (Settings → Plugins).
    pub fn set_plugin_light(&self, plugin: &str, rgb: (u8, u8, u8), pulse: bool) {
        lock(&self.inner.plugin_light).insert(plugin.to_owned(), (rgb, pulse));
        refresh_lights(&self.inner);
    }

    /// `plugin` says its switch `action` is on or off now, without a press (a Discord share
    /// that ended with the call): every key on it lights to match.
    pub fn set_plugin_switch(&self, plugin: &str, action: &str, on: bool) {
        let ids: Vec<String> = lock(&self.inner.macros)
            .values()
            .filter(|a| {
                let key = a.m.plugin_key.as_ref();
                key.is_some_and(|k| k.plugin == plugin && k.action == action)
                    && (a.m.enabled || !on)
            })
            .map(|a| a.m.id.clone())
            .collect();
        {
            let mut set = lock(&self.inner.plugin_on);
            for id in ids {
                if on {
                    set.insert(id);
                } else {
                    set.remove(&id);
                }
            }
        }
        refresh_lights(&self.inner);
    }

    /// Presses a key or combo once, e.g. so another app's hotkey field records a rebind's key.
    pub fn send_keys(&self, keys: &str) -> Result<()> {
        Hotkey::parse(keys)?;
        crate::hotkey::press_keys(self.inner.backends.input.as_ref(), keys, Press::Tap)
            .map_err(Error::Input)
    }

    pub fn is_running(&self, id: &str) -> bool {
        lock(&self.inner.running).contains_key(id)
    }

    pub fn running_ids(&self) -> Vec<String> {
        lock(&self.inner.running).keys().cloned().collect()
    }

    /// Step `index` of `m` takes one look at its window now: the editor's "Test" (ADR 0023).
    pub fn look(&self, m: &Macro, index: usize) -> Result<crate::look::Look> {
        let shot = self.capture_for(m)?;
        crate::look::look(&self.inner.backends, m, index, shot.image)
    }

    /// Grabs one frame of the window a macro targets (for "Capture from screen").
    pub fn capture_for(&self, m: &Macro) -> Result<vision::Captured> {
        Ok(self
            .inner
            .backends
            .capture
            .grab(&crate::host::target_of(m))?)
    }
}

enum Op {
    Toggle,
    Start(bool),
    Stop,
}

/// A plugin-key macro's id, what it calls, `to` (none = flip), and when the key went.
type PluginJob = (String, PluginKey, Option<bool>, std::time::Instant);

fn plugin_worker(inner: &Weak<Inner>, jobs: &mpsc::Receiver<PluginJob>) {
    for (id, key, to, pressed) in jobs {
        let Some(inner) = inner.upgrade() else {
            return;
        };
        let plugins = &inner.backends.plugins;
        let start = std::time::Instant::now();
        let result = plugins.action(&key.plugin, &key.action, to, key.value.clone());
        // How long a press takes, for slow-key reports: waiting behind earlier presses, then the call.
        tracing::info!(
            plugin = %key.plugin,
            action = %key.action,
            queued_ms = start.duration_since(pressed).as_millis() as u64,
            call_ms = start.elapsed().as_millis() as u64,
            ok = result.is_ok(),
            "plugin key"
        );
        match result {
            Ok(Some(on)) => {
                let mut set = lock(&inner.plugin_on);
                if on {
                    set.insert(id)
                } else {
                    set.remove(&id)
                };
                drop(set);
                refresh_lights(&inner);
            }
            Ok(None) => {}
            Err(message) => (inner.sink)(EngineEvent::Error {
                id,
                message,
                line: None,
            }),
        }
    }
}

/// The code a macro runs: hand-edited code, or code generated from its steps.
pub fn code_of(m: &Macro) -> String {
    match (&m.code, m.code_manual) {
        (Some(code), true) => code.clone(),
        _ => codegen::generate(m),
    }
}

/// The key that pulses while `m` runs: the key it's on (a G-key's own LED for G HUB
/// keystrokes), in its colour or `default`. A G-key on another bank than `bank` pulses
/// yellow; the bool says it's on the current bank. None if that key can't light.
/// The key a macro on `trigger` lights in its `light` colour (else `default`), and whether
/// that's the current bank.
fn run_light(
    trigger: &Trigger,
    light: Option<&crate::model::Light>,
    bank: u8,
    default: (u8, u8, u8),
) -> Option<(String, (u8, u8, u8), bool)> {
    let Trigger::Hotkey { keys, .. } = trigger else {
        return None;
    };
    let (key, here) = match crate::gkeys::gkey_of(keys.trim()) {
        Some((g, b)) => (format!("G{g}"), bank == 0 || b == bank),
        None => (keys.rsplit('+').next()?.trim().to_ascii_uppercase(), true),
    };
    if !crate::light::is_light_key(&key) {
        return None;
    }
    let rgb = if here {
        light
            .and_then(|l| crate::light::parse_color(&l.color))
            .unwrap_or(default)
    } else {
        crate::light::OTHER_BANK_COLOR
    };
    Some((key, rgb, here))
}

/// Pulses the key of every running macro and gives back keys no macro runs on any more.
/// Where macros of two banks share a G-key, the current bank's colour wins. A plugin key
/// that's on (Discord muted, live) is lit in its own light, else its plugin's (Settings),
/// else steady red.
fn refresh_lights(inner: &Inner) {
    let mut lit = lock(&inner.run_lit);
    let mut ids: Vec<String> = lock(&inner.running).keys().cloned().collect();
    ids.extend(lock(&inner.plugin_on).iter().cloned());
    let bank = inner.bank.load(Ordering::Relaxed);
    let run = *lock(&inner.run_color);
    let plugin_light = lock(&inner.plugin_light).clone();
    let mut want: HashMap<String, Lit> = HashMap::new();
    let mut current = HashSet::new();
    let open = lock(&inner.open).clone().map(|(f, _)| f);
    {
        let macros = lock(&inner.macros);
        // An open folder: its key pulses, its slots' keys show their colours (ADR 0047).
        if let Some(f) = open.as_ref().and_then(|f| macros.get(f)) {
            let slots = macros
                .values()
                .filter(|a| a.m.enabled && a.m.in_folder.as_ref() == Some(&f.m.id));
            for a in slots {
                if let Some((key, rgb, _)) = run_light(&a.m.trigger, a.m.light.as_ref(), 0, run) {
                    current.insert(key.clone());
                    want.insert(key, (rgb, false));
                }
            }
            if let Some((key, rgb, _)) = run_light(&f.m.trigger, f.m.light.as_ref(), 0, run) {
                current.insert(key.clone());
                want.insert(key, (rgb, true));
            }
        }
        for a in ids.iter().filter_map(|id| macros.get(id)) {
            let (default, pulse) = match &a.m.plugin_key {
                Some(k) => {
                    let (rgb, pulse) = plugin_light
                        .get(&k.plugin)
                        .copied()
                        .unwrap_or(crate::light::PLUGIN_ON);
                    (
                        rgb,
                        a.m.light.as_ref().and_then(|l| l.pulse).unwrap_or(pulse),
                    )
                }
                None => (run, true),
            };
            // A slot whose folder is closed shows on the folder's key.
            let on = match &a.m.in_folder {
                Some(f) if open.as_ref() != Some(f) => macros.get(f).map_or(&a.m, |f| &f.m),
                _ => &a.m,
            };
            let Some((key, rgb, here)) = run_light(&on.trigger, a.m.light.as_ref(), bank, default)
            else {
                continue;
            };
            if here {
                current.insert(key.clone());
                want.insert(key, (rgb, pulse));
            } else if !current.contains(&key) {
                want.insert(key, (rgb, pulse));
            }
        }
    }
    let light = &inner.backends.lighting;
    for (key, &(rgb, pulse)) in &want {
        if lit.get(key) != Some(&(rgb, pulse)) {
            if pulse {
                light.pulse(key, rgb);
            } else {
                light.set(key, rgb);
            }
        }
    }
    for key in lit.keys().filter(|k| !want.contains_key(*k)) {
        light.clear(key);
    }
    *lit = want;
}

fn work(inner: &Arc<Inner>, m: &Macro, flag: &Arc<StopFlag>, one_pass: bool, tracing: bool) {
    (inner.sink)(EngineEvent::Started { id: m.id.clone() });
    let host = Arc::new(MacroHost::new(
        inner.clone(),
        m.clone(),
        flag.clone(),
        tracing,
        0,
    ));
    refresh_lights(inner);
    if let Err(e) = script::run(&code_of(m), host.clone(), script::Options { one_pass }) {
        (inner.sink)(EngineEvent::Error {
            id: m.id.clone(),
            message: e.message,
            line: e.line,
        });
    }
    host.clear_lights();
    host.let_go();
    {
        // Only remove our own entry: a newer run of the same macro may already be there.
        let mut running = lock(&inner.running);
        if running.get(&m.id).is_some_and(|f| Arc::ptr_eq(f, flag)) {
            running.remove(&m.id);
        }
    }
    refresh_lights(inner);
    (inner.sink)(EngineEvent::Stopped { id: m.id.clone() });
}

/// A poisoned lock only means another thread panicked mid-update; the data is still usable.
pub(crate) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
#[path = "runner_tests.rs"]
mod tests;
