# 0050: Autoclickers sit on keys, not in the macros list

Date: 2026-12-24 · Status: accepted (changes ADR 0048's "own page" and "defaults")

## Context

After 0.1.9 Kiar didn't want autoclickers as macros: they belong in the key's right-click
menu like rebinds. He also chose (from options) to delete all four defaults 0.1.9 added,
wanted a decently spaced page instead of one tall column, and wanted far less explaining text
across the whole app ("feels like AI slop").

## Decision

- **A key item, like a rebind:** right-click a key → "Autoclicker…" → `ClickerPage` for that
  key, with "Put it on F7" / "Save" / "Take it off F7". It's a macro with `clicker: true` and one
  Autoclick step, so it's key-only (`keyOnly`): not in the list, no editor, its name on the
  board ("Autoclick left", "Hold E"). Clicking it on the board opens its page.
- **The four defaults are deleted** (0.1.10 deleted them on load and sync spread it; that cleanup went again in 0.1.11).
  Nothing is seeded any more.
- **Page:** one wide grid, three to a row: what / how / how the key starts it, then speed /
  random variation / stop after, then Only in window. No hints.
- **The Autoclick card stays** in the editor's Add step list for flows.
- **Copy/Paste leave the right-click menus** (a macro's menu, a key's "Paste a macro here").
  Ctrl+C/Ctrl+V still copy and paste macros and steps.
- **Text cut app-wide:** field hints, section and row hints, and explaining paragraphs are
  gone. What stays: errors, empty states, live values, safety and consent (panic key, ban
  warning, "nothing runs until they install it"), and controls you can't guess (capture
  keys, Ctrl/Alt/Shift for a combo).

## Consequences

- New UI should follow this: a label and a control, no sentence under it, unless it's one of
  the kinds above.
