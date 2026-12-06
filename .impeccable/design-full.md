---
name: Macro tool
description: Windows macro app that sees the screen; two voices, the machine's in bitmap type and yours in a fine grotesk.
colors:
  ground: "#F1F1F4"
  surface: "#FFFFFF"
  ink: "#0B0B0F"
  muted: "#55555F"
  border: "#E3E3E8"
  hot: "#FF2E7E"
  hot-soft: "#FFE8F1"
  lens: "#3355FF"
  lens-soft: "#EEF1FF"
  lens-ink: "#1E3BD6"
  highlight: "#FFE14D"
  off: "#C6C6CF"
  chip: "#F1F1F4"
  danger: "#C4122F"
  danger-soft: "#FFF0F2"
  step-watch: "#E3E3E8"
  step-find: "#3355FF"
  step-read: "#FFE14D"
  step-do: "#0B0B0F"
typography:
  page-title:
    fontFamily: "Silkscreen, monospace"
    fontSize: "48px"
    fontWeight: 400
    lineHeight: 0.8
    letterSpacing: "0em"
  pixel-display:
    fontFamily: "Silkscreen, monospace"
    fontSize: "32px"
    fontWeight: 400
    letterSpacing: "0em"
  pixel-key:
    fontFamily: "Silkscreen, monospace"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0em"
  dialog-title:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    letterSpacing: "-0.01em"
  macro-name:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    letterSpacing: "-0.02em"
  section-title:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
  body:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    fontFeature: "ss01"
  label:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  value:
    fontFamily: "Geist Mono Variable, monospace"
    fontSize: "14px"
    fontWeight: 400
rounded:
  keycap: "3px"
  key: "4px"
  control: "6px"
  dialog: "10px"
  pill: "9999px"
spacing:
  control-height: "44px"
  rail-width: "216px"
  page-gutter: "32px"
  section-label: "240px"
  section-gap: "28px"
  dialog-padding: "28px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    height: "{spacing.control-height}"
    padding: "0 18px"
  button-primary-disabled:
    backgroundColor: "{colors.off}"
    textColor: "{colors.muted}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "{spacing.control-height}"
    padding: "0 18px"
  button-stop-all-live:
    backgroundColor: "{colors.hot}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "48px"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "{spacing.control-height}"
    padding: "0 12px"
  rail:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.off}"
    width: "{spacing.rail-width}"
  rail-item-current:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "{spacing.control-height}"
  board-row-running:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
  board-row-flagged:
    backgroundColor: "{colors.hot-soft}"
    textColor: "{colors.ink}"
  key-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.pixel-key}"
    rounded: "{rounded.key}"
  read-mark:
    backgroundColor: "{colors.highlight}"
    textColor: "{colors.ink}"
  picture-chip:
    backgroundColor: "{colors.lens-soft}"
    textColor: "{colors.lens-ink}"
    rounded: "{rounded.key}"
  dialog:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.dialog}"
    padding: "{spacing.dialog-padding}"
  note-info:
    backgroundColor: "{colors.lens-soft}"
    textColor: "{colors.lens-ink}"
    rounded: "{rounded.control}"
  note-error:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    rounded: "{rounded.control}"
---

# Design System: Macro tool

Source of truth: PLAN.md §7 and ADR 0014 (`docs/decisions/0014-app-frame-and-bitmap-world.md`);
tokens live in `ui/src/styles.css` (`@theme`). This file restates them for agents; if they
disagree, PLAN.md wins and this file gets fixed.

## Overview

**Creative North Star: "Two Voices"**

What the machine listens for, sees and sends (keys, text it reads, page titles) is set in a
whole-pixel bitmap face; what you write is a fine grotesk. The app is a white-paper desktop
tool on a cool grey ground, held in an ink rail on the left. It is built for a PC gamer
mid-game: see what is running and which key starts what at a glance, stop everything with
Pause, drag a macro onto a key, open one to edit its steps.

Colour is meaning, never decoration. One synthetic hot pink means "live" (running, focus,
drop target). Blue means pictures and selection, yellow highlighter means text the macro
reads, red means an error and nothing else. Structure comes from one-pixel hairlines, not
card boxes, and the one live or current thing is a reversed ink plate. Light theme only.
It refuses the dark RGB gamer suite and the stack-of-cards settings app.

