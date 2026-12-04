---
type: memory
description: Current state of the build — phase, in progress, next up. Update after every milestone.
inject: always
updated: 2026-12-04
---
# Now

Seeded 2026-12-04 from git log and PLAN.md. Keep this short; overwrite stale lines
instead of appending history (history goes in `sessions/`).

## State
- Phases 0–4 built: local core, vision + Luau, G910 lighting, Supabase accounts/sync,
  admin push to Inbox. Phase 5 Settings screen (G HUB import, first-run note) done with
  the redesign (ADR 0014).
- Current work (2026-12-04): editor step kinds and UI polish — click step [[0019-click-step]],
  type text keys-or-text, waits on the lines between step cards, macros start again when
  they end + "wait until it shows" [[0021-repeat-when-done-and-wait-until-found]].

## In progress
- Vault setup (ADR 0020: docs/, scripts/vault.mjs, .claude/ hook + skill, CLAUDE.md
  memory section) is still uncommitted.

## Next
- Phase 5 rest: Tauri updater, NSIS installer, code signing (open decision, PLAN §10),
  local crash logs.

## Open decisions (ask Kiar)
- See PLAN.md §10: app name, code-signing budget, friends sharing with each other.
