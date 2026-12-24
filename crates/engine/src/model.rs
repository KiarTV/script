//! The macro model from PLAN.md §4, with the Phase 2 step changes from ADR 0004.
//! A macro is data; this is its file format.
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::BTreeMap;
pub use vision::Area;

/// Toggle, hold and always-on macros start their steps again each time they end; a
/// "once" hotkey runs them once (ADR 0021). A pause between runs is a wait step at the end.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(from = "MacroFile")]
pub struct Macro {
    pub id: String,
    pub name: String,
    pub version: u32,
    pub enabled: bool,
    pub trigger: Trigger,
    pub window: Option<WindowFilter>,
    pub steps: Vec<Step>,
    pub code: Option<String>,
    pub code_manual: bool,
    pub assets: Vec<String>,
    /// Window size each template was captured at, so it can be scaled (ADR 0004).
    pub asset_info: BTreeMap<String, AssetInfo>,
    pub permissions: Vec<String>,
    /// Keyboard key lit while the macro runs (Phase 3). None = no light.
    pub light: Option<Light>,
    /// A plugin key (ADR 0035): the key only does this plugin action, no steps, no editor.
    /// Toggle/once flips it on each press; hold turns it on while the key is down.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plugin_key: Option<PluginKey>,
    /// A rebound key: pressing the macro's key presses this key or combo ("F22") instead,
    /// held as long as the key is held. No steps, no editor. The key itself still goes through.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sends: Option<String>,
    /// A folder key (ADR 0047): pressing it opens a layer where its slots' keys (1–0) do
    /// something else, until one is picked. No steps, no editor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<Folder>,
    /// A slot: the folder macro (by id) whose layer this macro's key sits in. It only
    /// fires while that folder is open.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub in_folder: Option<String>,
    /// Every wait of the steps lasts up to this many ms longer, at random (ADR 0037).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub wait_random_ms: u64,
    /// An autoclicker put on its key from the key's menu (ADR 0050): one Autoclick step, no
    /// editor, not in the list.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub clicker: bool,
}

