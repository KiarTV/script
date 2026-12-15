// Right-click menus in the app's own look (ADR 0033). `Menu` is the look, used by feature
// menus (macro rows) too; `AppContextMenu` stands in for the browser's menu everywhere
// else: Cut / Copy / Paste / Select all in text fields, Copy on selected text, nothing
// elsewhere (no Back, Reload or Inspect in an app). Shift+right-click keeps the browser's
// menu while developing.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

export interface MenuItem {
  label: string;
  /** Shortcut shown on the right, e.g. "Ctrl+C". */
  keys?: string;
  /** A second, smaller line under the label (a program's exe name). */
  hint?: string;
  onPick: () => void;
  disabled?: boolean;
  /** A line above it. */
  gap?: boolean;
  /** Asks for a second click, showing this (Delete). */
  confirm?: string;
}

/** Opens at x/y (kept inside the window). From the keyboard the first item takes focus;
 * from the mouse the menu does, so no focus ring shows. Arrows move, Escape, a click
 * elsewhere, scrolling or leaving the window close it. */
export function Menu(props: { x: number; y: number; label: string; items: MenuItem[]; keyboard?: boolean; close: () => void }) {
  const { close } = props;
  const box = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const [at, setAt] = useState({ left: props.x, top: props.y });

  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setAt({ left: Math.max(4, Math.min(props.x, innerWidth - r.width - 4)), top: Math.max(4, Math.min(props.y, innerHeight - r.height - 4)) });
  }, [props.x, props.y]);

  useEffect(() => {
    const first = props.keyboard ? box.current?.querySelector<HTMLElement>("button:not(:disabled)") : box.current;
    first?.focus();
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    const events = ["blur", "resize", "wheel"] as const;
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    events.forEach((ev) => window.addEventListener(ev, close));
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
      events.forEach((ev) => window.removeEventListener(ev, close));
    };
  }, [close, props.keyboard]);

  const arrows = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  };

  return (
    <div
      ref={box}
      role="group"
      aria-label={props.label}
      tabIndex={-1}
      onKeyDown={arrows}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget && close()}
      onContextMenu={(e) => e.preventDefault()}
      style={at}
      className="fixed z-50 flex w-52 flex-col gap-1 rounded-[6px] border border-border bg-surface p-2 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-shade)_15%,transparent)] focus-visible:outline-none!"
    >
      {props.items.map((it, i) => (
        <div key={it.label + (it.hint ?? "")} className="contents">
          {it.gap && <span aria-hidden="true" className="my-0.5 border-t border-border" />}
          <button
            type="button"
            disabled={it.disabled}
            // Keep focus where it was (a text field's selection) until the pick runs.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              if (it.confirm && asking !== i) return setAsking(i);
              close();
              it.onPick();
            }}
            className={`flex min-h-11 cursor-pointer items-center gap-4 rounded-[6px] border-none bg-transparent px-2 text-left font-ui text-sm text-ink hover:bg-chip disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent ${asking === i ? "font-semibold text-danger" : ""}`}
          >
            {/* Long names (a macro's) end in … instead of wrapping; the full one is the tooltip. */}
            <span className="flex min-w-0 flex-col">
              <span className="truncate" title={it.label}>
                {asking === i ? it.confirm : it.label}
              </span>
              {it.hint && <span className="truncate font-mono text-xs text-muted">{it.hint}</span>}
            </span>
            {it.keys && <span className="ml-auto font-mono text-xs text-muted">{it.keys}</span>}
          </button>
        </div>
      ))}
    </div>
  );
}

const TEXT_INPUTS = ["text", "search", "url", "tel", "email", "password", "number"];

/** The text field under the pointer, if any. */
function fieldOf(t: EventTarget | null): HTMLElement | null {
  const f = t instanceof Element ? t.closest<HTMLElement>("input, textarea, [contenteditable='true']") : null;
  return f instanceof HTMLInputElement && !TEXT_INPUTS.includes(f.type) ? null : f;
}

interface Open {
  x: number;
  y: number;
  keyboard: boolean;
  items: MenuItem[];
}

export function AppContextMenu() {
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);

  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return; // a feature's own menu (macro rows)
      if (import.meta.env.DEV && e.shiftKey) return;
      e.preventDefault();
      const field = fieldOf(e.target);
      const items = field ? fieldItems(field) : pageItems();
      if (!items.length) return setOpen(null);
      // The menu key or Shift+F10 has no pointer: open under what has focus.
      const keyboard = e.clientX === 0 && e.clientY === 0;
      const r = (e.target as Element).getBoundingClientRect();
      setOpen({ x: keyboard ? r.left + 8 : e.clientX, y: keyboard ? r.bottom : e.clientY, keyboard, items });
    };
    window.addEventListener("contextmenu", onMenu);
    return () => window.removeEventListener("contextmenu", onMenu);
  }, []);

  return open && <Menu {...open} label="Edit" close={close} />;
}

function pageItems(): MenuItem[] {
  const text = window.getSelection()?.toString() ?? "";
  return text ? [{ label: "Copy", keys: "Ctrl+C", onPick: () => void navigator.clipboard.writeText(text) }] : [];
}

// execCommand, though deprecated, is still the one way to cut and type into a field so its
// undo history, React's onChange and CodeMirror all follow.
function fieldItems(f: HTMLElement): MenuItem[] {
  const plain = f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement;
  const selected = plain ? f.selectionStart !== f.selectionEnd : !!window.getSelection()?.toString();
  const locked = plain && (f.readOnly || f.disabled);
  const run = (cmd: string, value?: string) => {
    f.focus();
    document.execCommand(cmd, false, value);
  };
  return [
    { label: "Cut", keys: "Ctrl+X", disabled: !selected || locked, onPick: () => run("cut") },
    { label: "Copy", keys: "Ctrl+C", disabled: !selected, onPick: () => run("copy") },
    {
      label: "Paste",
      keys: "Ctrl+V",
      disabled: locked,
      onPick: () => void navigator.clipboard.readText().then((t) => run("insertText", t)),
    },
    { label: "Select all", keys: "Ctrl+A", gap: true, onPick: () => run("selectAll") },
  ];
}
