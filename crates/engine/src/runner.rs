//! Runs macros: matches hotkeys against raw key events, runs each active macro on its own
//! worker thread, and stops them through a flag that wakes a waiting loop at once.
use crate::{
    Error, Result,
    hotkey::{Hotkey, HotkeyState},
    model::{Action, HotkeyMode, Macro, Step, Trigger},
};
use std::{
    collections::HashMap,
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError},
    thread,
    time::Duration,
};

/// Loops never tick faster than this, even with `every_ms: 0`.
const MIN_INTERVAL_MS: u64 = 10;
/// `run_macro` may call other macros this deep (stops endless self-calls).
const MAX_DEPTH: u32 = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MouseButton {
    Left,
    Right,
}

/// Sends input to the OS. Windows implementation: `input::EnigoInput`.
pub trait InputBackend: Send + Sync + 'static {
    fn click(&self, button: MouseButton) -> Result<()>;
    fn key_tap(&self, vk: u16) -> Result<()>;
    fn type_text(&self, text: &str) -> Result<()>;
}

/// Tells which program is in front. Windows implementation: `input::ForegroundWindow`.
pub trait Foreground: Send + Sync + 'static {
    fn process_name(&self) -> Option<String>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EngineEvent {
    Started { id: String },
    Stopped { id: String },
    Error { id: String, message: String },
}

#[derive(Default)]
struct StopFlag {
    stopped: Mutex<bool>,
    wake: Condvar,
}

impl StopFlag {
    fn stop(&self) {
        *lock(&self.stopped) = true;
        self.wake.notify_all();
    }
    fn is_stopped(&self) -> bool {
        *lock(&self.stopped)
    }
    /// Sleeps up to `d`; returns true as soon as the flag is set.
    fn wait(&self, d: Duration) -> bool {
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

struct Inner {
    macros: Mutex<HashMap<String, Armed>>,
    running: Mutex<HashMap<String, Arc<StopFlag>>>,
    keys: Mutex<HotkeyState>,
    input: Arc<dyn InputBackend>,
    foreground: Arc<dyn Foreground>,
    sink: Box<dyn Fn(EngineEvent) + Send + Sync>,
}

#[derive(Clone)]
pub struct Engine {
    inner: Arc<Inner>,
}

impl Engine {
    pub fn new(
        input: Arc<dyn InputBackend>,
        foreground: Arc<dyn Foreground>,
        sink: impl Fn(EngineEvent) + Send + Sync + 'static,
    ) -> Self {
        Self {
            inner: Arc::new(Inner {
                macros: Mutex::default(),
                running: Mutex::default(),
                keys: Mutex::default(),
                input,
                foreground,
                sink: Box::new(sink),
            }),
        }
    }

    /// Adds or replaces a macro. A running copy is stopped, since its definition changed.
    pub fn upsert(&self, m: Macro) -> Result<()> {
        let hotkey = match &m.trigger {
            Trigger::Hotkey { keys, .. } => Some(Hotkey::parse(keys)?),
            _ => None,
        };
        self.stop(&m.id);
        lock(&self.inner.macros).insert(m.id.clone(), Armed { m, hotkey });
        Ok(())
    }

    pub fn remove(&self, id: &str) {
        self.stop(id);
        lock(&self.inner.macros).remove(id);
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

    /// Feeds one physical key event (from the keyboard hook) into the hotkey matcher.
    pub fn key_event(&self, vk: u16, down: bool) {
        let Some(mods) = lock(&self.inner.keys).update(vk, down) else {
            return; // key repeat or a modifier: nothing to match
        };
        let mut todo = Vec::new();
        for armed in lock(&self.inner.macros).values() {
            let (Some(hk), Trigger::Hotkey { mode, .. }) = (armed.hotkey, &armed.m.trigger) else {
                continue;
            };
            if !armed.m.enabled || hk.vk != vk {
                continue;
            }
            match (down, mode) {
                (true, _) if hk.mods != mods => {}
                (true, HotkeyMode::Toggle) => todo.push((armed.m.id.clone(), Op::Toggle)),
                (true, HotkeyMode::Hold) => todo.push((armed.m.id.clone(), Op::Start(false))),
                (true, HotkeyMode::Once) => todo.push((armed.m.id.clone(), Op::Start(true))),
                (false, HotkeyMode::Hold) => todo.push((armed.m.id.clone(), Op::Stop)),
                (false, _) => {}
            }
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
                });
            }
        }
    }

