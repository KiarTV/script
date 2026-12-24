//! What a running macro's script can do (`script::Host`), built on the engine's backends.
use crate::{
    light::{is_light_key, parse_color},
    model::Macro,
    runner::{EngineEvent, Inner, StopFlag, code_of, lock},
};
use image::RgbaImage;
use script::{Button, Hit, Press};
use std::{
    collections::{BTreeSet, HashMap},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use vision::{
    Area, Captured, Target, Template,
    matcher::{best_match, find_color, spots_match},
};

/// `run_macro` may call other macros this deep (stops endless self-calls).
const MAX_DEPTH: u32 = 8;

/// A macro's picture, scaled to the window it was cut from.
pub(crate) fn load_template(
    assets: &std::path::Path,
    m: &Macro,
    name: &str,
) -> Result<Template, String> {
    let path = crate::storage::template_path(assets, &m.id, name).map_err(|e| e.to_string())?;
    let img: RgbaImage = image::open(&path)
        .map_err(|e| format!("picture {name:?} is missing ({e}); capture it again"))?
        .to_rgba8();
    let width = m.asset_info.get(name).map_or(0, |i| i.window_w);
    Ok(Template::from_rgba(&img, width))
}

pub(crate) fn target_of(m: &Macro) -> Target {
    match &m.window {
        Some(w) => Target::Process(w.value.clone()),
        None => Target::Foreground,
    }
}

pub(crate) struct MacroHost {
    inner: Arc<Inner>,
    m: Macro,
    flag: Arc<StopFlag>,
    /// Test run: report what each find/read saw.
    tracing: bool,
    depth: u32,
    templates: Mutex<HashMap<String, Arc<Template>>>,
    /// Size and screen origin of the last captured client area, for clicks.
    geometry: Mutex<Option<(u32, u32, i32, i32)>>,
    /// Keys this run lit; given back when it ends.
    lit: Mutex<BTreeSet<String>>,
    /// The card the script is on, the one the editor was last told, and when (ADR 0025).
    at: Mutex<At>,
    /// Its "Only in window" program was not in front at the last check.
    away: std::sync::atomic::AtomicBool,
    /// Where the last mouse move went on screen, for the Test run log's click lines.
    cursor: Mutex<Option<(i32, i32)>>,
    /// Buttons and keys the script put down and hasn't let go of yet (`let_go`).
    down: Mutex<Vec<Held>>,
}

/// Something `mouse.down` / `key.down` holds.
#[derive(Clone, PartialEq)]
enum Held {
    Button(Button),
    Key(String),
}

#[derive(Default)]
struct At {
    now: u32,
    shown: u32,
    when: Option<Instant>,
}

/// A fast loop changes card every few ms; the editor hears at most this often, and again
/// whenever the script waits, so a card it stays on is always shown.
const STEP_EVERY: Duration = Duration::from_millis(50);
/// Longest a pixel watch waits for a new frame before it checks Stop and its time limit.
const FRAME_WAIT: Duration = Duration::from_millis(50);
/// How often a look tries again while the window can't be seen.
const CAPTURE_RETRY: Duration = Duration::from_millis(250);

/// `spam`/`hold`: how often they check the macro's window is still in front.
const LOOK_EVERY: Duration = Duration::from_millis(100);
/// `spam`: further behind than this, it starts counting again from now.
const CATCH_UP: Duration = Duration::from_millis(50);

/// `spam`/`hold`'s target: lowercase "left"/"right" are mouse buttons, anything else a key
/// or combo ("Left" is the arrow key).
fn press(input: &dyn crate::InputBackend, target: &str, p: Press) -> Result<(), String> {
    let b = match target {
        "left" => Button::Left,
        "right" => Button::Right,
        key => return crate::hotkey::press_keys(input, key, p),
    };
    input.button(b, p).map_err(|e| e.to_string())
}

/// Asks for the 1 ms timer while it lives.
struct FineTimer<'a>(&'a dyn crate::InputBackend);

impl<'a> FineTimer<'a> {
    fn new(input: &'a dyn crate::InputBackend) -> Self {
        input.fine_timer(true);
        Self(input)
    }
}

impl Drop for FineTimer<'_> {
    fn drop(&mut self) {
        self.0.fine_timer(false);
    }
}

