# 0018: Dark theme as a negative of the bitmap world

Date: 2026-12-04 · Status: accepted

## Context

Kiar wants a dark mode and likes the current look. The app is opened mid-game, often in
a dark room, so a dark option is useful. The direction contract (ADR 0014) rules out the
"dark RGB gamer suite" look, so dark mode can't turn into a different world.

## Decision

- **Same world, printed as a negative.** Only the colour tokens change, on
  `<html data-theme="dark">` (styles.css). Paper takes light mode's ink (`#0B0B0F`), ink is
  near-white (`#F5F5F7`), the ground behind is a step lighter (`#141419`). So a reversed
  plate (New macro, the selected pill, the selected step, the running row) is a white plate
  on black. A first try with graphite paper (`#1A1A20`) felt washed out next to the
  light theme's pure white paper. Hot pink and
  highlighter yellow stay the same. Lens blue is lightened to `#7088FF` so it can be read
  on black.
- **The running row's pink key** uses `hot-ink`: `#FF2E7E` on the ink plate in light,
  `#D6005A` on the white plate in dark (4.8:1; `#FF2E7E` there would be 3.1:1).
- **The rail stays the ink rail** (`.stay-light`), white plate for the current page, with a
  hairline (`border`) on its edge: rail and paper are both `#0B0B0F`, so without it the
  frame, the light theme's sharpest line, disappears.
  Tried and rejected: a white rail (the exact negative of the frame; too bright at
  night) and a graphite rail (read like any dark app). Kiar also compared three tonal
  variants in Impeccable live mode (graphite paper, black stage, low glare) and kept this
  one.
- **The drawn keyboard turns black**, like most real keyboards: case, plate and keys are one
  black material whose form comes only from light on the edges, a dark silhouette on the
  ground like the G910 photo. Tried and rejected: a graphite case with a black plate (read
  as a bezel) and a stepped charcoal family (grey on grey). The caps that hold
  a macro turn white (the reversed plate), the running one with a pink legend
  (`hot-ink`). Legends stay neutral grey: light on the board means a running macro
  (backlight-coloured legends were tried and rejected). Its materials are CSS variables (`--kb-*` in styles.css, one set per
  theme), so a theme stays pure CSS.
- **Some parts stay light-theme in both (`.stay-light`)**: the rail, dark text on pink or
  yellow fills, and everything on Kiar's G910 photo, which has its own fixed colours.
- **`shade` token** (`#0B0B0F`, the same in both themes) for shadows, scrims and text on
  yellow. A shadow is never light.
- **Switch:** Settings → Look: Like Windows (default, follows Windows' app mode through
  `prefers-color-scheme`), Light, Dark. Saved per PC in localStorage
  (`macro-tool:theme`), like the keyboard choices.

## Consequences

- New UI must use tokens. A literal `#0b0b0f`/`white` breaks dark mode. Anything placed
  on a fixed-colour object (keyboard, pink, yellow) goes inside `.stay-light`.
- The page can flash light for a frame before the script sets `data-theme` on startup.
  That's acceptable for now.
- Preview: `ui/preview.html?theme=dark`.
