//! Steps → Luau (PLAN.md §4/§5, ADR 0004). The generated code is what actually runs, and
//! what the Code tab shows, so it should read like something a person would write.
use crate::model::{Action, Area, HotkeyMode, IfMissing, Macro, Step, TextMatch, Trigger};
use std::fmt::Write;

pub fn generate(m: &Macro) -> String {
    let mut out = format!("-- {}\n", m.name);
    if let Some(w) = &m.window {
        let _ = writeln!(out, "-- only while {} is in front", w.value);
    }
    let needs = |f: fn(&Step) -> bool| m.steps.iter().any(f);
    if needs(|s| matches!(s, Step::FindImage { wait_ms: 1.., .. })) {
        out.push_str(HELPER_IMAGE);
    }
    if needs(|s| matches!(s, Step::ReadText { wait_ms: 1.., .. })) {
        out.push_str(HELPER_TEXT);
    }

    let mut body = String::new();
    let uses_area = needs(|s| {
        matches!(
            s,
            Step::WatchArea { .. } | Step::FindImage { .. } | Step::ReadText { .. }
        )
    });
    if uses_area {
        body.push_str("local watch = area(\"whole_screen\")\n");
    }
    if needs(|s| {
        matches!(
            s,
            Step::FindImage { .. }
                | Step::Do {
                    action: Action::ClickMatch,
                    ..
                }
        )
    }) {
        body.push_str("local hit = nil\n");
    }
    for step in &m.steps {
        step_code(step, &mut body);
    }
    if let Some(r) = m.repeat {
        body = format!(
            "every_ms({}, function()\n{}end)\n",
            r.every_ms,
            indent(&body)
        );
    }

    match &m.trigger {
        Trigger::Hotkey {
            keys,
            mode: HotkeyMode::Toggle,
        } => {
            let _ = write!(
                out,
                "toggle_with({}, function()\n{}end)\n",
                lua_str(keys),
                indent(&body)
            );
        }
        Trigger::Hotkey {
            keys,
            mode: HotkeyMode::Hold,
        } => {
            let _ = write!(out, "-- runs while {keys} is held\n{body}");
        }
        Trigger::Hotkey {
            keys,
            mode: HotkeyMode::Once,
        } => {
            let _ = write!(out, "-- runs once each time {keys} is pressed\n{body}");
        }
        Trigger::ScreenWatch | Trigger::Always => out.push_str(&body),
    }
    out
}

// "Keep looking" helpers re-check every 80 ms, like fish_macro.py's POLL.
const HELPER_IMAGE: &str = "
local function look_for_image(name, opts, ms)
  local found = find_image(name, opts)
  local waited = 0
  while not found and waited < ms do
    wait(80)
    waited += 80
    found = find_image(name, opts)
  end
  return found
end
";

const HELPER_TEXT: &str = "
local function look_for_text(where, test, ms)
  local seen = test(read_text(where))
  local waited = 0
  while not seen and waited < ms do
    wait(80)
    waited += 80
    seen = test(read_text(where))
  end
  return seen
end
";

fn step_code(step: &Step, out: &mut String) {
    match step {
        Step::WatchArea { area } => {
            let _ = writeln!(out, "watch = {}", area_expr(area));
        }
        Step::FindImage {
            template,
            similarity,
            area,
            wait_ms,
            if_missing,
        } => {
            let opts = format!(
                "{{ area = {}, similarity = {similarity:.2} }}",
                area.as_ref().map_or("watch".to_owned(), area_expr)
            );
            if *wait_ms > 0 {
                let _ = writeln!(
                    out,
                    "hit = look_for_image({}, {opts}, {wait_ms})",
                    lua_str(template)
                );
            } else {
                let _ = writeln!(out, "hit = find_image({}, {opts})", lua_str(template));
            }
            missing(out, "not hit", *if_missing);
        }
        Step::ReadText {
            area,
            look_for,
            matching,
            wait_ms,
            if_missing,
        } => {
            let method = match matching {
                TextMatch::Contains => "contains",
                TextMatch::Exactly => "equals",
            };
            let place = area.as_ref().map_or("watch".to_owned(), area_expr);
            let test = format!("text:{method}({})", lua_str(look_for));
            if *wait_ms > 0 {
                let _ = writeln!(
                    out,
                    "local seen = look_for_text({place}, function(text) return {test} end, {wait_ms})"
                );
            } else {
                let _ = writeln!(
                    out,
                    "local seen = read_text({place}):{method}({})",
                    lua_str(look_for)
                );
            }
            missing(out, "not seen", *if_missing);
        }
        Step::Wait { ms } => {
            let _ = writeln!(out, "wait({ms})");
        }
        Step::Do {
            action,
            times,
            gap_ms,
        } => {
            let line = action_code(action);
            if *times > 1 {
                let gap = if *gap_ms > 0 {
                    format!("\n  wait({gap_ms})")
                } else {
                    String::new()
                };
                let _ = writeln!(out, "for i = 1, {times} do\n  {line}{gap}\nend");
            } else {
                out.push_str(&line);
                out.push('\n');
            }
        }
        Step::Luau { code } => {
            out.push_str(code.trim_end());
            out.push('\n');
        }
        Step::Unsupported => out.push_str("-- (this step needs a newer version)\n"),
    }
}

