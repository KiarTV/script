//! The macro model from PLAN.md §4, with the Phase 2 step changes from ADR 0004.
//! A macro is data; this is its file format.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
pub use vision::Area;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Macro {
    pub id: String,
    pub name: String,
    #[serde(default = "one")]
    pub version: u32,
    #[serde(default)]
    pub enabled: bool,
    pub trigger: Trigger,
    #[serde(default)]
    pub window: Option<WindowFilter>,
    #[serde(default, rename = "loop")]
    pub repeat: Option<Repeat>,
    #[serde(default)]
    pub steps: Vec<Step>,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub code_manual: bool,
    #[serde(default)]
    pub assets: Vec<String>,
    /// Window size each template was captured at, so it can be scaled (ADR 0004).
    #[serde(default)]
    pub asset_info: BTreeMap<String, AssetInfo>,
    #[serde(default)]
    pub permissions: Vec<String>,
    /// Keyboard key lit while the macro runs (Phase 3). None = no light.
    #[serde(default)]
    pub light: Option<Light>,
}

/// A key on an RGB keyboard and its colour, e.g. `G1` and `#2B59FF`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Light {
    pub key: String,
    pub color: String,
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
    Hotkey { keys: String, mode: HotkeyMode },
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Repeat {
    pub every_ms: u64,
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
        /// Keep looking up to this long (0 = look once).
        #[serde(default)]
        wait_ms: u64,
        #[serde(default)]
        if_missing: IfMissing,
    },
    ReadText {
        #[serde(default)]
        area: Option<Area>,
        look_for: String,
        #[serde(default, rename = "match")]
        matching: TextMatch,
        #[serde(default)]
        wait_ms: u64,
        #[serde(default)]
        if_missing: IfMissing,
    },
    Wait {
        ms: u64,
    },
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
    /// Step kinds from a newer version. Not runnable.
    #[serde(other)]
    Unsupported,
}

fn default_similarity() -> f32 {
    0.85
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    LeftClick,
    RightClick,
    /// Click the centre of the last found picture.
    ClickMatch,
    /// Click a point given in window fractions.
    ClickAt {
        x: f32,
        y: f32,
    },
    /// Hold the left button this long (a fishing cast).
    HoldClick {
        ms: u64,
    },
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
}

impl Step {
    pub fn act(action: Action) -> Self {
        Step::Do {
            action,
            times: 1,
            gap_ms: 0,
        }
    }
}

impl Macro {
    /// A new, disabled macro: Ctrl+Alt+C toggles a left click every 80 ms.
    pub fn new(name: &str) -> Self {
        let mut m = Self {
            id: uuid::Uuid::new_v4().to_string(),
            name: name.to_owned(),
            version: 1,
            enabled: false,
            trigger: Trigger::Hotkey {
                keys: "Ctrl+Alt+C".to_owned(),
                mode: HotkeyMode::Toggle,
            },
            window: None,
            repeat: Some(Repeat { every_ms: 80 }),
            steps: vec![Step::act(Action::LeftClick)],
            code: None,
            code_manual: false,
            assets: Vec::new(),
            asset_info: BTreeMap::new(),
            permissions: Vec::new(),
            light: None,
        };
        m.derive_permissions();
        m
    }

    /// Permissions are derived from the steps, never set by hand (shown before install).
    pub fn derive_permissions(&mut self) {
        let mut p = Vec::new();
        let any = |f: fn(&Step) -> bool| self.steps.iter().any(f);
        if self.code_manual || any(|s| matches!(s, Step::Do { .. } | Step::Luau { .. })) {
            p.push("input");
        }
        if self.code_manual
            || any(|s| {
                matches!(
                    s,
                    Step::FindImage { .. } | Step::ReadText { .. } | Step::Luau { .. }
                )
            })
        {
            p.push("screen");
        }
        if self.light.is_some() || self.code_manual || any(|s| matches!(s, Step::Luau { .. })) {
            p.push("lighting");
        }
        self.permissions = p.into_iter().map(str::to_owned).collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vision::area::Preset;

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
        assert_eq!(m.steps[0], Step::act(Action::LeftClick));
        assert_eq!(m.steps[1], Step::Unsupported);
    }

    #[test]
    fn phase2_steps_round_trip() {
        let json = r#"[
          { "kind": "watch_area", "area": "middle" },
          { "kind": "find_image", "template": "bobber.png", "similarity": 0.8, "wait_ms": 2000 },
          { "kind": "read_text", "area": {"x":0.3,"y":0.76,"w":0.32,"h":0.1}, "look_for": "fast",
            "match": "contains", "wait_ms": 25000, "if_missing": "restart" },
          { "kind": "do", "action": "left_click", "times": 14, "gap_ms": 20 },
          { "kind": "do", "action": "click_at", "x": 0.5, "y": 0.9 },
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
            Step::Do {
                action: Action::LeftClick,
                times: 14,
                gap_ms: 20
            }
        );
        let back: Vec<Step> =
            serde_json::from_str(&serde_json::to_string(&steps).unwrap()).unwrap();
        assert_eq!(back, steps);
    }

    #[test]
    fn permissions_follow_the_steps() {
        let mut m = Macro::new("x");
        assert_eq!(m.permissions, vec!["input"]);
        m.steps.push(Step::ReadText {
            area: None,
            look_for: "Caught".into(),
            matching: TextMatch::Contains,
            wait_ms: 0,
            if_missing: IfMissing::Restart,
        });
        m.derive_permissions();
        assert_eq!(m.permissions, vec!["input", "screen"]);
        m.light = Some(Light {
            key: "G1".into(),
            color: "#2B59FF".into(),
        });
        m.derive_permissions();
        assert_eq!(m.permissions, vec!["input", "screen", "lighting"]);
    }
}