**Key Characteristics:**
- Ink rail frame with Stop all · Pause pinned at its bottom on every page.
- Silkscreen bitmap for the machine's voice, Geist for yours, Geist Mono for code and values.
- Hairlines and reversed ink plates instead of cards and shadows.
- Hot pink is rare and always means live.
- Every state is said in words too, not only in colour.

## Colors

A near-monochrome paper-and-ink world with four meaning colours, each owning one job.

### Primary
- **Ink** (ink): text, primary buttons, the rail, running board rows, keycaps that hold a
  macro, and the "do" step. The reversed ink plate is how this world says "this one".
- **Hot Pink** (hot / hot-soft): live only. Running macros (pulsing mark, the pink cap on the
  keyboard, the Stop all button while anything runs), the focus ring, the text caret, drop
  targets, and the flag on a row whose state changed. Ink text on hot is 6.0:1.

### Secondary
- **Lens Blue** (lens / lens-soft / lens-ink): pictures the macro finds (picture chips, the
  find step) and selected states (the selected step card), plus info notes.

### Tertiary
- **Highlighter** (highlight): text the macro reads (OCR marks, the read step) and
  `::selection`.

### Neutral
- **Cool Grey Ground** (ground): page background. **Paper** (surface): fields, dialogs, board,
  plates reversed on the rail. **Graphite** (muted): secondary text, 7.2:1 on surface.
  **Hairline** (border): dividers and resting outlines. **Off** (off): a switched-off switch,
  disabled fills, rail text at rest. **Chip** (chip): quiet chips such as the trigger chip.
- **Signal Red** (danger / danger-soft): errors only (ADR 0013), never "off" or "removed".
- Step colours: watch `step-watch`, find `step-find`, read `step-read`, do `step-do`; check is
  white with a border.
- **LED blue** (`#2B59FF`): the colour a key pulses on the real keyboard while its macro runs
  (engine `light.rs`), and the default of a setting (Settings → Keyboard); the board's
  running-key glow mirrors it. Hardware data, not a theme token: it doesn't change in dark.
  A G-key running on another bank pulses highlight yellow (ADR 0024).

### Named Rules
**The Live Pink Rule.** Hot pink appears only for running, focus, drop targets and the
changed-state flag. If nothing is live, the only pink on screen is the focus ring.

**The Mixed-Token Rule.** Shadows, washes and hovers are `color-mix()` of a token (shade at 45%,
hot at 55%), never a new hex. The one exception is the drawn keyboard, whose keycap shading
uses literal greys because it depicts a physical object.

### Dark theme (ADR 0018)
The same world printed as a negative, chosen in Settings → Look (default: like Windows). Only
token values change, on `<html data-theme="dark">`: surface `#0B0B0F` (light mode's ink),
ground `#141419`, ink `#F5F5F7`, muted `#8E8E9A` (6.0:1), border `#25252C`, off `#45454F`,
chip `#1C1C22`, lens `#7088FF` on `#141A36` with lens-ink `#B3C0FF`, hot-soft `#2A0D1A`,
danger `#FF6B80` on `#2E0E14`. Hot pink and highlighter don't change. A reversed plate is a
white plate; the running row's pink key uses **hot-ink** (`#D6005A` in dark, 4.8:1 on white;
`#FF2E7E` in light).
- **Shade** (shade `#0B0B0F`): shadows, scrims and text on yellow. Dark in both themes.
- **The rail stays the ink rail** in dark (white rail: too bright; graphite rail: generic), with a
  `border` hairline on its edge so it doesn't merge with the black paper.
- **The drawn keyboard turns black**: case, plate and keys one black material, form from edge
  light only; white caps where a macro sits (`--kb-*` in styles.css). Light on the board only for a running macro; no backlit legends.
- **`.stay-light`** keeps light-theme ink inside it: the rail, dark text on pink or yellow
  fills, and everything on the keyboard (a physical
  object with its own colours).

## Typography

**Display Font:** Silkscreen (with monospace)
**Body Font:** Geist Variable (with system-ui, sans-serif), stylistic set `ss01`
**Label/Mono Font:** Geist Mono Variable (with monospace)

