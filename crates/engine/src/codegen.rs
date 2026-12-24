//! Steps → Luau (PLAN.md §4/§5, ADR 0004). The generated code is what actually runs, and
//! what the Code tab shows, so it should read like something a person would write.
use crate::model::{
    Action, Area, ClickAt, HotkeyMode, IfMissing, Macro, MouseButton, Step, TextMatch, Trigger,
};
use std::fmt::Write;

pub fn generate(m: &Macro) -> String {
    let mut out = format!("-- {}\n", one_line(&m.name));
    if let Some(w) = &m.window {
        let _ = writeln!(out, "-- only while {} is in front", one_line(&w.value));
    }
    let needs = |f: fn(&Step) -> bool| m.steps.iter().any(f);
    // A Code card made with "Turn into code" (ADR 0029) still uses what its step used.
    let in_code = |w: &str| {
        m.steps
            .iter()
            .any(|s| matches!(s, Step::Luau { code } if code.contains(w)))
    };
    if in_code("wait_for_image(")
        || needs(|s| {
            matches!(
                s,
                Step::FindImage {
                    keep_looking: true,
                    ..
                }
            )
        })
    {
        out.push_str(HELPER_IMAGE);
    }
    if in_code("wait_for_text(")
        || needs(|s| {
            matches!(
                s,
                Step::ReadText {
                    keep_looking: true,
                    ..
                }
            )
        })
    {
        out.push_str(HELPER_TEXT);
    }

    let mut body = String::new();
    let uses_area = needs(|s| {
        matches!(
            s,
            Step::WatchArea { .. } | Step::FindImage { .. } | Step::ReadText { .. }
        )
    });
    if uses_area || in_code("watch") {
        body.push_str("local watch = area(\"whole_screen\")\n");
    }
    if in_code("hit")
        || needs(|s| {
            matches!(
                s,
                Step::FindImage { .. }
                    | Step::Click {
                        at: ClickAt::Picture,
                        ..
                    }
            )
        })
    {
        body.push_str("local hit = nil\n");
    }
    if m.steps.iter().any(jumps) {
        // A step can send the run to another one (ADR 0022, 0026): number the steps.
        // Each Repeat counts its rounds in `r<step>`, from 0 on every pass (ADR 0027).
        for (i, s) in m.steps.iter().enumerate() {
            if matches!(s, Step::Repeat { .. }) {
                let _ = writeln!(body, "local r{} = 0", i + 1);
            }
        }
        let mut states = String::new();
        for (i, step) in m.steps.iter().enumerate() {
            let mut code = mark(&m.steps, i);
            macro_step_code(m, step, targets(&m.steps, i), &mut code);
            let word = if i == 0 { "if" } else { "elseif" };
            let _ = write!(states, "{word} at == {} then\n{}", i + 1, indent(&code));
        }
        states.push_str("end\nat += 1\n");
        let _ = write!(
            body,
            "local at = 1\nwhile at <= {} do\n{}end\n",
            m.steps.len(),
            indent(&states)
        );
    } else {
        for (i, step) in m.steps.iter().enumerate() {
            body.push_str(&mark(&m.steps, i));
            macro_step_code(m, step, Targets::default(), &mut body);
        }
    }
    let once = matches!(
        m.trigger,
        Trigger::Hotkey {
            mode: HotkeyMode::Once,
            ..
        }
    );
    if !once {
        body = format!("forever(function()\n{}end)\n", indent(&body));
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

// "Wait until it shows" helpers re-check every 80 ms, like fish_macro.py's POLL, for as
// long as it takes (ADR 0021) or until `ms` have passed (ADR 0022, timed with `now()` since
// ADR 0028); Stop and the panic key end the wait.
const HELPER_IMAGE: &str = "
local function wait_for_image(name, opts, ms)
  local start = now()
  local found = find_image(name, opts)
  while not found and (not ms or now() - start < ms) do
    wait(80)
    found = find_image(name, opts)
  end
  return found
end
";

const HELPER_TEXT: &str = "
local function wait_for_text(where, test, ms)
  local start = now()
  while not test(read_text(where)) do
    if ms and now() - start >= ms then
      return false
    end
    wait(80)
  end
  return true
end
";

/// `step(n)` before card `n` tells the editor where the run is (ADR 0025). Waits are the
/// lines between cards: they get none.
fn mark(steps: &[Step], i: usize) -> String {
    if matches!(steps[i], Step::Wait { .. }) {
        return String::new();
    }
    let n = steps[..=i]
        .iter()
        .filter(|s| !matches!(s, Step::Wait { .. }))
        .count();
    format!("step({n})\n")
}

/// Whether a step can send the run to another step.
fn jumps(s: &Step) -> bool {
    let to = |t: &IfMissing| matches!(t, IfMissing::Back | IfMissing::GoTo);
    match s {
        Step::FindImage {
            if_missing,
            if_found,
            ..
        }
        | Step::ReadText {
            if_missing,
            if_found,
            ..
        }
        | Step::WatchPixels {
            if_missing,
            if_found,
            ..
        } => to(if_missing) || to(if_found),
        Step::Repeat { .. } => true,
        _ => false,
    }
}

/// Where a step's jumps land: step numbers (from 1) in the numbered loop. A Repeat uses
/// `missing` and `here`, its own number, which names its counter.
#[derive(Default, Clone, Copy)]
struct Targets {
    missing: usize,
    found: usize,
    here: usize,
}

/// The step number (from 1) of card `card` (from 0). Only cards count: a wait is a number
/// on the line between cards. A card that isn't there (removed) is past the end: this
/// pass ends and the next one starts.
fn card_state(steps: &[Step], card: usize) -> usize {
    steps
        .iter()
        .enumerate()
        .filter(|(_, s)| !matches!(s, Step::Wait { .. }))
        .nth(card)
        .map_or(steps.len() + 1, |(j, _)| j + 1)
}

/// Cards before step `i`.
fn cards_before(steps: &[Step], i: usize) -> usize {
    steps[..i]
        .iter()
        .filter(|s| !matches!(s, Step::Wait { .. }))
        .count()
}

fn targets(steps: &[Step], i: usize) -> Targets {
    if let Step::Repeat { go_to, .. } = &steps[i] {
        return Targets {
            missing: card_state(steps, *go_to as usize),
            found: 0,
            here: i + 1,
        };
    }
    let (Step::FindImage {
        if_missing,
        back_steps,
        go_to,
        found_go_to,
        ..
    }
    | Step::ReadText {
        if_missing,
        back_steps,
        go_to,
        found_go_to,
        ..
    }
    | Step::WatchPixels {
        if_missing,
        back_steps,
        go_to,
        found_go_to,
        ..
    }) = &steps[i]
    else {
        return Targets::default();
    };
    let missing = match if_missing {
        IfMissing::Back => cards_before(steps, i).saturating_sub((*back_steps).max(1) as usize),
        _ => *go_to as usize,
    };
    Targets {
        missing: card_state(steps, missing),
        found: card_state(steps, *found_go_to as usize),
        here: i + 1,
    }
}

/// One card's code for "Turn into code" (ADR 0029). Not for cards that jump: their code
/// needs the numbered loop around them.
pub fn card_code(step: &Step) -> String {
    let mut out = String::new();
    step_code(step, Targets::default(), &mut out);
    out
}

/// A step inside its macro: waits get the macro's random extra (ADR 0037).
fn macro_step_code(m: &Macro, step: &Step, to: Targets, out: &mut String) {
    match step {
        Step::Wait { ms } if m.wait_random_ms > 0 => {
            let _ = writeln!(out, "wait({ms}, {{ jitter = {} }})", m.wait_random_ms);
        }
        _ => step_code(step, to, out),
    }
}

fn step_code(step: &Step, to: Targets, out: &mut String) {
    match step {
        Step::WatchArea { area } => {
            let _ = writeln!(out, "watch = {}", area_expr(area));
        }
        Step::FindImage {
            template,
            similarity,
            area,
            keep_looking,
            give_up_ms,
            if_missing,
            if_found,
            ..
        } => {
            let opts = format!(
                "{{ area = {}, similarity = {similarity:.2} }}",
                area.as_ref().map_or("watch".to_owned(), area_expr)
            );
            let name = lua_str(template);
            if !*keep_looking {
                let _ = writeln!(out, "hit = find_image({name}, {opts})");
            } else if *give_up_ms > 0 {
                let _ = writeln!(out, "hit = wait_for_image({name}, {opts}, {give_up_ms})");
            } else {
                let _ = writeln!(out, "hit = wait_for_image({name}, {opts})");
            }
            // Waiting with no time limit always finds it.
            if !*keep_looking || *give_up_ms > 0 {
                then(out, "not hit", *if_missing, to.missing);
            }
            then(out, "hit", *if_found, to.found);
        }
        Step::ReadText {
            area,
            look_for,
            matching,
            keep_looking,
            give_up_ms,
            if_missing,
            if_found,
            ..
        } => {
            let method = match matching {
                TextMatch::Contains => "contains",
                TextMatch::Exactly => "equals",
            };
            let place = area.as_ref().map_or("watch".to_owned(), area_expr);
            let test = format!("text:{method}({})", lua_str(look_for));
            let check = format!("function(text) return {test} end");
            if !*keep_looking {
                let _ = writeln!(
                    out,
                    "local seen = read_text({place}):{method}({})",
                    lua_str(look_for)
                );
            } else if *give_up_ms > 0 {
                let _ = writeln!(
                    out,
                    "local seen = wait_for_text({place}, {check}, {give_up_ms})"
                );
            } else if *if_found != IfMissing::Continue {
                let _ = writeln!(out, "local seen = wait_for_text({place}, {check})");
            } else {
                let _ = writeln!(out, "wait_for_text({place}, {check})");
                return;
            }
            if !*keep_looking || *give_up_ms > 0 {
                then(out, "not seen", *if_missing, to.missing);
            }
            then(out, "seen", *if_found, to.found);
        }
        Step::Wait { ms } => {
            let _ = writeln!(out, "wait({ms})");
        }
        Step::Click {
            at,
            x,
            y,
            button,
            hold_ms,
            times,
            gap_ms,
        } => {
            let once = click_code(*at, *x, *y, *button, *hold_ms);
            let code = repeated(&once, *times, *gap_ms);
            if *at == ClickAt::Picture {
                // Nothing found, nothing to click.
                if code.contains('\n') {
                    let _ = writeln!(out, "if hit then\n{}end", indent(&format!("{code}\n")));
                } else {
                    let _ = writeln!(out, "if hit then {code} end");
                }
            } else {
                let _ = writeln!(out, "{code}");
            }
        }
        Step::Do {
            action,
            times,
            gap_ms,
        } => {
            let _ = writeln!(out, "{}", repeated(&action_code(action), *times, *gap_ms));
        }
        Step::Luau { code } => {
            out.push_str(code.trim_end());
            out.push('\n');
        }
        Step::Repeat { times, .. } => {
            let (r, to) = (format!("r{}", to.here), to.missing);
            // Counted back to 0 when done, so a later pass through here repeats again.
            let _ = writeln!(
                out,
                "{r} += 1\nif {r} < {times} then\n  at = {to}\n  continue\nend\n{r} = 0"
            );
        }
        Step::TimingClick {
            marker,
            marker_area,
            zone,
            zone_area,
            tolerance,
            button,
        } => {
            let (Some(m), Some(z)) = (rgb_expr(marker), rgb_expr(zone)) else {
                out.push_str("-- (timing click: pick the marker and zone colours)\n");
                return;
            };
            let b = match button {
                MouseButton::Left => "",
                MouseButton::Right => ", button = \"right\"",
            };
            // The learned delay belongs to that bar: cards with other colours keep their own.
            let _ = writeln!(
                out,
                "timing_click({{ marker = {m}, marker_area = {}, zone = {z}, zone_area = {}, tolerance = {tolerance}{b}, id = {} }})",
                area_expr(marker_area),
                area_expr(zone_area),
                lua_str(&format!("{marker}{zone}").to_lowercase())
            );
        }
        Step::WatchPixels {
            spots,
            change,
            any,
            tolerance,
            give_up_ms,
            if_missing,
            if_found,
            ..
        } => {
            let mut list = Vec::new();
            for s in spots {
                let color = match (change, rgb_expr(&s.color)) {
                    (true, _) => String::new(),
                    (false, Some(c)) => format!(", color = {c}"),
                    (false, None) => {
                        out.push_str("-- (watch pixels: pick each spot's colour)\n");
                        return;
                    }
                };
                list.push(format!("{{ x = {:.4}, y = {:.4}{color} }}", s.x, s.y));
            }
            if list.is_empty() {
                out.push_str("-- (watch pixels: pick the spots to watch)\n");
                return;
            }
            let mut opts = format!("tolerance = {tolerance}");
            if *any {
                opts.push_str(", any = true");
            }
            if *give_up_ms > 0 {
                let _ = write!(opts, ", ms = {give_up_ms}");
            }
            let call = format!("wait_pixels({{ {} }}, {{ {opts} }})", list.join(", "));
            // Waiting with no time limit always sees them.
            if *give_up_ms == 0 && *if_found == IfMissing::Continue {
                let _ = writeln!(out, "{call}");
                return;
            }
            let _ = writeln!(out, "local seen = {call}");
            if *give_up_ms > 0 {
                then(out, "not seen", *if_missing, to.missing);
            }
            then(out, "seen", *if_found, to.found);
        }
        Step::Spam {
            target, hold: true, ..
        } => {
            let _ = writeln!(out, "hold({})", lua_str(target));
        }
        Step::Spam {
            target,
            cps,
            jitter,
            stop_after,
            ..
        } => {
            let mut opts = format!("cps = {cps}");
            if *jitter > 0 {
                let _ = write!(opts, ", jitter = {jitter}");
            }
            if *stop_after > 0 {
                let _ = write!(opts, ", times = {stop_after}");
            }
            let _ = writeln!(out, "spam({}, {{ {opts} }})", lua_str(target));
            if *stop_after > 0 {
                out.push_str("stop()\n");
            }
        }
        Step::Unsupported => out.push_str("-- (this step needs a newer version)\n"),
    }
}

fn rgb_expr(hex: &str) -> Option<String> {
    let (r, g, b) = crate::light::parse_color(hex)?;
    Some(format!("{{ r = {r}, g = {g}, b = {b} }}"))
}

/// What happens when `cond` holds: a find/read step's "if it's (not) there".
fn then(out: &mut String, cond: &str, what: IfMissing, to: usize) {
    match what {
        IfMissing::Back | IfMissing::GoTo => {
            let _ = writeln!(out, "if {cond} then\n  at = {to}\n  continue\nend");
        }
        IfMissing::Restart => {
            let _ = writeln!(out, "if {cond} then return end");
        }
        IfMissing::Stop => {
            let _ = writeln!(out, "if {cond} then stop() end");
        }
        IfMissing::Continue => {}
    }
}

/// `code` `times` times, `gap_ms` apart.
fn repeated(code: &str, times: u32, gap_ms: u64) -> String {
    if times <= 1 {
        return code.to_owned();
    }
    let gap = if gap_ms > 0 {
        format!("\nwait({gap_ms})")
    } else {
        String::new()
    };
    format!(
        "for i = 1, {times} do\n{}end",
        indent(&format!("{code}{gap}\n"))
    )
}

fn click_code(at: ClickAt, x: f32, y: f32, button: MouseButton, hold_ms: u64) -> String {
    let spot = format!("{{ x = {x:.3}, y = {y:.3} }}");
    if hold_ms == 0 {
        return match (at, button) {
            (ClickAt::Mouse, MouseButton::Left) => "mouse.left_click()".to_owned(),
            (ClickAt::Mouse, MouseButton::Right) => "mouse.right_click()".to_owned(),
            (ClickAt::Picture, MouseButton::Left) => "click(hit)".to_owned(),
            (ClickAt::Picture, MouseButton::Right) => "click(hit, \"right\")".to_owned(),
            (ClickAt::Spot, MouseButton::Left) => format!("click({spot})"),
            (ClickAt::Spot, MouseButton::Right) => format!("click({spot}, \"right\")"),
        };
    }
    let go = match at {
        ClickAt::Mouse => String::new(),
        ClickAt::Picture => "mouse.move(hit.x + hit.w / 2, hit.y + hit.h / 2)\n".to_owned(),
        ClickAt::Spot => format!("mouse.move({x:.3}, {y:.3})\n"),
    };
    let b = match button {
        MouseButton::Left => "",
        MouseButton::Right => "\"right\"",
    };
    format!("{go}mouse.down({b})\nwait({hold_ms})\nmouse.up({b})")
}

fn action_code(a: &Action) -> String {
    match a {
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
        Action::Plugin {
            plugin,
            plugin_action,
            to,
            value,
        } => {
            // From a file or a share: only a plain name may become code.
            let ok = plugin
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
            if plugin.is_empty() || !ok {
                return format!("error({})", lua_str(&format!("{plugin:?} isn't a plugin")));
            }
            let arg = match (value, to) {
                (Some(serde_json::Value::String(t)), _) => lua_str(t),
                (Some(serde_json::Value::Number(n)), _) => n.to_string(),
                // From a file or a share: anything else never becomes code.
                (Some(v), _) => {
                    return format!("error({})", lua_str(&format!("{v} isn't a number or text")));
                }
                (None, to) => to.map_or(String::new(), |t| t.to_string()),
            };
            let missing = lua_str(&format!("the {plugin} plugin isn't installed or is off"));
            format!(
                "assert({plugin}, {missing})[{}]({arg})",
                lua_str(plugin_action)
            )
        }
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

/// Text for a `--` comment: a line break in a shared or pasted name would end the comment
/// and run the rest as code.
fn one_line(s: &str) -> String {
    s.replace(['\n', '\r'], " ")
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
    use crate::model::Step;
    use vision::area::Preset;

    #[test]
    fn a_name_or_window_cant_break_out_of_its_comment() {
        let mut m = Macro::new("Fish\nkey.down(\"W\")");
        m.window = Some(crate::model::WindowFilter {
            by: crate::model::WindowMatch::Process,
            value: "game.exe\r\nmouse.down()".into(),
        });
        let code = generate(&m);
        let mut code_lines = code.lines().filter(|l| !l.starts_with("--"));
        assert!(code_lines.all(|l| !l.contains(".down")), "{code}");
    }

    #[test]
    fn waits_get_the_macros_random_extra() {
        let mut m = Macro::new("Vary");
        m.steps = vec![Step::click(), Step::Wait { ms: 80 }];
        assert!(generate(&m).contains("wait(80)\n"));
        m.wait_random_ms = 40;
        assert!(generate(&m).contains("wait(80, { jitter = 40 })\n"));
        // Saved files without it stay as they were.
        let json = serde_json::to_string(&Macro::new("Plain")).unwrap();
        assert!(!json.contains("wait_random_ms"));
    }

    #[test]
    fn spam_is_one_call_and_its_limit_ends_the_macro() {
        let mut m = Macro::new("Clicker");
        m.steps = vec![
            serde_json::from_str(
                r#"{ "kind": "spam", "cps": 500, "jitter": 10, "stop_after": 3 }"#,
            )
            .unwrap(),
        ];
        m.derive_permissions();
        assert_eq!(m.permissions, ["input"]);
        let code = generate(&m);
        assert!(
            code.contains("spam(\"left\", { cps = 500, jitter = 10, times = 3 })\n"),
            "{code}"
        );
        assert!(code.contains("stop()"));
        m.steps = vec![serde_json::from_str(r#"{ "kind": "spam", "target": "E" }"#).unwrap()];
        assert!(generate(&m).contains("spam(\"E\", { cps = 20 })\n"));
        m.steps = vec![
            serde_json::from_str(r#"{ "kind": "spam", "target": "right", "hold": true }"#).unwrap(),
        ];
        assert!(generate(&m).contains("hold(\"right\")\n"));
    }

    #[test]
    fn timing_click_is_one_call_keyed_by_its_colours() {
        let mut m = Macro::new("Skill check");
        m.steps = vec![
            serde_json::from_str(
                r##"{ "kind": "timing_click", "marker": "#d5af53",
                     "marker_area": { "x": 0.356, "y": 0.826, "w": 0.288, "h": 0.002 },
                     "zone": "#FFF7C7", "zone_area": { "x": 0.356, "y": 0.852, "w": 0.288, "h": 0.002 } }"##,
            )
            .unwrap(),
            Step::Wait { ms: 40 },
        ];
        m.derive_permissions();
        assert_eq!(m.permissions, ["input", "screen"]);
        assert!(generate(&m).contains(
            "timing_click({ marker = { r = 213, g = 175, b = 83 }, marker_area = area({ x = 0.356, y = 0.826, w = 0.288, h = 0.002 }), zone = { r = 255, g = 247, b = 199 }, zone_area = area({ x = 0.356, y = 0.852, w = 0.288, h = 0.002 }), tolerance = 16, id = \"#d5af53#fff7c7\" })\n"
        ), "{}", generate(&m));
        if let Step::TimingClick { marker, .. } = &mut m.steps[0] {
            marker.clear();
        }
        assert!(generate(&m).contains("-- (timing click: pick"));
    }

    #[test]
    fn watch_pixels_is_one_call_with_its_exits() {
        let mut m = Macro::new("Bite");
        m.steps = vec![
            serde_json::from_str(
                r##"{ "kind": "watch_pixels", "any": true, "give_up_ms": 3000, "if_missing": "stop",
                     "spots": [{ "x": 0.5, "y": 0.25, "color": "#FF0000" }, { "x": 0.75, "y": 0.25, "color": "#00ff00" }] }"##,
            )
            .unwrap(),
            Step::click(),
        ];
        m.derive_permissions();
        assert_eq!(m.permissions, ["input", "screen"]);
        let code = generate(&m);
        assert!(code.contains(
            "local seen = wait_pixels({ { x = 0.5000, y = 0.2500, color = { r = 255, g = 0, b = 0 } }, { x = 0.7500, y = 0.2500, color = { r = 0, g = 255, b = 0 } } }, { tolerance = 16, any = true, ms = 3000 })\n    if not seen then stop() end\n"
        ), "{code}");
        if let Step::WatchPixels {
            change, give_up_ms, ..
        } = &mut m.steps[0]
        {
            *change = true;
            *give_up_ms = 0;
        }
        assert!(generate(&m).contains(
            "    wait_pixels({ { x = 0.5000, y = 0.2500 }, { x = 0.7500, y = 0.2500 } }, { tolerance = 16, any = true })\n    step(2)\n"
        ), "{}", generate(&m));
    }

    #[test]
    fn auto_click_matches_the_mockup() {
        let mut m = Macro::new("Auto-click");
        m.trigger = Trigger::Hotkey {
            keys: "Ctrl+Alt+C".into(),
            mode: HotkeyMode::Toggle,
        };
        m.steps = vec![Step::click(), Step::Wait { ms: 80 }];
        assert_eq!(
            generate(&m),
            "-- Auto-click\ntoggle_with(\"Ctrl+Alt+C\", function()\n  forever(function()\n    step(1)\n    mouse.left_click()\n    wait(80)\n  end)\nend)\n"
        );
    }

    #[test]
    fn plugin_steps_call_the_plugin_and_bad_ids_never_become_code() {
        let call = |plugin: &str, to| {
            action_code(&Action::Plugin {
                plugin: plugin.into(),
                plugin_action: "mute".into(),
                to,
                value: None,
            })
        };
        let missing = "\"the discord plugin isn't installed or is off\"";
        assert_eq!(
            call("discord", None),
            format!("assert(discord, {missing})[\"mute\"]()")
        );
        assert_eq!(
            call("discord", Some(true)),
            format!("assert(discord, {missing})[\"mute\"](true)")
        );
        let volume = action_code(&Action::Plugin {
            plugin: "discord".into(),
            plugin_action: "mic_volume".into(),
            to: None,
            value: Some((-12.5).into()),
        });
        assert_eq!(
            volume,
            format!("assert(discord, {missing})[\"mic_volume\"](-12.5)")
        );
        let join = |value: serde_json::Value| {
            action_code(&Action::Plugin {
                plugin: "discord".into(),
                plugin_action: "join".into(),
                to: None,
                value: Some(value),
            })
        };
        assert_eq!(
            join("123\"]] os.exit()".into()),
            format!("assert(discord, {missing})[\"join\"](\"123\\\"]] os.exit()\")")
        );
        assert!(join(serde_json::json!({ "a": 1 })).starts_with("error("));
        assert_eq!(
            call("os.exit()--", None),
            "error(\"\\\"os.exit()--\\\" isn't a plugin\")"
        );
        let saved: Action = serde_json::from_str(
            r#"{"action":"plugin","plugin":"discord","plugin_action":"mute"}"#,
        )
        .unwrap();
        assert_eq!(
            saved,
            Action::Plugin {
                plugin: "discord".into(),
                plugin_action: "mute".into(),
                to: None,
                value: None
            }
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

    #[test]
    fn clicks_hold_aim_and_repeat() {
        let code = |at, button, hold_ms, times| {
            let mut out = String::new();
            step_code(
                &Step::Click {
                    at,
                    x: 0.25,
                    y: 0.75,
                    button,
                    hold_ms,
                    times,
                    gap_ms: 50,
                },
                Targets::default(),
                &mut out,
            );
            out
        };
        use ClickAt::{Mouse, Picture, Spot};
        use MouseButton::{Left, Right};
        assert_eq!(code(Mouse, Left, 0, 1), "mouse.left_click()\n");
        assert_eq!(code(Mouse, Right, 0, 1), "mouse.right_click()\n");
        assert_eq!(code(Picture, Left, 0, 1), "if hit then click(hit) end\n");
        assert_eq!(
            code(Spot, Right, 0, 1),
            "click({ x = 0.250, y = 0.750 }, \"right\")\n"
        );
        assert_eq!(
            code(Picture, Left, 1100, 1),
            "if hit then\n  mouse.move(hit.x + hit.w / 2, hit.y + hit.h / 2)\n  mouse.down()\n  wait(1100)\n  mouse.up()\nend\n"
        );
        assert_eq!(
            code(Spot, Right, 300, 2),
            "for i = 1, 2 do\n  mouse.move(0.250, 0.750)\n  mouse.down(\"right\")\n  wait(300)\n  mouse.up(\"right\")\n  wait(50)\nend\n"
        );
    }

    /// The core of fish_macro.py as steps (ADR 0004).
    pub(crate) fn auto_fish() -> Macro {
        let mut m = Macro::new("Auto-fish");
        m.trigger = Trigger::Hotkey {
            keys: "F6".into(),
            mode: HotkeyMode::Toggle,
        };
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
                keep_looking: true,
                give_up_ms: 0,
                if_missing: IfMissing::Restart,
                back_steps: 1,
                go_to: 0,
                if_found: IfMissing::Continue,
                found_go_to: 0,
            },
            Step::Click {
                at: ClickAt::Mouse,
                x: 0.5,
                y: 0.5,
                button: MouseButton::Left,
                hold_ms: 1100,
                times: 1,
                gap_ms: 0,
            },
            Step::ReadText {
                area: Some(reel),
                look_for: "fast".into(),
                matching: TextMatch::Contains,
                keep_looking: true,
                give_up_ms: 0,
                if_missing: IfMissing::Restart,
                back_steps: 1,
                go_to: 0,
                if_found: IfMissing::Continue,
                found_go_to: 0,
            },
            Step::Click {
                at: ClickAt::Mouse,
                x: 0.5,
                y: 0.5,
                button: MouseButton::Left,
                hold_ms: 0,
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
        assert!(
            !code.contains("if not hit then return end"),
            "waiting never gives up"
        );
        for want in [
            "local function wait_for_image(name, opts, ms)",
            "local function wait_for_text(where, test, ms)",
            "toggle_with(\"F6\", function()",
            "forever(function()",
            "watch = area(\"whole_screen\")",
            "hit = wait_for_image(\"hold_to_cast.png\", { area = watch, similarity = 0.80 })",
            "mouse.down()",
            "wait(1100)",
            "wait_for_text(area({ x = 0.300, y = 0.760, w = 0.320, h = 0.100 }), function(text) return text:contains(\"fast\") end)",
            "for i = 1, 14 do",
            "wait(3500)",
        ] {
            assert!(code.contains(want), "missing {want:?} in:\n{code}");
        }
    }

    #[test]
    fn a_card_turned_into_code_runs_like_the_card() {
        let mut fish = auto_fish();
        let before = generate(&fish);
        // Every card that doesn't jump becomes a Code card with its own code.
        for s in &mut fish.steps {
            if !matches!(s, Step::Wait { .. }) {
                *s = Step::Luau { code: card_code(s) };
            }
        }
        let after = generate(&fish);
        for want in [
            "local function wait_for_image(name, opts, ms)",
            "local function wait_for_text(where, test, ms)",
            "local watch = area(\"whole_screen\")",
            "local hit = nil",
            "hit = wait_for_image(\"hold_to_cast.png\"",
        ] {
            assert!(before.contains(want) && after.contains(want), "{want:?}");
        }
    }

    #[test]
    fn strings_cannot_break_out() {
        assert_eq!(lua_str("a\"b\\c\nd"), "\"a\\\"b\\\\c\\nd\"");
        assert_eq!(lua_str("\u{7}"), "\"\\u{7}\"");
    }
}
