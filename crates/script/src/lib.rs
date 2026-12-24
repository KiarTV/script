//! The Luau sandbox and the macro API from PLAN.md §5 (+ ADR 0004 additions).
//!
//! Scripts only see the functions registered here. Everything that touches the system
//! goes through [`Host`], which the engine implements. All positions are fractions of the
//! target window's client area (0..1), never pixels.
use mlua::{Function, Lua, Table, UserData, UserDataMethods, Value, VmState};
use std::{
    cell::Cell,
    sync::{Arc, Mutex},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use vision::Area;

/// Interrupt calls allowed between two `wait`s before a script counts as stuck.
const BUDGET: u32 = 2_000_000;
const MEMORY_LIMIT: usize = 64 * 1024 * 1024;
/// Longest single `wait` (and jitter): 10 minutes.
const MAX_WAIT_MS: f64 = 600_000.0;
/// `spam`: fastest presses a second (Windows' 1 ms timer), fastest mouse clicks (Kiar's
/// cap), and most random gap change in percent.
pub const MAX_CPS: f64 = 1000.0;
pub const MAX_MOUSE_CPS: f64 = 200.0;
pub const MAX_JITTER: f64 = 90.0;
/// `click(at)`: hover this long before clicking (~2 frames at 60 fps).
const AIM_SETTLE_MS: u64 = 30;
/// Marker error that unwinds a script when it was stopped; not shown as an error.
/// In an error from a `Host` call, means "the macro was stopped": it ends quietly.
pub const STOPPED: &str = "__macro_stopped__";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Button {
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Press {
    Down,
    Up,
    Tap,
}

/// A found picture, in window fractions.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Hit {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub score: f32,
}

/// A value kept with `remember` (ADR 0028).
#[derive(Debug, Clone, PartialEq)]
pub enum Memo {
    Number(f64),
    Text(String),
    Bool(bool),
}

/// Most names one macro can `remember`, the longest name, and the longest text it keeps.
pub const MEMO_NAMES: usize = 100;
pub const MEMO_NAME: usize = 100;
pub const MEMO_TEXT: usize = 1000;

/// What a script can do to the outside world. Implemented by the engine.
pub trait Host: Send + Sync {
    fn find_image(
        &self,
        template: &str,
        area: Area,
        similarity: f32,
    ) -> Result<Option<Hit>, String>;
    fn read_text(&self, area: Area) -> Result<String, String>;
    fn pixel(&self, x: f32, y: f32) -> Result<(u8, u8, u8), String>;
    /// The first spot in `area` within `tolerance` of `rgb`, from one capture, and the width
    /// of the run of that colour from there: `(x, y, w)`.
    fn find_color(
        &self,
        rgb: [u8; 3],
        tolerance: u8,
        area: Area,
    ) -> Result<Option<(f32, f32, f32)>, String>;
    /// Waits frame by frame until the spots `(x, y, colour)` match: within `tolerance` of
    /// their colour, or, with no colour, changed from the start (ADR 0046). `any`: one
    /// spot is enough. False once `give_up_ms` (0 = never) have passed.
    fn wait_pixels(
        &self,
        _spots: &[(f32, f32, Option<[u8; 3]>)],
        _tolerance: u8,
        _any: bool,
        _give_up_ms: u64,
    ) -> Result<bool, String> {
        Err("wait_pixels isn't available here".into())
    }
    fn mouse_move(&self, x: f32, y: f32) -> Result<(), String>;
    fn mouse_button(&self, button: Button, press: Press) -> Result<(), String>;
    fn key(&self, name: &str, press: Press) -> Result<(), String>;
    /// `as_text`: Unicode text instead of real key presses.
    fn type_text(&self, text: &str, as_text: bool) -> Result<(), String>;
    /// Sleeps up to `ms`. Returns true if the macro was stopped meanwhile.
    fn wait(&self, ms: u64) -> bool;
    /// Clicks `target` ("left", "right" or a key) `cps` times a second, each gap up to
    /// `jitter` percent off, until stopped or after `times` clicks (0 = no limit), ADR 0048.
    fn spam(&self, _target: &str, _cps: f64, _jitter: f64, _times: u64) -> Result<(), String> {
        Err("spam isn't available here".into())
    }
    /// Holds `target` down until the macro stops (ADR 0048).
    fn hold(&self, _target: &str) -> Result<(), String> {
        Err("hold isn't available here".into())
    }
    fn running(&self) -> bool;
    /// Whether the macro's window filter matches the window in front.
    fn in_window(&self) -> bool;
    fn run_macro(&self, name: &str) -> Result<(), String>;
    fn notify(&self, text: &str);
    /// `color` is `#RRGGBB` or `off`. Does nothing without a lighting device.
    fn light(&self, _key: &str, _color: &str) -> Result<(), String> {
        Ok(())
    }
    /// The script reached card `n` (from 1) of the macro's steps, for the editor (ADR 0025).
    fn at_step(&self, _n: u32) {}
    /// Keeps `value` under `name` for this macro's later runs; `None` forgets it. Name and
    /// text length are checked before; the host refuses a new name past `MEMO_NAMES`, in
    /// the same lock as the insert.
    fn remember(&self, _name: &str, _value: Option<Memo>) -> Result<(), String> {
        Err("remember isn't available here".into())
    }
    fn recall(&self, _name: &str) -> Option<Memo> {
        None
    }
    /// (plugin id, action id) of installed plugins: each becomes `<plugin>.<action>(on?)`
    /// (ADR 0034). A plugin id that is already a global (`key`, `math`…) is skipped.
    fn plugin_actions(&self) -> Vec<(String, String)> {
        Vec::new()
    }
    /// `to` none flips a switch; `value` for actions that take a number or text. The new state for
    /// switch actions, else `None`.
    fn plugin_action(
        &self,
        plugin: &str,
        _action: &str,
        _to: Option<bool>,
        _value: Option<serde_json::Value>,
    ) -> Result<Option<bool>, String> {
        Err(format!("the {plugin} plugin isn't installed"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScriptError {
    pub line: Option<u32>,
    pub message: String,
}

impl std::fmt::Display for ScriptError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self.line {
            Some(l) => write!(f, "line {l}: {}", self.message),
            None => f.write_str(&self.message),
        }
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Options {
    /// `every`/`every_ms` run their body once (Test run, "once" hotkeys).
    pub one_pass: bool,
}

/// Runs `code` until it ends, errors or the host says stop.
pub fn run(code: &str, host: Arc<dyn Host>, opts: Options) -> Result<(), ScriptError> {
    let lua = Lua::new();
    let result = setup(&lua, host, opts).and_then(|()| lua.load(code).set_name("=macro").exec());
    match result {
        Ok(()) => Ok(()),
        Err(e) if e.to_string().contains(STOPPED) => Ok(()),
        Err(e) => Err(to_script_error(&e)),
    }
}

/// Not in the §5 API: code loading, environments, OS access, debug hooks. No plugin may
/// bring these names back either.
const REMOVED: [&str; 8] = [
    "loadstring",
    "require",
    "getfenv",
    "setfenv",
    "os",
    "debug",
    "print",
    "collectgarbage",
];

fn setup(lua: &Lua, host: Arc<dyn Host>, opts: Options) -> mlua::Result<()> {
    lua.set_memory_limit(MEMORY_LIMIT)?;
    let g = lua.globals();
    for name in REMOVED {
        g.raw_set(name, Value::Nil)?;
    }
    plain_text_strings(lua, &g)?;
    register_api(lua, &g, host.clone(), opts)?;
    lua.sandbox(true)?;

    let ticks = Arc::new(Mutex::new(0u32));
    lua.set_app_data(Budget(ticks.clone()));
    lua.set_interrupt(move |_| {
        if !host.running() {
            return Err(mlua::Error::runtime(STOPPED));
        }
        let mut t = ticks
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        *t += 1;
        if *t > BUDGET {
            return Err(mlua::Error::runtime(
                "the script ran too long without waiting (add a wait)",
            ));
        }
        Ok(VmState::Continue)
    });
    Ok(())
}

/// Lua patterns run in C, where the stop check can't reach them: a crafted pattern could
/// backtrack for minutes and keep the panic key from working. So pattern functions are
/// removed and `string.find` only does plain-text search. `s:find()` uses the same table.
fn plain_text_strings(lua: &Lua, g: &Table) -> mlua::Result<()> {
    let string: Table = g.get("string")?;
    for name in ["match", "gmatch", "gsub"] {
        string.raw_set(name, Value::Nil)?;
    }
    let find: Function = string.get("find")?;
    string.raw_set(
        "find",
        lua.create_function(
            move |_, (s, needle, init): (mlua::LuaString, mlua::LuaString, Option<i64>)| {
                find.call::<mlua::MultiValue>((s, needle, init.unwrap_or(1), true))
            },
        )?,
    )
}

/// Shortest pause between loop runs, so steps with no wait can't spin the CPU or flood the
/// game with input.
const LOOP_FLOOR_MS: u64 = 10;

/// Runs `f` (only while the macro's window is in front), pauses `ms`, and again, until
/// stopped. Once only for Test run and "once" hotkeys.
fn again(lua: &Lua, h: &Arc<dyn Host>, opts: Options, f: &Function, ms: u64) -> mlua::Result<()> {
    loop {
        if h.in_window() {
            f.call::<()>(())?;
        }
        reset_budget(lua);
        if opts.one_pass {
            return Ok(());
        }
        if h.wait(ms) {
            return Err(stopped());
        }
    }
}

/// Interrupt counter, reset whenever the script waits.
struct Budget(Arc<Mutex<u32>>);

fn reset_budget(lua: &Lua) {
    if let Some(b) = lua.app_data_ref::<Budget>() {
        *b.0.lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = 0;
    }
}

fn host_err(e: String) -> mlua::Error {
    mlua::Error::runtime(e)
}

fn stopped() -> mlua::Error {
    mlua::Error::runtime(STOPPED)
}

/// `text:contains(s)`: ignores case. Shared with the editor's "Test" (ADR 0023).
pub fn text_contains(text: &str, s: &str) -> bool {
    text.to_lowercase().contains(&s.to_lowercase())
}

/// `text:equals(s)`: ignores case and spaces around it.
pub fn text_equals(text: &str, s: &str) -> bool {
    text.trim().eq_ignore_ascii_case(s.trim())
}

/// The first number in OCR text, or None. A `,` or `.` before exactly three digits at the
/// end of a group is a thousands separator ("1,234" → 1234, "1.234,5" → 1234.5), any
/// other is the decimal point ("3.5", "3,5" → 3.5).
/// shortcut: "12.500" reads as 12500 (German style); add a per-macro choice if a game needs 12.5.
pub fn parse_number(text: &str) -> Option<f64> {
    let chars: Vec<char> = text.chars().collect();
    let start = chars.iter().position(char::is_ascii_digit)?;
    let negative = start > 0 && matches!(chars[start - 1], '-' | '\u{2212}');
    // Digits, and `,` or `.` only when a digit follows.
    let mut raw = String::new();
    for (i, &c) in chars.iter().enumerate().skip(start) {
        let digit_next = chars.get(i + 1).is_some_and(char::is_ascii_digit);
        match c {
            '0'..='9' => raw.push(c),
            ',' | '.' if digit_next => raw.push(c),
            _ => break,
        }
    }
    let groups: Vec<&str> = raw.split([',', '.']).collect();
    let mut number = groups[0].to_owned();
    if let [middle @ .., last] = &groups[1..] {
        number.extend(middle.iter().copied());
        if last.len() == 3 && groups[0] != "0" {
            number.push_str(last);
        } else {
            number.push('.');
            number.push_str(last);
        }
    }
    let n: f64 = number.parse().ok()?;
    Some(if negative { -n } else { n })
}

fn memo_from(v: Value) -> mlua::Result<Option<Memo>> {
    match v {
        Value::Nil => Ok(None),
        Value::Boolean(b) => Ok(Some(Memo::Bool(b))),
        Value::Integer(n) => Ok(Some(Memo::Number(n as f64))),
        Value::Number(n) => Ok(Some(Memo::Number(n))),
        Value::String(s) => {
            let s = s.to_str()?.to_string();
            if s.chars().count() > MEMO_TEXT {
                return Err(host_err(format!(
                    "remember keeps text up to {MEMO_TEXT} characters"
                )));
            }
            Ok(Some(Memo::Text(s)))
        }
        other => Err(host_err(format!(
            "remember keeps numbers, text or true/false, not a {}",
            other.type_name()
        ))),
    }
}

fn memo_value(lua: &Lua, m: Option<Memo>) -> mlua::Result<Value> {
    Ok(match m {
        None => Value::Nil,
        Some(Memo::Number(n)) => Value::Number(n),
        Some(Memo::Bool(b)) => Value::Boolean(b),
        Some(Memo::Text(s)) => Value::String(lua.create_string(&s)?),
    })
}

/// Text from `read_text`: `text:contains(s)`, `text:equals(s)`, `tostring(text)`.
struct Text(String);

impl UserData for Text {
    fn add_methods<M: UserDataMethods<Self>>(m: &mut M) {
        m.add_method("contains", |_, t, s: String| Ok(text_contains(&t.0, &s)));
        m.add_method("equals", |_, t, s: String| Ok(text_equals(&t.0, &s)));
        m.add_meta_method("__tostring", |_, t, ()| Ok(t.0.clone()));
    }
}

fn area_from(v: Value) -> mlua::Result<Area> {
    match v {
        Value::Nil => Ok(Area::default()),
        Value::String(s) => {
            let name = s.to_str()?.to_string();
            vision::area::Preset::from_name(&name)
                .map(Area::Preset)
                .ok_or_else(|| mlua::Error::runtime(format!("unknown area {name:?}")))
        }
        Value::Table(t) => Ok(Area::Rect {
            x: t.get("x")?,
            y: t.get("y")?,
            w: t.get("w")?,
            h: t.get("h")?,
        }),
        other => Err(mlua::Error::runtime(format!(
            "area must be a name or {{x,y,w,h}}, got {}",
            other.type_name()
        ))),
    }
}

fn area_table(lua: &Lua, a: Area) -> mlua::Result<Table> {
    let (x, y, w, h) = a.fractions();
    let t = lua.create_table()?;
    t.set("x", x)?;
    t.set("y", y)?;
    t.set("w", w)?;
    t.set("h", h)?;
    Ok(t)
}

fn button_from(v: Option<String>) -> mlua::Result<Button> {
    match v.as_deref().map(str::to_ascii_lowercase).as_deref() {
        None | Some("left") => Ok(Button::Left),
        Some("right") => Ok(Button::Right),
        Some(other) => Err(mlua::Error::runtime(format!(
            "unknown mouse button {other:?}"
        ))),
    }
}

/// A point from a match/area table (its centre if it has w/h) or `{x=, y=}`.
fn point_from(t: &Table) -> mlua::Result<(f32, f32)> {
    let (x, y): (f32, f32) = (t.get("x")?, t.get("y")?);
    let (w, h): (Option<f32>, Option<f32>) = (t.get("w")?, t.get("h")?);
    Ok((x + w.unwrap_or(0.0) / 2.0, y + h.unwrap_or(0.0) / 2.0))
}

fn register_api(lua: &Lua, g: &Table, host: Arc<dyn Host>, opts: Options) -> mlua::Result<()> {
    let h = host.clone();
    g.set(
        "area",
        lua.create_function(move |lua, v: Value| area_table(lua, area_from(v)?))?,
    )?;

    g.set(
        "find_image",
        lua.create_function(move |lua, (template, o): (String, Option<Table>)| {
            let (area, sim) = match &o {
                Some(t) => (
                    area_from(t.get("area")?)?,
                    t.get::<Option<f32>>("similarity")?.unwrap_or(0.85),
                ),
                None => (Area::default(), 0.85),
            };
            match h.find_image(&template, area, sim).map_err(host_err)? {
                Some(hit) => {
                    let t = area_table(
                        lua,
                        Area::Rect {
                            x: hit.x,
                            y: hit.y,
                            w: hit.w,
                            h: hit.h,
                        },
                    )?;
                    t.set("score", hit.score)?;
                    Ok(Some(t))
                }
                None => Ok(None),
            }
        })?,
    )?;

    let h = host.clone();
    g.set(
        "read_text",
        lua.create_function(move |_, v: Value| {
            let text = h.read_text(area_from(v)?).map_err(host_err)?;
            Ok(Text(text))
        })?,
    )?;

    let h = host.clone();
    g.set(
        "read_number",
        lua.create_function(move |_, v: Value| {
            let text = h.read_text(area_from(v)?).map_err(host_err)?;
            Ok(parse_number(&text))
        })?,
    )?;

    let started = Instant::now();
    g.set(
        "now",
        lua.create_function(move |_, ()| Ok(started.elapsed().as_secs_f64() * 1000.0))?,
    )?;

    let h = host.clone();
    g.set(
        "remember",
        lua.create_function(move |_, (name, v): (String, Value)| {
            let v = memo_from(v)?;
            if name.is_empty() || name.chars().count() > MEMO_NAME {
                return Err(host_err(format!(
                    "remember: a name is 1 to {MEMO_NAME} characters"
                )));
            }
            h.remember(&name, v).map_err(host_err)
        })?,
    )?;
    let h = host.clone();
    g.set(
        "recall",
        lua.create_function(
            move |lua, (name, default): (String, Value)| match h.recall(&name) {
                Some(m) => memo_value(lua, Some(m)),
                None => Ok(default),
            },
        )?,
    )?;

    let h = host.clone();
    g.set(
        "pixel",
        lua.create_function(move |lua, (x, y): (f32, f32)| {
            let (r, gr, b) = h.pixel(x, y).map_err(host_err)?;
            let t = lua.create_table()?;
            t.set("r", r)?;
            t.set("g", gr)?;
            t.set("b", b)?;
            Ok(t)
        })?,
    )?;

    let h = host.clone();
    g.set(
        "find_color",
        lua.create_function(move |lua, (c, o): (Table, Option<Table>)| {
            let rgb = [c.get("r")?, c.get("g")?, c.get("b")?];
            let (area, tol) = match &o {
                Some(t) => (
                    area_from(t.get("area")?)?,
                    t.get::<Option<u8>>("tolerance")?.unwrap_or(16),
                ),
                None => (Area::default(), 16),
            };
            match h.find_color(rgb, tol, area).map_err(host_err)? {
                Some((x, y, w)) => {
                    let t = lua.create_table()?;
                    t.set("x", x)?;
                    t.set("y", y)?;
                    t.set("w", w)?;
                    Ok(Some(t))
                }
                None => Ok(None),
            }
        })?,
    )?;

    let h = host.clone();
    g.set(
        "wait_pixels",
        lua.create_function(move |lua, (list, o): (Table, Option<Table>)| {
            let mut spots = Vec::new();
            for t in list.sequence_values::<Table>() {
                let t = t?;
                let (x, y) = point_from(&t)?;
                let color = match t.get::<Option<Table>>("color")? {
                    Some(c) => Some([c.get("r")?, c.get("g")?, c.get("b")?]),
                    None => None,
                };
                spots.push((x, y, color));
            }
            if spots.is_empty() {
                return Err(host_err("wait_pixels: give it at least one spot".into()));
            }
            let opt = |k: &str| -> mlua::Result<Option<f64>> {
                o.as_ref().map_or(Ok(None), |t| t.get(k))
            };
            let tol = opt("tolerance")?.unwrap_or(16.0).clamp(0.0, 255.0) as u8;
            let ms = opt("ms")?.unwrap_or(0.0).clamp(0.0, MAX_WAIT_MS) as u64;
            let any = o
                .as_ref()
                .map_or(Ok(None), |t| t.get::<Option<bool>>("any"))?
                .unwrap_or(false);
            reset_budget(lua);
            h.wait_pixels(&spots, tol, any, ms).map_err(host_err)
        })?,
    )?;

    let h = host.clone();
    g.set(
        "click",
        lua.create_function(move |_, (at, button): (Option<Table>, Option<String>)| {
            let b = button_from(button)?;
            let Some(t) = at else {
                return h.mouse_button(b, Press::Tap).map_err(host_err);
            };
            let (x, y) = point_from(&t)?;
            // Games read the mouse once a frame: a jump and a same-instant tap is missed
            // (Roblox buttons). Hover a couple of frames first.
            h.mouse_move(x, y).map_err(host_err)?;
            if h.wait(AIM_SETTLE_MS) {
                return Err(stopped());
            }
            h.mouse_button(b, Press::Tap).map_err(host_err)
        })?,
    )?;

    let mouse = lua.create_table()?;
    let h = host.clone();
    mouse.set(
        "move",
        lua.create_function(move |_, (x, y): (f32, f32)| h.mouse_move(x, y).map_err(host_err))?,
    )?;
    for (name, button, press) in [
        ("left_click", Some(Button::Left), Press::Tap),
        ("right_click", Some(Button::Right), Press::Tap),
        ("down", None, Press::Down),
        ("up", None, Press::Up),
    ] {
        let h = host.clone();
        mouse.set(
            name,
            lua.create_function(move |_, b: Option<String>| {
                let b = match button {
                    Some(fixed) => fixed,
                    None => button_from(b)?,
                };
                h.mouse_button(b, press).map_err(host_err)
            })?,
        )?;
    }
    g.set("mouse", mouse)?;

    let key = lua.create_table()?;
    for (name, press) in [
        ("press", Press::Tap),
        ("down", Press::Down),
        ("up", Press::Up),
    ] {
        let h = host.clone();
        key.set(
            name,
            lua.create_function(move |_, k: String| h.key(&k, press).map_err(host_err))?,
        )?;
    }
    g.set("key", key)?;

    let h = host.clone();
    g.set(
        "type_text",
        lua.create_function(move |_, (s, how): (String, Option<String>)| {
            let as_text = match how.as_deref() {
                None | Some("keys") => false,
                Some("text") => true,
                Some(other) => {
                    return Err(host_err(format!(
                        "type_text: the second argument is \"keys\" or \"text\", not {other:?}"
                    )));
                }
            };
            h.type_text(&s, as_text).map_err(host_err)
        })?,
    )?;

    let h = host.clone();
    let seed = Cell::new(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(1, |d| d.as_nanos() as u64)
            | 1,
    );
    g.set(
        "wait",
        lua.create_function(move |lua, (ms, o): (f64, Option<Table>)| {
            let jitter: f64 = o
                .map(|t| t.get::<Option<f64>>("jitter"))
                .transpose()?
                .flatten()
                .unwrap_or(0.0);
            // Clamped so a huge or NaN value can't overflow (NaN.clamp(..) stays NaN -> 0 as u64).
            let jitter = jitter.clamp(0.0, MAX_WAIT_MS) as u64;
            let extra = if jitter > 0 {
                next_rand(&seed) % (jitter + 1)
            } else {
                0
            };
            let ms = ms.clamp(0.0, MAX_WAIT_MS) as u64;
            reset_budget(lua);
            if h.wait(ms + extra) {
                Err(stopped())
            } else {
                Ok(())
            }
        })?,
    )?;

    for (name, unit_ms) in [("every", 1000.0), ("every_ms", 1.0)] {
        let h = host.clone();
        g.set(
            name,
            lua.create_function(move |lua, (n, f): (f64, Function)| {
                again(
                    lua,
                    &h,
                    opts,
                    &f,
                    (n * unit_ms).max(LOOP_FLOOR_MS as f64) as u64,
                )
            })?,
        )?;
    }
    // Starts `f` again each time it ends (ADR 0021): what toggle and hold macros run in.
    let h = host.clone();
    g.set(
        "forever",
        lua.create_function(move |lua, f: Function| again(lua, &h, opts, &f, LOOP_FLOOR_MS))?,
    )?;

    let h = host.clone();
    g.set(
        "spam",
        lua.create_function(move |lua, (target, o): (String, Option<Table>)| {
            let get = |name: &str| -> mlua::Result<f64> {
                Ok(o.as_ref()
                    .map(|t| t.get::<Option<f64>>(name))
                    .transpose()?
                    .flatten()
                    .unwrap_or(0.0))
            };
            // `max` first: it turns a NaN into the floor (clamp keeps NaN).
            let max = if matches!(target.as_str(), "left" | "right") {
                MAX_MOUSE_CPS
            } else {
                MAX_CPS
            };
            let cps = get("cps")?.max(1.0).clamp(1.0, max);
            let jitter = get("jitter")?.max(0.0).clamp(0.0, MAX_JITTER);
            let times = get("times")?.max(0.0).min(f64::from(u32::MAX)) as u64;
            let r = h.spam(&target, cps, jitter, times).map_err(host_err);
            reset_budget(lua);
            r
        })?,
    )?;
    let h = host.clone();
    g.set(
        "hold",
        lua.create_function(move |_, target: String| h.hold(&target).map_err(host_err))?,
    )?;

    // Ends the macro like the Stop button (not an error).
    g.set(
        "stop",
        lua.create_function(|_, ()| -> mlua::Result<()> { Err(stopped()) })?,
    )?;

    // The engine already handled the hotkey; the keys are only documentation here.
    g.set(
        "toggle_with",
        lua.create_function(|_, (_keys, f): (String, Function)| f.call::<()>(()))?,
    )?;

    let h = host.clone();
    g.set(
        "run_macro",
        lua.create_function(move |_, name: String| h.run_macro(&name).map_err(host_err))?,
    )?;
    let h = host.clone();
    g.set(
        "notify",
        lua.create_function(move |_, s: String| {
            h.notify(&s);
            Ok(())
        })?,
    )?;
    let h = host.clone();
    g.set(
        "light",
        lua.create_function(move |_, (k, c): (String, String)| h.light(&k, &c).map_err(host_err))?,
    )?;
    let h = host.clone();
    g.set(
        "step",
        lua.create_function(move |_, n: u32| {
            h.at_step(n);
            Ok(())
        })?,
    )?;
    let h = host.clone();
    g.set(
        "running",
        lua.create_function(move |_, ()| Ok(h.running()))?,
    )?;
    // Written in Luau on top of the API above (ADR 0040).
    let timing: Function = lua
        .load(include_str!("timing_click.luau"))
        .set_name("=timing_click")
        .eval()?;
    g.set("timing_click", timing)?;
    plugin_api(lua, g, host)
}

/// `discord.mute(on?)` / `discord.mic_volume(80)` for each installed plugin's actions; the
/// plugin answers the new state.
fn plugin_api(lua: &Lua, g: &Table, host: Arc<dyn Host>) -> mlua::Result<()> {
    let mut ours: Vec<String> = Vec::new();
    for (plugin, action) in host.plugin_actions() {
        if REMOVED.contains(&plugin.as_str()) {
            continue;
        }
        let table: Table = match g.raw_get::<Value>(plugin.as_str())? {
            Value::Nil => {
                let t = lua.create_table()?;
                g.raw_set(plugin.as_str(), t.clone())?;
                ours.push(plugin.clone());
                t
            }
            Value::Table(t) if ours.contains(&plugin) => t,
            _ => continue, // never replace the built-in API
        };
        let h = host.clone();
        table.set(
            action.clone(),
            lua.create_function(move |_, arg: Value| {
                let (to, value) = match arg {
                    Value::Nil => (None, None),
                    Value::Boolean(b) => (Some(b), None),
                    Value::Integer(i) => (None, Some(i.into())),
                    Value::Number(n) => (None, Some(n.into())),
                    // A pick from the action's list, e.g. a voice channel's id.
                    Value::String(t) => (None, Some(t.to_str()?.to_string().into())),
                    _ => {
                        let e = format!("{plugin}.{action} takes true, false, a number or text");
                        return Err(mlua::Error::runtime(e));
                    }
                };
                h.plugin_action(&plugin, &action, to, value)
                    .map_err(host_err)
            })?,
        )?;
    }
    Ok(())
}

/// xorshift64: enough randomness for wait jitter, no extra crate. `state` must not be 0.
pub fn next_rand(state: &Cell<u64>) -> u64 {
    let mut x = state.get();
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    state.set(x);
    x
}

/// Pulls "macro:12: message" apart into a line and a clean message.
fn to_script_error(e: &mlua::Error) -> ScriptError {
    let (full, trace) = match e {
        mlua::Error::CallbackError { cause, traceback } => (cause.to_string(), traceback.clone()),
        mlua::Error::SyntaxError { message, .. } => (message.clone(), String::new()),
        other => (other.to_string(), String::new()),
    };
    let first = full.lines().next().unwrap_or_default().trim();
    let first = first.strip_prefix("runtime error: ").unwrap_or(first);
    if let Some(rest) = first.split_once("macro:").map(|(_, r)| r)
        && let Some((num, msg)) = rest.split_once(':')
        && let Ok(line) = num.trim().parse()
    {
        return ScriptError {
            line: Some(line),
            message: msg.trim().to_owned(),
        };
    }
    ScriptError {
        line: line_from_trace(&trace).or_else(|| line_from_trace(&full)),
        message: first.to_owned(),
    }
}

/// For errors raised inside API functions, the line is in the traceback.
fn line_from_trace(full: &str) -> Option<u32> {
    full.lines()
        .filter_map(|l| l.trim().strip_prefix("macro:"))
        .find_map(|r| r.split(':').next()?.trim().parse().ok())
}

#[cfg(test)]
mod tests;
