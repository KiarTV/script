# 0002: Phase 0 spike results

Status: accepted (2026-11-29). Machine: Kiar's main PC, AtlasOS, RX 9070 XT.
Code: `spikes/` (throwaway). Fixtures: `fixtures/` (real Roblox screenshots, 1919×1079).

| # | Spike | Result | Numbers |
|---|---|---|---|
| 1 | Windows OCR on AtlasOS | **Pass, with conditions** | Full frame: ~80–100 ms. Cropped area: 2–18 ms |
| 2 | `windows-capture`, one window ≥ 30 fps | **Pass** | Roblox 1920×1032: 55.6 fps. VS Code: 54.2 fps. Both include the CPU copy |
| 3 | `imageproc` match in a region < 30 ms | **Pass, with conditions** | Bobber-sized 42×42: 7.5 ms at ½ scale. 180×68 button: 4 ms at ¼ scale |
| 4 | `mlua` Luau sandbox | **Pass** | Rust fn callable. `os.execute` is nil |

## 1. OCR (`cargo run --release --bin ocr`)
- `Windows.Media.Ocr` works on AtlasOS. **Only the `de-DE` recognizer is installed**, and
  en-US OCR isn't available even though en-US is a user language. German recognition
  reads English game text fine. Installing the en-US OCR capability is optional.
- Whole frame: plain UI text reads correctly ("Slow Mode", "spawned in", the full
  "Grab your net…" line). Outlined game fonts fail ("THE BUTTERFLY BLOOM…", "Shop").
- **Cropped area, 2× upscale (CatmullRom), no threshold** reads the outlined fonts:
  "THE BUTTERFLY BLOOM HAS BEGUN!" (18 ms), "ALL EGG RESET!" (4 ms), "Shop" (3 ms).
  The fish_macro.py preprocessing (gray, threshold 200, inverted) did no better and
  broke "Shop" → "Shqp". "Slow Mode" failed in both variants, because the crop clipped
  the "S".
- **Decision for Phase 2:** `read_text` always crops to the area and upscales 2× before
  OCR, with no thresholding by default. Areas need a small margin around the text.
  No Tesseract/ONNX fallback is needed for now.

## 2. Capture (`cargo run --release --bin capture -- "Roblox"`)
- Window capture by title works. 55.6 fps on Roblox, with every frame copied to a CPU
  buffer (7.9 MB BGRA). Windows Graphics Capture only sends frames when the window
  changes, so a static window can report a lower fps. That's expected and fine.

## 3. Template matching (`cargo run --release --bin match`)
Templates are cut from one screenshot and searched in a *different* screenshot.
Normalized cross-correlation, region-limited, mean of 10 runs, timing includes crop
and downscale.

| Template | Setting | Score | Time |
|---|---|---|---|
| gear 42×42, no mask | any | 0.83–0.86 at the **wrong** icon | n/a |
| gear 42×42, round mask | full scale, parallel | 0.991 | 53 ms |
| gear 42×42, round mask | ½ scale, parallel | 0.991 | **7.5 ms** |
| Shop 180×68 | ½ scale, parallel | 0.990 | 31 ms |
| Shop 180×68 | ¼ scale, parallel | 0.988 | **4 ms** |

- **Masks matter.** Roblox UI icons sit on see-through backgrounds. Without a mask, the
  background in the template's corners outweighs the icon and the wrong icon wins.
  Phase 2: templates captured from a non-rectangular icon need a mask. A round mask
  is a good default for round buttons, and transparent PNG pixels should become mask
  pixels.
- **Cost grows with template area × region area.** Pick the downscale per template so
  the scaled template stays about ≥ 20 px on its short side: ½ for bobber-sized, ¼ for
  large buttons. Always use the `rayon` parallel variant (3–6× faster).
- Single-threaded full-scale matching is far too slow (up to 2.6 s). OpenCV isn't
  needed with the rules above.

## 4. Luau sandbox (`cargo test` in `spikes/`)
- `sandbox(true)` + a Rust function registered before sandboxing: callable from Luau.
- `os.execute` → "attempt to call a nil value". `io` is nil. `require('x')` errors.
  Library tables are read-only (`string.len = nil` errors).
- `set_interrupt` with a counter stops `while true do end`. That covers the §5
  instruction budget.
- **Gap:** `loadstring` still exists after `sandbox(true)`. PLAN.md §5 forbids it, so
  Phase 2 must set it (and `require`) to nil before sandboxing, with a test.