**Character:** A crisp bitmap face for the machine against a precise grotesk for the person;
the contrast is the identity.

### Hierarchy
- **Page title** (Silkscreen 400, 48px, line-height 0.8, uppercase): one per page, in the
  page header, actions sit on its baseline.
- **Pixel display** (Silkscreen 400, 32px): the first-start note's heading.
- **Pixel key** (Silkscreen 400, 16px, line-height 1): key names on the board, in the rail's
  Pause chip, the Stop key on Settings, codes on Account, the rail wordmark.
- **Dialog title** (Geist 700, 22px, -0.01em): dialog headings.
- **Macro name** (Geist 700, 30px, -0.02em): the editable name at the top of the editor.
- **Section title** (Geist 700, 17px): Section labels on settings-style pages.
- **Body** (Geist 400–600, 15px): all UI text, buttons (600), the macro sentence.
- **Label** (Geist 400, 13px): hints, board sub-lines, rail status.
- **Value** (Geist Mono 400, 14px): code, typed values, program names, picture names.

### Named Rules
**The Whole Pixel Rule.** Silkscreen is set only at 8 (drawn keycaps only), 16, 32 or 48px, weight 400, no letter
spacing, font smoothing off (`.font-pixel`). Any other size smears the pixel grid.

**The Two Voices Rule.** Silkscreen is for what the machine listens for, sends or reads. Never
use it for sentences, buttons, hints or anything the user writes.

## Layout

The window is an ink rail (216px, 184px under `md`) plus a scrolling main area. `Page` gives
every screen a header with the pixel title on the left, actions on its baseline at the right,
and an ink hairline under it; content sits in a left-aligned column (880px by default) with
32px gutters.

- **Macros:** the board (list) on the left, a ranked column of rows separated by hairlines
  (running, then on a key, then off); the keyboard owns the rest of the field on the ground
  colour, with callout lines to labelled keys along the row gaps.
- **Settings-style pages** (Account, Send/Admin, Settings): `Section` rows, label and hint in
  a 240px left column, controls on the right, a hairline between sections, 28px vertical
  rhythm. Stacks to one column under `md`.
- **Editor:** a macro switcher column, then header, sentence, Steps | Code tabs, the step row
  and the selected step's settings.
- One-time setup (G HUB import, G-key setup, first-start note) lives on Settings, not on
  everyday pages.

## Elevation & Depth

Flat. Depth is tonal (paper on ground, ink plates on paper) and drawn with hairlines. Shadows
only on things that float or that depict an object.

### Shadow Vocabulary
- **Dialog** (`0 24px 60px -12px color-mix(in srgb, var(--color-shade) 45%, transparent)`,
  backdrop shade 55%): modal dialogs.
- **Drag ghost** (`0 10px 24px -6px color-mix(in srgb, var(--color-shade) 45%, transparent)`):
  the ink label that follows a dragged macro.
- **Switch knob** (`0 1px 3px` shade 30%): the switch thumb.
- **Keycaps**: sculpted shading in literal greys on the drawn keyboard only (`--kb-*` in
  styles.css, a light and a dark set).

### Named Rules
**The Plate Not Shadow Rule.** To lift the one current or live thing, reverse it to an ink
plate (or a white plate on the ink rail). Don't add a shadow or a card.

## Shapes

Small, tight corners: 3px for the Pause chip and keycap labels, 4px for key and picture
chips, 6px for buttons, fields, notes and rail items, 10px for dialogs, the code box and the
"starts again" loop line (and the legacy `card`). Full pills only for the switch and editor choice pills. Key chips have a 1.5px ink
border with a 3px bottom edge, like a keycap. Pixel icons are 8×8 grids drawn at 16px with
`crispEdges`.

## Components

Use the shared pieces in `ui/src/features/macros/parts.tsx`; don't re-type their classes.
Every control is at least 44px tall. Focus is a 3px hot pink outline, offset 2px,
everywhere.