fn is_zero(n: &u64) -> bool {
    *n == 0
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Folder {
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PluginKey {
    pub plugin: String,
    pub action: String,
    /// For actions that take a number (mic volume 80) or text (a channel id).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<serde_json::Value>,
}

/// A macro as read from a file or a share, including what older versions wrote.
#[derive(Deserialize)]
struct MacroFile {
    id: String,
    name: String,
    #[serde(default = "one")]
    version: u32,
    #[serde(default)]
    enabled: bool,
    trigger: Trigger,
    #[serde(default)]
    window: Option<WindowFilter>,
    /// Before ADR 0021: "repeat every N ms". Now a wait after the last step.
    #[serde(default, rename = "loop")]
    repeat: Option<Repeat>,
    #[serde(default, deserialize_with = "upgrade_steps")]
    steps: Vec<Step>,
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    code_manual: bool,
    #[serde(default)]
    assets: Vec<String>,
    #[serde(default)]
    asset_info: BTreeMap<String, AssetInfo>,
    #[serde(default)]
    permissions: Vec<String>,
    #[serde(default)]
    light: Option<Light>,
    #[serde(default)]
    plugin_key: Option<PluginKey>,
    #[serde(default)]
    sends: Option<String>,
    #[serde(default)]
    folder: Option<Folder>,
    #[serde(default)]
    in_folder: Option<String>,
    #[serde(default)]
    wait_random_ms: u64,
    #[serde(default)]
    clicker: bool,
}

impl From<MacroFile> for Macro {
    fn from(f: MacroFile) -> Self {
        let mut steps = f.steps;
        go_back_is_go_to(&mut steps);
        let trigger = match f.trigger {
            t @ Trigger::Hotkey { .. } => t,
            Trigger::ScreenWatch | Trigger::Always => Trigger::Hotkey {
                keys: String::new(),
                mode: HotkeyMode::Toggle,
            },
        };
        let once = matches!(
            trigger,
            Trigger::Hotkey {
                mode: HotkeyMode::Once,
                ..
            }
        );
        let pause = f.repeat.map_or(0, |r| r.every_ms);
        if pause > 0 && !once {
            steps.push(Step::Wait { ms: pause });
        }
        // Only a lone Autoclick step on a key may hide from the list and editor (ADR 0050):
        // a shared or edited file can't hide other steps or code behind the flag.
        let clicker = f.clicker
            && !f.code_manual
            && f.code.is_none()
            && matches!(trigger, Trigger::Hotkey { .. })
            && matches!(steps.as_slice(), [Step::Spam { .. }]);
        Self {
            id: f.id,
            name: f.name,
            version: f.version,
            enabled: f.enabled,
            trigger,
            window: f.window,
            steps,
            code: f.code,
            code_manual: f.code_manual,
            assets: f.assets,
            asset_info: f.asset_info,
            permissions: f.permissions,
            light: f.light,
            plugin_key: f.plugin_key,
            sends: f.sends,
            folder: f.folder,
            in_folder: f.in_folder,
            wait_random_ms: f.wait_random_ms,
            clicker,
        }
    }
}

/// The colour the macro's own key pulses in while it runs, e.g. `#2B59FF` (ADR 0024).
/// Older files also have a `key`; it's ignored now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Light {
    pub color: String,
    /// Plugin keys only: pulse (true) or steady (false) while on; None = the plugin's default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pulse: Option<bool>,
}

fn one() -> u32 {
    1
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AssetInfo {
    pub window_w: u32,
    pub window_h: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Trigger {
    Hotkey {
        keys: String,
        mode: HotkeyMode,
    },
    /// Only in old files: nothing ever started these, so they load as not on a key.
    ScreenWatch,
    Always,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HotkeyMode {
    Toggle,
    Hold,
    Once,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WindowFilter {
    #[serde(rename = "match")]
    pub by: WindowMatch,
    pub value: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WindowMatch {
    Process,
}

#[derive(Debug, Clone, Copy, Deserialize)]
struct Repeat {
    every_ms: u64,
}

/// Where a click step clicks (ADR 0019).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClickAt {
    /// Wherever the mouse is.
    #[default]
    Mouse,
    /// The middle of the picture the last find step found.
    Picture,
    /// A set spot: the step's `x`, `y` in window fractions.
    Spot,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MouseButton {
    #[default]
    Left,
    Right,
}

/// What a find/read step does when it doesn't see its picture or text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IfMissing {
    /// Skip the rest of the steps and start over on the next loop.
    #[default]
    Restart,
    /// Stop the macro.
    Stop,
    /// Carry on with the next step anyway.
    Continue,
    /// Go back `back_steps` cards and run on from there, e.g. redo a click that a laggy
    /// game missed (ADR 0022). Files load it as `GoTo` (ADR 0026).
    Back,
    /// Run on from card `go_to` (from 0, waits don't count), forward or back (ADR 0026).
    GoTo,
}

fn carry_on() -> IfMissing {
    IfMissing::Continue
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextMatch {
    #[default]
    Contains,
    Exactly,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Step {
    /// Sets the area the following find/read steps look in.
    WatchArea {
        area: Area,
    },
    FindImage {
        template: String,
        #[serde(default = "default_similarity")]
        similarity: f32,
        /// `None` = the last watched area.
        #[serde(default)]
        area: Option<Area>,
        /// Stay on this step until the picture shows (ADR 0021); false = look once.
        #[serde(default)]
        keep_looking: bool,
        /// With `keep_looking`: give up after this long and do `if_missing`; 0 = never.
        #[serde(default)]
        give_up_ms: u64,
        /// When looking once, or after giving up.
        #[serde(default)]
        if_missing: IfMissing,
        /// For `IfMissing::Back`: how many cards to go back (waits on the lines don't count).
        #[serde(default = "one")]
        back_steps: u32,
        /// For `IfMissing::GoTo`: the card to go to, from 0.
        #[serde(default)]
        go_to: u32,
        /// When it is there: carry on, or go to `found_go_to`, stop, start over (ADR 0026).
        #[serde(default = "carry_on")]
        if_found: IfMissing,
        #[serde(default)]
        found_go_to: u32,
    },
    ReadText {
        #[serde(default)]
        area: Option<Area>,
        look_for: String,
        #[serde(default, rename = "match")]
        matching: TextMatch,
        /// Stay on this step until the text shows (ADR 0021); false = look once.
        #[serde(default)]
        keep_looking: bool,
        #[serde(default)]
        give_up_ms: u64,
        #[serde(default)]
        if_missing: IfMissing,
        #[serde(default = "one")]
        back_steps: u32,
        #[serde(default)]
        go_to: u32,
        #[serde(default = "carry_on")]
        if_found: IfMissing,
        #[serde(default)]
        found_go_to: u32,
    },
    Wait {
        ms: u64,
    },
    /// A mouse click: where, which button, quick or held, how many times (ADR 0019).
    Click {
        #[serde(default)]
        at: ClickAt,
        /// The spot when `at` is `Spot`, in window fractions.
        #[serde(default = "half")]
        x: f32,
        #[serde(default = "half")]
        y: f32,
        #[serde(default)]
        button: MouseButton,
        /// Hold the button down this long; 0 = a quick click.
        #[serde(default)]
        hold_ms: u64,
        #[serde(default = "one")]
        times: u32,
        #[serde(default)]
        gap_ms: u64,
    },
    /// Keyboard and other actions; clicks have their own step.
    Do {
        #[serde(flatten)]
        action: Action,
        #[serde(default = "one")]
        times: u32,
        #[serde(default)]
        gap_ms: u64,
    },
    Luau {
        code: String,
    },
    /// Goes back to card `go_to` (from 0) until the cards from there to here have run
    /// `times` times in all, then carries on (ADR 0027).
    Repeat {
        #[serde(default)]
        go_to: u32,
        #[serde(default = "two")]
        times: u32,
    },
    /// Clicks when a moving marker will stop on the centre of a zone: skill checks
    /// (ADR 0040). Colours are `#RRGGBB`; the areas are thin strips through each.
    TimingClick {
        marker: String,
        marker_area: Area,
        zone: String,
        zone_area: Area,
        #[serde(default = "sixteen")]
        tolerance: u8,
        #[serde(default)]
        button: MouseButton,
    },
    /// Waits frame by frame until a few pixels turn their colours, or change, then goes
    /// on: the quickest look there is (ADR 0046). Exits like a picture step.
    WatchPixels {
        spots: Vec<PixelSpot>,
        /// Wait until they look different from when the card started, not for `color`.
        #[serde(default)]
        change: bool,
        /// One spot is enough; else all of them.
        #[serde(default)]
        any: bool,
        #[serde(default = "sixteen")]
        tolerance: u8,
        /// Give up after this long and do `if_missing`; 0 = never.
        #[serde(default)]
        give_up_ms: u64,
        #[serde(default)]
        if_missing: IfMissing,
        #[serde(default = "one")]
        back_steps: u32,
        #[serde(default)]
        go_to: u32,
        #[serde(default = "carry_on")]
        if_found: IfMissing,
        #[serde(default)]
        found_go_to: u32,
    },
    /// An autoclicker (ADR 0048): clicks a mouse button or presses a key `cps` times a second
    /// until the macro stops, or holds it down with `hold`. A macro with only this step opens
    /// on its own page instead of the editor.
    Spam {
        /// "left", "right", or a key ("E", "Space").
        #[serde(default = "left")]
        target: String,
        #[serde(default = "twenty")]
        cps: u32,
        /// Each gap is up to this many percent shorter or longer, at random.
        #[serde(default)]
        jitter: u8,
        /// The macro ends after this many clicks; 0 = never.
        #[serde(default)]
        stop_after: u32,
        /// Hold it down until the macro stops, no clicking.
        #[serde(default)]
        hold: bool,
    },
    /// Step kinds from a newer version. Not runnable.
    #[serde(other)]
    Unsupported,
}

fn default_similarity() -> f32 {
    0.85
}

/// One pixel a Watch pixels step watches, in window fractions, and its colour (`#RRGGBB`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PixelSpot {
    pub x: f32,
    pub y: f32,
    #[serde(default)]
    pub color: String,
}

fn sixteen() -> u8 {
    16
}

fn left() -> String {
    "left".into()
}

fn twenty() -> u32 {
    20
}

fn two() -> u32 {
    2
}

fn half() -> f32 {
    0.5
}

/// "Go back N cards" (ADR 0022) is "go to card X" now (ADR 0026), so it can point forward
/// too and follow the cards when they move.
fn go_back_is_go_to(steps: &mut [Step]) {
    let mut card = 0u32;
    for s in steps.iter_mut() {
        if matches!(s, Step::Wait { .. }) {
            continue;
        }
        if let Step::FindImage {
            if_missing: m @ IfMissing::Back,
            back_steps,
            go_to,
            ..
        }
        | Step::ReadText {
            if_missing: m @ IfMissing::Back,
            back_steps,
            go_to,
            ..
        } = s
        {
            *m = IfMissing::GoTo;
            *go_to = card.saturating_sub((*back_steps).max(1));
        }
        card += 1;
    }
}

/// Older step formats, local or shared, load as today's: clicks used to be `do` actions
/// (ADR 0019), and "keep looking for N ms" is now "wait until it shows" (ADR 0021).
fn upgrade_steps<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<Step>, D::Error> {
    Vec::<serde_json::Value>::deserialize(d)?
        .into_iter()
        .map(|v| serde_json::from_value(upgrade_step(v)).map_err(serde::de::Error::custom))
        .collect()
}

fn upgrade_step(mut v: serde_json::Value) -> serde_json::Value {
    let Some(o) = v.as_object_mut() else {
        return v;
    };
    let kind = o.get("kind").and_then(serde_json::Value::as_str);
    if matches!(kind, Some("find_image" | "read_text")) {
        if let Some(ms) = o.remove("wait_ms") {
            let keep = ms.as_u64().unwrap_or(0) > 0;
            o.entry("keep_looking").or_insert(keep.into());
        }
        return v;
    }
    if kind != Some("do") {
        return v;
    }
    let (at, button) = match o.get("action").and_then(serde_json::Value::as_str) {
        Some("left_click" | "hold_click") => ("mouse", "left"),
        Some("right_click") => ("mouse", "right"),
        Some("click_match") => ("picture", "left"),
        Some("click_at") => ("spot", "left"),
        _ => return v,
    };
    o.remove("action");
    o.insert("kind".into(), "click".into());
    o.insert("at".into(), at.into());
    o.insert("button".into(), button.into());
    if let Some(ms) = o.remove("ms") {
        o.insert("hold_ms".into(), ms);
    }
    v
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    PressKey {
        key: String,
    },
    TypeText {
        text: String,
        /// Send it as Unicode text instead of real key presses. Text types any character
        /// but games that read keys directly (ARK) misread it; key presses work there.
        #[serde(default)]
        as_text: bool,
    },
    RunMacro {
        name: String,
    },
    /// An installed plugin's action (ADR 0035): `discord.mute()`. `to` none flips a switch.
    Plugin {
        plugin: String,
        /// Not `action`: that's this enum's tag.
        plugin_action: String,
        #[serde(default)]
        to: Option<bool>,
        /// For actions that take a number or text; passed instead of `to`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        value: Option<serde_json::Value>,
    },
}

impl Step {
    /// A quick left click wherever the mouse is.
    pub fn click() -> Self {
        Step::Click {
            at: ClickAt::Mouse,
            x: 0.5,
            y: 0.5,
            button: MouseButton::Left,
            hold_ms: 0,
            times: 1,
            gap_ms: 0,
        }
    }

    pub fn act(action: Action) -> Self {
        Step::Do {
            action,
            times: 1,
            gap_ms: 0,
        }
    }
}

impl Macro {
    /// Whether a step or the code uses picture `name` (code names it in quotes).
    pub fn uses_picture(&self, name: &str) -> bool {
        let quoted = |code: &str| {
            code.contains(&format!("\"{name}\"")) || code.contains(&format!("'{name}'"))
        };
        self.steps.iter().any(|s| match s {
            Step::FindImage { template, .. } => template == name,
            Step::Luau { code } => quoted(code),
            _ => false,
        }) || (self.code_manual && self.code.as_deref().is_some_and(quoted))
    }

    /// Renames picture `from` to `to` in its list, its sizes, the steps and the code. The
    /// file itself is the storage's job.
    pub fn rename_picture(&mut self, from: &str, to: &str) {
        let swap = |code: &mut String| {
            *code = code
                .replace(&format!("\"{from}\""), &format!("\"{to}\""))
                .replace(&format!("'{from}'"), &format!("'{to}'"));
        };
        for s in &mut self.steps {
            match s {
                Step::FindImage { template, .. } if template == from => *template = to.to_owned(),
                Step::Luau { code } => swap(code),
                _ => {}
            }
        }
        if let Some(code) = &mut self.code {
            swap(code);
        }
        for a in &mut self.assets {
            if a == from {
                *a = to.to_owned();
            }
        }
        if let Some(info) = self.asset_info.remove(from) {
            self.asset_info.insert(to.to_owned(), info);
        }
    }

    /// A new, disabled macro: Ctrl+Alt+C toggles a left click, then 80 ms, again and again.
    pub fn new(name: &str) -> Self {
        let mut m = Self {
            id: uuid::Uuid::new_v4().to_string(),
            name: name.to_owned(),
            version: 1,
            enabled: false,
            // Empty: not on a key yet (ADR 0008), no steps.
            trigger: Trigger::Hotkey {
                keys: String::new(),
                mode: HotkeyMode::Toggle,
            },
            window: None,
            steps: Vec::new(),
            code: None,
            code_manual: false,
            assets: Vec::new(),
            asset_info: BTreeMap::new(),
            permissions: Vec::new(),
            light: None,
            plugin_key: None,
            sends: None,
            folder: None,
            in_folder: None,
            wait_random_ms: 0,
            clicker: false,
        };
        m.derive_permissions();
        m
    }

    /// Permissions are derived from the steps, never set by hand (shown before install).
    pub fn derive_permissions(&mut self) {
        let mut p = Vec::new();
        let any = |f: fn(&Step) -> bool| self.steps.iter().any(f);
        if self.code_manual
            || self.sends.is_some()
            || self.folder.is_some()
            || any(|s| {
                matches!(
                    s,
                    Step::Click { .. }
                        | Step::Do { .. }
                        | Step::Luau { .. }
                        | Step::TimingClick { .. }
                        | Step::Spam { .. }
                )
            })
        {
            p.push("input");
        }
        if self.code_manual
            || any(|s| {
                matches!(
                    s,
                    Step::FindImage { .. }
                        | Step::ReadText { .. }
                        | Step::Luau { .. }
                        | Step::TimingClick { .. }
                        | Step::WatchPixels { .. }
                )
            })
        {
            p.push("screen");
        }
        if self.light.is_some() || self.code_manual || any(|s| matches!(s, Step::Luau { .. })) {
            p.push("lighting");
        }
        // Code can call any installed plugin's actions (`discord.mute()`, ADR 0034).
        let plugin_step = |s: &Step| {
            matches!(
                s,
                Step::Luau { .. }
                    | Step::Do {
                        action: Action::Plugin { .. },
                        ..
                    }
            )
        };
        if self.code_manual || self.plugin_key.is_some() || self.steps.iter().any(plugin_step) {
            p.push("plugins");
        }
        self.permissions = p.into_iter().map(str::to_owned).collect();
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn only_a_lone_autoclick_step_can_hide_as_an_autoclicker() {
        let file = |steps: &str, code: &str| {
            serde_json::from_str::<Macro>(&format!(
                r#"{{ "id": "c", "name": "c", "trigger": {{ "kind": "hotkey", "keys": "F7", "mode": "toggle" }},
                     "clicker": true, "steps": [{steps}]{code} }}"#
            ))
            .unwrap()
            .clicker
        };
        let spam = r#"{ "kind": "spam", "target": "left" }"#;
        assert!(file(spam, ""));
        assert!(!file(
            &format!(r#"{spam}, {{ "kind": "luau", "code": "x()" }}"#),
            ""
        ));
        assert!(!file(spam, r#", "code": "x()", "code_manual": true"#));
        assert!(!file(r#"{ "kind": "luau", "code": "x()" }"#, ""));
    }
    use super::*;
    use vision::area::Preset;

    #[test]
    fn pictures_rename_everywhere_and_know_when_used() {
        let mut m = Macro::new("Pics");
        m.steps = vec![
            Step::FindImage {
                template: "a.png".into(),
                similarity: 0.85,
                area: None,
                keep_looking: false,
                give_up_ms: 0,
                if_missing: IfMissing::Restart,
                back_steps: 1,
                go_to: 0,
                if_found: IfMissing::Continue,
                found_go_to: 0,
            },
            Step::Luau {
                code: "find_image(\"b.png\")".into(),
            },
        ];
        m.assets = vec!["a.png".into(), "b.png".into(), "c.png".into()];
        m.asset_info.insert(
            "b.png".into(),
            AssetInfo {
                window_w: 10,
                window_h: 20,
            },
        );
        assert!(m.uses_picture("a.png") && m.uses_picture("b.png"));
        assert!(!m.uses_picture("c.png"), "on the list but no step uses it");

        m.rename_picture("b.png", "boss.png");
        assert!(m.uses_picture("boss.png") && !m.uses_picture("b.png"));
        assert_eq!(m.assets, ["a.png", "boss.png", "c.png"]);
        assert_eq!(m.asset_info["boss.png"].window_h, 20);
        assert!(matches!(&m.steps[1], Step::Luau { code } if code == "find_image(\"boss.png\")"));
    }

    #[test]
    fn phase1_file_still_loads() {
        let json = r#"{
          "id": "a1", "name": "Auto-click", "version": 3, "enabled": true,
          "trigger": { "kind": "hotkey", "keys": "Ctrl+Alt+C", "mode": "toggle" },
          "window": { "match": "process", "value": "RobloxPlayerBeta.exe" },
          "loop": { "every_ms": 80 },
          "steps": [ { "kind": "do", "action": "left_click" }, { "kind": "check", "if_yes": "x" } ],
          "code": null, "code_manual": false, "assets": [], "permissions": ["input"]
        }"#;
        let m: Macro = serde_json::from_str(json).unwrap();
        assert_eq!(m.steps[0], Step::click());
        assert_eq!(m.steps[1], Step::Unsupported);
    }

    #[test]
    fn repeat_every_becomes_an_end_wait_and_time_limits_become_wait_until_found() {
        let json = |mode: &str| {
            format!(
                r#"{{ "id": "a", "name": "Fish", "loop": {{ "every_ms": 400 }},
                  "trigger": {{ "kind": "hotkey", "keys": "F6", "mode": "{mode}" }},
                  "steps": [
                    {{ "kind": "find_image", "template": "b.png", "wait_ms": 3000 }},
                    {{ "kind": "read_text", "look_for": "x", "wait_ms": 0 }}
                  ] }}"#
            )
        };
        let m: Macro = serde_json::from_str(&json("toggle")).unwrap();
        assert!(matches!(
            m.steps[0],
            Step::FindImage {
                keep_looking: true,
                ..
            }
        ));
        assert!(matches!(
            m.steps[1],
            Step::ReadText {
                keep_looking: false,
                ..
            }
        ));
        assert_eq!(m.steps[2], Step::Wait { ms: 400 });
        // A "once" hotkey never repeated, so it gets no end wait.
        let once: Macro = serde_json::from_str(&json("once")).unwrap();
        assert_eq!(once.steps.len(), 2);
        // And the new format writes no "loop" and no "wait_ms".
        let text = serde_json::to_string(&m).unwrap();
        assert!(
            !text.contains("loop") && !text.contains("wait_ms"),
            "{text}"
        );
    }

    #[test]
    fn old_click_actions_load_as_click_steps() {
        let json = r#"{
          "id": "a1", "name": "Fish", "trigger": { "kind": "always" },
          "steps": [
            { "kind": "do", "action": "left_click", "times": 14, "gap_ms": 20 },
            { "kind": "do", "action": "right_click" },
            { "kind": "do", "action": "click_match" },
            { "kind": "do", "action": "click_at", "x": 0.25, "y": 0.75 },
            { "kind": "do", "action": "hold_click", "ms": 1100 },
            { "kind": "do", "action": "press_key", "key": "E" }
          ]
        }"#;
        let m: Macro = serde_json::from_str(json).unwrap();
        let click = |at, x, y, button, hold_ms, times, gap_ms| Step::Click {
            at,
            x,
            y,
            button,
            hold_ms,
            times,
            gap_ms,
        };
        use ClickAt::{Mouse, Picture, Spot};
        use MouseButton::{Left, Right};
        assert_eq!(
            m.steps,
            [
                click(Mouse, 0.5, 0.5, Left, 0, 14, 20),
                click(Mouse, 0.5, 0.5, Right, 0, 1, 0),
                click(Picture, 0.5, 0.5, Left, 0, 1, 0),
                click(Spot, 0.25, 0.75, Left, 0, 1, 0),
                click(Mouse, 0.5, 0.5, Left, 1100, 1, 0),
                Step::act(Action::PressKey { key: "E".into() }),
            ]
        );
    }

    #[test]
    fn phase2_steps_round_trip() {
        let json = r#"[
          { "kind": "watch_area", "area": "middle" },
          { "kind": "find_image", "template": "bobber.png", "similarity": 0.8, "keep_looking": true },
          { "kind": "read_text", "area": {"x":0.3,"y":0.76,"w":0.32,"h":0.1}, "look_for": "fast",
            "match": "contains", "keep_looking": true, "if_missing": "restart" },
          { "kind": "click", "times": 14, "gap_ms": 20 },
          { "kind": "click", "at": "spot", "x": 0.5, "y": 0.9, "button": "right", "hold_ms": 300 },
          { "kind": "wait", "ms": 3500 },
          { "kind": "luau", "code": "notify('hi')" }
        ]"#;
        let steps: Vec<Step> = serde_json::from_str(json).unwrap();
        assert_eq!(
            steps[0],
            Step::WatchArea {
                area: Area::Preset(Preset::Middle)
            }
        );
        assert!(matches!(
            steps[1],
            Step::FindImage {
                if_missing: IfMissing::Restart,
                ..
            }
        ));
        assert_eq!(
            steps[3],
            Step::Click {
                at: ClickAt::Mouse,
                x: 0.5,
                y: 0.5,
                button: MouseButton::Left,
                hold_ms: 0,
                times: 14,
                gap_ms: 20
            }
        );
        let back: Vec<Step> =
            serde_json::from_str(&serde_json::to_string(&steps).unwrap()).unwrap();
        assert_eq!(back, steps);
    }

    #[test]
    fn an_old_light_with_a_key_keeps_only_its_colour() {
        let m: Macro = serde_json::from_str(
            r##"{ "id": "a", "name": "x", "trigger": { "kind": "always" },
              "light": { "key": "G1", "color": "#FF0000" } }"##,
        )
        .unwrap();
        assert_eq!(m.light.map(|l| l.color).as_deref(), Some("#FF0000"));
        // Nothing started "always" macros: it loads as not on a key, shown as off.
        assert_eq!(
            m.trigger,
            Trigger::Hotkey {
                keys: String::new(),
                mode: HotkeyMode::Toggle
            }
        );
    }

    #[test]
    fn go_back_loads_as_go_to_that_card() {
        let json = r#"{
          "id": "b1", "name": "Redo", "trigger": { "kind": "hotkey", "keys": "F6", "mode": "toggle" },
          "steps": [
            { "kind": "click" }, { "kind": "wait", "ms": 50 }, { "kind": "click" },
            { "kind": "read_text", "look_for": "ok", "if_missing": "back", "back_steps": 2 },
            { "kind": "find_image", "template": "a.png", "if_missing": "back", "back_steps": 9 }
          ]
        }"#;
        let m: Macro = serde_json::from_str(json).unwrap();
        let to = |i: usize| match &m.steps[i] {
            Step::ReadText {
                if_missing,
                go_to,
                if_found,
                ..
            }
            | Step::FindImage {
                if_missing,
                go_to,
                if_found,
                ..
            } => (*if_missing, *go_to, *if_found),
            _ => unreachable!(),
        };
        // Card 2 (from 0) going back 2 lands on card 0; too far back stops at the first.
        assert_eq!(to(3), (IfMissing::GoTo, 0, IfMissing::Continue));
        assert_eq!(to(4), (IfMissing::GoTo, 0, IfMissing::Continue));
    }

    #[test]
    fn folders_and_slots_round_trip_and_old_files_have_none() {
        let old: Macro = serde_json::from_str(
            r#"{ "id": "a", "name": "A", "trigger": { "kind": "hotkey", "keys": "F6", "mode": "toggle" } }"#,
        )
        .unwrap();
        assert_eq!((old.folder.as_ref(), old.in_folder.as_ref()), (None, None));
        assert!(!serde_json::to_string(&old).unwrap().contains("folder"));
        let mut m = Macro::new("Stream");
        m.folder = Some(Folder {
            name: "Stream".into(),
        });
        m.in_folder = Some("f".into());
        let back: Macro = serde_json::from_str(&serde_json::to_string(&m).unwrap()).unwrap();
        assert_eq!(back, m);
        m.derive_permissions();
        assert_eq!(m.permissions, ["input"]);
    }

    #[test]
    fn permissions_follow_the_steps() {
        let mut m = Macro::new("x");
        assert!(m.permissions.is_empty());
        assert!(m.steps.is_empty());
        m.steps.push(Step::click());
        m.steps.push(Step::ReadText {
            area: None,
            look_for: "Caught".into(),
            matching: TextMatch::Contains,
            keep_looking: false,
            give_up_ms: 0,
            if_missing: IfMissing::Restart,
            back_steps: 1,
            go_to: 0,
            if_found: IfMissing::Continue,
            found_go_to: 0,
        });
        m.derive_permissions();
        assert_eq!(m.permissions, vec!["input", "screen"]);
        m.light = Some(Light {
            color: "#2B59FF".into(),
            pulse: None,
        });
        m.derive_permissions();
        assert_eq!(m.permissions, vec!["input", "screen", "lighting"]);
        m.code_manual = true;
        m.derive_permissions();
        assert_eq!(
            m.permissions,
            vec!["input", "screen", "lighting", "plugins"]
        );
    }
}
