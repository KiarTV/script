# 0007: G-keys through G HUB, macros here

Kiar wants to move all G HUB macros into Macro tool, but keeps G HUB installed for other
devices (mouse DPI etc.). All 19 G910 macro assignments in G HUB are on G-keys
(G1–G9, banks M1–M3). Windows never sees G-keys as normal keys; only Logitech software
reads them.

**Decision:** G HUB keeps one job: each G-key sends a fixed keystroke that Macro tool binds.

| Bank | G1 … G9 send |
|------|--------------|
| M1   | F13 … F21 |
| M2   | Ctrl+F13 … Ctrl+F21 |
| M3   | Shift+F13 … Shift+F21 |

The app shows these hotkeys as "G4 · M1", not "F16". It lists the keystrokes to set in G HUB
for the G-keys that have macros, and "Set G-keys in G HUB" sets them (ADR 0011).

**Hook change:** the keyboard hook used to skip every injected key, so G HUB's keystrokes
never arrived. Now our own input carries a marker (`OUR_MARKER` in `dwExtraInfo`, set through
enigo's `windows_dw_extra_info`) and only that is skipped. A macro still can't trigger
hotkeys with its own key presses. `Pause` from anywhere except us still stops everything.

**Not chosen:** reading the G910 directly over HID++. It would compete with G HUB for the
device while G HUB stays installed. It's worth revisiting if G HUB ever goes.

**Which bank the board shows:** the keyboard's own, read from G HUB (ADR 0010); clicking
M1–M3 on screen also switches it. An M-key pulses while a macro of its bank runs.
