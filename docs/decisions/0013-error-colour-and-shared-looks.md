# 0013: An error colour, and shared looks in parts.tsx

An `/impeccable audit` (2026-12-03) found every message, error or not, in the same lens-blue
box: "Sent to 2 people" and "This macro isn't synced yet" looked the same, and errors in
Account, Admin, Capture and the macro list read as info. PLAN.md §7 had no error colour.

**Decision:** two tokens, used for errors only: `danger` `#B42318` text on `danger-soft`
`#FEF3F2` (6.0:1). Good news and states stay lens blue (`InfoNote`, `role="status"`);
failures use `ErrorNote` (`role="alert"`). Added to PLAN.md §7.

The same audit found the primary button, card, input and alert re-typed as class strings in
each screen, and drifting (Capture's buttons were 40 px with a border, the rest 44 px
without). They now live once in `ui/src/features/macros/parts.tsx` (`primaryBtn`,
`outlineBtn`, `card`, `field`, `pageTitle`, `ErrorNote`, `InfoNote`, `Dialog`), and
DESIGN.md says to use them. `Dialog` is the native `<dialog>` with `showModal()`, which
keeps focus inside, closes on Escape and gives focus back.

Colours that weren't in §7 (`#A6B0C0`, `#6B7487`, `#FAFBFC`, `#C7D4FF`, `#E8C93A`,
`#E7ECF5`) were mapped to tokens or `color-mix()` of tokens. The keyboard drawing's black and
white keycap shading stays: it depicts the physical keyboard, not the UI.

