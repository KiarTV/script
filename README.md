# Macro tool

A Windows macro app that **looks at the screen**. A macro can find a picture on screen,
read text off it, and then act: click, press keys, type, or start another macro. Plain
hotkey macros (auto-click, hold a key) work too.

Each macro reads like a sentence ("When F6 is on, find the bobber in the middle, then
click it"). You build it from steps, without code. When steps aren't enough, any step
can turn into a script (sandboxed [Luau](https://luau.org)). Your macros sit on a
picture of your keyboard, so you can see which key does what.

> Built for Kiar and a few friends. Signing in needs an account Kiar has approved.

## Install

1. Download `macro-tool_<version>_x64-setup.exe` from the
   [latest release](https://github.com/KiarTV/script/releases/latest) and run it.
   It installs for your Windows user only and doesn't need admin rights.
2. The installer isn't code-signed yet, so Windows shows **"Windows protected your PC"**.
   Click **More info → Run anyway**. This only happens on the first install.
3. That's it. When a new version is out, the app shows a note: click **Update and
   restart**.

Windows 10/11, 64-bit.

## What it can do

- **Find a picture** on screen (template matching) and click it or wait for it.
- **Read text** from part of a window (Windows OCR) and branch on what it says.
- **Click, press, hold, type**, with waits that can vary at random.
- **Branches and loops**: "if it's there, go to step 3", repeat cards, a timing
  click for skill checks.
- **Scripts** for anything else: a small, sandboxed Luau API (no files, no network).
- **Areas are parts of the window**, not screen pixels, so macros keep working when
  the window size changes.
- **Plugins** from Kiar's store, signed and checked at every start: Logitech (G HUB
  import, G-keys, key lights) and Discord (mute, deafen, volumes on a key).
- **Accounts and sync** (Supabase): your macros on every PC, and macros shared by
  Kiar arrive in your Inbox. Nothing runs until you accept it.

## Safety

- **Pause stops every macro**, in any window, at any time. No macro can change that.
- Scripts run in a sandbox, without access to files, other programs or the network.
- No telemetry. The log stays on your PC (Settings → Logs).
- **Many online games forbid macros, and accounts get banned for them.** This app
  doesn't hide from anti-cheat and never will. Check the game's rules first.

## Build from source

Needs [Rust](https://rustup.rs), [Node.js](https://nodejs.org) and
[pnpm](https://pnpm.io), on Windows.

```powershell
pnpm install
pnpm tauri dev      # run the app
pnpm check          # fmt, clippy, Rust tests, eslint, tsc, vitest
```

`ui/preview.html` (in `pnpm dev`) shows the UI with a mocked backend, without starting
the app.

## Layout

```
crates/engine     macro model, triggers, runner, panic stop (no Tauri)
crates/input      hotkeys and input simulation
crates/vision     window capture, template matching, OCR
crates/script     Luau sandbox and the macro API
crates/plugins    plugin host and signature checks
crates/plugin-sdk what a plugin speaks
plugins/          the Logitech and Discord plugins
src-tauri/        the Tauri app: commands, events, tray, updater
ui/               React + TypeScript interface
supabase/         database migrations and row-level security tests
fixtures/         screenshots and templates for the vision tests
docs/decisions/   one short note per design decision (ADRs)
```

[PLAN.md](PLAN.md) has the full scope and build order and [DESIGN.md](DESIGN.md) the
look. The ADRs in [docs/decisions/](docs/decisions/) record why things are the way they are.

## License

No license yet: all rights reserved. You can read the code, but please ask before you
reuse it.