fn seed() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(1, |d| d.as_nanos() as u64)
        | 1
}

/// 0..=1 at random.
fn rand_unit(seed: &std::cell::Cell<u64>) -> f64 {
    (script::next_rand(seed) % 10_001) as f64 / 10_000.0
}

impl MacroHost {
    pub(crate) fn new(
        inner: Arc<Inner>,
        m: Macro,
        flag: Arc<StopFlag>,
        tracing: bool,
        depth: u32,
    ) -> Self {
        Self {
            inner,
            m,
            flag,
            tracing,
            depth,
            templates: Mutex::default(),
            geometry: Mutex::default(),
            lit: Mutex::default(),
            at: Mutex::default(),
            away: Default::default(),
            cursor: Mutex::default(),
            down: Mutex::default(),
        }
    }

    /// Lets go of whatever the script still holds, so a stop (or Pause) leaves no key down.
    pub(crate) fn let_go(&self) {
        let input = self.inner.backends.input.as_ref();
        for held in std::mem::take(&mut *lock(&self.down)) {
            let _ = match held {
                Held::Button(b) => input.button(b, Press::Up).map_err(|e| e.to_string()),
                Held::Key(k) => crate::hotkey::press_keys(input, &k, Press::Up),
            };
        }
    }

    /// Remembers a down, forgets it at its up.
    fn track(&self, held: Held, press: Press) {
        let mut down = lock(&self.down);
        let same = |h: &Held| match (h, &held) {
            (Held::Key(a), Held::Key(b)) => a.eq_ignore_ascii_case(b),
            (a, b) => a == b,
        };
        match press {
            Press::Down if !down.iter().any(same) => down.push(held),
            Press::Up => down.retain(|h| !same(h)),
            _ => {}
        }
    }

    /// Tells the editor which card runs, if that changed and `force` or it's been a while.
    fn show_step(&self, force: bool) {
        let mut at = lock(&self.at);
        if at.now == at.shown || !(force || at.when.is_none_or(|t| t.elapsed() >= STEP_EVERY)) {
            return;
        }
        at.shown = at.now;
        at.when = Some(Instant::now());
        (self.inner.sink)(EngineEvent::Step {
            id: self.m.id.clone(),
            n: at.now,
        });
    }

    // shortcut: keys lit by `light()` in Code steps aren't shared: two macros lighting the
    // same key, whichever stops first clears it. Refcount per key if that ever matters.
    /// Gives back the keys this run's script lit.
    pub(crate) fn clear_lights(&self) {
        let keys = std::mem::take(&mut *lock(&self.lit));
        for key in keys {
            self.inner.backends.lighting.clear(&key);
        }
    }

    fn trace(&self, line: String) {
        if self.tracing {
            (self.inner.sink)(EngineEvent::Trace {
                id: self.m.id.clone(),
                line,
            });
        }
    }

    /// The window's picture. While it can't be seen (minimized, Alt+Tab's switcher in
    /// front, the game not open) this waits until it can, instead of failing the macro.
    fn grab(&self) -> Result<Captured, String> {
        let mut told = false;
        let c = loop {
            match self.inner.backends.capture.grab(&target_of(&self.m)) {
                Ok(c) => break c,
                Err(e) => {
                    if !told {
                        tracing::info!(id = %self.m.id, "can't see the window, waiting: {e}");
                        self.trace(format!(
                            "can't see the window, waiting until it's back ({e})"
                        ));
                        told = true;
                    }
                    if self.flag.wait(CAPTURE_RETRY) {
                        return Err(script::STOPPED.to_owned());
                    }
                }
            }
        };
        *lock(&self.geometry) = Some((c.image.width(), c.image.height(), c.origin.0, c.origin.1));
        Ok(c)
    }

    /// Window fractions → screen pixels, using the last capture (or a fresh one).
    fn to_screen(&self, x: f32, y: f32) -> Result<(i32, i32), String> {
        let geo = *lock(&self.geometry);
        let (w, h, ox, oy) = match geo {
            Some(g) => g,
            None => {
                let c = self.grab()?;
                (c.image.width(), c.image.height(), c.origin.0, c.origin.1)
            }
        };
        let px = |f: f32, size: u32| (f.clamp(0.0, 1.0) * size as f32).round() as i32;
        Ok((ox + px(x, w), oy + px(y, h)))
    }

