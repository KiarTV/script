//! The macro model from PLAN.md §4. A macro is data; this is its file format.
use serde::{Deserialize, Serialize};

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
    #[serde(default)]
    pub permissions: Vec<String>,
}

fn one() -> u32 {
    1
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Step {
    Do {
        #[serde(flatten)]
        action: Action,
    },
    /// Step kinds that arrive in later phases (vision, Luau). Not runnable yet.
    #[serde(other)]
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    LeftClick,
    RightClick,
    PressKey { key: String },
    TypeText { text: String },
    RunMacro { name: String },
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
            steps: vec![Step::Do {
                action: Action::LeftClick,
            }],
            code: None,
            code_manual: false,
            assets: Vec::new(),
            permissions: Vec::new(),
        };
        m.derive_permissions();
        m
    }

    /// Permissions are derived from the steps, never set by hand (shown before install).
    pub fn derive_permissions(&mut self) {
        let uses_input = self.steps.iter().any(|s| matches!(s, Step::Do { .. }));
        self.permissions = if uses_input {
            vec!["input".to_owned()]
        } else {
            Vec::new()
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plan_example_shape_round_trips() {
        let json = r#"{
          "id": "a1", "name": "Auto-click", "version": 3, "enabled": true,
          "trigger": { "kind": "hotkey", "keys": "Ctrl+Alt+C", "mode": "toggle" },
          "window": { "match": "process", "value": "RobloxPlayerBeta.exe" },
          "loop": { "every_ms": 80 },
          "steps": [
            { "kind": "do", "action": "left_click" },
            { "kind": "do", "action": "press_key", "key": "F" },
            { "kind": "find_image", "template": "bobber.png" }
          ],
          "code": null, "code_manual": false, "assets": [], "permissions": ["input"]
        }"#;
        let m: Macro = serde_json::from_str(json).unwrap();
        assert_eq!(m.repeat, Some(Repeat { every_ms: 80 }));
        assert_eq!(
            m.steps[1],
            Step::Do {
                action: Action::PressKey { key: "F".into() }
            }
        );
        assert_eq!(m.steps[2], Step::Unsupported);
        let back: Macro = serde_json::from_str(&serde_json::to_string(&m).unwrap()).unwrap();
        assert_eq!(back, m);
    }

    #[test]
    fn new_macro_needs_input_permission() {
        assert_eq!(Macro::new("x").permissions, vec!["input"]);
    }
}
