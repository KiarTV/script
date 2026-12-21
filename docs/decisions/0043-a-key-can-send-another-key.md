# 0043: A key can send another key

Date: 2026-12-14 · Status: accepted

## Context

Kiar wanted Medal's clip, screenshot and bookmark keys set in Macro tool, not in Medal. A
Medal plugin was looked at and dropped: Medal's local API needs a developer key from Medal,
and a plugin pressing Medal's own hotkeys only copies them. What's left is general: a key
that presses another key. Without blocking the original key that's mainly useful for G-keys
and keys games don't use; Kiar keeps it as possibly useful.

## Decision

- A rebound key is a macro with `sends` ("F22", "Alt+F13"): like a plugin key
  ([[0035-discord-mute-and-deafen-through-a-plugin-on-a-key-or-as-a-st]]) it shows on the
  board ("Sends F22"), not in the list or the editor, and runs no script.
- `Engine::key_event` mirrors it: the sent key goes down with the key and up with it, so a
  long press stays a long press. Through `hotkey::press_keys`, the same helper scripts'
  `key.press` use now.
- **No blocking:** the app only listens (Raw Input,
  [[0017-raw-input-instead-of-keyboard-hook]]), so the key itself still reaches the game.
  Blocking would need a keyboard hook that swallows keys: later, if ordinary keys get rebound.
- No loops: a key some rebind sends never sets off a rebind itself. The panic key can't be sent.
- The page (right-click a key → "Send another key…", `RebindPage.tsx`): record the key, or
  "Pick a free key" (F22–F24, then Alt/Ctrl+Alt/Ctrl+Shift + F13–F24, never the G-keys'
  F13–F21); "Send it in 3 seconds" presses it once (`send_keys`) so another app's hotkey
  field (Medal) can record it.

## Consequences

- Rebinding F8 makes F8 do both: the game's F8 and the sent key. Said on the page.
- A rebound key needs the `input` permission when shared.
- Not tried in the real app or with Medal yet.
- Since ADR 0047 the app can block keys (a hook while a folder is open); rebinds still don't.
