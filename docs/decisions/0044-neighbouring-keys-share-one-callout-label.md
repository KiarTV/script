# 0044: Neighbouring keys share one callout label

Date: 2026-12-14 · Status: accepted

## Context

Callouts above the board started at their key and were stacked in rows so they never
overlapped. Keys next to each other (G6–G9, F6–F8) can't sit side by side, so each one went
a row higher: on Kiar's board 7 rows, which pushed the keyboard far down. Three layouts were
prototyped in the preview (`?crowd=1`): labels fanned out in one row with angled lines,
labels split above and below the board, and neighbours merged into one label. Kiar picked merge.

## Decision

- `groupLabels` (keyboard.ts): one row of labels. A key joins the label on its left if it's a
  neighbour (under 1.6 keys away) or would sit under that label anyway. A shared label lists
  every macro with its own key chip, and widens (up to 1.6 labels) toward the next one so
  names fit.
- One line from the shared label's underline down to each of its keys.
- Right-click on a row of a shared label opens that row's key menu.
- The left-side labels (G1–G5, photo-board left keys) stay as they were.

## Consequences

- The board sits right under one row of labels, however many keys are bound.
- A long run of bound keys (a whole F-row) makes one tall list instead of a wide staircase.
- On a narrow board (no key chips under 880px) a shared list shows names only; the lines say
  which key is which.
