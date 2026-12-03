# 0014: A real app frame, the bitmap look, and a keyboard for every friend

Kiar asked (2026-12-03) for the app to look like a proper desktop app rather than a row of
tabs over stacked cards, with a new look allowed. Directions were chosen on the Impeccable
decision page over three rounds; Kiar kept two (a bitmap type specimen and an airport gate
board) and the build fuses them. Kiar also pointed out that the keyboard picture is his own
G910, which friends don't have, and that the old drawn board wasn't good enough for them.

**Decisions:**

- **Frame:** an ink rail on the left (Macros, Send/Admin, Account, Settings) with what's
  running and **Stop all · Pause** pinned at its bottom on every page. Stop all turns hot
  pink while something runs and inverts the window for one frame when pressed (off under
  reduced motion). The page is kept in `useNav` (`ui/src/features/shell/Rail.tsx`).
- **Look (replaces the old §7 tokens):** two voices. What the machine listens for, sends and
  reads (keys, read text, page titles) is Silkscreen, a whole-pixel bitmap face; what you
  write is Geist, code and values Geist Mono. White surfaces on a cool grey ground, ink
  `#0B0B0F`, one hot pink `#FF2E7E` for live/running and focus only; blue stays for pictures,
  yellow for read text, red for errors. Hairlines instead of card boxes; the one live thing
  is a reversed ink plate. Light theme stays.
- **Pages:** settings-style pages (Account, Admin, Settings) use `Page` + `Section` from
  `parts.tsx`: what it is on the left, controls on the right, a hairline between. No cards.
- **Macros board:** the list ranks running, then on a key, then off. A macro that started
  or stopped while you were away keeps a pink "Stopped at 14:05" flag until you point at its
  row (`changed` / `seen` in the macros store).
- **Keyboard:** Kiar's local G910 photo still wins on his PC (gitignored). Everyone else gets
  a drawn, generic full-size board with sculpted keycaps (skirt + dished top face) in a
  light case, no brand marks and no G910 extras. The G-key column and M1–M3 only appear
  when G HUB answers or a macro already sits on a G-key. Keycap shading may use literal
  greys: it depicts a physical object.
- **Phase 5, first part:** the Settings page holds Import from G HUB / Set them in G HUB,
  the Stop key, and the online-games note; a first-start note (panic key + ban warning) shows
  once and can be shown again from Settings (stored in `localStorage`).

`ui/preview.html` is a dev-only page (mocked backend, `?page=`, `?open=`, `?ghub=0`,
`?first=1`) for looking at and screenshotting the UI without Rust. Not part of the build.
