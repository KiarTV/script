# 0023: Test a picture or text step on the game from the editor

Date: 2026-12-05 · Status: accepted

## Context

Picking the similarity % was guesswork, and the only way to see whether a find-picture
or read-text step worked was to run the whole macro. Kiar wants to test those steps on
their own, to get a feel for the % and to check that they work at all.

## Decision

- **"Test now"** under the settings of every find-picture and read-text step. It takes
  one look at the game with the editor's settings, saved or not, and clicks nothing.
  Without a window filter it waits 3 s first so you can switch to the game, like
  "Capture from screen".
- **What it shows:** the screenshot with the area it looked in (dashed) and the most
  similar spot (solid, blue when found, red when not). Next to it: Found or Not found,
  the best % even below the bar, and the bar. For text: what it read.
- Pictures are judged again as the % slider moves, so you see at once what a lower or
  higher bar would do. When it's not found but at least 50% similar, **"Set to N%"**
  puts the bar just under the best score. A hint says to check that the box is on the
  right thing first.
- **Engine:** `Engine::look(m, index)` in `look.rs` captures and runs that one step,
  with the same template loading (`host::load_template`), area (an empty area means the
  last watched one, else the whole window) and text rules (`script::text_contains` /
  `text_equals`) as a running macro. Tauri's `test_look` only waits, calls it and
  encodes the frame.

## Consequences

- Testing goes through the same code as running, so a passing test means the step
  would see it, on that frame.
- One frame is one moment: a test can't show whether a picture flickers or moves. Run
  the macro with Test run for that.
- A Code (Luau) step that changes the area isn't seen by the test; only Watch an area
  steps are.
