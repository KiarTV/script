# 0037: Waits can vary at random, set once per macro

Date: 2026-12-09 · Status: accepted

## Context

Scripts already have `wait(ms, { jitter = n })` (PLAN §5), but step macros didn't: every
wait was exact. Waits are small numbers on the line between cards (ADR 0026); a second box
on each would crowd the line.

## Decision

One setting in the Hotkey card, "Waits vary by up to (ms)": `wait_random_ms` on the
macro. Every Wait step generates `wait(ms, { jitter = n })`; the sentence reads
"wait 400–500 ms". Not written to the file when 0, so older files and apps are unchanged.
Click "Pause between" and Code cards keep their exact times.

## Consequences

Per-wait amounts need a Code card. If people ask for per-wait control, the gap box can
grow a ± later and override the macro's value.
