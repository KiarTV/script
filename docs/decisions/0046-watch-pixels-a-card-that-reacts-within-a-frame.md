# 0046: Watch pixels: a card that reacts within a frame

Date: 2026-12-20 · Status: accepted

## Context

Kiar wanted to watch one pixel, or a few, and trigger something with the least possible
delay. The existing looks are slow for that. "Wait until it shows" re-checks every 80 ms
(ADR 0021). Every `pixel()`/`find_color` copies and crops the whole frame (three
full-frame copies), and nothing says when the game drew a new frame, so a loop re-reads
the same one. The capture session also ran at Windows' default update pace.

## Decision

Kiar picked these from options:
- **A card**, "Watch pixels", not a trigger. It waits until the pixels match, then the
  next cards run. Exits like a picture card: "there", and "not there" only with a
  give-up time.
- **Per card switches:** "it turns this colour" (the colours picked on a capture) or
  "it changes" (from how it looked when the card started); "all of them" or "any one".

How it is fast:
- The capture keeps a frame number and wakes waiters (`Condvar`) when a frame arrives.
  `CaptureBackend::sample` waits for a frame newer than the last one and reads only the
  asked pixels, under the lock, with no copy. The check runs in Rust
  (`Host::wait_pixels`), not in Luau, so a match is seen microseconds after the frame
  lands. Stop and the give-up time are checked at least every 50 ms.
- Capture sessions ask Windows for a 1 ms minimum update interval, so frames come as fast
  as the game draws them. Where Windows can't set it, the session falls back to the
  default.
- Luau: `wait_pixels({ {x, y, color = {r, g, b}?}, ... }, { tolerance, any, ms }) → bool`.
  A spot without a colour waits for a change. The card generates one call.
- Picking: the capture window's "pixels" mode. Each click takes one pixel, at its centre,
  and its colour. Undo removes the last one.

## Consequences

- The reaction time is about one captured frame plus the input. The floor is WGC itself:
  it only sees what the compositor shows.
- The faster interval means more frames are copied to the CPU while any capture session is
  open (every look, not only pixel watches). Watch CPU use on 4K at high refresh rates.
  If it hurts, crop in `on_frame_arrived` or raise the interval for non-pixel looks.
- No live "Test" on this card yet (picture and text cards have one, ADR 0023).
