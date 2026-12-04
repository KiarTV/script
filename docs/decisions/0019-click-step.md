# 0019: Clicks get their own step

Date: 2026-12-04 · Status: accepted

## Context

Clicks were five separate actions inside the "Do something" step: left click, right
click, click the picture, click a spot, and hold the mouse. They couldn't be combined.
Holding only worked wherever the mouse was, only with the left button, and there was no
right click on the found picture or on a spot. Kiar wants "click the picture for x ms"
and "hold a spot for x ms".

## Decision

- **A `click` step** with independent settings:
  - `at`: `mouse` (wherever the mouse is), `picture` (the middle of the last found
    picture) or `spot` (`x`, `y` in window fractions, picked on screen).
  - `button`: `left` or `right`.
  - `hold_ms`: 0 is a quick click; above 0 the button is held that long.
  - `times` and `gap_ms`: repeat, like `do`.
- **`do` keeps only keyboard and other actions:** press a key, type text, run a macro.
  In the editor it is called "Press, type or run".
- **Old macros upgrade when they load.** A `do` step with `left_click`, `right_click`,
  `click_match`, `click_at` or `hold_click` is rewritten into a `click` step while the
  `steps` list is read (`upgrade_steps` in model.rs). This covers local files and shared
  macros. Saved macros are written in the new form the next time they are saved.
- **No new Luau API.** The generated code uses the existing `click`, `mouse.move`,
  `mouse.down`/`up` and `wait`. A click on the picture is wrapped in `if hit then … end`,
  so a picture that wasn't found means no click.
- **No new colour.** Click shares the black "act" head with `do` (DESIGN.md: no new
  colours); the card title says which it is ("Click", "Right click", "Hold click").

## Consequences

- An older app version reads a `click` step as "needs a newer version" (`unsupported`),
  the same as any step kind it doesn't know.
- The macro sentence says where, which button and how long, e.g. "hold the mouse 1100 ms
  on it" or "right-click a set spot".
