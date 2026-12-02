# 0006: Macros page as a keyboard map

Kiar found the mockup's list too tall (each macro a card with its full sentence at 23 px),
and then a compact list too plain. Kiar wants it like the assignments view of Logitech's
keyboard software, used daily.

**Decision:**
- Left panel: title, "Write a new macro", one dense row per macro: on/off square
  (pulses while running), name, hotkey keycap, small switch. The full sentence is the
  row's tooltip and stays in the editor.
- Right: a German QWERTZ full-size keyboard (like Kiar's G910) as an ink slab. Keys bound to
  a macro are blue (on) or outlined (off); a running macro's key pulses. A line runs from
  each bound key to a label with the macro's name (plus the combo if it uses modifiers).
  Hovering a row or label outlines the key and its modifiers.
- "Stop all", the running status and errors sit above the keyboard; the side column and
  the "How to read a macro" legend are gone.
- Only the PLAN.md §7 colours and fonts; no Logitech branding.

Labels are placed right to left, each starting at its line, so they never overlap and no
line runs through another label (`placeLabels`, tested). Labels may hang past the board's
right edge; the drawing widens for them. Hotkeys not on the board (F13–F24) only show in
the list.
