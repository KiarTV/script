# 0001: Phase 0 setup choices

Status: accepted (2026-11-29)

Choices PLAN.md doesn't make, decided while setting up Phase 0.

1. **Crates appear when they get code.** The root workspace starts with `src-tauri` only.
   `crates/engine`, `input`, `vision`, `script` and `lighting` are added in the phase that
   first fills them, so there are no empty crates to build and lint.
2. **One root `package.json`.** The React app lives in `ui/`. Vite runs with `root: "ui"`.
   One package, so no pnpm workspace.
3. **Fonts are bundled** via `@fontsource/*` (Schibsted Grotesk, Atkinson Hyperlegible,
   Fragment Mono) instead of the mockup's Google Fonts link. The app makes no network
   calls besides Supabase (safety rule 4) and works offline.
4. **Spikes are a separate Cargo workspace** (`spikes/`, excluded from the root one), so
   `windows-capture`, `imageproc` and `mlua` don't slow down `pnpm check`. Spikes are
   throwaway code.
5. **No `bobber.png` exists yet.** The match spike uses a template cropped from a real
   game screenshot (`fixtures/`) at known coordinates. The real bobber template is
   captured in Phase 2.
6. **App identity is provisional:** product name "Macro tool", identifier
   `dev.kiar.macrotool`, set only in `src-tauri/tauri.conf.json` (final name is an open
   decision, PLAN.md §10).
