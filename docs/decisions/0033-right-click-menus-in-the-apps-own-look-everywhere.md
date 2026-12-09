# 0033: Right-click menus in the app's own look everywhere

Date: 2026-12-06 · Status: accepted

## Context

After the macro row menu ([[0032-copy-and-paste-cards-and-macros-through-the-windows-clipboar]]),
right-clicking anywhere else still opened WebView2's browser menu (Back, Reload, Save as,
Print, Inspect), which feels off in an app. Kiar asked for the custom look everywhere,
keeping what the default menu is good for.

## Decision

- One look, `Menu` in `ui/src/features/shell/ContextMenu.tsx`: the Add step menu's box,
  shortcuts on the right, a line before Delete, Delete asks for a second click. Arrows
  move; Escape, a click elsewhere, scrolling, resizing or leaving the window close it. From
  the keyboard (menu key, Shift+F10) it opens under the focused element with the first item
  focused; from the mouse the menu box takes focus, so no ring shows.
- `AppContextMenu` (mounted once in App) replaces the browser menu everywhere a feature
  doesn't open its own (a feature calls `preventDefault`, like the macro rows):
  - in a text field, CodeMirror included: Cut, Copy, Paste, Select all, greyed out like
    Windows when there's nothing to cut or copy, or the field is read-only;
  - on selected text: Copy;
  - anywhere else: no menu at all.
- Field actions use `document.execCommand` (deprecated but still the one way to keep undo,
  React's onChange and CodeMirror in step); Paste reads the clipboard, which the window
  allows since ADR 0032.
- Dev builds keep the browser menu (with Inspect) on Shift+right-click.

## Consequences

- No Undo/Redo in the field menu: React sets field values itself, so the browser's undo
  history is unreliable there. Ctrl+Z still does what it did.
- New feature menus reuse `Menu` and call `preventDefault` in their `onContextMenu`.
