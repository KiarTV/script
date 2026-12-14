---
name: Macro tool
description: Windows macro app that sees the screen; two voices, the machine's in bitmap type and yours in a fine grotesk.
colors:
  ground: "#F1F1F4"
  surface: "#FFFFFF"
  ink: "#0B0B0F"
  shade: "#0B0B0F"
  muted: "#55555F"
  border: "#E3E3E8"
  hot: "#FF2E7E"
  hot-soft: "#FFE8F1"
  hot-ink: "#FF2E7E"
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

<!-- impeccable:design-map -->
Name: Macro tool
Colors: primary: ink #0B0B0F; secondary: lens #3355FF; tertiary: highlight #FFE14D; neutral: ground #F1F1F4; error: danger #C4122F; primary: hot #FF2E7E; primary: hot-soft #FFE8F1 (+12 more in the sidecar)
Fonts: Silkscreen (page-title, pixel-display, pixel-key); Geist Variable (dialog-title, macro-name, section-title, body, label); Geist Mono Variable (value)
Spacing: control-height 44px, rail-width 216px, page-gutter 32px, section-label 240px, section-gap 28px, dialog-padding 28px
Radius: keycap 3px, key 4px, control 6px, dialog 10px, pill 9999px
North Star: "Two Voices"
Rules:
- The Live Pink Rule. Hot pink appears only for running, focus, drop targets, the changed-state flag and the still brand mark (the current page's icon in the rail; ADR 0045).
- The Mixed-Token Rule. Shadows, washes and hovers are `color-mix()` of a token (ink at 45%,
- The Whole Pixel Rule. Silkscreen is set only at 8 (drawn keycaps only), 16, 32 or 48px, weight 400, no letter
- The Two Voices Rule. Silkscreen is for what the machine listens for, sends or reads.
- The Plate Not Shadow Rule. To lift the one current or live thing, reverse it to an ink
Elevation:
- Dialog: 0 24px 60px -12px color-mix(in srgb, var(--color-shade) 45%, transparent)
- Drag ghost: 0 10px 24px -6px color-mix(in srgb, var(--color-shade) 45%, transparent)
- Switch knob: 0 1px 3px
- Keycaps: sculpted shading in literal greys on the drawn keyboard only (`--kb-*` in styles.css, a light and a dark set).
LED blue: `#2B59FF` is the colour a key pulses on the real keyboard while its macro runs (engine `light.rs`), and the default of a setting (Settings → Keyboard); the board's running-key glow mirrors it. Hardware data, not a theme token: it doesn't change in dark.
Don't:
- Don't use hot pink for anything that isn't live, focus, a drop target or the rail's brand mark; at rest pink never pulses or fills a plate.
- Don't use red for "off" or "removed"; errors only (ADR 0013).
- Don't stack cards or add shadows to separate content; use hairlines.
- Don't add Logitech branding or G910 extras to the drawn keyboard, or ship Kiar's photo.
- Don't add colours or fonts without updating PLAN.md §7 and this file; every colour needs a dark value too (ADR 0018).
Dark theme: the same world as a negative (ADR 0018, `[data-theme="dark"]` in styles.css); the ink rail stays (`.stay-light`), the drawn keyboard turns dark with white caps where macros sit (`--kb-*` in styles.css); the running row is a white plate with a hot-ink key; `.stay-light` also keeps light ink on pink, yellow and the G910 photo.
Do:
- Do say state in words ("Running", "On · F6", "Nothing is running"), not only with a mark.
- Do set Silkscreen at 8 (keycaps only), 16, 32 or 48px only, for keys, read text and page titles.
- Do build settings-style pages with `Page` + `Section`: 240px label column, hairlines.
- Do mark the one current or live thing with a reversed plate (ink on paper, white on the rail).
- (+3 more)
Map: docs/decisions/0014-app-frame-and-bitmap-world.md
Map: ui/src/styles.css
Map: ui/src/features/macros/parts.tsx
Map: ui/preview.html
Full: .impeccable/design-full.md (read a section when you need its detail)
