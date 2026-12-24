// The sandboxed Lua API (PLAN.md §5) as autocomplete and hover help in the code editors
// (ADR 0029). Keep it in step with crates/script/src/lib.rs.
import type { Completion } from "@codemirror/autocomplete";

const fn = (label: string, detail: string, info: string): Completion => ({ label, detail, info, type: "function" });

export const LUA_API: Completion[] = [
  fn("area", "(name or {x, y, w, h}) → area", 'A part of the window: "middle", "top_left", "top_right", "bottom_right", "whole_screen", or fractions 0–1.'),
  fn("find_image", "(name, {area, similarity}) → hit or nil", "Looks for a captured picture. hit has x, y, w, h (fractions) and score."),
  fn("read_text", "(area) → text", "Reads the text there. text:contains(s), text:equals(s), tostring(text)."),
  fn("read_number", "(area) → number or nil", 'The first number in the text there: "HP 1,234" → 1234.'),
  fn("pixel", "(x, y) → {r, g, b}", "The colour at a spot (fractions of the window)."),
  fn("find_color", "({r, g, b}, {area, tolerance}) → {x, y, w} or nil", "The first spot in the area with that colour (each of r, g, b within tolerance, default 16), and w, how wide the colour runs to the right from there. One look at the window, so it's fast enough to follow something moving."),
  fn("wait_pixels", "({ {x, y, color}, ... }, {tolerance, any, ms}) → true or false", "Waits frame by frame, as fast as the game draws, until every spot is its colour ({r, g, b}, within tolerance, default 16). A spot with no colour waits until it changes from how it looked at the start. any = true: one spot is enough. false if ms passed first (default: wait forever)."),
  fn("timing_click", "({marker, marker_area, zone, zone_area, tolerance, button}) → true or false", "A skill check: waits for the marker (a colour) to sweep toward the zone (another colour) and clicks so it stops on the zone's centre. The areas are thin strips through each. false if there's no bar or it gave up after 8 s."),
  fn("click", '(hit or {x, y}, "right"?)', "Moves to the middle of a found picture or spot and clicks."),
  fn("mouse.move", "(x, y)", "Moves the mouse (fractions of the window)."),
  fn("mouse.left_click", "()", "A left click where the mouse is."),
  fn("mouse.right_click", "()", "A right click where the mouse is."),
  fn("mouse.down", '("right"?)', "Holds a mouse button down."),
  fn("mouse.up", '("right"?)', "Lets a mouse button go."),
  fn("key.press", '(key)', 'Presses a key or a combo: "E", "Ctrl+A".'),
  fn("key.down", "(key)", "Holds a key down."),
  fn("key.up", "(key)", "Lets a key go."),
  fn("type_text", '(text, "keys" or "text"?)', 'Types text. "keys" (default) presses real keys, for games; "text" types any character.'),
  fn("wait", "(ms, {jitter = ms}?)", "Pauses. jitter adds up to that many random ms."),
  fn("spam", '("left"|"right"|key, {cps, jitter = %, times}?)', "Clicks a mouse button or presses a key cps times a second (clicks up to 200, keys up to 1000) until the macro stops, or times times. jitter makes each gap up to that many percent shorter or longer."),
  fn("hold", '("left"|"right"|key)', "Holds a mouse button or key down until the macro stops; lets go while its window isn't in front."),
  fn("every", "(seconds, function)", "Runs the function again every so many seconds, until stopped."),
  fn("every_ms", "(ms, function)", "Runs the function again every so many ms, until stopped."),
  fn("forever", "(function)", "Runs the function again each time it ends, until stopped."),
  fn("stop", "()", "Stops the macro, like the Stop button."),
  fn("running", "() → bool", "False once the macro was stopped or Pause was pressed."),
  fn("run_macro", "(name)", "Runs another macro by its name, then carries on."),
  fn("notify", "(text)", "Shows a note in the app."),
  fn("light", '(key, "#RRGGBB" or "off")', "Lights a keyboard key, if there's a lighting keyboard."),
  fn("now", "() → ms", "Milliseconds since the macro started."),
  fn("remember", "(name, value)", "Keeps a number, text or true/false for later runs, until the app closes. nil forgets it."),
  fn("recall", "(name, default?) → value", "What remember kept under that name, or the default."),
  fn("step", "(n)", "Lights card n in the editor while it runs."),
  fn("math.random", "(a, b) → number", "A random whole number from a to b."),
  { label: "hit", type: "variable", detail: "hit or nil", info: "What the last Find a picture step found." },
  { label: "watch", type: "variable", detail: "area", info: "The area the last Watch an area step set." },
];

const byName = new Map(LUA_API.map((c) => [c.label, c]));

/** The API name at `pos` in `line` (dots included), if it is one. */
export function apiAt(line: string, pos: number): { from: number; to: number; help: Completion } | null {
  const word = /[\w.]/;
  let from = pos;
  let to = pos;
  while (from > 0 && word.test(line[from - 1] ?? "")) from--;
  while (to < line.length && word.test(line[to] ?? "")) to++;
  const help = byName.get(line.slice(from, to));
  return help ? { from, to, help } : null;
}
