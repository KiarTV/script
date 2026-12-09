# 0009: The board on screen mirrors the keyboard's lighting

Kiar wants the Macros page to show the G910 as it really looks, not light keys by its own
rules.

**Where the colours come from:** G HUB's settings JSON (the same copy-and-read as the
import, ADR 0008). The Logitech LED SDK can only set colours, not read them.
- The profile is G HUB's last used one (`profiles/auto_switching/s_last_used_profile`).
- If it has a software lighting card for the G910, that card's effect
  (`lighting_effects/<id>`) gives a colour per key (by HID usage, German Y/Z swapped),
  per G-key and for the logo. The commonest colour is the base; the rest are per-key.
- Otherwise its `g910_lighting_setting_firmware` card gives one fixed colour or off.
- Effects we can't show (cycle, breathing, screen sampler…) give nothing, and the board
  falls back to the old look.

**On top of that, our own lights:** while a macro runs, its `light` key shows its colour,
as on the real board (ADR 0005). Lights a script sets with `light()` don't show yet
(the engine doesn't report them).

**On screen:** with the local photo (ADR 0006), the backlight layer is painted in the base
colour over the whole board, and keys with their own colour get it on their cap. Macros
are shown by callouts, outlines (off) and a pulse (running), not by colour. Without G HUB
data, keys with a macro light up in lens blue as before. Without the photo, the drawn
board's legends take the backlight colour.

The page reads the colours when it opens and when the window gets focus again, so a change
in G HUB shows after switching back.
