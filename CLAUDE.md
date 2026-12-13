# CLAUDE.md — Macro tool

Windows desktop macro app. Seeing the screen is the core feature: template matching +
OCR, then input actions. Tauri v2 (Rust) + React/TypeScript UI. Full scope, order and
decisions: **PLAN.md** (read it first, every session).

## How to work here
- Work on **one phase of PLAN.md at a time**, in order. Don't build later-phase
  features early. Start each phase in plan mode and list the tasks before coding.
- Small, reviewable commits: one milestone = one commit with a clear message.
- Before adding or using any crate/package API, check current docs with **Context7**
  (Tauri v2, `windows`, `mlua`, `windows-capture`, `enigo`, `imageproc` change often).
- When a decision isn't in PLAN.md, write a short ADR in `docs/decisions/NNNN-title.md`
  and continue. Ask Kiar only for the "Open decisions" in PLAN.md §10 or anything
  irreversible.
- UI work follows DESIGN.md and the tokens in PLAN.md §7 (2026-12 redesign, ADR 0014;
  the old mockup is gone, in git history only). Use the frontend-design
  skill for new screens. Don't invent new colours or fonts. Look at UI changes in
  `ui/preview.html` (mocked backend) with a screenshot before handing them over.

## Memory (Obsidian vault in `docs/`, ADR 0020)
- A SessionStart hook loads `docs/memory/` notes marked `inject: always`, the last session
  notes and the ADR list. Trust it, and read other memory notes when relevant.
- Standard project vault (same layout in Kiar's other projects). Facts about Kiar, his PC
  or other projects go to his brain (its own hook explains it), not here.
- Keep it current without being asked (skill: `vault`): after every milestone run
  `node scripts/vault.mjs log "..."` and update `docs/memory/now.md`. New traps go in
  `docs/memory/gotchas.md`. New ADRs: `node scripts/vault.mjs adr "Title"`.
- `.claude/`, `.impeccable/`, `docs/memory/`, `docs/sessions/` and `docs/.obsidian/` are
  gitignored (the repo is public): they live on this PC only. ADRs are committed with the work.

## Commands (PowerShell, from the repo root)
- `pnpm install`: install UI deps
- `pnpm tauri dev`: run the app
- `pnpm check`: fmt + clippy (-D warnings) + cargo test + eslint + tsc + vitest.
  **Must pass before every commit.**
- `cargo test -p vision`: vision tests against `fixtures/`
- Plugins: `pnpm tauri dev` also builds every `plugins/<id>` and rebuilds it on save; the
  app restarts it, unsigned, with the installed plugin's login (ADR 0036). To ship:
  `pnpm plugin pack <id> <new version>` → Admin → Publish a plugin → pick `packed\<id>`.

## Architecture rules
- `crates/engine` has no Tauri dependency. Windows code sits behind traits
  (`InputBackend`, `CaptureBackend`, `OcrBackend`, `LightingBackend`) with fakes for
  tests.
- Tauri layer = thin: commands + events + tray. No business logic in `src-tauri`.
- Macros are data (PLAN.md §4). Steps generate Luau. `code_manual` blocks
  regeneration.
- Areas are fractions of the target window, never absolute pixels.

## Safety rules (never break these)
- The panic key (`Pause`) always stops everything and can't be overridden by a macro.
- Luau runs with `sandbox(true)` and only the PLAN.md §5 API: no `os`/`io`/`require`/
  network/files. Add a test whenever the API grows.
- Shared macros never run without explicit user consent; every update needs to be
  accepted again.
- No telemetry. No secrets in the repo or the client (Supabase service key stays
  server-side). RLS on every table.
- Don't add anti-cheat evasion, process injection, or kernel drivers, even if asked
  in passing. Flag it instead.

## Code style
- Rust: `thiserror` for library errors, `anyhow` only in binaries/spikes, no `unwrap()`
  outside tests, `tracing` for logs.
- TS: strict mode, no `any`, Zustand stores per feature, components in
  `ui/src/features/<feature>/`.
- Tests: unit tests next to code; vision tests use real PNG fixtures with expected
  match coordinates.

## Environment
- Kiar's main PC: Windows with **AtlasOS** (some Windows components stripped). If a
  WinRT/OS feature fails, suspect AtlasOS first and note it.
- GPU: RX 9070 XT. Keyboard: Logitech G910 (lighting is Phase 3, optional).
- Existing Python reference macro: `D:\Coding\Script\OCR\fish_macro.py` (read-only
  reference for Phase 2; don't modify it).