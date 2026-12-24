# 0048: Autoclickers: a native spam step with its own page

Date: 2026-12-24 · Status: accepted

## Context

Kiar wanted default macros that work like small autoclickers of their own: left- and
right-click spam, key spam and hold a button, each with a simple settings page instead of
the flow editor. "Insanely fast", up to 1000 a second, done the way Blur AutoClicker
(Tauri + Rust, open source) handles it. He picked from options: they live in the macros
list, and the page has speed, hold vs toggle, random jitter, stop after N, and Only in
window.

A Click card plus a Wait in a loop can't reach that speed. `wait()` sleeps on a condvar,
and Windows wakes sleepers on its ~15.6 ms tick unless the app asks for 1 ms, so a wait
loop tops out at about 64 a second. Each Luau round also costs time, and the Test run log
gets one line per click.

## Decision

- **A step, not a macro kind:** `Step::Spam { target, cps, jitter, stop_after, hold }`.
  `target` is "left"/"right" (mouse) or a key; "Left" is the arrow key. Codegen makes
  `spam("left", { cps, jitter, times })` (then `stop()` with a limit, so "stop after"
  ends the macro) or `hold("E")`. It also works as a card in any flow ("Autoclick").
- **The loop is native** (`MacroHost::spam`), like Blur's worker: the 1 ms timer while it
  runs (`InputBackend::fine_timer`, i.e. `timeBeginPeriod(1)` on Windows), gaps counted from a
  running deadline, and every click that's due sent on each wake (Blur sends 2–3 per wake
  above 50 a second). After a hitch longer than 50 ms it carries on from now instead of
  bursting. Jitter moves each gap ±N % at random (Blur uses a Gaussian; uniform is close
  enough here). The loop checks the window every 100 ms and waits while it's away. The log
  gets one line at the start and a count at the end.
- **The app keeps its 1 ms timer when hidden:** Windows 11 ignores the timer request of a
  minimized or hidden app, and Macro tool sits in the tray while the game is in front.
  `EnigoInput::new` opts out with
  `SetProcessInformation(ProcessPowerThrottling, IGNORE_TIMER_RESOLUTION)`.
- **Limits** are checked in the sandbox: mouse clicks 1–200 a second (Kiar, 2026-12-24: no
  more than 200), key presses 1–1000, jitter 0–90 %, NaN goes to the floor.
- **Hold** presses down while the window is in front, lets go while it isn't, and always
  lets go at the end.
- **Its own page:** a hotkey macro whose only step is a spam step, not edited as code,
  opens `ClickerPage` instead of the editor (derived, no flag). Edits save as you go
  (300 ms). "Open in editor" shows the flow (`full` in the store). Picking a key turns it on.
- **Defaults:** four macros with fixed ids (`default-left-click`, …), added once on no key
  (`macro-tool:clickers-added`). Fixed ids mean two PCs sync them as one, and a deleted one
  stays gone.

## Consequences

- Past ~60 a second many games drop clicks; the page says so. 1000 key presses a second
  is reachable for Windows itself, not promised for every game.
- `spam`/`hold` are new sandbox API, with tests in `script/tests.rs`. The runner tests show
  it keeps ~1000 a second even on the coarse timer, and stops after exactly N.
- Not tried in the real app yet: the 1 ms timer on AtlasOS, and real clicks per second.
