# 0030: Branches are exits on the cards, connected like n8n

Date: 2026-12-06 · Status: accepted

## Context

After ADR 0026–0029 the step panel was cluttered: "If it's there", "If it's not there" and
two "go to" pill rows under every picture/text step, plus rows of pills for everything
else. Kiar picked mockup D (branches on the cards) and asked for n8n's way of creating and
connecting branches. Kiar doesn't like dropdowns.

## Decision

- A picture or text card has exits under it, like the outputs of an n8n IF node: "there"
  and, when it can miss (look once, or a give-up time), "not there". A Repeat card has
  "back". Each exit says where it leads: carry on, start over, stop, or → step N.
- An exit that goes to a card is a drawn line (SVG over the row, in lanes under the
  cards). Carry on / start over / stop need no line.
- Connect by dragging an exit onto a card: the next card = carry on, the Hotkey = start
  over, itself = nothing; a Repeat only goes back. Dropping on "Add step", or "New step"
  in the strip, makes a new card that the exit goes to (n8n's "+").
- Clicking an exit opens a strip under the row: Carry on / Start over / Stop, or the
  cards it can go to. Escape or Done closes it.
- The panel keeps only how it looks (Look once / Wait until it shows, give up after). The
  "If a picture shows…" / "If text shows…" menu entries are gone: every such card has exits.
- Choices of a few are joined segmented controls (`Seg`), not pill rows; the area is a
  little window you click; "Turn into code", "Remove step" and Delete are quiet links;
  field help shows only while you're in the field.
- No change to the macro format or codegen: exits read and write the same `if_found`,
  `found_go_to`, `if_missing`, `go_to` and Repeat `go_to` (exits.ts).

## Consequences

- Still a wrapping row, not a free canvas: lines to a card on another wrapped row run up
  through the row between (marked `shortcut:` in Wires.tsx).
- Dragging needs a pointer; the strip is the keyboard way to set an exit.
- The preview takes `?exit=3-missing` to open a strip for screenshots.
