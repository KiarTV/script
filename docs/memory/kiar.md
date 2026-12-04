---
type: memory
description: How Kiar likes to work with Claude Code — workflow and cost preferences.
inject: always
updated: 2026-12-04
---
# Working with Kiar

- Kiar forgets slash commands and writes plain prompts: pick the right skill/workflow
  yourself instead of waiting for a command.
- Claude Pro plan: keep usage low. Delegate broad searches and simple subagent work to
  cheaper models (e.g. Haiku) on big tasks.
- Commit titles are plain sentences about what the user gets ("Click step: where, which
  button, quick or held (ADR 0019)").
- Ask only for PLAN.md §10 open decisions or irreversible things; otherwise decide,
  write an ADR, continue.
