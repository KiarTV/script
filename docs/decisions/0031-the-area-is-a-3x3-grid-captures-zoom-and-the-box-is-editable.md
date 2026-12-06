# 0031: The area is a 3×3 grid; captures zoom and the box is editable

Date: 2026-12-06 · Status: accepted

## Context

Kiar: the four fixed area spots were too few; wanted a 3×3 grid with Shift to pick several,
and more control when capturing a picture from the game (zoom, resizing the box).

## Decision

- The area picker is a 3×3 grid of the window. A click picks one cell; Shift-click picks
  the block from the last clicked cell to this one (like a spreadsheet range). It's saved
  as one rectangle in window fractions (thirds), so the engine and file format don't change.
  Old presets still load and show as the cells they cover. "Whole window", "Watched area"
  and "Mark on screen" stay as links.
- Grid blocks get names in the sentence ("the top right", "the left column", "4 squares
  of the window"); other boxes stay "a marked area".
- Shift picks a block, not any set of cells: an area is one rectangle. Separate cells
  would need several areas per step (engine change); not done.
- The capture window: zoom with Ctrl+wheel or − / + / Fit (to 1600%, real pixels from
  200%), middle-drag pans, the box has 8 handles and moves by dragging it; arrows move it
  (Shift: 10 px), Alt+arrows resize; the toolbar shows the size and a zoomed cut-out.
  The box is kept in frame pixels, so zoom never changes what is saved.

## Consequences

- `areaGrid.ts` mirrors the preset boxes in crates/vision/src/area.rs; change both together.
