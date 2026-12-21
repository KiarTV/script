# 0005: Phase 3 keyboard lighting

Status: accepted (2026-11-29)

1. **No bundled DLL.** G HUB ships the legacy LED SDK as
   `%ProgramFiles%\LGHUB\sdks\sdk_legacy_led_x64.dll` with the same exports as
   `LogitechLedEnginesWrapper.dll`. `lighting::Logitech` loads it by absolute path on
   first use. No G HUB or no DLL means every call does nothing. Checked on Kiar's PC:
   `LogiLedInitWithName`, `SaveLightingForKey` and `SetLightingForKeyWithKeyName` all
   return true.
2. **The trait lives in `engine`** (`LightingBackend { set, clear }`), next to
   `InputBackend`. The `lighting` crate holds the Logitech implementation, the same way
   the `input` crate is laid out.
3. **Per-macro light:** `Macro.light = { key, color }` (key `G1`..`G9`, `Logo` or any
   bindable key; colour `#RRGGBB`). It lights when the macro starts and is cleared when
   it stops, including a panic stop. A macro with a light, hand-written code or a `luau`
   step gets the `lighting` permission.
4. **`light(key, color)` in Luau** also takes `"off"`. A bad key or colour is a script
   error with its line number. Keys a run lit are cleared when that run ends (the same
   goes for `run_macro` callees).
5. **Giving keys back:** the first lit key starts the SDK. Clearing a key calls
   `LogiLedShutdown`, which hands the whole keyboard back to G HUB's profile, then starts
   the SDK again and relights the keys still lit (a short flicker on those). Save/restore
   per key was dropped (2026-12-21): the SDK can't read G HUB's colours, so "restore" set
   the key to black whenever another key was still lit. Two macros that light the same key
   share it, and whichever stops first clears it.
6. Key names map to SDK KeyName codes: G-keys `0xFFF1`+, Logo `0xFFFF1`, other keys use
   their scan code (`MapVirtualKeyW`), with the 0x100 extended bit for the
   navigation cluster and arrows, and Pause = `0x145`.
7. While a macro runs, its key **pulses** (full colour down to a fifth and back, once a
   second) until the run ends, then the usual give-back. The plugin draws the pulse itself
   (a thread setting the colour every 33 ms, under the same lock as `clear`). It used
   `LogiLedPulseSingleKey` until 2026-12-21, but that effect thread raced the shutdown in
   point 5 and left keys stuck at one shade. The key is the macro's `light` if set, otherwise the key it's on: a
   G HUB keystroke (F13–F21, see ADR 0007) pulses its own G-key LED, any other hotkey its
   last key, in the lens blue `#2B59FF`. Script `light()` calls stay steady. The M1–M3
   LEDs can't be driven: the SDK has no KeyName for them.
