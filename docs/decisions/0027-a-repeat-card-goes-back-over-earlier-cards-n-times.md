# 0027: A Repeat card goes back over earlier cards N times

Date: 2026-12-06 · Status: accepted

## Context

Click and Press steps already have "Times" and "Pause between", so repeating one card
was solved. Repeating a group ("press G, wait, check, three times, then sell") needed
code.

## Decision

- New step kind `repeat { go_to, times }`: back to card `go_to` (from 0) until the cards
  from there to the Repeat card ran `times` times in all, then carry on.
- Codegen: it jumps, so the numbered-steps loop (ADR 0022/0026) is used. Each Repeat
  counts in `local r<step> = 0`, declared at the top of each pass, and sets it back to 0
  when it's done, so a later "go to" back through it repeats again.
- Its target follows its card like other go-tos (`retarget` in flow.ts). The settings
  only offer earlier cards. Card look: white head with an ink edge (flow, like a wait,
  but visible next to one). No new colours.

## Consequences

- An older app loads a Repeat as `unsupported` (not runnable), like any newer step kind.
