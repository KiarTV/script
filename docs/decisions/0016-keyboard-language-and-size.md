# 0016: The drawn keyboard follows your language and size

Kiar (2026-12-04): friends with US or UK keyboards saw German legends, and not everyone
has a full-size board. He asked for both the language and the size (full-size, 80%, 60%…).

**Decision:** the drawn board is built by `drawnBoard(lang, size)` in
`ui/src/features/macros/layouts.ts`: German QWERTZ, US QWERTY (ANSI) or UK QWERTY (ISO), at
full-size, 80% (tenkeyless), 75%, 65% or 60%, in standard key sizes. Letters and digits keep
their legend as their key name, so a US Y key binds "Y". G1–G9 still appear only when G HUB
is there. Kiar's G910 photo keeps the measured G910 layout (`KEYS`).

The language defaults to "Like Windows": WebView2's Keyboard API (`getLayoutMap`) reads the
active layout, falling back to the Windows language. The size can't be detected, so it is a
Settings choice (default full-size). Both live in `localStorage` (`macro-tool:board`).

A macro on a key the chosen size doesn't have (F6 on a 60%) still works; the board lists it
under "Not on this keyboard" instead of dropping it silently.

**Not covered:** AZERTY and other layouts draw as US; the ISO Enter is a plain two-row key,
not the real L shape.
