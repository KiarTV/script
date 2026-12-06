# 0029: Code where you need it: one card turns into code, Code cards get a real editor

Date: 2026-12-06 · Status: accepted

## Context

Editing the Code tab makes the whole macro hand-edited (`code_manual`): every card
folds into one "Edited by hand" card, and "Reset to steps" throws the edits away. Most
people only need code for one part, and the Code card was a plain textarea.

## Decision

- **Turn into code** (step settings): the card is replaced by a Code card holding its
  own generated code (`codegen::card_code`, Tauri `step_code`). Every other card stays
  a step. Not offered for cards that go to another card or Repeat: their code needs the
  numbered loop around it.
- Codegen sets up what a Code card's text uses: `wait_for_image(` / `wait_for_text(`
  helpers, `watch` and `hit` (plain `contains` on the code; a false hit only adds an
  unused local).
- Permissions follow as before: a Code card counts as input + screen + lighting, so a
  shared macro with a converted card asks for more than the click it was.

## Consequences

- The Code tab's whole-macro hand-editing stays for people who want everything as code.
