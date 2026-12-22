---
type: index
---
# Macro tool — project vault

This folder (`docs/`) is an Obsidian vault and the long-term memory for Claude Code.
Open `D:\Coding\.Tools\Macro - Tool\docs` (before: `D:\Coding\script-tool\docs`) as a vault in Obsidian to browse it.

At the start of every Claude Code session a hook (`scripts/vault.mjs context`) loads the
notes marked `inject: always`, the last session logs and the list of decisions into
Claude's context. How Claude reads and writes here: `.claude/skills/vault/SKILL.md`.

## Where things live

| Folder | What | Who writes |
|---|---|---|
| [[now]] (`memory/now.md`) | Current phase, what's in progress, what's next | Claude, after each milestone |
| `memory/` | Durable knowledge: [[gotchas]], [[kiar]], anything worth knowing next session | Claude + Kiar |
| `sessions/` | One note per day: what was done, what's next | Claude via `node scripts/vault.mjs log` |
| `decisions/` | ADRs (`NNNN-title.md`), as CLAUDE.md asks | Claude via `node scripts/vault.mjs adr` |
| `templates/` | Templates for Obsidian (Templates + Daily notes plugins) | — |

This is the standard project vault (same layout in Kiar's other projects; template in his
brain under `setup/project-vault`). `node scripts/vault.mjs check` finds broken links.

Root docs outside the vault: `PLAN.md` (scope and phases), `DESIGN.md`, `PRODUCT.md`,
`CLAUDE.md`.

## Memory notes

```query
path:memory
```

## Decisions

```query
path:decisions
```

## Recent sessions

```query
path:sessions
```