    /// Starts a macro on its own thread. `one_pass` runs the steps once and ignores the
    /// loop (Test run, and hotkeys in "once" mode). Starting a running macro does nothing.
    pub fn start(&self, id: &str, one_pass: bool) -> Result<()> {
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
            .spawn(move || work(&inner, &m, &flag, one_pass))?;
        Ok(())
    }

    pub fn stop(&self, id: &str) {
        if let Some(flag) = lock(&self.inner.running).remove(id) {
            flag.stop();
        }
    }

    /// The panic path: stops every running macro. Called straight from the keyboard hook.
    pub fn stop_all(&self) {
        for (_, flag) in lock(&self.inner.running).drain() {
            flag.stop();
        }
    }

    pub fn is_running(&self, id: &str) -> bool {
        lock(&self.inner.running).contains_key(id)
    }

    pub fn running_ids(&self) -> Vec<String> {
        lock(&self.inner.running).keys().cloned().collect()
    }
}

enum Op {
    Toggle,
    Start(bool),
    Stop,
}

fn work(inner: &Inner, m: &Macro, flag: &Arc<StopFlag>, one_pass: bool) {
    (inner.sink)(EngineEvent::Started { id: m.id.clone() });
    let result = (|| -> Result<()> {
        loop {
            let in_window = m.window.as_ref().is_none_or(|w| {
                inner
                    .foreground
                    .process_name()
                    .is_some_and(|p| p.eq_ignore_ascii_case(&w.value))
            });
            if in_window {
                run_steps(inner, &m.steps, flag, 0)?;
            }
            match m.repeat {
                Some(r) if !one_pass => {
                    if flag.wait(Duration::from_millis(r.every_ms.max(MIN_INTERVAL_MS))) {
                        return Ok(());
                    }
                }
                _ => return Ok(()),
            }
        }
    })();
    if let Err(e) = result {
        (inner.sink)(EngineEvent::Error {
            id: m.id.clone(),
            message: e.to_string(),
        });
    }
    {
        // Only remove our own entry: a newer run of the same macro may already be there.
        let mut running = lock(&inner.running);
        if running.get(&m.id).is_some_and(|f| Arc::ptr_eq(f, flag)) {
            running.remove(&m.id);
        }
    }
    (inner.sink)(EngineEvent::Stopped { id: m.id.clone() });
}

fn run_steps(inner: &Inner, steps: &[Step], flag: &StopFlag, depth: u32) -> Result<()> {
    for step in steps {
        if flag.is_stopped() {
            return Ok(());
        }
        let Step::Do { action } = step else {
            return Err(Error::Step(
                "this step needs a newer version of Macro tool".to_owned(),
            ));
        };
        match action {
            Action::LeftClick => inner.input.click(MouseButton::Left)?,
            Action::RightClick => inner.input.click(MouseButton::Right)?,
            Action::PressKey { key } => {
                let vk = crate::hotkey::vk_from_name(key)
                    .ok_or_else(|| Error::Step(format!("{key:?} is not a key")))?;
                inner.input.key_tap(vk)?;
            }
            Action::TypeText { text } => inner.input.type_text(text)?,
            Action::RunMacro { name } => {
                if depth >= MAX_DEPTH {
                    return Err(Error::Step(format!(
                        "run_macro went more than {MAX_DEPTH} macros deep"
                    )));
                }
                let steps = lock(&inner.macros)
                    .values()
                    .find(|a| a.m.name == *name)
                    .map(|a| a.m.steps.clone())
                    .ok_or_else(|| Error::Step(format!("no macro named {name:?}")))?;
                run_steps(inner, &steps, flag, depth + 1)?;
            }
        }
    }
    Ok(())
}

