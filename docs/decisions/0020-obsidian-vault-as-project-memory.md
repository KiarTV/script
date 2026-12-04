# 0020: An Obsidian vault in docs/ is the project memory

Date: 2026-12-04 · Status: accepted

## Context

Each Claude Code session starts cold: it reads CLAUDE.md and PLAN.md but doesn't know
what the last session did, what's half done, or which traps were already found. Kiar
also wants to see that knowledge himself, not only in chat history.

## Decision

- **`docs/` is an Obsidian vault.** The ADRs in `docs/decisions` become part of it, so
  they show in the graph and backlinks. New: `memory/` (durable notes),
  `sessions/` (one note per day), `templates/`, `Home.md`, `.obsidian/` config
  (Daily notes → `sessions/`, Templates → `templates/`).
- **Context is loaded by a hook, not a command.** `.claude/settings.json` runs
  `node scripts/vault.mjs context` on SessionStart (startup, resume, clear, compact). It
  prints memory notes with `inject: always`, the descriptions of the others, the last two
  session notes and the ADR titles, capped at ~12k characters. It never fails the session.
- **Writing is a skill** (`.claude/skills/vault`) that Claude uses on its own after
  milestones, plus `scripts/vault.mjs log | next | adr` so entries keep one format and
  ADR numbers don't clash.
- **Plain Markdown, no Obsidian plugins or MCP server.** Claude reads and writes with
  its normal file tools, and Obsidian is only the viewer. Nothing in the app reads the
  vault.

## Consequences

- Vault notes are committed with the work they describe. Obsidian's per-user files
  (`workspace*.json`, cache) are gitignored.
- `scripts/vault.mjs` is plain Node with no dependencies. ESLint covers it with
  `/* global process */`.
- The vault is dev tooling only. It doesn't touch PLAN.md phases or the app.
