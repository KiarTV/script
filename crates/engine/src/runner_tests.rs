use super::*;
use crate::model::{
    Action, AssetInfo, ClickAt, IfMissing, MouseButton, PixelSpot, Step, TextMatch, WindowFilter,
    WindowMatch,
};
use image::RgbaImage;
use std::{
    path::Path,
    sync::atomic::{AtomicUsize, Ordering},
    time::Instant,
};
use vision::{Area, Captured, Target};

const CTRL: u16 = 0xA2;
const ALT: u16 = 0xA4;
const SHIFT: u16 = 0xA0;
const C: u16 = 0x43;

#[derive(Default)]
struct FakeInput {
    clicks: AtomicUsize,
    log: Mutex<Vec<String>>,
}
impl InputBackend for FakeInput {
    fn move_to(&self, x: i32, y: i32) -> Result<()> {
        lock(&self.log).push(format!("move {x} {y}"));
        Ok(())
    }
    fn button(&self, b: Button, p: Press) -> Result<()> {
        if p == Press::Tap {
            self.clicks.fetch_add(1, Ordering::SeqCst);
        }
        lock(&self.log).push(format!("{b:?} {p:?}"));
        Ok(())
    }
    fn key(&self, vk: u16, p: Press) -> Result<()> {
        lock(&self.log).push(format!("key {vk:#x} {p:?}"));
        Ok(())
    }
    fn type_text(&self, t: &str, _as_text: bool) -> Result<()> {
        lock(&self.log).push(format!("type {t}"));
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

/// Serves a real Roblox screenshot as the client area, placed at (100, 200) on screen.
/// `fails`: that many grabs fail first, like a window that's minimized for a moment.
struct FakeCapture(RgbaImage, AtomicUsize);
impl vision::CaptureBackend for FakeCapture {
    fn grab(&self, _: &Target) -> vision::Result<Captured> {
        if self
            .1
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1))
            .is_ok()
        {
            return Err(vision::Error::Capture("Failed to convert item".into()));
        }
        Ok(Captured {
            image: self.0.clone(),
            origin: (100, 200),
        })
    }
}

#[derive(Default)]
struct FakeLighting(Mutex<Vec<String>>);
impl LightingBackend for FakeLighting {
    fn set(&self, key: &str, (r, g, b): (u8, u8, u8)) {
        lock(&self.0).push(format!("set {key} {r},{g},{b}"));
    }
    fn pulse(&self, key: &str, (r, g, b): (u8, u8, u8)) {
        lock(&self.0).push(format!("pulse {key} {r},{g},{b}"));
    }
    fn clear(&self, key: &str) {
        lock(&self.0).push(format!("clear {key}"));
    }
}

/// The keys the engine last asked to swallow.
#[derive(Default)]
struct FakeBlocker(Mutex<Vec<u16>>);
impl crate::KeyBlocker for FakeBlocker {
    fn set(&self, vks: &[u16]) {
        *lock(&self.0) = vks.to_vec();
    }
}

struct FakeOcr(Mutex<String>);
impl vision::OcrBackend for FakeOcr {
    fn read(&self, _: &RgbaImage) -> vision::Result<String> {
        Ok(lock(&self.0).clone())
    }
}

fn fixture(name: &str) -> RgbaImage {
    image::open(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../fixtures")
            .join(name),
    )
    .unwrap()
    .to_rgba8()
}

struct Rig {
    engine: Engine,
    input: Arc<FakeInput>,
    fg: Arc<FakeForeground>,
    ocr: Arc<FakeOcr>,
    lights: Arc<FakeLighting>,
    capture: Arc<FakeCapture>,
    blocker: Arc<FakeBlocker>,
    events: Arc<Mutex<Vec<EngineEvent>>>,
    assets: PathBuf,
}

fn rig(name: &str) -> Rig {
    rig_with(name, Arc::new(crate::NoPlugins))
}

fn rig_with(name: &str, plugins: Arc<dyn crate::PluginBackend>) -> Rig {
    let input = Arc::new(FakeInput::default());
    let fg = Arc::new(FakeForeground::default());
    let ocr = Arc::new(FakeOcr(Mutex::new(String::new())));
    let lights = Arc::new(FakeLighting::default());
    let capture = Arc::new(FakeCapture(
        fixture("chat_no_background.png"),
        AtomicUsize::new(0),
    ));
    let blocker = Arc::new(FakeBlocker::default());
    let events = Arc::new(Mutex::new(Vec::new()));
    let assets =
        std::env::temp_dir().join(format!("macro-tool-assets-{name}-{}", std::process::id()));
    let ev = events.clone();
    let engine = Engine::new(
        Backends {
            input: input.clone(),
            foreground: fg.clone(),
            capture: capture.clone(),
            ocr: ocr.clone(),
            lighting: lights.clone(),
            plugins,
            blocker: blocker.clone(),
            assets: assets.clone(),
        },
        move |e| lock(&ev).push(e),
    );
    Rig {
        engine,
        input,
        fg,
        ocr,
        lights,
        capture,
        blocker,
        events,
        assets,
    }
}

fn macro_with(mode: HotkeyMode, every_ms: Option<u64>) -> Macro {
    let mut m = Macro::new("Test");
    m.enabled = true;
    m.trigger = Trigger::Hotkey {
        keys: "Ctrl+Alt+C".into(),
        mode,
    };
    // A pause between runs is a wait at the end (ADR 0021).
    m.steps = vec![Step::click()];
    m.steps.extend(every_ms.map(|ms| Step::Wait { ms }));
    m
}

