# Example macros

Starting points for the Phase 2 acceptance check. All of them are switched off.

## Install

Copy the `.json` files and the `assets` folder into the app's macros folder,
`%APPDATA%\dev.kiar.macrotool\macros\`, then restart Macro tool:

```powershell
Copy-Item docs\examples\*.json, docs\examples\assets "$env:APPDATA\dev.kiar.macrotool\macros\" -Recurse -Force
```

## Auto-fish (F6)

The core loop of `fish_macro.py`:

1. Wait up to 2 s for `hold_to_cast.png`.
2. Hold the left button for 1.1 s.
3. Wait up to 25 s for "fast" in the reel area.
4. Reel: 14 clicks, up to 3 bursts while "Click Fast" is still visible.
5. Wait 3.5 s.

Before the first run:

- **Re-capture `hold_to_cast.png`** in the editor with "Capture from screen". The copied
  file doesn't know which window size it came from, so it's matched unscaled.
- Use Test run with the rod out to check that it finds the picture (the result shows the
  similarity %).

Not rebuilt: rod equip, camera fix, water search, spawn alerts, catch log. Discord alerts
are never rebuilt (scripts can't use the network).

## Sell when bag is full (F7)

Every 2 s it reads the top left. When that contains "40/40", it runs
**Open shop and sell all**:

- It clicks the Shop button at its position in the fixture screenshots (5.6 % across,
  42.5 % down).
- Then it clicks the middle-lower screen, which is a **placeholder**: pick the real
  "Sell all" spot with "Pick on screen".
- Then it presses Esc.

Adjust the area and the text to your real bag counter.
