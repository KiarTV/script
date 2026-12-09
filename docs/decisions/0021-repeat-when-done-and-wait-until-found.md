# 0021: Macros start again when they end; "keep looking" waits until found

Date: 2026-12-04 · Status: accepted

## Context

Two settings worked against how Kiar builds macros:

- **"Repeat every N ms"** was a separate trigger setting. A toggle or hold macro without
  it ran its steps once and stopped, and the pause between runs lived far away from the
  steps. With waits now on the lines between step cards (the editor's gaps), a pause at
  the end of the row says the same thing in place.
- **"Keep looking for N ms"** on find-picture and read-text steps gave up after the time
  and started over. Kiar wants the macro to stay on that step until the picture shows.

## Decision

- **Toggle, hold, always and watch-screen macros start their steps again each time they
  end.** A "once" hotkey runs them once. The `loop` field is gone; a pause between runs is
  a `wait` step after the last step (the gap before "Add step").
- **New Luau function `forever(fn)`:** runs `fn`, and again each time it ends, until the
  macro stops; only while the window filter matches; once on Test run. A 10 ms floor
  between runs keeps steps with no wait from spinning the CPU or flooding the game. The
  generated code wraps the steps in it.
- **`keep_looking: bool` replaces `wait_ms`** on `find_image` and `read_text`. True stays
  on the step, re-checking every 80 ms, with no time limit; Stop or the panic key ends it.
  "If it's not there" only applies when looking once, so the editor hides it otherwise.
- **Old macros upgrade when they load** (model.rs, `MacroFile`, `upgrade_step`):
  `loop.every_ms = N` becomes a `wait N` at the end (not for "once" hotkeys, which never
  repeated), and `wait_ms > 0` becomes `keep_looking: true`.

## Consequences

- An older app version reads a new macro without `loop`, so its toggle macros would run
  once there. Friends need the update for shared macros.
- A run now takes the steps' time plus the end wait plus up to the 10 ms floor; the old
  "every N ms" was the same shape (run, then wait N), so timings barely change.
- A "wait until it shows" step can wait forever on purpose. The macro row still shows
  it as running, and Pause always stops it.
