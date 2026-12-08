# 0036: Plugin dev builds run unsigned in the debug app and restart on save

Date: 2026-12-08 · Status: accepted

## Context

Trying a plugin change took: `pack` (release build + signing), Admin → Install from a
folder, and testing by hand, for every change. Kiar called it terrible.

## Decision

- `pnpm plugin dev [id…]` (`scripts/plugin.mjs dev`; all plugins without ids) builds
  `plugins/<id>` in debug and rebuilds on every save in `plugins/<id>/` (the SDK rebuilds
  them all). Each build goes to `target/dev-plugins/<id>/` as a **new** `plugin-<time>.exe`
  (Windows can't overwrite a running exe), then `manifest.json` from `plugin.json`.
- The **debug** app (`pnpm tauri dev`) watches that folder (`Plugins::watch_dev`, every
  0.5 s): a new manifest stops the plugin and starts the newest exe **unsigned**, in place
  of the installed one. Settings → Plugins marks it "Dev build". Ctrl+C in the script
  deletes the manifests, and the app goes back to the installed, signed plugin.
- The call is behind `#[cfg(debug_assertions)]` in `src-tauri`: a release app never runs an
  unsigned plugin. Signing, the store and `pack` are unchanged for what friends get.
- Plugin stderr is logged at info, not warn: the plugin's own lines carry their level.

## Consequences

- The loop is: save → about 2 s later the app runs the new plugin. Connect state lives in
  the dev folder (`target/dev-plugins/<id>/token.json`), so a dev build needs its own
  Connect once.
- A plugin's state (a Discord connection, a switch) starts fresh on every rebuild.
- `pack` + publish are still the way to ship; `cargo test -p plugins -- --ignored` still
  checks the packed files.
