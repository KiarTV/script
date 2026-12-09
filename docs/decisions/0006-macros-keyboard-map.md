# 0006: Macros page as a keyboard map

Kiar found the mockup's list too tall (each macro a card with its full sentence at 23 px),
and then a compact list too plain. Kiar wants it like the assignments view of Logitech's
keyboard software, used daily.

**Decision:**
- Left panel: full height with its own scrolling, title, "Write a new macro", a search
  box (name or hotkey), then one row per macro split by hairlines: on/off square
  (pulses while running), name, hotkey, small switch. The full sentence is the row's
  tooltip and stays in the editor.
- Right: a German QWERTZ full-size keyboard drawn after Kiar's G910 (our own drawing, not
  Logitech's art): G1–G9, M1–M3 and MR, game mode and backlight buttons, media keys, mute
  and the volume wheel, placed as on the real board. Drawn to look like the hardware:
  sculpted, backlit keycaps, a case with a raised back deck, light bar and lock LEDs, and
  the palm rest. Kiar asked for G HUB's photo-like render; we can't use Logitech's image,
  so we draw it in CSS/SVG from the §7 colours. Keys bound to a
  macro glow blue (on) or are outlined (off); a running macro's key pulses. G-keys bind
  through G HUB (ADR 0007); M1–M3 switch the bank shown. The other G910 extras are drawn only.
- Callouts like Logitech's: keys in the left part of the letter rows get a label left of
  the board, all others a label above. Each label has the same on/off square as the list,
  the name, and the combo if it uses modifiers. Left lines angle outside the case and then
  run along the gap above the key's row, so they don't cross keycaps; every line has an
  ink halo where it crosses the case. Hovering a row or label outlines the key and its
  modifiers.
- "Stop all", the running status and errors sit above the keyboard; the side column and
  the "How to read a macro" legend are gone.
- Only the PLAN.md §7 colours and fonts; no Logitech branding.

Top labels are placed right to left, each starting at its line, so they never overlap and no
line runs through another label (`placeLabels`, tested). Labels may hang past the board's
right edge; the drawing widens for them. Left labels sit level with their key's row when
they can, at least one row apart (`placeLeft`, tested). Hotkeys not on the board (F22–F24, for example) only show in
the list.

**Photo of the board (local only).** Kiar wants the board to look exactly like G HUB's
photo of the G910. That image is Logitech's, so it never goes into the repo or anything
shared: Kiar's screenshot sits in `images/` and the cut-out copy in
`ui/src/features/macros/local/`, both gitignored. `scripts/cut-g910-photo.py` makes it, using Kiar's own hand cut-out
for the outline (cleaner than an automatic cut: the case's shadows are as black as the
background).
`KeyboardMap` picks it up with `import.meta.glob` when it's there and otherwise draws the
board. On the photo the keys are invisible hit areas. The backlight is drawn from a second
screenshot with it on: lit minus dark gives the light alone (`g910-light.png`), which is
painted in any colour over the photo (ADR 0009 says which). A running key pulses, and M1–M3 light the bank shown. The key
layout was re-measured on the photo so overlays sit on the real caps.
