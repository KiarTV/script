use super::*;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

/// Records every call; `stop_after_waits` makes `wait` report a stop after N waits.
#[derive(Default)]
struct Fake {
    log: Mutex<Vec<String>>,
    stopped: AtomicBool,
    stop_after_waits: Option<usize>,
    waits: Mutex<usize>,
    hit: Option<Hit>,
    text: String,
    not_in_window: bool,
    /// Answers `find_color` instead of the fixed knob spot, e.g. a moving marker.
    colors: Option<Colors>,
}

type Colors = Box<dyn Fn([u8; 3], &Fake) -> Option<(f32, f32, f32)> + Send + Sync>;

impl Fake {
    fn log(&self) -> Vec<String> {
        self.log.lock().unwrap().clone()
    }
    fn push(&self, s: String) {
        self.log.lock().unwrap().push(s);
    }
}

impl Host for Fake {
    fn find_image(&self, t: &str, area: Area, sim: f32) -> Result<Option<Hit>, String> {
        self.push(format!("find {t} {:?} {sim}", area.fractions()));
        Ok(self.hit)
    }
    fn read_text(&self, _: Area) -> Result<String, String> {
        Ok(self.text.clone())
    }
    fn pixel(&self, _: f32, _: f32) -> Result<(u8, u8, u8), String> {
        Ok((1, 2, 3))
    }
    fn find_color(
        &self,
        rgb: [u8; 3],
        tol: u8,
        area: Area,
    ) -> Result<Option<(f32, f32, f32)>, String> {
        if let Some(f) = &self.colors {
            return Ok(f(rgb, self));
        }
        self.push(format!("color {rgb:?} {tol} {:?}", area.fractions()));
        Ok((rgb == [213, 175, 83]).then_some((0.5, 0.25, 0.01)))
    }
    fn wait_pixels(
        &self,
        spots: &[(f32, f32, Option<[u8; 3]>)],
        tol: u8,
        any: bool,
        ms: u64,
    ) -> Result<bool, String> {
        self.push(format!("pixels {spots:?} {tol} {any} {ms}"));
        Ok(ms == 0)
    }
    fn mouse_move(&self, x: f32, y: f32) -> Result<(), String> {
        self.push(format!("move {x:.2} {y:.2}"));
        Ok(())
    }
    fn mouse_button(&self, b: Button, p: Press) -> Result<(), String> {
        self.push(format!("mouse {b:?} {p:?}"));
        Ok(())
    }
    fn key(&self, name: &str, p: Press) -> Result<(), String> {
        if name == "Banana" {
            return Err(format!("{name:?} is not a key"));
        }
        self.push(format!("key {name} {p:?}"));
        Ok(())
    }
    fn type_text(&self, t: &str, as_text: bool) -> Result<(), String> {
        self.push(format!("type {t}{}", if as_text { " as text" } else { "" }));
        Ok(())
    }
    fn wait(&self, ms: u64) -> bool {
        self.push(format!("wait {ms}"));
        let mut n = self.waits.lock().unwrap();
        *n += 1;
        if self.stop_after_waits.is_some_and(|limit| *n >= limit) {
            self.stopped.store(true, Ordering::SeqCst);
        }
        self.stopped.load(Ordering::SeqCst)
    }
    fn spam(&self, t: &str, cps: f64, jitter: f64, times: u64) -> Result<(), String> {
        self.push(format!("spam {t} {cps} {jitter} {times}"));
        Ok(())
    }
    fn hold(&self, t: &str) -> Result<(), String> {
        self.push(format!("hold {t}"));
        Ok(())
    }
    fn running(&self) -> bool {
        !self.stopped.load(Ordering::SeqCst)
    }
    fn in_window(&self) -> bool {
        !self.not_in_window
    }
    fn run_macro(&self, name: &str) -> Result<(), String> {
        self.push(format!("run {name}"));
        Ok(())
    }
    fn notify(&self, t: &str) {
        self.push(format!("notify {t}"));
    }
    fn at_step(&self, n: u32) {
        self.push(format!("step {n}"));
    }
    fn plugin_actions(&self) -> Vec<(String, String)> {
        [
            ("discord", "mute"),
            ("discord", "deafen"),
            ("discord", "join"),
            ("key", "press"),
            ("os", "exit"),
        ]
        .map(|(p, a)| (p.to_owned(), a.to_owned()))
        .into()
    }
    fn plugin_action(
        &self,
        p: &str,
        a: &str,
        to: Option<bool>,
        value: Option<serde_json::Value>,
    ) -> Result<Option<bool>, String> {
        match value {
            Some(v) => self.push(format!("plugin {p}.{a} = {v}")),
            None => self.push(format!("plugin {p}.{a} {to:?}")),
        }
        Ok(Some(to.unwrap_or(true)))
    }
}

