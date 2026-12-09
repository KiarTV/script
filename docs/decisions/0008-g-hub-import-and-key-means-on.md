# 0008: Import from G HUB; a macro on a key is on

Kiar is moving the G HUB macros into Macro tool (G HUB stays for other devices, ADR 0007).

## Import
- Source: the JSON in `%LOCALAPPDATA%\LGHUB\settings.db` (table `data`, column `file`).
  We **copy** the database (with `-wal`/`-shm`) to a temp folder and read the copy. G HUB's
  file is never opened or written.
- Imported: the user's own `SEQUENCE` macros (`cards.cards[]`, not `readOnly`).
  - Toggle sequence → toggle hotkey that loops.
  - Held sequence → hold hotkey that loops.
  - Simple or press sequence → runs once.
- Each macro becomes one Luau step: `key.down/up`, `mouse.down/up("left"|"right")` and
  `wait(ms)`. Anything we can't do (mouse button 5, G HUB-only actions like DPI cycle) becomes
  a comment in the code, so nothing is lost silently.
- Keys: letters and digits come from G HUB's display name, which follows the layout. Other
  keys come from the HID usage. Ctrl/Shift/Alt, `<` and `Ö` became pressable key names.
- A G910 G-key assignment (`g910_g4_m1`) becomes that G-key's hotkey (ADR 0007). M1 wins if
  a macro sits on several banks. G HUB's macro colour lights the G-key while it runs.
- The macro keeps G HUB's card id, so importing again skips what's already here and never
  overwrites edits.
- **Skipped:** macros whose name looks like a secret ("password", "passwort", "pin",
  "login" as a word). Kiar chose to leave "Password" in G HUB, because our macro files may be
  shared later. Empty macros are skipped too.
- Dry run on Kiar's data: 32 imported, 19 already on G-keys, 2 skipped, 3 steps left as
  comments.

## A macro on a key is on
"Always active when connected to a key": the on/off switch goes away for hotkey macros.
An empty hotkey means "not on a key": the engine accepts it, and it never fires.
Assigning a key turns the macro on; removing it turns it off.

## Drag to assign
- Drag a macro from the list (or a callout on the board) onto a key. Pointer events plus
  `elementFromPoint` on `[data-key]`, not HTML5 drag and drop, so it works the same in the
  Tauri webview and in tests.
- Holding Ctrl, Alt or Shift while dropping adds that modifier. A G-key drop uses the bank
  shown on the board (M1–M3 buttons), so it gets that bank's keystroke from ADR 0007.
- Modifier keys and `Pause` (the panic key) don't take drops.
- If the key already has a macro, a dialog asks: Replace (the old macro leaves the key and
  turns off) or Keep both (both fire). Cancel changes nothing.
- Take a macro off with the × on its callout, or by dragging the callout off the keyboard.
- Macros with other triggers (not a hotkey) keep their quiet on/off switch in the list.
- "Import from G HUB" shows what came in, what was left out and why, and which keystroke to
  set on each G-key in G HUB.
