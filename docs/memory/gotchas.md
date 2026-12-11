---
type: memory
description: Things that bit us and must not bite again — Windows, games, tooling quirks.
inject: always
updated: 2026-12-06
---
# Gotchas

One line each, with the ADR or commit that has the details. Add a line whenever a bug
took more than one try to understand.

- AtlasOS strips Windows components: if a WinRT/OS feature fails, suspect AtlasOS first.
- `WH_KEYBOARD_LL` goes deaf while our WebView2 window has focus → hotkeys use Raw Input
  (`RIDEV_INPUTSINK`). Never call `set_device_event_filter` — it takes the keys back. [[0017-raw-input-instead-of-keyboard-hook]]
- Games that read the keyboard directly (ARK, Unreal) misread enigo's Unicode text
  (VK_PACKET) → type each character as its real key via `VkKeyScanW` (commit 340a71c).
- Old macro files upgrade on load in model.rs (`MacroFile`, `upgrade_step`): change the
  format there, never by hand in saved files. [[0019-click-step]] [[0021-repeat-when-done-and-wait-until-found]]
- `pnpm check` must pass before every commit (fmt, clippy -D warnings, cargo test,
  eslint, tsc, vitest).
- Another session's Vite may hold port 5173 (and its hot-reloaded modules); screenshot
  the preview from your own: `pnpm exec vite --port 5174 --strictPort --bypass-lock`.
- pnpm is strict: a package that's only installed through another (e.g.
  `@codemirror/autocomplete` via `codemirror`) can't be imported until it's a direct dep.
- Jump targets (`go_to`, `found_go_to`, Repeat) are card indexes from 0: when cards move
  or go, `retarget` in flow.ts must follow them. [[0026-picture-and-text-steps-can-go-to-any-step-found-or-not]]
- Games read the mouse once a frame (Roblox): a cursor jump plus a same-instant tap is
  missed → `click(at)` hovers `AIM_SETTLE_MS` first (script/lib.rs).
- Matcher sums in f32 cancel on bright, near-flat patches (scores over 100%) → patch sums
  are exact integers in `ccoeff_rows` (vision/matcher.rs).
- Plugin protocol requests flatten the call into `{id, call, …}`: a call field named `id`
  collides with the request id (the plugin never answers). Settings use `setting`. [[0034-plugins-are-signed-helper-programs-from-kiars-store]]
- Discord RPC puts back voice settings an app changed when that app disconnects: the
  Discord plugin must keep its connection open, never one connection per press. Never open
  a second one either (Discord took 24 s to greet it), and don't ask GET_VOICE_SETTINGS per
  press (1–635 ms: it lists audio devices); follow VOICE_SETTINGS_UPDATE instead. Don't
  wait for a SET's answer either (17–446 ms): send and go, as Elgato's plugin does. [[0035-discord-mute-and-deafen-through-a-plugin-on-a-key-or-as-a-st]]
- Working on a plugin: `pnpm plugin dev <id>` with `pnpm tauri dev`, never pack/install by
  hand. A dev build needs its own Connect (its folder is target/dev-plugins/<id>). [[0036-plugin-dev-builds-run-unsigned-in-the-debug-app-and-restart-]]
- Before publishing a plugin: `cargo test -p plugins -- --ignored` checks every package in
  dist/plugins against Kiar's real key (Node's signature ↔ the app's check).
- Alt+Tab broke looks: the front window is then the task switcher (can't be captured:
  "Failed to convert item to GraphicsCaptureItem"), and fullscreen games minimize (no
  picture). The engine's `grab` (host.rs) now waits until the window can be seen, says so
  once in the log, and stops cleanly via `script::STOPPED`. Never fail a macro on one bad capture.
- Timing skill checks (ADR 0039): every `pixel()`/`find_color()` call copies the whole
  frame (~ms each), and from "script sees a frame" to "game counts the click" is ~60 ms
  (measured on a 60 fps Medal clip, Pyramids game). Follow the marker with one
  `find_color` per frame, average its speed, and click ahead; `wait()` is too coarse for
  sub-frame timing, spin on `now()` for the last few ms.
- Timing click (ADR 0040): a marker colour close to the zone's (Pyramids needle line
  #fff5db vs zone #fff7c7, 20 apart) plus a high tolerance made each match the other, so it
  never clicked. timing_click now caps the tolerance below half the gap; pick the knob.
- GitHub turns spaces in release asset names into dots: the Tauri installer ("Macro tool_…")
  must be renamed before upload or `latest.json`'s URL 404s (`scripts/release.mjs` does it).
  [[0041-app-updates-come-from-github-releases-installers-unsigned]]