fn missing(out: &mut String, cond: &str, if_missing: IfMissing) {
    match if_missing {
        IfMissing::Restart => {
            let _ = writeln!(out, "if {cond} then return end");
        }
        IfMissing::Stop => {
            let _ = writeln!(out, "if {cond} then stop() end");
        }
        IfMissing::Continue => {}
    }
}

fn action_code(a: &Action) -> String {
    match a {
        Action::LeftClick => "mouse.left_click()".to_owned(),
        Action::RightClick => "mouse.right_click()".to_owned(),
        Action::ClickMatch => "if hit then click(hit) end".to_owned(),
        Action::ClickAt { x, y } => format!("click({{ x = {x:.3}, y = {y:.3} }})"),
        Action::HoldClick { ms } => format!("mouse.down()\nwait({ms})\nmouse.up()"),
        Action::PressKey { key } => format!("key.press({})", lua_str(key)),
        Action::TypeText {
            text,
            as_text: false,
        } => format!("type_text({})", lua_str(text)),
        Action::TypeText {
            text,
            as_text: true,
        } => format!("type_text({}, \"text\")", lua_str(text)),
        Action::RunMacro { name } => format!("run_macro({})", lua_str(name)),
    }
}

fn area_expr(a: &Area) -> String {
    match a {
        Area::Preset(p) => {
            let name = serde_json::to_value(p)
                .ok()
                .and_then(|v| v.as_str().map(str::to_owned))
                .unwrap_or_default();
            format!("area({})", lua_str(&name))
        }
        Area::Rect { x, y, w, h } => {
            format!("area({{ x = {x:.3}, y = {y:.3}, w = {w:.3}, h = {h:.3} }})")
        }
    }
}

fn indent(text: &str) -> String {
    text.lines()
        .map(|l| {
            if l.is_empty() {
                "\n".to_owned()
            } else {
                format!("  {l}\n")
            }
        })
        .collect()
}

/// A Luau string literal. Escapes everything that could end the string or the line.
fn lua_str(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            c if c.is_control() => {
                let _ = write!(out, "\\u{{{:x}}}", u32::from(c));
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::model::{Repeat, Step};
    use vision::area::Preset;

    #[test]
    fn auto_click_matches_the_mockup() {
        let m = Macro::new("Auto-click");
        assert_eq!(
            generate(&m),
            "-- Auto-click\ntoggle_with(\"Ctrl+Alt+C\", function()\n  every_ms(80, function()\n    mouse.left_click()\n  end)\nend)\n"
        );
    }

    #[test]
    fn type_text_says_text_only_when_asked() {
        let typed = |as_text| {
            action_code(&Action::TypeText {
                text: "gg".into(),
                as_text,
            })
        };
        assert_eq!(typed(false), "type_text(\"gg\")");
        assert_eq!(typed(true), "type_text(\"gg\", \"text\")");
        // Macros saved before the choice existed load as key presses.
        let old: Action = serde_json::from_str(r#"{"action":"type_text","text":"gg"}"#).unwrap();
        assert_eq!(
            old,
            Action::TypeText {
                text: "gg".into(),
                as_text: false
            }
        );
    }

    /// The core of fish_macro.py as steps (ADR 0004).
    pub(crate) fn auto_fish() -> Macro {
        let mut m = Macro::new("Auto-fish");
        m.trigger = Trigger::Hotkey {
            keys: "F6".into(),
            mode: HotkeyMode::Toggle,
        };
        m.repeat = Some(Repeat { every_ms: 100 });
        let reel = Area::Rect {
            x: 0.30,
            y: 0.76,
            w: 0.32,
            h: 0.10,
        };
        m.steps = vec![
            Step::WatchArea {
                area: Area::Preset(Preset::WholeScreen),
            },
            Step::FindImage {
                template: "hold_to_cast.png".into(),
                similarity: 0.8,
                area: None,
                wait_ms: 2000,
                if_missing: IfMissing::Restart,
            },
            Step::act(Action::HoldClick { ms: 1100 }),
            Step::ReadText {
                area: Some(reel),
                look_for: "fast".into(),
                matching: TextMatch::Contains,
                wait_ms: 25000,
                if_missing: IfMissing::Restart,
            },
            Step::Do {
                action: Action::LeftClick,
                times: 14,
                gap_ms: 20,
            },
            Step::Wait { ms: 3500 },
        ];
        m
    }

    #[test]
    fn auto_fish_generates_runnable_looking_code() {
        let code = generate(&auto_fish());
        for want in [
            "local function look_for_image(name, opts, ms)",
            "local function look_for_text(where, test, ms)",
            "toggle_with(\"F6\", function()",
            "every_ms(100, function()",
            "watch = area(\"whole_screen\")",
            "hit = look_for_image(\"hold_to_cast.png\", { area = watch, similarity = 0.80 }, 2000)",
            "if not hit then return end",
            "mouse.down()",
            "wait(1100)",
            "local seen = look_for_text(area({ x = 0.300, y = 0.760, w = 0.320, h = 0.100 }), function(text) return text:contains(\"fast\") end, 25000)",
            "for i = 1, 14 do",
            "wait(3500)",
        ] {
            assert!(code.contains(want), "missing {want:?} in:\n{code}");
        }
    }

    #[test]
    fn strings_cannot_break_out() {
        assert_eq!(lua_str("a\"b\\c\nd"), "\"a\\\"b\\\\c\\nd\"");
        assert_eq!(lua_str("\u{7}"), "\"\\u{7}\"");
    }
}
