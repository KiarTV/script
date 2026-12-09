# 0026: Picture and text steps can go to any step, found or not

Date: 2026-12-06 · Status: accepted (replaces the "go back N cards" part of ADR 0022)

## Context

The only branch was "if it's not there": start over, stop, carry on, or go back N cards.
"Caught a fish → reel in, otherwise keep waiting" needed code. PLAN.md §4 listed a
`check` step that was never built.

## Decision

- No new step kind. Find-picture and read-text steps get **If it's there** next to
  **If it's not there**, both with: carry on, stop, start over, or **go to a step**.
  Fields: `if_found` (default `continue`), `found_go_to`, `go_to` (card index from 0;
  waits are lines, not cards). `IfMissing::GoTo` serializes as `"go_to"`.
- "Go back N cards" loads as "go to card X" (`go_back_is_go_to` in model.rs); `Back`
  stays in the enum and in codegen only so old code paths and tests still work.
- The add-step menu has "If a picture shows…" and "If text shows…": a look-once step
  that goes to a card when it's there and carries on when not. The card is titled
  "If … shows" and its detail says "→ step N".
- Targets are absolute, so the editor moves them with their card (`retarget` in
  flow.ts): a drag keeps pointing at the same card; removing the target points at the
  card that slides into its place. A target past the last card ends the pass.
- Codegen uses the numbered-steps loop from ADR 0022 whenever any step jumps.

## Consequences

- Loops without code: "if text shows, go to step 2" plus waits.
- A look-once step that goes to itself spins until the script budget stops it; that's
  the user's choice, as with code.