    fn template(&self, name: &str) -> Result<Arc<Template>, String> {
        if let Some(t) = lock(&self.templates).get(name) {
            return Ok(t.clone());
        }
        let t = Arc::new(load_template(&self.inner.backends.assets, &self.m, name)?);
        lock(&self.templates).insert(name.to_owned(), t.clone());
        Ok(t)
    }
}

impl script::Host for MacroHost {
    fn find_image(&self, name: &str, area: Area, similarity: f32) -> Result<Option<Hit>, String> {
        let tpl = self.template(name)?;
        let c = self.grab()?;
        let (fw, fh) = (c.image.width() as f32, c.image.height() as f32);
        let best = best_match(
            &c.image,
            &tpl,
            area.to_px(c.image.width(), c.image.height()),
        );
        match best {
            Some(b) if b.score >= similarity => {
                self.trace(format!("found {name} ({:.0}% similar)", b.score * 100.0));
                Ok(Some(Hit {
                    x: b.x as f32 / fw,
                    y: b.y as f32 / fh,
                    w: b.w as f32 / fw,
                    h: b.h as f32 / fh,
                    score: b.score,
                }))
            }
            Some(b) => {
                self.trace(format!(
                    "{name} not found (best {:.0}% similar)",
                    b.score * 100.0
                ));
                Ok(None)
            }
            None => {
                self.trace(format!(
                    "{name} not found (the area is smaller than the picture)"
                ));
                Ok(None)
            }
        }
    }

    fn read_text(&self, area: Area) -> Result<String, String> {
        let c = self.grab()?;
        let px = area.to_px(c.image.width(), c.image.height());
        let text = vision::ocr::read_area(self.inner.backends.ocr.as_ref(), &c.image, px)
            .map_err(|e| e.to_string())?;
        self.trace(format!("read “{text}”"));
        Ok(text)
    }

    fn pixel(&self, x: f32, y: f32) -> Result<(u8, u8, u8), String> {
        let c = self.grab()?;
        let px = |f: f32, size: u32| {
            ((f.clamp(0.0, 1.0) * size as f32) as u32).min(size.saturating_sub(1))
        };
        let p = c
            .image
            .get_pixel(px(x, c.image.width()), px(y, c.image.height()))
            .0;
        Ok((p[0], p[1], p[2]))
    }

    fn find_color(
        &self,
        rgb: [u8; 3],
        tolerance: u8,
        area: Area,
    ) -> Result<Option<(f32, f32, f32)>, String> {
        let c = self.grab()?;
        let (w, h) = (c.image.width(), c.image.height());
        // The pixel's centre, so pixel()/click() on the result land on that same pixel.
        Ok(
            find_color(&c.image, area.to_px(w, h), rgb, tolerance).map(|(x, y, run)| {
                (
                    (x as f32 + 0.5) / w as f32,
                    (y as f32 + 0.5) / h as f32,
                    run as f32 / w as f32,
                )
            }),
        )
    }

    fn wait_pixels(
        &self,
        spots: &[(f32, f32, Option<[u8; 3]>)],
        tolerance: u8,
        any: bool,
        give_up_ms: u64,
    ) -> Result<bool, String> {
        self.show_step(true);
        let points: Vec<(f32, f32)> = spots.iter().map(|s| (s.0, s.1)).collect();
        let want: Vec<Option<[u8; 3]>> = spots.iter().map(|s| s.2).collect();
        let target = target_of(&self.m);
        let start = Instant::now();
        let (mut frame, mut was) = (0, None);
        loop {
            if self.flag.is_stopped() {
                return Err(script::STOPPED.to_owned());
            }
            if give_up_ms > 0 && start.elapsed() >= Duration::from_millis(give_up_ms) {
                self.trace("the pixels didn't match in time".into());
                return Ok(false);
            }
            let s = match self
                .inner
                .backends
                .capture
                .sample(&target, &points, frame, FRAME_WAIT)
            {
                Ok(Some(s)) => s,
                Ok(None) => continue,
                Err(_) => {
                    // Waits (and says so) until the window can be seen again.
                    self.grab()?;
                    frame = 0;
                    continue;
                }
            };
            frame = s.frame;
            *lock(&self.geometry) = Some((s.size.0, s.size.1, s.origin.0, s.origin.1));
            let was = was.get_or_insert_with(|| s.colors.clone());
            if spots_match(&s.colors, &want, was, tolerance, any) {
                self.trace(format!(
                    "pixels matched after {} ms",
                    start.elapsed().as_millis()
                ));
                return Ok(true);
            }
        }
    }

