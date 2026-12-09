# 0024: A macro's own key pulses in its colour, yellow on another bank

Date: 2026-12-05 · Status: accepted

## Context

"Light a key while running" let a macro light any key. Kiar only uses the lighting to
see which key a macro runs on, so lighting another key is no use. The colour picker is.
G-keys have one LED for all three banks (M1–M3), so a G4 · M2 macro pulsing blue while
M1 is on looked like the M1 macro on G4 was running.

## Decision

- **`light` is now only a colour** (`{ "color": "#RRGGBB" }`): the macro's own key, the
  one it's on (a G-key's LED for G HUB keystrokes), pulses in it while it runs. None =
  the default colour. The editor shows a colour picker, "Use the default", and no key
  field. Older files with `light.key` still load; the key is ignored.
- **The default colour is a setting** (Settings → Keyboard, this PC only, lens blue to
  start). The UI keeps it with the other board choices and gives it to the engine at
  start and on every change (`set_run_color`); until then the engine uses blue.
- **Another bank = yellow:** the engine knows G HUB's current bank (`Engine::set_bank`,
  fed by the G HUB websocket watcher, ADR 0010). A G-key macro running on another bank
  pulses the highlight yellow `#FFE14D`, and switches colour as soon as the bank changes.
  Unknown bank (no G HUB) = its own colour.
- **One place decides the run lights:** `refresh_lights` works out every running
  macro's key and colour, pulses what changed and gives back keys nothing runs on. It
  runs when a macro starts or ends and when the bank changes. Where macros of two banks
  share a G-key, the current bank's colour wins, and stopping one doesn't turn off the
  other's light.
- The drawn board mirrors it: a running macro's key glows in its colour, yellow for a
  G-key on another bank than the one shown.

## Consequences

- Script `light()` calls (Code steps) are unchanged and still light any key.
- A macro without a hotkey (screen watch, always) no longer lights anything.
- If you pick yellow yourself, other-bank and this-bank look the same.
