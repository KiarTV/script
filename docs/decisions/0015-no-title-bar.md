# 0015: No Windows title bar

Kiar found the native title bar bland (2026-12-04) and chose "no bar at all" over an ink
bar or a dark native one.

**Decision:** the window has `decorations: false`. Page headers, the editor's title row and
the rail are drag regions (`data-tauri-drag-region`; double-click maximizes). Kiar then asked
for less chrome: only a close × shows, as the last button in each header's row
(`ui/src/features/shell/WindowControls.tsx`). Holding the pointer on it for about half a
second, or tabbing into it, slides minimize and maximize out to its left; they fold away as
soon as the pointer leaves. Close turns hot pink on hover and still hides to the tray through
`CloseRequested`. Headers are short (`pageHeader` in `parts.tsx`) with a hairline under them.
Capability `default` gains the four window permissions these need.

**Cost:** Windows 11's snap-layout flyout on the maximize button is gone (Win+Z and dragging
to a screen edge still snap). If an undecorated window loses its resize edges on AtlasOS,
suspect AtlasOS first.

**Update (2026-12-08):** the macro editor has no ×. Beside the macro's name it read as
"close this macro", not "close the app" (Kiar). There, Alt+F4, a double-click on the title
row, Win+↓ or "All macros" stand in for it.
