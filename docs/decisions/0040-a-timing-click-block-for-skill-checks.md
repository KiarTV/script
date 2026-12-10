# 0040: A Timing click block for skill checks

Date: 2026-12-10 · Status: accepted

## Context

Kiar's Pyramids skill check (ADR 0039) only worked as a ~60-line Code card: measure the
needle's speed, aim at the game frame nearest the zone's centre, learn the click delay.
He wanted to build such macros himself from blocks. Plain "find colour → click" blocks
react a frame or two late, which misses a 12 px zone at 25 px per frame.

## Decision

- One block, **Timing click**, with marker and zone colours (`#rrggbb`), a thin strip
  through each, a colour tolerance and a mouse button. It generates one line:
  `timing_click({ ... })`.
- `timing_click` is a built-in Luau function (`crates/script/src/timing_click.luau`),
  loaded before the sandbox locks and written only with the public API, so the stop check,
  the budget and the sandbox apply to it like to any script. It is the proven script,
  without its game-specific numbers.
- `find_color` also returns `w`, the width of the colour run from the hit. The marker's
  centre and the zone's width come from that, so no pixel offsets are hard-coded.
- The learned delay is remembered per marker+zone colours (`id`), so two different bars
  don't share it.
- Setup is one capture ("timing" mode of the capture window): box the bar, click the
  marker, click the zone. Each click gives a colour and a 3 px strip as wide as the box.

## Consequences

- No found/missing exits: with no bar it returns at once and the macro loops on.
- It needs the marker and the zone on different rows, or colours far enough apart that
  neither matches the other within the tolerance.
- 60 fps games still cap it at about ±half a frame's step (see gotchas).