### Buttons
- **Shape:** gently squared (6px), 44px tall, 18px side padding, Geist 15px 600.
- **Primary** (`primaryBtn`): ink fill, white text; hover mixes ink 82% with muted.
- **Outline** (`outlineBtn`): paper with a 1.5px hairline border that turns ink on hover.
- **Disabled:** off fill, muted text.
- **Stop all:** 48px, in the rail. Outlined in white at rest; hot pink fill with ink text
  while anything runs. Pressing it inverts the window for one frame (`.stopped`).

### Inputs / Fields
- **Style** (`field`): paper, 1.5px hairline border, 6px, 44px, 12px padding.
- **Hover / Focus:** border goes off on hover, ink on focus, plus the pink focus ring.
- **Error:** an `ErrorNote` (role alert) below, never a blue box.

### Navigation (Rail)
- Ink column: pixel "MACRO TOOL" wordmark, page buttons with 8×8 pixel icons in off grey,
  hover a 10% white wash. The current page is a reversed white plate with ink text
  (`aria-current="page"`).
- Pinned at the bottom: a status line ("Auto-fish is running", hot pulsing mark; "Nothing is
  running", hollow mark) and Stop all with a Pause key chip.

### Settings-style pages (`Page` + `Section`)
Label column left, controls right, hairlines between. No cards. `card` still exists for old
call sites; new pages don't stack cards.

### Notes and Dialogs
- `InfoNote` (role status): lens-soft, lens-ink text, 6px. `ErrorNote` (role alert):
  danger-soft, danger text, faint danger border.
- `Dialog`: native modal `<dialog>`, paper, 10px, 28px padding, max 560px, dialog shadow,
  ink 55% backdrop, Escape closes, focus returns.

### Macros board (signature)
- Each row: key in pixel type (pink when running, ink when on, muted when off or "NO KEY"),
  name in Geist 600, sentence sub-line in 13px, and state in words (Running / On / Off).
  Macros without a hotkey keep a `Switch`.
- **Running** rows are reversed ink plates with a pink pulsing mark. A macro that started or
  stopped while you were away keeps a pink flag ("Stopped at 14:05") on a hot-soft row until
  you point at it.

### Keyboard (signature)
- Kiar's gitignored G910 photo only on his PC. Everyone else gets a drawn, generic
  full-size board in a light case with sculpted keycaps (skirt plus dished top). No brand
  marks; the G-key column and M1–M3 only appear when G HUB answers or a macro already sits on
  a G-key.
- Caps that hold a macro are ink; the running cap glows pink; callout lines with pixel key
  names label them. Drop targets light pink while dragging.

### Sentence
The macro as a readable sentence (`Sentence`): keys as pixel key chips, pictures as lens
chips in Geist Mono, read text as a highlighter `mark` in pixel type, places dotted-underlined.

### Steps
Step cards with a coloured header in the step colours (watch, find, read, do); the selected
card gets a lens ring; arrows between cards flow pink (`.flow`) while the macro runs.

### Motion
Short and functional: the running mark pulses (`live-ping`, 1.6s), arrows flow while running,
Stop all inverts one frame. Under `prefers-reduced-motion` all animation stops and the
running mark becomes a still pink ring, so state stays visible.

## Do's and Don'ts

### Do:
- **Do** say state in words ("Running", "On · F6", "Nothing is running"), not only with a mark.
- **Do** set Silkscreen at 8 (keycaps only), 16, 32 or 48px only, for keys, read text and page titles.
- **Do** build settings-style pages with `Page` + `Section`: 240px label column, hairlines.
- **Do** mark the one current or live thing with a reversed plate (ink on paper, white on the rail).
- **Do** keep controls at least 44px and the 3px hot pink focus ring (offset 2px).
- **Do** keep one-time setup on Settings.
- **Do** check new screens in `ui/preview.html` (dev only, mocked backend, `?page=`, `?open=`, `?ghub=0`, `?first=1`).

### Don't:
- **Don't** use hot pink for anything that isn't live, focus or a drop target.
- **Don't** use red for "off" or "removed"; errors only (ADR 0013).
- **Don't** stack cards or add shadows to separate content; use hairlines.
- **Don't** add Logitech branding or G910 extras to the drawn keyboard, or ship Kiar's photo.
- **Don't** add colours or fonts without updating PLAN.md §7 and this file. Every new colour
  needs a dark value too (ADR 0018); never hard-code `#0b0b0f` or `white` in UI code.