    fn mouse_move(&self, x: f32, y: f32) -> Result<(), String> {
        let (sx, sy) = self.to_screen(x, y)?;
        *lock(&self.cursor) = Some((sx, sy));
        self.inner
            .backends
            .input
            .move_to(sx, sy)
            .map_err(|e| e.to_string())
    }

    fn mouse_button(&self, button: Button, press: Press) -> Result<(), String> {
        if self.tracing {
            let side = match button {
                Button::Left => "left",
                Button::Right => "right",
            };
            let what = match press {
                Press::Tap => "click",
                Press::Down => "button down",
                Press::Up => "button up",
            };
            let at = lock(&self.cursor).map_or_else(String::new, |(x, y)| format!(" at {x}, {y}"));
            self.trace(format!("{side} {what}{at}"));
        }
        self.track(Held::Button(button), press);
        self.inner
            .backends
            .input
            .button(button, press)
            .map_err(|e| e.to_string())
    }

    /// One key ("E", "Ctrl"), or a combo ("Ctrl+A"): its modifiers are held around the key.
    fn key(&self, name: &str, press: Press) -> Result<(), String> {
        self.trace(match press {
            Press::Tap => format!("press {name}"),
            Press::Down => format!("hold {name} down"),
            Press::Up => format!("let go of {name}"),
        });
        self.track(Held::Key(name.to_owned()), press);
        crate::hotkey::press_keys(self.inner.backends.input.as_ref(), name, press)
    }

    fn type_text(&self, text: &str, as_text: bool) -> Result<(), String> {
        self.trace(format!("type “{text}”"));
        self.inner
            .backends
            .input
            .type_text(text, as_text)
            .map_err(|e| e.to_string())
    }

    fn wait(&self, ms: u64) -> bool {
        self.show_step(true);
        self.flag.wait(Duration::from_millis(ms))
    }

    // Like Blur AutoClicker: 1 ms timer, gaps counted from a running deadline so sleeping
    // late doesn't slow it down, and every click that's due sent on each wake (ADR 0048).
    fn spam(&self, target: &str, cps: f64, jitter: f64, times: u64) -> Result<(), String> {
        self.show_step(true);
        let input = self.inner.backends.input.as_ref();
        self.trace(format!("spam {target}, {cps} a second"));
        let _timer = FineTimer::new(input);
        let gap = Duration::from_secs_f64(1.0 / cps);
        let seed = std::cell::Cell::new(seed());
        let (mut sent, mut next, mut looked) = (0u64, Instant::now(), None::<Instant>);
        let stopped = loop {
            if looked.is_none_or(|t| t.elapsed() >= LOOK_EVERY) {
                looked = Some(Instant::now());
                if !self.in_window() {
                    if self.flag.wait(LOOK_EVERY) {
                        break true;
                    }
                    (looked, next) = (None, Instant::now());
                    continue;
                }
            }
            let now = Instant::now();
            // After a hitch (game froze, PC busy) carry on from now, not with a burst.
            if now.saturating_duration_since(next) > CATCH_UP {
                next = now;
            }
            while next <= now && (times == 0 || sent < times) {
                press(input, target, Press::Tap)?;
                sent += 1;
                let off = jitter / 100.0 * (rand_unit(&seed) * 2.0 - 1.0);
                next += gap.mul_f64(1.0 + off);
            }
            if times > 0 && sent >= times {
                break false;
            }
            if self
                .flag
                .wait(next.saturating_duration_since(Instant::now()))
            {
                break true;
            }
        };
        self.trace(format!("{target}: {sent} clicks"));
        if stopped {
            Err(script::STOPPED.into())
        } else {
            Ok(())
        }
    }

