# 0039: Scripts get find_color to follow moving things

Date: 2026-12-10 · Status: accepted

## Context

A timing skill check (a needle bouncing over a bar, ~900 px/s at 1080p) can't be followed
with `pixel()`: every call copies the whole window, so scanning a strip or watching a few
spots takes several captures per check and the needle is past the target by then.

## Decision

`find_color({r, g, b}, { area, tolerance = 16 })` → `{x, y}` or `nil`: the first pixel in
the area (rows top to bottom, left to right) whose r, g and b are each within tolerance,
from one capture. Like AutoHotkey's PixelSearch. The spot is the pixel's centre in window
fractions, so `click(at)` / `pixel(at.x, at.y)` land on it. Same `screen` permission as
`pixel`.

## Consequences

Scripts can locate a moving marker once per frame and predict where it will be when the
click lands. Still one full-frame copy per call; if that is ever too slow, crop in the
capture backend.
