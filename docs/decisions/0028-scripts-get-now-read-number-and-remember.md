# 0028: Scripts get now, read_number and remember

Date: 2026-12-06 · Status: accepted

## Context

Code steps had no clock (the "give up after" helpers counted their own pauses and gave
up late), no way to read a number off the screen, and no memory between runs.

## Decision

- `now()`: milliseconds since the script started (monotonic). The wait helpers in
  codegen now time "give up after" with it.
- `read_number(area)`: `read_text` + the first number in it, or nil. A `,`/`.` before
  exactly three final digits is a thousands separator, any other one the decimal point
  ("1,234" → 1234, "3,5" → 3.5, "1.234,56" → 1234.56). Shortcut: "12.500" is 12500.
- `remember(name, value)` / `recall(name, default)`: numbers, text (≤ 1000 chars) or
  true/false, under names of 1–100 characters, up to 100 names per macro (counted in
  the same lock as the insert); `nil` forgets. Kept per macro id in the
  engine's memory until the app closes (not saved). Within one run, plain Lua globals
  already persist across loops; `remember` is for counts across runs.
- No `random`: Luau's `math.random(a, b)` already works in the sandbox (tested).

## Consequences

- Shared macros can store at most 100 small values in memory each: no disk, no
  network, nothing another macro can read.
