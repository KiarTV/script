# 0004: Phase 2 vision and Luau runner

Status: accepted (2026-11-29)

1. **Luau runs every macro.** The Phase 1 native step runner is replaced. A trigger runs
   the macro's Luau: generated from the steps, or `code` when `code_manual` is on. The
   loop lives in the script (`every_ms`). `toggle_with(keys, fn)` just calls `fn`,
   because the engine already handled the trigger. Test run and "once" mode set a
   one-pass flag, so `every`/`every_ms` run their body once.
2. **Step model changes from PLAN.md §4:**
   - `check` is folded into `find_image`/`read_text` as `if_missing: restart | stop |
     continue`, plus `wait_ms` (keep looking up to N ms, e.g. 25 s for a fish bite).
   - New `wait {ms}` step.
   - New do-actions: `click_match`, `click_at {x, y}` (window fractions),
     `hold_click {ms}`, and `times` + `gap_ms` on clicks.
   - `luau {code}` step.
   - With `code_manual` on, the Steps view shows one "Code edited by hand" card.
3. **API additions to §5:** `mouse.down(button?)` and `mouse.up(button?)` (the fishing
   cast holds the button). `loadstring`, `require`, `getfenv` and `setfenv` are set to nil
   before `sandbox(true)`.
4. **Template matching uses zero-mean NCC** (OpenCV's `TM_CCOEFF_NORMED`), written in
   `vision::matcher` with rayon. imageproc's `CrossCorrelationNormalized` isn't
   zero-mean: on the fixtures it scored a region **without** the Shop button at 0.95, so
   a similarity setting meant nothing. Zero-mean scores the real match 0.94 and the
   missing case 0.22.
   - Templates keep the window width they were captured at (`asset_info`) and are scaled
     by `current_width / captured_width`. There's no multi-scale search.
   - Transparent template pixels become the mask.
   - Downscale ×2/×4 while the template's short side stays ≥ 20 px.
   - A flat (single-colour) template can't be matched and reports "not found".
5. **Capture:** one Windows Graphics Capture session per target window keeps its latest
   frame. `grab` crops it to the client area (DWM frame bounds vs `ClientToScreen`) and
   returns the client origin on screen for clicks. The target is the macro's window
   filter, or the foreground window for "Any window". The capture border is off.
6. **OCR:** crop to the area, upscale 2× (CatmullRom), no threshold, BGRA straight into a
   `SoftwareBitmap` (ADR 0002).
7. **`notify(text)`** shows a toast in the app. Nothing goes to the network.
8. `image` and `imageproc` build with `opt-level = 3` in dev too. Pixel loops are ~10×
   slower otherwise.
