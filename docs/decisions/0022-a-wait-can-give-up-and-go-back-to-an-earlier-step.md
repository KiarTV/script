# 0022: A wait can give up and go back to an earlier step

Date: 2026-12-04 · Status: accepted

## Context

ARK lags. In Kiar's Shadowmane macro a click sometimes doesn't land, so the last step
("wait for timeRemaining.png") waits forever after a missed click. Kiar wants the macro to
check that the click worked: if the picture shows, start again; if not after a while,
redo the click. Kiar asked for general options for this kind of problem, not a fix for
this one macro.

## Decision

- **`give_up_ms`** on `find_image` and `read_text` with "Wait until it shows": after this
  long, it stops waiting and does "If it's not there". 0 (the default) = never, as before
  (ADR 0021).
- **New "If it's not there" choice `back`** ("Go back") with **`back_steps`**: run on
  from the card that many cards earlier. Waits on the lines between cards don't count,
  so adding a wait doesn't change where it goes. The editor shows the earlier cards as
  choices ("Go back to: 4 · Click") and offers "Go back" only when there is an earlier card.
- "If it's there, start again" needs nothing new: toggle and hold macros start again
  when their steps end.
- **Generated code:** with no `back` step, the code stays a straight list. With one, the
  steps become numbered: `local at = 1 while at <= N do if at == 1 then … elseif … end
  at += 1 end`, and going back is `at = K continue`. No new script API.
- The wait helpers take an optional limit: `wait_for_image(name, opts, ms)` returns nil
  and `wait_for_text(where, test, ms)` returns false when it runs out.

## Consequences

- The limit counts the 80 ms pauses, not the time spent looking, so giving up comes a
  bit late (marked `shortcut:` in codegen.rs). A clock in the script API would fix it.
- `back_steps` is relative: moving cards around can change where "Go back" lands. The
  editor shows the target by name, so it's visible.
- With numbered steps, a `local` in a hand-written Code step only lives in that step.
- An older app version doesn't know `back`, so it can't load such a macro. Friends need
  the update for shared macros.
