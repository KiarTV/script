# 0032: Copy and paste cards and macros through the Windows clipboard

Date: 2026-12-06 · Status: accepted

## Context

Kiar builds macros out of the same few cards again and again (find a picture in one slot,
then the next slot), and wants to copy cards between macros and copy whole macros. Asked
on 2026-12-06: one card at a time plus a Duplicate button, the Windows clipboard, and a
right-click menu for macros only.

## Decision

- **What's copied:** JSON text tagged `macro-tool/1` on the Windows clipboard, holding the card
  or macro and the pictures it uses as base64 PNG with the window size they were cut from
  (`ui/src/features/macros/clip.ts`). So it pastes after a restart, into another macro,
  or on a friend's PC from a chat.
- **Cards:** in the editor, Ctrl+C / Ctrl+V / Ctrl+D on the selected card (not while
  typing), and Duplicate next to Remove step. A pasted or duplicated card goes right after
  the selected one with no wait before it, and jumps follow the cards that moved
  (`insertCard` in flow.ts). A card's pictures are its `find_image` template and any
  picture its code names in quotes. A picture whose name the target already uses gets a
  free name (`alpha-2.png`) and the card is renamed with it: pasting never overwrites a
  picture. Back into its own macro it brings no pictures. Pictures are written straight
  away with `upload_template`, which now takes the window size; the card itself waits for
  Save changes, like a captured picture.
- **Macros:** right-click a row on the Macros page (or the menu key) for Copy, Paste,
  Duplicate and Delete (a second click deletes); Ctrl+C / Ctrl+D act on the row under the
  mouse or with focus, Ctrl+V pastes. A pasted macro gets a new id, "(copy)" after its
  name, and comes **off and on no key**, written with `put_macro` like a synced one.
- **Clipboard reads:** WebView2 only lets the page read the clipboard when the webview is
  built with `enable_clipboard_access()`, which has no config switch. The main window is now
  `"create": false` in tauri.conf.json and built from that same config in `setup`.

## Consequences

- Pasted text is untrusted: `parseClip` checks the shape, the backend parses the macro
  with serde on save and decodes every picture. Nothing pasted can run until you put it on
  a key yourself, which is the consent (CLAUDE.md safety rules).
- This is also a way to pass a macro to a friend outside the app. It doesn't decide the
  open question of friends sharing inside the app (PLAN.md §10).
- The page's own scripts can read the clipboard at any time; the CSP keeps other scripts out.
- Not done: several cards at once, the menu on the editor's macro column or on the board.