/// A poisoned lock only means another thread panicked mid-update; the data is still usable.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Repeat, WindowFilter, WindowMatch};
    use std::{
        sync::atomic::{AtomicUsize, Ordering},
        time::Instant,
    };

    const CTRL: u16 = 0xA2;
    const ALT: u16 = 0xA4;
    const SHIFT: u16 = 0xA0;
    const C: u16 = 0x43;

    #[derive(Default)]
    struct FakeInput {
        clicks: AtomicUsize,
        keys: Mutex<Vec<u16>>,
    }
    impl InputBackend for FakeInput {
        fn click(&self, _: MouseButton) -> Result<()> {
            self.clicks.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }
        fn key_tap(&self, vk: u16) -> Result<()> {
            lock(&self.keys).push(vk);
            Ok(())
        }
        fn type_text(&self, _: &str) -> Result<()> {
            Ok(())
        }
    }

    #[derive(Default)]
    struct FakeForeground(Mutex<Option<String>>);
    impl Foreground for FakeForeground {
        fn process_name(&self) -> Option<String> {
            lock(&self.0).clone()
        }
    }

    struct Rig {
        engine: Engine,
        input: Arc<FakeInput>,
        fg: Arc<FakeForeground>,
        events: Arc<Mutex<Vec<EngineEvent>>>,
    }

    fn rig() -> Rig {
        let input = Arc::new(FakeInput::default());
        let fg = Arc::new(FakeForeground::default());
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let engine = Engine::new(input.clone(), fg.clone(), move |e| lock(&ev).push(e));
        Rig {
            engine,
            input,
            fg,
            events,
        }
    }

    fn macro_with(mode: HotkeyMode, every_ms: Option<u64>) -> Macro {
        let mut m = Macro::new("Test");
        m.enabled = true;
        m.trigger = Trigger::Hotkey {
            keys: "Ctrl+Alt+C".into(),
            mode,
        };
        m.repeat = every_ms.map(|every_ms| Repeat { every_ms });
        m
    }

    fn wait_until(what: &str, f: impl Fn() -> bool) {
        let start = Instant::now();
        while !f() {
            assert!(
                start.elapsed() < Duration::from_secs(2),
                "timed out waiting for {what}"
            );
            thread::sleep(Duration::from_millis(1));
        }
    }

    fn press_combo(e: &Engine) {
        e.key_event(CTRL, true);
        e.key_event(ALT, true);
        e.key_event(C, true);
    }

    #[test]
    fn toggle_starts_and_stops_and_ignores_key_repeat() {
        let r = rig();
        let m = macro_with(HotkeyMode::Toggle, Some(5));
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        press_combo(&r.engine);
        assert!(r.engine.is_running(&id));
        r.engine.key_event(C, true); // auto-repeat while held
        assert!(r.engine.is_running(&id));
        r.engine.key_event(C, false);
        r.engine.key_event(C, true);
        assert!(!r.engine.is_running(&id));
        wait_until("stopped event", || {
            lock(&r.events).contains(&EngineEvent::Stopped { id: id.clone() })
        });
    }

    #[test]
    fn hold_runs_while_key_is_down() {
        let r = rig();
        let m = macro_with(HotkeyMode::Hold, Some(5));
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        press_combo(&r.engine);
        assert!(r.engine.is_running(&id));
        wait_until("a click", || r.input.clicks.load(Ordering::SeqCst) > 0);
        r.engine.key_event(C, false);
        assert!(!r.engine.is_running(&id));
    }

    #[test]
    fn once_runs_one_pass_even_with_a_loop() {
        let r = rig();
        let m = macro_with(HotkeyMode::Once, Some(5));
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        press_combo(&r.engine);
        wait_until("finish", || !r.engine.is_running(&id));
        thread::sleep(Duration::from_millis(30));
        assert_eq!(r.input.clicks.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn disabled_macro_and_extra_modifiers_do_not_fire() {
        let r = rig();
        let mut m = macro_with(HotkeyMode::Toggle, Some(5));
        let id = m.id.clone();
        m.enabled = false;
        r.engine.upsert(m).unwrap();
        press_combo(&r.engine);
        assert!(!r.engine.is_running(&id));

        r.engine.set_enabled(&id, true).unwrap();
        r.engine.key_event(C, false);
        r.engine.key_event(SHIFT, true);
        r.engine.key_event(C, true); // Ctrl+Alt+Shift+C is a different hotkey
        assert!(!r.engine.is_running(&id));
    }

    #[test]
    fn loop_ticks_at_the_set_interval() {
        let r = rig();
        let m = macro_with(HotkeyMode::Toggle, Some(10));
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        r.engine.start(&id, false).unwrap();
        thread::sleep(Duration::from_millis(200));
        r.engine.stop(&id);
        let clicks = r.input.clicks.load(Ordering::SeqCst);
        assert!(
            (8..=25).contains(&clicks),
            "{clicks} clicks in 200 ms at 10 ms"
        );
    }

    #[test]
    fn stop_all_wakes_a_long_wait_at_once() {
        let r = rig();
        let m = macro_with(HotkeyMode::Toggle, Some(60_000));
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        r.engine.start(&id, false).unwrap();
        wait_until("first click", || r.input.clicks.load(Ordering::SeqCst) == 1);
        let t = Instant::now();
        r.engine.stop_all();
        wait_until("stopped event", || {
            lock(&r.events).contains(&EngineEvent::Stopped { id: id.clone() })
        });
        assert!(
            t.elapsed() < Duration::from_millis(50),
            "stop took {:?}",
            t.elapsed()
        );
        assert!(r.engine.running_ids().is_empty());
    }

    #[test]
    fn window_filter_skips_ticks_for_other_programs() {
        let r = rig();
        let mut m = macro_with(HotkeyMode::Toggle, Some(5));
        m.window = Some(WindowFilter {
            by: WindowMatch::Process,
            value: "RobloxPlayerBeta.exe".into(),
        });
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        *lock(&r.fg.0) = Some("notepad.exe".into());
        r.engine.start(&id, false).unwrap();
        thread::sleep(Duration::from_millis(40));
        assert_eq!(r.input.clicks.load(Ordering::SeqCst), 0);
        *lock(&r.fg.0) = Some("robloxplayerbeta.exe".into());
        wait_until("click in the right window", || {
            r.input.clicks.load(Ordering::SeqCst) > 0
        });
        r.engine.stop(&id);
    }

    #[test]
    fn run_macro_calls_another_and_reports_missing_ones() {
        let r = rig();
        let mut helper = Macro::new("Press F");
        helper.steps = vec![Step::Do {
            action: Action::PressKey { key: "F".into() },
        }];
        let mut caller = Macro::new("Caller");
        caller.steps = vec![Step::Do {
            action: Action::RunMacro {
                name: "Press F".into(),
            },
        }];
        let mut broken = Macro::new("Broken");
        broken.steps = vec![Step::Do {
            action: Action::RunMacro {
                name: "Nope".into(),
            },
        }];
        let (caller_id, broken_id) = (caller.id.clone(), broken.id.clone());
        for m in [helper, caller, broken] {
            r.engine.upsert(m).unwrap();
        }
        r.engine.start(&caller_id, true).unwrap();
        wait_until("F pressed", || lock(&r.input.keys).as_slice() == [0x46]);
        r.engine.start(&broken_id, true).unwrap();
        wait_until("error event", || {
            lock(&r.events).iter().any(|e| matches!(e, EngineEvent::Error { id, message } if *id == broken_id && message.contains("Nope")))
        });
    }

    #[test]
    fn upsert_stops_the_running_copy() {
        let r = rig();
        let m = macro_with(HotkeyMode::Toggle, Some(5));
        let id = m.id.clone();
        r.engine.upsert(m.clone()).unwrap();
        r.engine.start(&id, false).unwrap();
        r.engine.upsert(m).unwrap();
        assert!(!r.engine.is_running(&id));
    }
}
