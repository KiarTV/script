//! Steps → Luau text (PLAN.md §4/§5). Phase 1 only shows this read-only; Phase 2 moves
//! it into `crates/script` and runs it.
use crate::model::{Action, HotkeyMode, Macro, Step, Trigger};
use std::fmt::Write;

pub fn generate(m: &Macro) -> String {
    let mut out = format!("-- {}\n", m.name);
    if let Some(w) = &m.window {
        let _ = writeln!(out, "-- only while {} is in front", w.value);
    }

    let mut body = String::new();
    for step in &m.steps {
        let line = match step {
            Step::Do { action } => match action {
                Action::LeftClick => "mouse.left_click()".to_owned(),
                Action::RightClick => "mouse.right_click()".to_owned(),
                Action::PressKey { key } => format!("key.press({})", lua_str(key)),
                Action::TypeText { text } => format!("type_text({})", lua_str(text)),
                Action::RunMacro { name } => format!("run_macro({})", lua_str(name)),
            },
            Step::Unsupported => "-- (step not supported yet)".to_owned(),
        };
        body.push_str(&line);
        body.push('\n');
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

fn indent(text: &str) -> String {
    text.lines().map(|l| format!("  {l}\n")).collect()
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
mod tests {
    use super::*;

    #[test]
    fn auto_click_matches_the_mockup() {
        let m = Macro::new("Auto-click");
        assert_eq!(
            generate(&m),
            "-- Auto-click\ntoggle_with(\"Ctrl+Alt+C\", function()\n  every_ms(80, function()\n    mouse.left_click()\n  end)\nend)\n"
        );
    }

    #[test]
    fn strings_cannot_break_out() {
        assert_eq!(lua_str("a\"b\\c\nd"), "\"a\\\"b\\\\c\\nd\"");
        assert_eq!(lua_str("\u{7}"), "\"\\u{7}\"");
    }
}
