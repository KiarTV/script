# 0047: Folder keys: one key opens a layer of up to ten

Date: 2026-12-21 · Status: accepted

## Context

Kiar wanted folder-like hotkeys: press F8, the number keys light up, and each number does
something else. One key then holds up to ten things. He chose each behaviour below from
options.

## Decision

- **A folder is a key-only macro** (`folder: { name }`), on its key like plugin keys and
  rebinds (ADR 0035, 0043). A **slot** is any macro, rebind or plugin key with
  `in_folder: <folder id>`, its key being the slot key ("1"). The id, not "F8", so moving
  the folder keeps its slots. Several folders; no folders in folders.
- **Engine** (`Engine::folder_event`): the folder key opens it, and that key or Esc closes
  it. A slot key fires that slot (toggle, hold, once, rebind or plugin, as on any key) and
  closes the folder. Slots never fire while their folder is closed. Pause closes every
  folder and swallows nothing more.
- **Blocking, only while open:** `KeyBlocker` gets the open folder's key, Esc and its slot
  keys. A picked slot key stays blocked until it's let go, so hold and rebind slots get
  their key-up. `input::KeyHook` swallows them with a `WH_KEYBOARD_LL` hook that exists only
  while there's something to block. The hook passes swallowed keys to the engine itself,
  because Raw Input doesn't see them. The folder key itself still reaches the game when it
  opens the folder.
- **Lights only, no overlay:** while open, the slot keys light steady in their colour and
  the folder key pulses. A slot left running after its folder closed lights the folder key
  in its colour. The same slot again stops a toggle.
- **Board:** right-click a key → "Make it a folder…". A row "Main board | F8 ▸ Stream"
  above the board shows a folder's layer. There, dropping and the key menu put things in
  that folder (the store's `layer`). Keys outside 1–0 ask first, because the game loses
  them while the folder is open. Removing a folder takes its slots off their keys and
  deletes nothing else.

## Consequences

- Untested: whether Windows also reports a hook-swallowed key through Raw Input. It's
  harmless either way: `HotkeyState` drops a second press, and a second release does
  nothing.
- While our own window has focus, the hook goes deaf (ADR 0017). The folder still works but
  blocks nothing, which doesn't matter outside a game.
- Some anti-cheats might not like keyboard hooks. The hook only exists while a folder is
  open.
- The folder row is a row above the board, not tabs next to M1–M3 as first planned: the
  board's keys are placed absolutely, and a row was simpler and clearer.