    /// Down while the macro's window is in front, up while it isn't, up at the end.
    fn hold(&self, target: &str) -> Result<(), String> {
        self.show_step(true);
        let input = self.inner.backends.input.as_ref();
        self.trace(format!("hold {target} down"));
        let mut down = false;
        let r = loop {
            let here = self.in_window();
            if here != down {
                if let Err(e) = press(input, target, if here { Press::Down } else { Press::Up }) {
                    break Err(e);
                }
                down = here;
            }
            if self.flag.wait(LOOK_EVERY) {
                break Err(script::STOPPED.into());
            }
        };
        if down {
            let _ = press(input, target, Press::Up);
        }
        self.trace(format!("let go of {target}"));
        r
    }

    // shortcut: kept in memory until the app closes; save it with the macro if friends
    // want counts that survive a restart.
    fn remember(&self, name: &str, value: Option<script::Memo>) -> Result<(), String> {
        let mut memory = lock(&self.inner.memory);
        let mine = memory.entry(self.m.id.clone()).or_default();
        match value {
            Some(_) if !mine.contains_key(name) && mine.len() >= script::MEMO_NAMES => {
                return Err(format!(
                    "a macro can remember up to {} names",
                    script::MEMO_NAMES
                ));
            }
            Some(v) => mine.insert(name.to_owned(), v),
            None => mine.remove(name),
        };
        Ok(())
    }

    fn recall(&self, name: &str) -> Option<script::Memo> {
        lock(&self.inner.memory).get(&self.m.id)?.get(name).cloned()
    }

    fn at_step(&self, n: u32) {
        // `step(n)` is card n; the editor numbers the Hotkey card 1, so this is Step n + 1.
        // A macro run by `run_macro` has other cards: its steps would point at the wrong ones.
        if self.depth == 0 {
            self.trace(format!("Step {}", n + 1));
        }
        lock(&self.at).now = n;
        self.show_step(false);
    }

    fn running(&self) -> bool {
        !self.flag.is_stopped()
    }

    fn in_window(&self) -> bool {
        let Some(w) = &self.m.window else {
            return true;
        };
        let front = self.inner.backends.foreground.process_name();
        let here = front
            .as_deref()
            .is_some_and(|p| p.eq_ignore_ascii_case(&w.value));
        // Said once each time it goes away, so a Test run waiting for the game isn't silent.
        let was_away = self.away.swap(!here, std::sync::atomic::Ordering::Relaxed);
        if !here && !was_away {
            self.trace(format!("Waiting for {} to be in front", w.value));
        }
        here
    }

    fn run_macro(&self, name: &str) -> Result<(), String> {
        if self.depth >= MAX_DEPTH {
            return Err(format!("run_macro went more than {MAX_DEPTH} macros deep"));
        }
        let other = self
            .inner
            .find_by_name(name)
            .ok_or_else(|| format!("no macro named {name:?}"))?;
        let host = Arc::new(MacroHost::new(
            self.inner.clone(),
            other.clone(),
            self.flag.clone(),
            self.tracing,
            self.depth + 1,
        ));
        // The called macro runs once, inside this one's thread and stop flag.
        let result = script::run(
            &code_of(&other),
            host.clone(),
            script::Options { one_pass: true },
        );
        host.clear_lights();
        host.let_go();
        result.map_err(|e| format!("in {name:?}: {e}"))
    }

    fn light(&self, key: &str, color: &str) -> Result<(), String> {
        if !is_light_key(key) {
            return Err(format!("{key:?} is not a key that can light up"));
        }
        let key = key.trim().to_ascii_uppercase();
        let lighting = &self.inner.backends.lighting;
        if color.trim().eq_ignore_ascii_case("off") {
            lock(&self.lit).remove(&key);
            lighting.clear(&key);
            return Ok(());
        }
        let rgb = parse_color(color)
            .ok_or_else(|| format!("{color:?} is not a colour like \"#2B59FF\" or \"off\""))?;
        lighting.set(&key, rgb);
        lock(&self.lit).insert(key);
        Ok(())
    }

    fn notify(&self, text: &str) {
        (self.inner.sink)(EngineEvent::Notify {
            id: self.m.id.clone(),
            text: text.to_owned(),
        });
    }

    fn plugin_actions(&self) -> Vec<(String, String)> {
        self.inner.backends.plugins.actions()
    }

    fn plugin_action(
        &self,
        plugin: &str,
        action: &str,
        to: Option<bool>,
        value: Option<serde_json::Value>,
    ) -> Result<Option<bool>, String> {
        self.inner
            .backends
            .plugins
            .action(plugin, action, to, value)
    }
}