fn go(code: &str, fake: Fake) -> (Result<(), ScriptError>, Vec<String>) {
    let fake = Arc::new(fake);
    let r = run(code, fake.clone(), Options::default());
    (r, fake.log())
}

#[test]
fn step_reports_the_card_and_rejects_non_numbers() {
    let (r, log) = go("step(1); mouse.left_click(); step(2)", Fake::default());
    r.unwrap();
    assert_eq!(log, ["step 1", "mouse Left Tap", "step 2"]);
    let (r, _) = go("step(\"x\")", Fake::default());
    assert!(r.is_err());
}

#[test]
fn rust_side_api_is_reachable() {
    let (r, log) = go(
        r#"mouse.left_click(); key.press("E"); type_text("gg"); notify("hi"); run_macro("Sell")
           mouse.down(); mouse.up("right"); key.down("W"); key.up("W")"#,
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(
        log,
        [
            "mouse Left Tap",
            "key E Tap",
            "type gg",
            "notify hi",
            "run Sell",
            "mouse Left Down",
            "mouse Right Up",
            "key W Down",
            "key W Up"
        ]
    );
}

#[test]
fn spam_and_hold_reach_the_host_with_safe_numbers() {
    let (r, log) = go(
        r#"spam("left", { cps = 500, jitter = 10, times = 3 }); spam("E")
           spam("right", { cps = 99999, jitter = -5, times = -1 }); spam("left", { cps = 0/0 })
           spam("F", { cps = 99999 })
           hold("Space")"#,
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(
        log,
        [
            "spam left 200 10 3",
            "spam E 1 0 0",
            "spam right 200 0 0",
            "spam left 1 0 0",
            "spam F 1000 0 0",
            "hold Space"
        ]
    );
}

#[test]
fn type_text_sends_key_presses_unless_asked_for_text() {
    let (r, log) = go(
        r#"type_text("a"); type_text("b", "keys"); type_text("c", "text")"#,
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(log, ["type a", "type b", "type c as text"]);
    let (r, _) = go(r#"type_text("d", "paste")"#, Fake::default());
    assert!(r.unwrap_err().to_string().contains("not \"paste\""));
}

#[test]
fn dangerous_globals_are_gone() {
    for name in [
        "os",
        "io",
        "require",
        "loadstring",
        "getfenv",
        "setfenv",
        "debug",
        "print",
        "dofile",
        "load",
    ] {
        let (r, _) = go(
            &format!("assert({name} == nil, '{name} exists')"),
            Fake::default(),
        );
        assert!(r.is_ok(), "{name}: {r:?}");
    }
    let (r, _) = go("os.execute('calc.exe')", Fake::default());
    assert!(r.is_err());
}

#[test]
fn globals_and_libraries_are_read_only() {
    let (r, _) = go("string.len = nil", Fake::default());
    assert!(r.is_err());
    // In sandbox mode assigning nil to an API global has no effect.
    let (r, _) = go("click = nil assert(click ~= nil)", Fake::default());
    assert!(r.is_ok(), "{r:?}");
}

#[test]
fn endless_loop_hits_the_budget() {
    let t = Instant::now();
    let (r, _) = go("while true do end", Fake::default());
    let e = r.unwrap_err();
    assert!(e.message.contains("without waiting"), "{e}");
    assert!(t.elapsed() < Duration::from_secs(10));
}

#[test]
fn memory_bomb_hits_the_limit() {
    let (r, _) = go(
        "local t = {} for i = 1, 200 do t[i] = string.rep('x', 1000000) .. i end",
        Fake::default(),
    );
    let e = r.unwrap_err();
    assert!(e.message.to_lowercase().contains("memory"), "{e}");
}

#[test]
fn stop_ends_every_ms_and_counts_as_success() {
    let fake = Fake {
        stop_after_waits: Some(3),
        ..Fake::default()
    };
    let (r, log) = go("every_ms(80, function() mouse.left_click() end)", fake);
    r.unwrap();
    assert_eq!(log.iter().filter(|l| l.starts_with("mouse")).count(), 3);
    assert_eq!(log.iter().filter(|l| *l == "wait 80").count(), 3);
}

#[test]
fn stop_ends_a_busy_loop_through_the_interrupt() {
    let fake = Arc::new(Fake::default());
    let f = fake.clone();
    let stopper = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(30));
        f.stopped.store(true, Ordering::SeqCst);
    });
    let t = Instant::now();
    // Busy but under budget per wait: only the stop flag can end it in time.
    let r = run("while true do local x = 1 end", fake, Options::default());
    stopper.join().unwrap();
    assert!(r.is_ok(), "{r:?}");
    assert!(t.elapsed() < Duration::from_secs(2));
}

#[test]
fn forever_starts_the_body_again_with_a_short_floor() {
    let fake = Fake {
        stop_after_waits: Some(3),
        ..Fake::default()
    };
    let (r, log) = go("forever(function() mouse.left_click() end)", fake);
    r.unwrap();
    assert_eq!(
        log,
        [
            "mouse Left Tap",
            "wait 10",
            "mouse Left Tap",
            "wait 10",
            "mouse Left Tap",
            "wait 10"
        ]
    );
    let fake = Arc::new(Fake::default());
    run(
        "forever(function() mouse.left_click() end)",
        fake.clone(),
        Options { one_pass: true },
    )
    .unwrap();
    assert_eq!(fake.log(), ["mouse Left Tap"]);
}

#[test]
fn one_pass_runs_loops_once() {
    let fake = Arc::new(Fake::default());
    let r = run(
        r#"toggle_with("Ctrl+Alt+C", function() every_ms(80, function() mouse.left_click() end) end)"#,
        fake.clone(),
        Options { one_pass: true },
    );
    r.unwrap();
    assert_eq!(fake.log(), ["mouse Left Tap"]);
}

#[test]
fn window_filter_skips_loop_bodies() {
    let fake = Fake {
        not_in_window: true,
        stop_after_waits: Some(2),
        ..Fake::default()
    };
    let (r, log) = go("every_ms(10, function() mouse.left_click() end)", fake);
    r.unwrap();
    assert!(log.iter().all(|l| l.starts_with("wait")), "{log:?}");
}

#[test]
fn find_image_click_and_text() {
    let fake = Fake {
        hit: Some(Hit {
            x: 0.5,
            y: 0.5,
            w: 0.1,
            h: 0.2,
            score: 0.93,
        }),
        text: "Click Fast! (120)".into(),
        ..Fake::default()
    };
    let (r, log) = go(
        r#"
        local hit = find_image("bobber.png", { area = area("middle"), similarity = 0.9 })
        assert(hit and hit.score > 0.9)
        click(hit)
        local t = read_text(area({ x = 0.3, y = 0.76, w = 0.32, h = 0.1 }))
        assert(t:contains("click fast"), tostring(t))
        assert(not t:equals("nope"))
        local p = pixel(0.1, 0.1)
        assert(p.r == 1 and p.g == 2 and p.b == 3)
        "#,
        fake,
    );
    r.unwrap();
    assert_eq!(log[0], "find bobber.png (0.28, 0.26, 0.44, 0.48) 0.9");
    // An aimed click hovers first (games miss a jump and a same-instant tap).
    assert_eq!(log[1..4], ["move 0.55 0.60", "wait 30", "mouse Left Tap"]);
}

#[test]
fn find_color_gives_a_spot_or_nil() {
    let (r, log) = go(
        r#"
        local at = find_color({ r = 213, g = 175, b = 83 }, { area = { x = 0.1, y = 0.5, w = 0.5, h = 0.25 }, tolerance = 20 })
        assert(at and at.x == 0.5 and at.y == 0.25 and math.abs(at.w - 0.01) < 1e-6)
        assert(find_color({ r = 1, g = 2, b = 3 }) == nil)
        "#,
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(log[0], "color [213, 175, 83] 20 (0.1, 0.5, 0.5, 0.25)");
    assert!(log[1].starts_with("color [1, 2, 3] 16 "), "{}", log[1]);
}

#[test]
fn wait_pixels_passes_spots_and_options() {
    let (r, log) = go(
        r#"
        assert(wait_pixels({ { x = 0.5, y = 0.25, color = { r = 255, g = 0, b = 9 } }, { x = 0.1, y = 0.2 } }))
        assert(wait_pixels({ { x = 0.5, y = 0.5 } }, { tolerance = 4, any = true, ms = 300 }) == false)
        "#,
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(
        log,
        [
            "pixels [(0.5, 0.25, Some([255, 0, 9])), (0.1, 0.2, None)] 16 false 0",
            "pixels [(0.5, 0.5, None)] 4 true 300"
        ]
    );
    let (r, _) = go("wait_pixels({})", Fake::default());
    assert!(r.unwrap_err().message.contains("at least one spot"));
}

#[test]
fn timing_click_without_a_bar_gives_up_at_once() {
    let (r, log) = go(
        "assert(timing_click({ marker = { r = 9, g = 9, b = 9 }, zone = { r = 8, g = 8, b = 8 }, \
         marker_area = 'whole_screen', zone_area = 'whole_screen' }) == false)",
        Fake::default(),
    );
    r.unwrap();
    assert!(!log.iter().any(|l| l.starts_with("mouse")), "{log:?}");
}

#[test]
fn timing_click_keeps_close_colours_apart() {
    // 20 apart in blue: a tolerance of 32 would let each pass for the other; 9 can't.
    let (r, log) = go(
        "timing_click({ marker = { r = 255, g = 245, b = 219 }, zone = { r = 255, g = 247, b = 199 }, \
         marker_area = 'whole_screen', zone_area = 'whole_screen', tolerance = 32 })",
        Fake::default(),
    );
    r.unwrap();
    assert!(log[0].starts_with("color [255, 247, 199] 9 "), "{log:?}");
}

#[test]
fn timing_click_clicks_before_the_marker_reaches_the_zone() {
    // A marker crossing at 1 px/ms on a 1000 px window, in 16 ms game frames; the zone
    // (0.50..0.52) changes once clicked.
    let start = Instant::now();
    let clicked_at = Arc::new(Mutex::new(None));
    let seen = clicked_at.clone();
    let fake = Fake {
        colors: Some(Box::new(move |rgb, f: &Fake| {
            let frame = (start.elapsed().as_millis() / 16) as f32;
            let x = 0.1 + 0.016 * frame;
            let clicked = f.log().iter().any(|l| l.starts_with("mouse"));
            if clicked {
                seen.lock().unwrap().get_or_insert(x + 0.005);
            }
            match rgb {
                [1, 1, 1] => Some((x, 0.82, 0.01)),
                [2, 2, 2] if !clicked => Some((0.5, 0.85, 0.02)),
                _ => None,
            }
        })),
        ..Fake::default()
    };
    let host = Arc::new(Memory(fake, Mutex::default()));
    run(
        "assert(timing_click({ marker = { r = 1, g = 1, b = 1 }, zone = { r = 2, g = 2, b = 2 }, \
         marker_area = { x = 0, y = 0.8, w = 1, h = 0.05 }, zone_area = { x = 0, y = 0.85, w = 1, h = 0.01 }, id = 3 }) == true)",
        host.clone(),
        Options::default(),
    )
    .unwrap();
    assert!(host.0.log().contains(&"mouse Left Tap".to_owned()));
    // Clicked ~45 ms (the starting lead) ahead of the zone's centre, 0.51.
    let at = clicked_at.lock().unwrap().unwrap();
    assert!(
        (0.43..=0.51).contains(&at),
        "clicked with the marker at {at}"
    );
}

#[test]
fn errors_carry_line_numbers() {
    let (r, _) = go("local a = 1\n\nundefined_fn()", Fake::default());
    let e = r.unwrap_err();
    assert_eq!(e.line, Some(3), "{e:?}");

    let (r, _) = go("local x = \nif then", Fake::default());
    let e = r.unwrap_err();
    assert_eq!(e.line, Some(2), "{e:?}");

    let (r, _) = go("wait(1)\nkey.press(\"Banana\")", Fake::default());
    let e = r.unwrap_err();
    assert!(e.message.contains("Banana"), "{e:?}");
    assert_eq!(e.line, Some(2), "{e:?}");
}

#[test]
fn stop_ends_the_script_without_an_error() {
    let (r, log) = go(
        "mouse.left_click() stop() mouse.right_click()",
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(log, ["mouse Left Tap"]);
}

#[test]
fn string_patterns_are_plain_text_only() {
    let (r, _) = go(
        r#"assert(string.match == nil and string.gmatch == nil and string.gsub == nil)
           assert(("a.c"):find("a.c") == 1)
           assert(("abc"):find("a.c") == nil, "dot must not be a wildcard")
           assert(string.find("xxab", "ab", 2) == 3)"#,
        Fake::default(),
    );
    r.unwrap();
}

#[test]
fn absurd_waits_are_clamped_not_crashing() {
    let (r, log) = go(
        "wait(1e300, { jitter = 1e300 }) wait(0/0, { jitter = 0/0 })",
        Fake::default(),
    );
    r.unwrap();
    let waits: Vec<u64> = log
        .iter()
        .filter_map(|l| l.strip_prefix("wait ")?.parse().ok())
        .collect();
    assert!(waits[0] <= 1_200_000, "{waits:?}");
    assert_eq!(waits[1], 0);
}

#[test]
fn math_random_is_there_for_random_numbers() {
    let (r, log) = go(
        "local n = math.random(1, 6); if n >= 1 and n <= 6 then notify('ok') end",
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(log, ["notify ok"]);
}

#[test]
fn read_number_finds_the_first_number() {
    for (text, want) in [
        ("HP 1,234 / 2,000", Some(1234.0)),
        ("x3.5 speed", Some(3.5)),
        ("3,5", Some(3.5)),
        ("1.234,56", Some(1234.56)),
        ("0.125", Some(0.125)),
        ("-12 gold", Some(-12.0)),
        ("Level 7.", Some(7.0)),
        ("no digits", None),
    ] {
        assert_eq!(parse_number(text), want, "{text:?}");
    }
    let fake = Fake {
        text: "Bag 17/20".into(),
        ..Fake::default()
    };
    let (r, log) = go("if read_number() == 17 then notify('17') end", fake);
    r.unwrap();
    assert_eq!(log, ["notify 17"]);
}

#[test]
fn now_counts_milliseconds_since_the_start() {
    let (r, log) = go(
        "local t = now(); if t >= 0 and t < 5000 then notify('ok') end",
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(log, ["notify ok"]);
}

/// A host that keeps `remember`ed values, like the engine does.
#[derive(Default)]
struct Memory(Fake, Mutex<std::collections::HashMap<String, Memo>>);

impl Host for Memory {
    fn find_image(&self, t: &str, a: Area, s: f32) -> Result<Option<Hit>, String> {
        self.0.find_image(t, a, s)
    }
    fn read_text(&self, a: Area) -> Result<String, String> {
        self.0.read_text(a)
    }
    fn pixel(&self, x: f32, y: f32) -> Result<(u8, u8, u8), String> {
        self.0.pixel(x, y)
    }
    fn find_color(&self, c: [u8; 3], t: u8, a: Area) -> Result<Option<(f32, f32, f32)>, String> {
        self.0.find_color(c, t, a)
    }
    fn mouse_move(&self, x: f32, y: f32) -> Result<(), String> {
        self.0.mouse_move(x, y)
    }
    fn mouse_button(&self, b: Button, p: Press) -> Result<(), String> {
        self.0.mouse_button(b, p)
    }
    fn key(&self, n: &str, p: Press) -> Result<(), String> {
        self.0.key(n, p)
    }
    fn type_text(&self, t: &str, a: bool) -> Result<(), String> {
        self.0.type_text(t, a)
    }
    fn wait(&self, ms: u64) -> bool {
        self.0.wait(ms)
    }
    fn running(&self) -> bool {
        self.0.running()
    }
    fn in_window(&self) -> bool {
        self.0.in_window()
    }
    fn run_macro(&self, n: &str) -> Result<(), String> {
        self.0.run_macro(n)
    }
    fn notify(&self, t: &str) {
        self.0.notify(t);
    }
    fn remember(&self, name: &str, v: Option<Memo>) -> Result<(), String> {
        let mut m = self.1.lock().unwrap();
        match v {
            Some(_) if !m.contains_key(name) && m.len() >= MEMO_NAMES => {
                return Err("full".into());
            }
            Some(v) => m.insert(name.into(), v),
            None => m.remove(name),
        };
        Ok(())
    }
    fn recall(&self, name: &str) -> Option<Memo> {
        self.1.lock().unwrap().get(name).cloned()
    }
}

#[test]
fn remember_keeps_values_between_runs_within_limits() {
    let host = Arc::new(Memory::default());
    let count = "local n = recall('fish', 0) + 1; remember('fish', n); notify(tostring(n))";
    for _ in 0..2 {
        run(count, host.clone(), Options::default()).unwrap();
    }
    assert_eq!(host.0.log(), ["notify 1", "notify 2"]);
    run(
        "remember('fish', nil); remember('ok', true); remember('who', 'Kiar')",
        host.clone(),
        Options::default(),
    )
    .unwrap();
    assert_eq!(host.recall("fish"), None);
    assert_eq!(host.recall("who"), Some(Memo::Text("Kiar".into())));
    // Tables, functions and huge text are refused; so is name 101.
    for bad in [
        "remember('t', {})",
        "remember('f', wait)",
        "remember('s', string.rep('x', 1001))",
        "remember('', 1)",
        "remember(string.rep('n', 101), 1)",
    ] {
        assert!(run(bad, host.clone(), Options::default()).is_err(), "{bad}");
    }
    let fill = "for i = 1, 98 do remember('n' .. i, i) end";
    run(fill, host.clone(), Options::default()).unwrap();
    assert!(
        run(
            "remember('one too many', 1)",
            host.clone(),
            Options::default()
        )
        .is_err()
    );
    run("remember('ok', false)", host.clone(), Options::default()).unwrap(); // replacing is fine
}

#[test]
fn plugin_actions_are_tables_but_never_replace_the_api_or_open_os() {
    let (r, log) = go(
        r#"local on = discord.mute(); discord.deafen(false); discord.mute(80)
           if on then notify("muted") end
           discord.join("1100000000000000002")
           if pcall(discord.mute, {}) then notify("took a table") end
           key.press("E")
           if os ~= nil then notify("os leaked") end"#,
        Fake::default(),
    );
    r.unwrap();
    assert_eq!(
        log,
        [
            "plugin discord.mute None",
            "plugin discord.deafen Some(false)",
            "plugin discord.mute = 80",
            "notify muted",
            "plugin discord.join = \"1100000000000000002\"",
            "key E Tap"
        ]
    );
}