fn wait_until(what: &str, f: impl Fn() -> bool) {
    let start = Instant::now();
    while !f() {
        assert!(
            start.elapsed() < Duration::from_secs(5),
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

fn stopped(r: &Rig, id: &str) -> bool {
    lock(&r.events).contains(&EngineEvent::Stopped { id: id.to_owned() })
}

fn errors(r: &Rig) -> Vec<String> {
    lock(&r.events)
        .iter()
        .filter_map(|e| match e {
            EngineEvent::Error { message, line, .. } => Some(format!("{line:?}: {message}")),
            _ => None,
        })
        .collect()
}

#[test]
fn toggle_starts_and_stops_and_ignores_key_repeat() {
    let r = rig("toggle");
    let m = macro_with(HotkeyMode::Toggle, Some(10));
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    press_combo(&r.engine);
    assert!(r.engine.is_running(&id));
    r.engine.key_event(C, true); // auto-repeat while held
    assert!(r.engine.is_running(&id));
    wait_until("a click", || r.input.clicks.load(Ordering::SeqCst) > 0);
    r.engine.key_event(C, false);
    r.engine.key_event(C, true);
    assert!(!r.engine.is_running(&id));
    wait_until("stopped event", || stopped(&r, &id));
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
}

#[test]
fn paused_hotkeys_start_nothing_until_resumed() {
    let r = rig("paused");
    let m = macro_with(HotkeyMode::Toggle, Some(10));
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.pause_hotkeys(10_000);
    press_combo(&r.engine);
    assert!(!r.engine.is_running(&id));
    r.engine.key_event(C, false);
    r.engine.pause_hotkeys(0);
    r.engine.key_event(C, true);
    assert!(r.engine.is_running(&id));
    r.engine.stop_all();
}

#[test]
fn hold_runs_while_key_is_down() {
    let r = rig("hold");
    let m = macro_with(HotkeyMode::Hold, Some(10));
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    press_combo(&r.engine);
    wait_until("a click", || r.input.clicks.load(Ordering::SeqCst) > 0);
    r.engine.key_event(C, false);
    assert!(!r.engine.is_running(&id));
}

#[test]
fn once_runs_one_pass_even_with_a_loop() {
    let r = rig("once");
    let m = macro_with(HotkeyMode::Once, Some(10));
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    press_combo(&r.engine);
    wait_until("finish", || stopped(&r, &id));
    thread::sleep(Duration::from_millis(40));
    assert_eq!(r.input.clicks.load(Ordering::SeqCst), 1);
}

#[test]
fn disabled_macro_and_extra_modifiers_do_not_fire() {
    let r = rig("disabled");
    let mut m = macro_with(HotkeyMode::Toggle, Some(10));
    let id = m.id.clone();
    m.enabled = false;
    r.engine.upsert(m).unwrap();
    press_combo(&r.engine);
    assert!(!r.engine.is_running(&id));
    r.engine.set_enabled(&id, true).unwrap();
    r.engine.key_event(C, false);
    r.engine.key_event(SHIFT, true);
    r.engine.key_event(C, true);
    assert!(!r.engine.is_running(&id));
}

#[test]
fn toggle_starts_the_steps_again_when_they_end() {
    let r = rig("loop");
    // No wait at the end: only the 10 ms floor between runs.
    let m = macro_with(HotkeyMode::Toggle, None);
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    thread::sleep(Duration::from_millis(200));
    r.engine.stop(&id);
    let clicks = r.input.clicks.load(Ordering::SeqCst);
    // Windows sleeps round up to ~15 ms, so 6-20 runs in 200 ms.
    assert!(
        (6..=25).contains(&clicks),
        "{clicks} clicks in 200 ms at the 10 ms floor"
    );
}

#[test]
fn stop_all_wakes_a_long_wait_at_once() {
    let r = rig("panic");
    let m = macro_with(HotkeyMode::Toggle, Some(60_000));
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    wait_until("first click", || r.input.clicks.load(Ordering::SeqCst) == 1);
    let t = Instant::now();
    r.engine.stop_all();
    wait_until("stopped event", || stopped(&r, &id));
    assert!(
        t.elapsed() < Duration::from_millis(50),
        "stop took {:?}",
        t.elapsed()
    );
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
}

#[test]
fn window_filter_skips_ticks_for_other_programs() {
    let r = rig("window");
    let mut m = macro_with(HotkeyMode::Toggle, Some(10));
    m.window = Some(WindowFilter {
        by: WindowMatch::Process,
        value: "RobloxPlayerBeta.exe".into(),
    });
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    *lock(&r.fg.0) = Some("notepad.exe".into());
    // Test run starts it like its hotkey: it keeps going (the app is in front when Test run
    // is clicked) and says once that it waits for the game.
    r.engine.test_run(&id).unwrap();
    thread::sleep(Duration::from_millis(50));
    assert_eq!(r.input.clicks.load(Ordering::SeqCst), 0);
    assert!(
        !stopped(&r, &id),
        "a toggle macro's Test run must not end on its own"
    );
    let waits = |r: &Rig| {
        lock(&r.events)
            .iter()
            .filter(|e| matches!(e, EngineEvent::Trace { line, .. } if line.starts_with("Waiting for RobloxPlayerBeta.exe")))
            .count()
    };
    assert_eq!(waits(&r), 1);
    *lock(&r.fg.0) = Some("robloxplayerbeta.exe".into());
    wait_until("click in the right window", || {
        r.input.clicks.load(Ordering::SeqCst) > 0
    });
    r.engine.stop(&id);
}

#[test]
fn find_image_then_click_match_hits_the_right_screen_spot() {
    let r = rig("find");
    let mut m = macro_with(HotkeyMode::Once, None);
    let tpl = fixture("templates/shop_button.png");
    std::fs::create_dir_all(r.assets.join(&m.id)).unwrap();
    tpl.save(r.assets.join(&m.id).join("shop.png")).unwrap();
    m.asset_info.insert(
        "shop.png".into(),
        AssetInfo {
            window_w: 1919,
            window_h: 1079,
        },
    );
    m.steps = vec![
        Step::WatchArea {
            area: Area::Rect {
                x: 0.0,
                y: 0.25,
                w: 0.33,
                h: 0.5,
            },
        },
        Step::FindImage {
            template: "shop.png".into(),
            similarity: 0.85,
            area: None,
            keep_looking: false,
            give_up_ms: 0,
            if_missing: IfMissing::Stop,
            back_steps: 1,
            go_to: 0,
            if_found: IfMissing::Continue,
            found_go_to: 0,
        },
        Step::Click {
            at: ClickAt::Picture,
            x: 0.5,
            y: 0.5,
            button: MouseButton::Left,
            hold_ms: 0,
            times: 1,
            gap_ms: 0,
        },
    ];
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
    // Shop button at (18, 424) size 180x68 → centre (108, 458) + origin (100, 200).
    let log = lock(&r.input.log).clone();
    let (x, y) = log[0]
        .strip_prefix("move ")
        .and_then(|s| s.split_once(' '))
        .unwrap();
    let (x, y): (i32, i32) = (x.parse().unwrap(), y.parse().unwrap());
    assert!((x - 208).abs() <= 3 && (y - 658).abs() <= 3, "{log:?}");
    assert_eq!(log[1], "Left Tap");
    assert!(lock(&r.events).iter().any(
        |e| matches!(e, EngineEvent::Trace { line, .. } if line.starts_with("found shop.png"))
    ));
    // The Test run log also says which step ran and what was clicked, and where.
    let traces: Vec<String> = lock(&r.events)
        .iter()
        .filter_map(|e| match e {
            EngineEvent::Trace { line, .. } => Some(line.clone()),
            _ => None,
        })
        .collect();
    assert!(traces.contains(&"Step 4".to_owned()), "{traces:?}");
    assert!(
        traces.contains(&format!("left click at {x}, {y}")),
        "{traces:?}"
    );
}

#[test]
fn press_key_holds_the_modifiers_of_a_combo() {
    let r = rig("combo");
    let mut m = macro_with(HotkeyMode::Once, None);
    m.steps = vec![
        Step::act(Action::PressKey {
            key: "Ctrl+A".into(),
        }),
        Step::act(Action::PressKey { key: "E".into() }),
    ];
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
    assert_eq!(
        lock(&r.input.log).as_slice(),
        [
            "key 0x11 Down",
            "key 0x41 Tap",
            "key 0x11 Up",
            "key 0x45 Tap"
        ]
    );
}

#[test]
fn read_text_restarts_until_the_text_shows() {
    let r = rig("read");
    let mut m = macro_with(HotkeyMode::Toggle, Some(10));
    m.steps = vec![
        Step::ReadText {
            area: Some(Area::Rect {
                x: 0.3,
                y: 0.76,
                w: 0.32,
                h: 0.1,
            }),
            look_for: "fast".into(),
            matching: TextMatch::Contains,
            keep_looking: false,
            give_up_ms: 0,
            if_missing: IfMissing::Restart,
            back_steps: 1,
            go_to: 0,
            if_found: IfMissing::Continue,
            found_go_to: 0,
        },
        Step::act(Action::PressKey { key: "E".into() }),
    ];
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    thread::sleep(Duration::from_millis(60));
    assert!(
        lock(&r.input.log).is_empty(),
        "nothing before the text shows"
    );
    *lock(&r.ocr.0) = "Click Fast! (120)".into();
    wait_until("E pressed", || {
        lock(&r.input.log).contains(&"key 0x45 Tap".to_owned())
    });
    r.engine.stop(&id);
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
}

#[test]
fn a_wait_that_gives_up_goes_back_and_redoes_the_step_before() {
    let r = rig("back");
    let mut m = macro_with(HotkeyMode::Once, None);
    m.steps = vec![
        Step::act(Action::PressKey { key: "E".into() }),
        Step::Wait { ms: 1 }, // on the line, not a card: going back 1 skips it
        Step::ReadText {
            area: None,
            look_for: "done".into(),
            matching: TextMatch::Contains,
            keep_looking: true,
            give_up_ms: 80,
            if_missing: IfMissing::Back,
            back_steps: 1,
            go_to: 0,
            if_found: IfMissing::Continue,
            found_go_to: 0,
        },
        Step::act(Action::PressKey { key: "F".into() }),
    ];
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    let presses = |k: &str| lock(&r.input.log).iter().filter(|l| *l == k).count();
    wait_until("E pressed again", || presses("key 0x45 Tap") >= 2);
    assert_eq!(presses("key 0x46 Tap"), 0, "F only once the text shows");
    *lock(&r.ocr.0) = "done".into();
    wait_until("finish", || stopped(&r, &id));
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
    assert_eq!(presses("key 0x46 Tap"), 1);
}

#[test]
fn run_macro_calls_another_and_reports_missing_ones() {
    let r = rig("runmacro");
    let mut helper = Macro::new("Press F");
    helper.steps = vec![Step::act(Action::PressKey { key: "F".into() })];
    let mut caller = Macro::new("Caller");
    caller.steps = vec![Step::act(Action::RunMacro {
        name: "Press F".into(),
    })];
    let mut broken = Macro::new("Broken");
    broken.steps = vec![Step::act(Action::RunMacro {
        name: "Nope".into(),
    })];
    let (caller_id, broken_id) = (caller.id.clone(), broken.id.clone());
    for m in [helper, caller, broken] {
        r.engine.upsert(m).unwrap();
    }
    r.engine.start(&caller_id, true).unwrap();
    wait_until("F pressed", || {
        lock(&r.input.log).contains(&"key 0x46 Tap".to_owned())
    });
    r.engine.start(&broken_id, true).unwrap();
    wait_until("error event", || {
        lock(&r.events).iter().any(|e| matches!(e, EngineEvent::Error { id, message, line: Some(_) } if *id == broken_id && message.contains("Nope")))
    });
}

#[test]
fn a_look_waits_while_the_window_cant_be_seen() {
    let r = rig("unseen");
    r.capture.1.store(2, Ordering::SeqCst); // Alt+Tab: two looks see nothing
    *lock(&r.ocr.0) = "Caught!".into();
    let mut m = macro_with(HotkeyMode::Once, None);
    m.code_manual = true;
    m.code = Some(
        "if read_text(area(\"middle\")):contains(\"Caught\") then type_text(\"ok\") end".into(),
    );
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    assert_eq!(lock(&r.input.log).as_slice(), ["type ok"]);
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
}

#[test]
fn stopping_while_the_window_cant_be_seen_is_no_error() {
    let r = rig("unseen-stop");
    r.capture.1.store(usize::MAX, Ordering::SeqCst); // never comes back
    let mut m = macro_with(HotkeyMode::Once, None);
    m.code_manual = true;
    m.code = Some("read_text(area(\"middle\"))".into());
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(300));
    r.engine.stop_all();
    wait_until("stopped", || stopped(&r, &id));
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
}

#[test]
fn hand_edited_code_runs_and_errors_have_lines() {
    let r = rig("manual");
    let mut m = macro_with(HotkeyMode::Once, None);
    m.code_manual = true;
    m.code = Some("type_text(\"hi\")\n\nkey.press(\"Banana\")".into());
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    assert_eq!(lock(&r.input.log).as_slice(), ["type hi"]);
    assert_eq!(errors(&r), ["Some(3): \"Banana\" is not a key"]);
}

#[test]
fn generated_auto_fish_code_runs() {
    let r = rig("fish");
    let mut m = crate::codegen::tests::auto_fish();
    m.trigger = Trigger::Hotkey {
        keys: "F6".into(),
        mode: HotkeyMode::Once,
    };
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    // No hold_to_cast.png saved: the find step reports it, the macro doesn't crash silently.
    assert!(
        errors(&r).iter().any(|e| e.contains("hold_to_cast.png")),
        "{:?}",
        errors(&r)
    );
}

#[test]
fn upsert_stops_the_running_copy() {
    let r = rig("upsert");
    let m = macro_with(HotkeyMode::Toggle, Some(10));
    let id = m.id.clone();
    r.engine.upsert(m.clone()).unwrap();
    r.engine.start(&id, false).unwrap();
    r.engine.upsert(m).unwrap();
    assert!(!r.engine.is_running(&id));
}

#[test]
fn without_a_light_the_key_a_macro_is_on_pulses() {
    let on = |keys: &str| {
        let mut m = macro_with(HotkeyMode::Toggle, None);
        m.trigger = Trigger::Hotkey {
            keys: keys.into(),
            mode: HotkeyMode::Toggle,
        };
        run_light(&m.trigger, m.light.as_ref(), 0, crate::light::RUN_COLOR).map(|(k, ..)| k)
    };
    assert_eq!(on("Ctrl+F16").as_deref(), Some("G4")); // G HUB's keystroke for G4 · M2
    assert_eq!(on("Ctrl+Alt+C").as_deref(), Some("C"));
    assert_eq!(on(""), None);
}

#[test]
fn macro_light_is_on_while_running_and_script_lights_are_given_back() {
    let r = rig("light");
    let mut m = macro_with(HotkeyMode::Toggle, None);
    m.trigger = Trigger::Hotkey {
        keys: "F16".into(), // G HUB's keystroke for G4 · M1
        mode: HotkeyMode::Toggle,
    };
    m.light = Some(crate::model::Light {
        color: "#2B59FF".into(),
        pulse: None,
    });
    m.code_manual = true;
    m.code = Some(
        "light('F8', '#FF0000')
light('F8', 'off')
light('A', '#00FF00')
wait(60000)"
            .into(),
    );
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    wait_until("lights", || lock(&r.lights.0).len() == 4);
    r.engine.stop_all(); // the panic key turns lights off too
    wait_until("finish", || stopped(&r, &id));
    assert_eq!(
        lock(&r.lights.0).as_slice(),
        [
            "pulse G4 43,89,255",
            "set F8 255,0,0",
            "clear F8",
            "set A 0,255,0",
            "clear A",
            "clear G4",
        ]
    );
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
}

#[test]
fn a_g_key_running_on_another_bank_pulses_yellow_and_the_current_bank_wins() {
    let r = rig("bank");
    let on = |keys: &str, color: &str| {
        let mut m = macro_with(HotkeyMode::Toggle, Some(10));
        m.trigger = Trigger::Hotkey {
            keys: keys.into(),
            mode: HotkeyMode::Toggle,
        };
        m.light = Some(crate::model::Light {
            color: color.into(),
            pulse: None,
        });
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        id
    };
    let m2 = on("Ctrl+F16", "#FF0000"); // G4 · M2
    let m1 = on("F16", "#00FF00"); // G4 · M1
    let log = || lock(&r.lights.0).clone();
    r.engine.set_bank(1);
    r.engine.start(&m2, false).unwrap();
    wait_until("yellow", || log().len() == 1);
    r.engine.set_bank(2);
    r.engine.start(&m1, false).unwrap(); // M2 is current: G4 stays red
    r.engine.set_bank(1);
    wait_until("green", || log().len() == 3);
    r.engine.stop(&m1);
    wait_until("back to yellow", || log().len() == 4);
    r.engine.stop(&m2);
    wait_until("off", || log().len() == 5);
    assert_eq!(
        log(),
        [
            "pulse G4 255,225,77",
            "pulse G4 255,0,0",
            "pulse G4 0,255,0",
            "pulse G4 255,225,77",
            "clear G4",
        ]
    );
}

#[test]
fn the_settings_colour_is_for_macros_without_their_own() {
    let r = rig("run-color");
    let mut m = macro_with(HotkeyMode::Toggle, Some(10));
    m.trigger = Trigger::Hotkey {
        keys: "F16".into(),
        mode: HotkeyMode::Toggle,
    };
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.set_run_color((1, 2, 3));
    r.engine.start(&id, false).unwrap();
    wait_until("pulse", || lock(&r.lights.0).len() == 1);
    r.engine.set_run_color((4, 5, 6)); // changed in Settings while it runs
    r.engine.stop(&id);
    wait_until("off", || lock(&r.lights.0).len() == 3);
    assert_eq!(
        lock(&r.lights.0).as_slice(),
        ["pulse G4 1,2,3", "pulse G4 4,5,6", "clear G4"]
    );
}

#[test]
fn bad_lights_are_refused() {
    let r = rig("bad-light");
    let mut m = macro_with(HotkeyMode::Once, None);
    m.light = Some(crate::model::Light {
        color: "blue".into(),
        pulse: None,
    });
    assert!(r.engine.upsert(m.clone()).is_err());
    m.light = None;
    m.code_manual = true;
    m.code = Some(
        "
light('G1', 'blue')"
            .into(),
    );
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    assert_eq!(
        errors(&r),
        ["Some(2): \"blue\" is not a colour like \"#2B59FF\" or \"off\""]
    );
}

#[test]
fn a_test_look_reports_the_best_match_even_below_the_bar_and_the_text_read() {
    let r = rig("look");
    let mut m = Macro::new("Look");
    std::fs::create_dir_all(r.assets.join(&m.id)).unwrap();
    fixture("templates/shop_button.png")
        .save(r.assets.join(&m.id).join("shop.png"))
        .unwrap();
    m.asset_info.insert(
        "shop.png".into(),
        AssetInfo {
            window_w: 1919,
            window_h: 1079,
        },
    );
    let find = |similarity| Step::FindImage {
        template: "shop.png".into(),
        similarity,
        area: None,
        keep_looking: false,
        give_up_ms: 0,
        if_missing: IfMissing::Restart,
        back_steps: 1,
        go_to: 0,
        if_found: IfMissing::Continue,
        found_go_to: 0,
    };
    m.steps = vec![
        find(0.85),
        find(0.9999),
        Step::ReadText {
            area: None,
            look_for: "fast".into(),
            matching: TextMatch::Contains,
            keep_looking: false,
            give_up_ms: 0,
            if_missing: IfMissing::Restart,
            back_steps: 1,
            go_to: 0,
            if_found: IfMissing::Continue,
            found_go_to: 0,
        },
        Step::Wait { ms: 1 },
    ];
    let seen = r.engine.look(&m, 0).unwrap();
    assert!(seen.found, "{seen:?}");
    let best = seen.best.unwrap();
    let score = seen.score.unwrap();
    // Shop button at (18, 424) in the frame.
    let (fw, fh) = seen.frame.dimensions();
    assert!((best.x * fw as f32 - 18.0).abs() <= 3.0, "{best:?}");
    assert!((best.y * fh as f32 - 424.0).abs() <= 3.0, "{best:?}");
    let strict = r.engine.look(&m, 1).unwrap();
    assert!(!strict.found, "same spot, but under the bar");
    assert_eq!(strict.score, Some(score));
    *lock(&r.ocr.0) = "Click Fast! (120)".into();
    let read = r.engine.look(&m, 2).unwrap();
    assert!(read.found);
    assert_eq!(read.text.as_deref(), Some("Click Fast! (120)"));
    assert!(r.engine.look(&m, 3).is_err(), "a wait can't be tested");
}

#[test]
fn a_run_tells_the_editor_which_card_it_is_on() {
    let r = rig("steps");
    let mut m = macro_with(HotkeyMode::Once, None);
    m.steps = vec![
        Step::click(),
        Step::Wait { ms: 1 },
        Step::click(),
        Step::Wait { ms: 1 },
    ];
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("stopped", || {
        lock(&r.events)
            .iter()
            .any(|e| matches!(e, EngineEvent::Stopped { .. }))
    });
    let cards: Vec<u32> = lock(&r.events)
        .iter()
        .filter_map(|e| match e {
            EngineEvent::Step { n, .. } => Some(*n),
            _ => None,
        })
        .collect();
    // Card 2 comes within 50 ms of card 1; the wait after it still shows it.
    assert_eq!(cards, [1, 2]);
}

#[test]
fn repeat_runs_the_cards_from_its_target_that_many_times_in_all() {
    let r = rig("repeat");
    let mut m = macro_with(HotkeyMode::Once, None);
    m.steps = vec![
        Step::act(Action::PressKey { key: "E".into() }),
        Step::Wait { ms: 1 },
        Step::act(Action::PressKey { key: "F".into() }),
        Step::Repeat { go_to: 1, times: 3 },
        Step::act(Action::PressKey { key: "G".into() }),
    ];
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
    let log = lock(&r.input.log).clone();
    assert_eq!(
        log,
        [
            "key 0x45 Tap",
            "key 0x46 Tap",
            "key 0x46 Tap",
            "key 0x46 Tap",
            "key 0x47 Tap"
        ]
    );
}

#[test]
fn if_the_text_is_there_the_run_skips_ahead() {
    let r = rig("iffound");
    *lock(&r.ocr.0) = "Bag full".into();
    let mut m = macro_with(HotkeyMode::Once, None);
    m.steps = vec![
        Step::ReadText {
            area: None,
            look_for: "bag full".into(),
            matching: TextMatch::Contains,
            keep_looking: false,
            give_up_ms: 0,
            if_missing: IfMissing::Continue,
            back_steps: 1,
            go_to: 0,
            if_found: IfMissing::GoTo,
            found_go_to: 2,
        },
        Step::Wait { ms: 1 },
        Step::act(Action::PressKey { key: "E".into() }),
        Step::act(Action::PressKey { key: "F".into() }),
    ];
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, true).unwrap();
    wait_until("finish", || stopped(&r, &id));
    assert!(errors(&r).is_empty(), "{:?}", errors(&r));
    let log = lock(&r.input.log).clone();
    assert_eq!(log, ["key 0x46 Tap"], "E skipped, F pressed");
}

/// A Discord stand-in: `mute` is a switch, anything else fails.
#[derive(Default)]
struct FakePlugin {
    calls: Mutex<Vec<Option<bool>>>,
    muted: Mutex<bool>,
}
impl crate::PluginBackend for FakePlugin {
    fn actions(&self) -> Vec<(String, String)> {
        vec![("discord".into(), "mute".into())]
    }
    fn action(
        &self,
        plugin: &str,
        action: &str,
        to: Option<bool>,
        _: Option<serde_json::Value>,
    ) -> std::result::Result<Option<bool>, String> {
        if (plugin, action) != ("discord", "mute") {
            return Err("Discord isn't running".into());
        }
        lock(&self.calls).push(to);
        let mut m = lock(&self.muted);
        *m = to.unwrap_or(!*m);
        Ok(Some(*m))
    }
}

#[test]
fn a_plugin_key_calls_its_plugin_without_a_run_and_is_red_while_on() {
    let plugin = Arc::new(FakePlugin::default());
    let r = rig_with("plugin-key", plugin.clone());
    let key = |mode, keys: &str, action: &str| {
        let mut m = Macro::new("Discord: mute");
        m.enabled = true;
        m.trigger = Trigger::Hotkey {
            keys: keys.into(),
            mode,
        };
        m.plugin_key = Some(crate::model::PluginKey {
            plugin: "discord".into(),
            action: action.into(),
            value: None,
        });
        m
    };
    let toggle = key(HotkeyMode::Toggle, "F14", "mute"); // G2 · M1
    r.engine.upsert(toggle.clone()).unwrap();
    let calls = || lock(&plugin.calls).clone();
    let lights = || lock(&r.lights.0).clone();

    r.engine.key_event(0x7D, true); // F14
    r.engine.key_event(0x7D, false);
    // On = steady red by default.
    wait_until("muted", || lights().contains(&"set G2 255,0,0".to_owned()));
    r.engine.key_event(0x7D, true);
    r.engine.key_event(0x7D, false);
    wait_until("unmuted", || {
        lights().last().map(String::as_str) == Some("clear G2")
    });
    assert_eq!(calls(), [None, None]);
    assert!(
        !lock(&r.events)
            .iter()
            .any(|e| matches!(e, EngineEvent::Started { .. }))
    );

    // Hold: on while down, off on release, in that order.
    r.engine.remove(&toggle.id);
    r.engine
        .upsert(key(HotkeyMode::Hold, "F15", "mute"))
        .unwrap();
    r.engine.key_event(0x7E, true);
    r.engine.key_event(0x7E, false);
    wait_until("hold done", || calls().len() == 4);
    assert_eq!(calls()[2..], [Some(true), Some(false)]);

    // A failing plugin says why, on the key's macro.
    let broken = key(HotkeyMode::Toggle, "F16", "nope");
    r.engine.upsert(broken).unwrap();
    r.engine.key_event(0x7F, true);
    wait_until("error", || !errors(&r).is_empty());
    assert_eq!(errors(&r), ["None: Discord isn't running"]);

    // A key with its own colour is lit in it while on, steady like its plugin's default.
    let mut green = key(HotkeyMode::Toggle, "F17", "mute"); // G5 · M1
    green.light = Some(crate::model::Light {
        color: "#00FF00".into(),
        pulse: None,
    });
    r.engine.upsert(green).unwrap();
    r.engine.key_event(0x80, true);
    wait_until("green", || lights().iter().any(|l| l == "set G5 0,255,0"));
    // Settings → Plugins makes Discord's keys pulse: the key keeps its colour, takes the pulse.
    r.engine.set_plugin_light("discord", (0, 0, 255), true);
    wait_until("pulsing", || {
        lights().last().map(String::as_str) == Some("pulse G5 0,255,0")
    });

    // Unmuted in Discord itself: the light goes without a press. Another switch changes nothing.
    r.engine.set_plugin_switch("discord", "deafen", false);
    assert_eq!(lights().last().unwrap(), "pulse G5 0,255,0");
    r.engine.set_plugin_switch("discord", "mute", false);
    assert_eq!(lights().last().unwrap(), "clear G5");
    r.engine.set_plugin_switch("discord", "mute", true);
    assert!(lights().iter().filter(|l| *l == "pulse G5 0,255,0").count() == 2);
}

#[test]
fn a_rebound_key_holds_its_key_while_held_and_two_rebinds_never_loop() {
    let r = rig("rebind");
    let rebind = |from: &str, to: &str| {
        let mut m = Macro::new(&format!("Sends {to}"));
        m.enabled = true;
        m.trigger = Trigger::Hotkey {
            keys: from.into(),
            mode: HotkeyMode::Hold,
        };
        m.sends = Some(to.into());
        m
    };
    r.engine.upsert(rebind("F8", "Alt+F22")).unwrap();
    let log = || std::mem::take(&mut *lock(&r.input.log));

    r.engine.key_event(0x77, true); // F8 down: Alt, then F22, held
    r.engine.key_event(0x77, false);
    assert_eq!(
        log(),
        [
            "key 0x12 Down",
            "key 0x85 Down",
            "key 0x85 Up",
            "key 0x12 Up"
        ]
    );
    assert!(
        !lock(&r.events)
            .iter()
            .any(|e| matches!(e, EngineEvent::Started { .. })),
        "a rebind runs no macro"
    );

    // F9 → F8 while F8 → Alt+F22: F9 is no rebind's key, F8 is one's target, so F9 fires
    // and the F8 it sends (if Windows hands it back) does nothing more.
    r.engine.upsert(rebind("F9", "F8")).unwrap();
    r.engine.key_event(0x78, true);
    r.engine.key_event(0x77, true); // our own F8 coming back
    assert_eq!(log(), ["key 0x77 Down"]);

    assert!(
        r.engine.upsert(rebind("F10", "Pause")).is_err(),
        "never the panic key"
    );
    r.engine.send_keys("F23").unwrap();
    assert_eq!(log(), ["key 0x86 Tap"]);
}

#[test]
fn watch_pixels_goes_on_when_they_match_and_gives_up_when_not() {
    let r = rig("pixels");
    let img = fixture("chat_no_background.png");
    let p = img.get_pixel(img.width() / 2, img.height() / 4).0;
    let run = |color: String, change: bool| {
        let mut m = macro_with(HotkeyMode::Once, None);
        m.steps.insert(
            0,
            Step::WatchPixels {
                spots: vec![PixelSpot {
                    x: 0.5,
                    y: 0.25,
                    color,
                }],
                change,
                any: false,
                tolerance: 4,
                give_up_ms: 100,
                if_missing: IfMissing::Stop,
                back_steps: 1,
                go_to: 0,
                if_found: IfMissing::Continue,
                found_go_to: 0,
            },
        );
        let id = m.id.clone();
        r.engine.upsert(m).unwrap();
        r.engine.start(&id, true).unwrap();
        wait_until("finish", || stopped(&r, &id));
        assert!(errors(&r).is_empty(), "{:?}", errors(&r));
        r.input.clicks.swap(0, Ordering::SeqCst)
    };
    assert_eq!(
        run(format!("#{:02x}{:02x}{:02x}", p[0], p[1], p[2]), false),
        1
    );
    let off = format!("#{:02x}{:02x}{:02x}", p[0] ^ 0x80, p[1], p[2]);
    assert_eq!(run(off.clone(), false), 0);
    // The frame never changes: a change watch gives up too.
    assert_eq!(run(off, true), 0);
}

const F8: u16 = 0x77;
const ONE: u16 = 0x31;
const TWO: u16 = 0x32;
const ESC: u16 = 0x1B;

fn tap(e: &Engine, vk: u16) {
    e.key_event(vk, true);
    e.key_event(vk, false);
}

/// A "Stream" folder on F8; slot 1 toggles a clicking macro, slot 2 runs one while held.
fn folder_rig(name: &str) -> (Rig, String, String) {
    let r = rig(name);
    let mut folder = Macro::new("Stream");
    folder.enabled = true;
    folder.folder = Some(crate::model::Folder {
        name: "Stream".into(),
    });
    folder.trigger = Trigger::Hotkey {
        keys: "F8".into(),
        mode: HotkeyMode::Toggle,
    };
    let slot = |keys: &str, mode, color: &str| {
        let mut m = macro_with(mode, Some(20));
        m.trigger = Trigger::Hotkey {
            keys: keys.into(),
            mode,
        };
        m.in_folder = Some(folder.id.clone());
        m.light = Some(crate::model::Light {
            color: color.into(),
            pulse: None,
        });
        m
    };
    let (one, two) = (
        slot("1", HotkeyMode::Toggle, "#FF0000"),
        slot("2", HotkeyMode::Hold, "#00FF00"),
    );
    let ids = (one.id.clone(), two.id.clone());
    r.engine.upsert(folder).unwrap();
    r.engine.upsert(one).unwrap();
    r.engine.upsert(two).unwrap();
    (r, ids.0, ids.1)
}

#[test]
fn a_folder_opens_lights_its_slots_and_closes_after_one_pick() {
    let (r, one, _) = folder_rig("folder-pick");
    // Closed: its slot keys do nothing and nothing is swallowed.
    tap(&r.engine, ONE);
    assert!(!r.engine.is_running(&one));
    assert!(lock(&r.blocker.0).is_empty());

    tap(&r.engine, F8);
    assert_eq!(*lock(&r.blocker.0), [ESC, ONE, TWO, F8]);
    let lights = lock(&r.lights.0).clone();
    for want in ["set 1 255,0,0", "set 2 0,255,0", "pulse F8 43,89,255"] {
        assert!(lights.iter().any(|l| l == want), "{want} in {lights:?}");
    }

    r.engine.key_event(ONE, true);
    assert!(r.engine.is_running(&one));
    // Closed on the pick; 1 stays swallowed until it's let go.
    assert_eq!(*lock(&r.blocker.0), [ONE]);
    r.engine.key_event(ONE, false);
    assert!(lock(&r.blocker.0).is_empty());
    // Running with its folder closed: the folder key pulses in its colour.
    wait_until("folder key lit", || {
        lock(&r.lights.0)
            .last()
            .is_some_and(|l| l == "pulse F8 255,0,0")
    });

    // F8, 1 again stops it.
    tap(&r.engine, F8);
    tap(&r.engine, ONE);
    assert!(!r.engine.is_running(&one));
}

#[test]
fn esc_or_the_folder_key_close_it_with_nothing_run() {
    let (r, one, _) = folder_rig("folder-esc");
    for close in [ESC, F8] {
        tap(&r.engine, F8);
        tap(&r.engine, close);
        assert!(lock(&r.blocker.0).is_empty());
        tap(&r.engine, ONE);
        assert!(!r.engine.is_running(&one));
    }
}

#[test]
fn a_hold_slot_runs_while_held_and_pause_clears_the_folder() {
    let (r, _, two) = folder_rig("folder-hold");
    tap(&r.engine, F8);
    r.engine.key_event(TWO, true);
    assert!(r.engine.is_running(&two));
    r.engine.key_event(TWO, false);
    wait_until("hold slot stops", || !r.engine.is_running(&two));

    tap(&r.engine, F8);
    r.engine.stop_all();
    assert!(lock(&r.blocker.0).is_empty());
    tap(&r.engine, TWO);
    assert!(!r.engine.is_running(&two));
}

fn spammer(step: &str) -> Macro {
    let mut m = Macro::new("Spam");
    m.steps = vec![serde_json::from_str(step).unwrap()];
    m
}

#[test]
fn spam_keeps_its_speed_on_a_coarse_timer() {
    let r = rig("spam-speed");
    let m = spammer(r#"{ "kind": "spam", "target": "E", "cps": 1000 }"#);
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    thread::sleep(Duration::from_millis(200));
    r.engine.stop(&id);
    wait_until("finish", || stopped(&r, &id));
    let clicks = lock(&r.input.log).len();
    // The fake has no 1 ms timer, so Windows wakes it every ~15 ms: it still sends all
    // that's due each time, so it stays near 1000 a second (200 in 200 ms), never above.
    assert!((120..=210).contains(&clicks), "{clicks} presses");
}

#[test]
fn spam_stops_the_macro_after_its_clicks() {
    let r = rig("spam-count");
    let m = spammer(
        r#"{ "kind": "spam", "target": "right", "cps": 1000, "jitter": 50, "stop_after": 25 }"#,
    );
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    wait_until("finish", || stopped(&r, &id));
    thread::sleep(Duration::from_millis(40));
    assert_eq!(r.input.clicks.load(Ordering::SeqCst), 25);
    assert!(lock(&r.input.log).iter().all(|l| l == "Right Tap"));
}

#[test]
fn hold_lets_go_when_stopped_and_away_from_its_window() {
    let r = rig("hold-key");
    let mut m = spammer(r#"{ "kind": "spam", "target": "E", "hold": true }"#);
    m.window = Some(WindowFilter {
        by: WindowMatch::Process,
        value: "game.exe".into(),
    });
    let id = m.id.clone();
    *lock(&r.fg.0) = Some("game.exe".into());
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    let log = || lock(&r.input.log).clone();
    wait_until("E down", || log() == ["key 0x45 Down"]);
    *lock(&r.fg.0) = Some("other.exe".into());
    wait_until("E up away", || log().len() == 2);
    *lock(&r.fg.0) = Some("game.exe".into());
    wait_until("E down again", || log().len() == 3);
    r.engine.stop(&id);
    wait_until("finish", || stopped(&r, &id));
    assert_eq!(
        log(),
        [
            "key 0x45 Down",
            "key 0x45 Up",
            "key 0x45 Down",
            "key 0x45 Up"
        ]
    );
}

#[test]
fn stopping_lets_go_of_what_the_script_holds() {
    let r = rig("let-go");
    let code = r#"key.down("W") key.down("Q") key.up("q") mouse.down("left") wait(60000)"#;
    let m = spammer(&serde_json::json!({ "kind": "luau", "code": code }).to_string());
    let id = m.id.clone();
    r.engine.upsert(m).unwrap();
    r.engine.start(&id, false).unwrap();
    let log = || lock(&r.input.log).clone();
    wait_until("all down", || log().len() == 4);
    r.engine.stop_all();
    wait_until("finish", || stopped(&r, &id));
    assert_eq!(
        log(),
        [
            "key 0x57 Down",
            "key 0x51 Down",
            "key 0x51 Up",
            "Left Down",
            "key 0x57 Up",
            "Left Up"
        ]
    );
}
