# 0011: Macro tool sets the G-key keystrokes in G HUB

ADR 0007 had Kiar give each G-key its keystroke (F13…, Ctrl+F13…, Shift+F13…) in G HUB
by hand. That never happened: the G910 has no F13–F24 keys, so G HUB's recorder can't
take them, and G HUB kept its defaults (F1–F9 on M1) and the old macros (M2/M3). No
G-key reached Macro tool.

**Decision (Kiar's choice):** a one-time "Set them in G HUB" button in the "Import from
G HUB" dialog (`GhubImport.tsx`). Neither is on the Macros page: they move to a Settings
screen right after Phase 4 (PLAN.md §8, Phase 5) and aren't shown anywhere until then.
The dialog lists every G-key with a macro, also ones imported earlier. For every G-key (G1–G9 in M1–M3, all 27, with or without
a macro here) the app sends G HUB's agent (`ws://127.0.0.1:9010`, ADR 0010) the message
G HUB's own window sends to assign a card:

`SET /assignment { profile, slotId: "g910_g<G>_m<bank>", updateCard: true, card }`

`profile` comes from `GET /profile/active` (the Desktop profile on Kiar's PC). `card` is a
`KEYSTROKE` card: `keystroke.code` is the HID usage (F13 = 104), `modifiers` 224 (Ctrl) for
M2 and 225 (Shift) for M3. Each G-key's card has a fixed id
(`4d616372-6f74-6f6f-6c00-0000000000<G><bank>`), so pressing the button again updates
the same cards instead of adding new ones. G HUB keeps the id it's given; we tested this
on Kiar's PC.

Before anything is sent, G HUB's `settings.db` (+ WAL) is copied to
`%APPDATA%\dev.kiar.macrotool\ghub-backup\<unix time>\`. All 27 are replaced, Discord
actions included (Kiar: Macro tool fully replaces the G HUB macros), so a macro dropped on
any G-key later works without setting G HUB again. The old G HUB macro cards aren't
deleted, only unassigned.

Found in G HUB's `resources/app.asar`; undocumented and could change with a G HUB update.
If G HUB refuses a key, the app says which one and stops.

**Not done:** writing game profiles other than the active one (G HUB's auto-switching is
off on Kiar's PC, so Desktop is always active).
