---
type: memory
description: How Kiar likes to work with Claude Code — workflow and cost preferences.
inject: always
updated: 2026-12-04
---
# Working with Kiar

- Kiar forgets slash commands and writes plain prompts: pick the right skill/workflow
  yourself instead of waiting for a command.
- Claude Pro plan: keep usage low, same quality. Delegation rule for the whole project
  (Kiar, 2026-12-09): a spawn costs ~10-20k cold tokens, so delegate only jobs that would
  put >5k tokens in the main context. Haiku: doc lookups (Context7), repo sweeps, reading
  big files for one fact, summarising long check output; ask for a capped, exact answer.
  Sonnet: well-specified multi-file code (exact files + rules), main session reviews the
  git diff. Opus/main: planning, UX logic, format changes, reviews, screenshots, commits,
  vault. Small reads/edits stay in the main session. One agent per disjoint file group.
- Commit titles are plain sentences about what the user gets ("Click step: where, which
  button, quick or held (ADR 0019)").
- Ask only for PLAN.md §10 open decisions or irreversible things; otherwise decide,
  write an ADR, continue.
