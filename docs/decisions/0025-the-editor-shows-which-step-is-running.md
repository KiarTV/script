# 0025: The editor shows which step is running

Date: 2026-12-06 · Status: accepted

## Context

A stuck macro ("it never clicks") was only visible through Test-run traces. You couldn't
see which card a run was waiting on.

## Decision

- Generated code puts `step(n)` before card `n` (from 1; waits are lines between cards
  and get none). `step` is a new §5 API function: it only tells the host, nothing else.
- The engine sends `EngineEvent::Step { id, n }` → Tauri event `macro-step` with
  `[id, n]` (no tray update). The store keeps `at[id]`, cleared when the macro stops.
- Throttle in `MacroHost`: at most one event per 50 ms, plus one whenever the script
  waits, so a card the run stays on is always shown and a 10 ms loop can't flood the UI.
- The card gets the hot border, the live ping and the word "Running" (Live Pink Rule:
  hot means live).

## Consequences

- Works for hand-edited code too, as long as it keeps or adds `step(n)` calls.
- In a fast loop the highlight is approximate (it can skip cards it passes quickly).
