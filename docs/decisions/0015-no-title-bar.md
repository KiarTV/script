# 0015: No Windows title bar

Kiar found the native title bar bland (2026-12-04) and chose "no bar at all" over an ink
bar or a dark native one.

**Decision:** the window has `decorations: false`. Page headers, the editor's title row and
the rail are drag regions (`data-tauri-drag-region`; double-click maximizes). Minimize,
maximize and close are three small pixel-icon buttons fixed in the top-right corner of every
page (`ui/src/features/shell/WindowControls.tsx`); close turns hot pink on hover and still
hides to the tray through `CloseRequested`. Page tops start at 40px so the buttons never sit
on a header control. Capability `default` gains the four window permissions they need.

**Cost:** Windows 11's snap-layout flyout on the maximize button is gone (Win+Z and dragging
to a screen edge still snap). If an undecorated window loses its resize edges on AtlasOS,
suspect AtlasOS first.
