# 0034: Plugins are signed helper programs from Kiar's store

Date: 2026-12-07 · Status: accepted

## Context

Kiar wants Discord mute/deafen on G-keys (G HUB's own Discord actions are gone once
"Set them in G HUB" takes all G-keys, ADR 0011), and before that a plugin system:
Logitech (G HUB + lighting), Discord and every other keyboard's lighting (Wooting next)
as separate plugins that friends install from Kiar's own store. Closed: only Kiar
publishes plugins.

## Decision

Kiar's choices, talked through on 2026-12-07:

- **A plugin is its own program** (`plugin.exe`), not a DLL in the app. Macro tool starts
  it and talks JSON lines over its stdin/stdout (`crates/plugin-sdk`: `call` = `light`,
  `action`, `setting`, `stop`; answers `{id, ok|err}`, events `{event, value}`). A crash
  ends only the plugin, and an app update never breaks a plugin (no Rust ABI between them).
  Plugins run in a Job object with kill-on-close, so they end with the app, and without a
  console window. Their stderr goes to the app log.
- **Signed with Kiar's own Ed25519 key.** `manifest.json` names the exe's sha256 and
  `manifest.sig` signs the manifest. The app holds the public key (`plugins::KIAR_KEY`) and
  checks both at install *and at every start*, so a file swapped on disk or in the bucket
  is refused. The private key is in `%USERPROFILE%\.macro-tool\plugin-key.pem` on Kiar's PC
  only (`node scripts/plugin.mjs keygen`, once); `pack <id>` builds, hashes and signs.
  This isn't Windows code signing (still open, PLAN §10).
- **What a plugin can add**, declared in its manifest: `lighting` (keys light through
  it: `plugins::PluginLighting`), `bank` (G-key bank events), `actions` (on a key, as a
  step and in scripts as `<plugin>.<action>(on?)`; a `switch` action flips or sets
  something and answers the new state) and `settings` (buttons on its card; one can hand
  back macros, which are added like any other). Plugins never draw their own UI.
- Scripts get `<plugin>.<action>` only for running plugins, never under a built-in name
  or a removed one (`os`, `require`…). Scripts still reach nothing outside: the plugin is
  Kiar's code, run by the app.
- **Settings → Plugins** (a subpage): one card per plugin with on/off, what it adds, its
  buttons and their answer in plain words, and Remove. "Install from a folder" is Kiar's
  (admin) tool for trying a packed plugin before publishing; it is checked like any
  download. Installed plugins live in `<app data>/plugins/<id>/`; an `off` file there
  keeps one from starting.
- Silent updates and a store visible to everyone signed in (the store itself comes next).

## Consequences

- **The Logitech plugin** (`plugins/logitech`) took over everything G HUB: key lights
  (the LED SDK, was `crates/lighting`), the G-key bank (was `input::watch_ghub_bank`),
  "Import from G HUB" and "Set them in G HUB" (were `engine::ghub` and the import dialog,
  now buttons on its card) and the board's backlight colours (an event, sent again when
  G HUB's settings file changes). The app has no rusqlite, tungstenite or LED code any more;
  without the plugin there are no lights and no M-bank, and G-key hotkeys still work.
  G HUB backups now go to `<app data>/ghub-backup/` from the plugin.
- **The store**: table `public.plugins` (one row per plugin: latest version, the signed
  manifest as text, the signature in base64) and the private bucket `plugins`
  (`<id>/<version>/plugin.exe`). Approved users read, only the admin writes (RLS; checks in
  `supabase/tests/rls_test.sql`). Admin → "Publish a plugin" takes the three packed files,
  runs the app's own check (`plugin_check`) and uploads. Settings → Plugins lists what's
  not installed yet with Install. Once the account is approved, every installed plugin whose
  store version differs is downloaded and installed (`updatePlugins`); `plugin_install`
  takes the program as a raw IPC body, manifest and signature as headers, and verifies
  before writing anything.
- Installing never goes back to an older version, even a signed one (a swapped store file
  could bring back a fixed bug). To undo a bad release, publish the old code as a higher
  version.
- Macros with code get a `plugins` permission (they can call any plugin's actions).

- Every plugin is one more small process. A plugin that hangs on its stdin could hold the
  host's lock while it's written to (shortcut in `Plugins::send`).
- Calls wait 5 s (settings buttons 60 s); lights never wait.
- Losing the private key means signing every plugin again with a new key and an app
  update with the new public key. Back it up.
