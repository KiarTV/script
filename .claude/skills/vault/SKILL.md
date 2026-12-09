---
name: vault
description: Project memory in the Obsidian vault at docs/. Use without being asked - after every milestone or commit (log it, update now.md), when a bug took more than one try (add a gotcha), when Kiar states a preference or decision, when a decision isn't in PLAN.md (write an ADR), and when Kiar asks what was done, what's next, or to remember or forget something.
---

# Project memory (Obsidian vault in `docs/`)

`docs/` is an Obsidian vault Kiar browses. It's the memory between Claude Code sessions.
The SessionStart hook already printed the important parts (now.md, gotchas, Kiar's
preferences, the last two session notes, the ADR list), so don't re-read those at the
start. Read other notes when they are relevant.

## Layout

- `docs/memory/*.md`: durable knowledge, one topic per file. Frontmatter:
  `type: memory`, `description:` (one line, shown in the context list),
  `inject: always | no`, `updated: YYYY-MM-DD`.
  - `now.md`: current phase, in progress, next, open questions. Overwrite stale lines
    and keep it under ~40 lines. History goes in sessions, not here.
  - `gotchas.md`: one line per trap, with the ADR or commit that explains it.
  - `kiar.md`: how Kiar wants to work. Only what he said or clearly showed.
- `docs/sessions/YYYY-MM-DD.md`: daily log, with `## Log` and `## Next`.
- `docs/decisions/NNNN-title.md`: ADRs (CLAUDE.md rule).
- `docs/templates/`: Obsidian templates. Don't put knowledge there.

## When to write (no command needed)

| Moment | Do |
|---|---|
| After a milestone / commit | `node scripts/vault.mjs log "<what changed, user-facing, one line>"`, then update `memory/now.md` |
| Before stopping with work left | `node scripts/vault.mjs next "<the next concrete step>"` and update "In progress" in now.md |
| A bug took more than one try | Add a line to `memory/gotchas.md` |
| A decision not in PLAN.md | `node scripts/vault.mjs adr "<title>"`, then fill in Context / Decision / Consequences |
| Kiar says how he likes things | Add it to `memory/kiar.md` |
| A new topic worth keeping (e.g. a crate's quirks, test setup) | New `memory/<topic>.md` from `templates/memory.md`, `inject: no` unless every session needs it |
| Kiar says "forget X" | Delete the line, don't soften it |

Session logs and vault edits go in the same commit as the work they describe.

## How to write

- Short, plain sentences, the same voice as the commit titles. No secrets or keys.
- Link with Obsidian wikilinks by file name: `[[0019-click-step]]`, `[[gotchas]]`.
- Bump `updated:` when you change a memory note.
- Keep the injected notes (`inject: always`) small. The hook cuts the context at ~12k
  characters, so move detail into a non-injected note and leave one line pointing to it.
- Don't copy PLAN.md, DESIGN.md or CLAUDE.md into the vault. Link to them.
- Don't touch `docs/.obsidian/` except to fix the config on purpose.
