# 0041: App updates come from GitHub Releases, installers unsigned

Date: 2026-12-11 · Status: accepted

## Context

Friends should install Macro tool once and get every later version on their own (PLAN.md
Phase 5). Two choices were open: where the update files live, and Windows code signing
(PLAN §10).

## Decision

Kiar's choices, 2026-12-11:

- **Tauri's updater plugin** (`tauri-plugin-updater`), driven from Rust: `update_check` and
  `update_install` in `src-tauri/src/commands.rs`. The page doesn't use the plugin's JS API,
  so there's no capability for it. The app checks once at start. A new version shows a note
  (bottom right) with "Update and restart", and Settings → Updates shows the version and has
  "Check now". Nothing installs without a click, so an update never closes the app mid-game.
- **Files on this repo's GitHub Releases**, so `KiarTV/script` becomes **public** (a private repo's
  downloads need a login). Endpoint: `releases/latest/download/latest.json`. Before it went
  public, the whole history was scanned for secrets: only the Supabase publishable key and
  noreply/test emails were found.
- **NSIS only** (per user, no admin), `installMode: passive` (a small progress bar, no clicks).
- **Updates are signed with Tauri's minisign key** `%USERPROFILE%\.macro-tool\updater.key`
  (no password, next to `plugin-key.pem`). The public half is in `tauri.conf.json`. If the key is
  lost, every friend has to reinstall by hand: back it up.
- **No Windows code signing for now.** On first install, friends see SmartScreen's "Windows
  protected your PC" → More info → Run anyway. Updates the app downloads itself don't get that
  screen. Signing can be added later without changing the updater.
- `pnpm release <version>` (`scripts/release.mjs`): clean tree, the version must be newer,
  signed build, copy to `macro-tool_<v>_x64-setup.exe`, `latest.json`, commit
  "Release <v>", push, `gh release create --latest`.

## Consequences

- Windows closes the app to run the installer. `on_before_exit` stops the plugins first, so the
  keyboard gets its lights back, the same as tray → Quit.
- GitHub turns spaces in asset names into dots. The Tauri installer name has a space
  ("Macro tool_…"), so the script renames it, or the URL in `latest.json` would 404.
- `--latest` matters: any other release marked latest would hide the app's `latest.json`.
- Antivirus false alarms are more likely while unsigned (global key hook + `SendInput`).
  If friends hit them, revisit signing (Azure Trusted Signing or an OV certificate).
