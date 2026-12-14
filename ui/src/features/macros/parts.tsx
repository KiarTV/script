// Small pieces shared by the list and the editor, styled after the mockup.
import { useEffect, useRef, type ReactNode } from "react";
import type { Part } from "./sentence";
import { WindowControls } from "../shell/WindowControls";

export function Sentence({ parts, keySize = "text-[17px]" }: { parts: Part[]; keySize?: string }) {
  return (
    <>
      {parts.map((p, i) => {
        switch (p.kind) {
          case "key":
            return (
              <kbd
                key={i}
                className={`rounded-[4px] border-[1.5px] border-b-[3px] border-ink bg-surface px-1.5 py-px align-[2px] font-pixel ${keySize}`}
              >
                {p.t}
              </kbd>
            );
          case "image":
            return (
              <span
                key={i}
                className="mx-0.5 inline-flex items-center rounded-[4px] border-[1.5px] border-lens bg-lens-soft px-2 align-middle font-mono text-[0.7em] leading-relaxed text-lens-ink"
              >
                {p.t}
              </span>
            );
          case "read":
            return (
              <mark key={i} className="stay-light bg-highlight px-1 font-pixel text-[0.95em] text-ink">
                {p.t}
              </mark>
            );
          case "place":
            return (
              <span key={i} className="underline decoration-ink decoration-dotted decoration-2 underline-offset-[6px]">
                {p.t}
              </span>
            );
          default:
            return <span key={i}>{p.t}</span>;
        }
      })}
    </>
  );
}

export function Switch({
  on,
  label,
  onToggle,
  small = false,
  quiet = false,
}: {
  on: boolean;
  label: string;
  onToggle: () => void;
  small?: boolean;
  /** No "On"/"Off" word next to it (the button's label still says it). */
  quiet?: boolean;
}) {
  const track = small ? "h-[30px] w-[52px]" : "h-[34px] w-[60px]";
  const knob = small ? "size-6" : "size-7";
  const shift = on ? (small ? "left-[25px]" : "left-[29px]") : "left-[3px]";
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      aria-label={`${label} is ${on ? "on" : "off"}`}
      className="flex min-h-11 flex-none cursor-pointer items-center gap-2.5 border-none bg-transparent p-0 font-ui text-sm font-semibold text-ink"
    >
      <span className={`relative block rounded-full ${track} ${on ? "bg-ink" : "bg-off"}`}>
        <span
          className={`absolute top-[3px] ${shift} ${knob} rounded-full bg-surface shadow-[0_1px_3px_color-mix(in_srgb,var(--color-shade)_30%,transparent)]`}
        />
      </span>
      {!quiet && (on ? "On" : "Off")}
    </button>
  );
}

/** One choice of a few, as pills (the selected one is ink). */
export function Pill({ on, label, onPick }: { on: boolean; label: string; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={on}
      className={`min-h-11 cursor-pointer rounded-full border-2 px-3 font-ui text-[13px] font-semibold ${on ? "border-ink bg-ink text-surface" : "border-off bg-surface text-ink"}`}
    >
      {label}
    </button>
  );
}

/**
 * One choice of a few as one joined control: quieter than a row of pills, so the editor
 * uses it (ADR 0030). The picked part is the reversed plate.
 */
export function Seg<V extends string>(props: { value: V; options: { value: V; label: string }[]; onPick: (v: V) => void; label?: string }) {
  return (
    <div
      role="group"
      aria-label={props.label}
      className="inline-flex flex-wrap self-start overflow-hidden rounded-[6px] border-[1.5px] border-border"
    >
      {props.options.map((o, i) => {
        const on = o.value === props.value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => props.onPick(o.value)}
            aria-pressed={on}
            className={`min-h-9 cursor-pointer px-3 font-ui text-[13px] font-semibold whitespace-nowrap ${i > 0 ? "border-l border-border" : ""} ${on ? "bg-ink text-surface" : "bg-surface text-ink hover:bg-chip"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Pills<V extends string>(props: { value: V; options: { value: V; label: string }[]; onPick: (v: V) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {props.options.map((o) => (
        <Pill key={o.value} on={o.value === props.value} label={o.label} onPick={() => props.onPick(o.value)} />
      ))}
    </div>
  );
}

// Shared looks (DESIGN.md): use these instead of re-typing class strings.
export const primaryBtn =
  "min-h-11 flex-none cursor-pointer rounded-[6px] border-none bg-ink px-[18px] font-ui text-[15px] font-semibold whitespace-nowrap text-surface hover:bg-[color-mix(in_srgb,var(--color-ink)_82%,var(--color-muted))] disabled:cursor-default disabled:bg-off disabled:text-muted";
export const outlineBtn =
  "min-h-11 flex-none cursor-pointer rounded-[6px] border-[1.5px] border-border bg-surface px-[18px] font-ui text-[15px] font-semibold whitespace-nowrap text-ink hover:border-ink disabled:cursor-default disabled:text-muted disabled:hover:border-border";
export const card = "box-border flex w-full flex-col gap-4 rounded-[10px] border border-border bg-surface p-6";
export const field =
  "min-h-11 rounded-[6px] border-[1.5px] border-border bg-surface px-3 font-ui text-[15px] text-ink outline-none placeholder:text-muted hover:border-off focus:border-ink";
/** Page titles are the machine's voice: whole-pixel bitmap, 48px. */
/** Every page's top: short, a hairline under it, and it drags the window (ADR 0015). */
export const pageHeader = "flex flex-none items-start gap-3 border-b border-border px-8 pt-5 pb-3";
/** What wraps inside a header on a narrow window; the window's × stays outside it, top right. */
export const headerRow = "flex min-w-0 flex-1 flex-wrap items-end gap-x-6 gap-y-3";
export const pageTitle = "m-0 font-pixel text-[48px] leading-[0.8] font-normal uppercase";
export const sectionTitle = "m-0 font-heading text-[17px] font-bold";

/** A page in the app frame: pixel title, actions on its baseline, then the content. */
export function Page({
  title,
  back,
  actions,
  children,
  width = "max-w-[880px]",
}: {
  title: string;
  /** A way back, before the title (subpages). */
  back?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  return (
    <main className="box-border flex min-h-0 w-full flex-1 flex-col overflow-y-auto">
      <header data-tauri-drag-region className={pageHeader}>
        <div data-tauri-drag-region className={headerRow}>
          {back}
          <h1 className={pageTitle}>{title}</h1>
          {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        <WindowControls />
      </header>
      <div className={`box-border w-full ${width} px-8 pb-10`}>{children}</div>
    </main>
  );
}

/**
 * One block of a settings-style page: what it is on the left, the controls on the right,
 * a hairline above. Stacks on narrow windows.
 */
export function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="grid grid-cols-1 gap-x-10 gap-y-3 border-b border-border py-7 last:border-b-0 md:grid-cols-[240px_1fr]"
    >
      <div className="flex flex-col gap-1.5">
        <h2 className={sectionTitle}>{title}</h2>
        {hint && <p className="m-0 text-sm leading-snug text-muted">{hint}</p>}
      </div>
      <div className="flex min-w-0 flex-col items-start gap-4">{children}</div>
    </section>
  );
}

/** One setting inside a Section: its name and a short hint, the control beside it (or under it when wide). */
export function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{label}</span>
        {hint && <span className="text-[13px] leading-snug text-muted">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** Something went wrong: announced right away. */
export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="m-0 rounded-[6px] border border-danger/25 bg-danger-soft px-4 py-3 text-sm font-semibold whitespace-pre-line text-danger">
      {children}
    </p>
  );
}

/** Good news or a state to know about. */
export function InfoNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="m-0 rounded-[6px] bg-lens-soft px-4 py-3 text-sm font-semibold text-lens-ink">
      {children}
    </p>
  );
}

/** A modal <dialog>: keeps focus inside, Escape closes, focus goes back on close. */
export function Dialog({ label, onClose, wide, children }: { label: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", ""); // jsdom has no showModal
    }
    return () => d?.close?.();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-auto box-border max-h-[calc(100%-48px)] w-[calc(100%-48px)] ${wide ? "max-w-[960px]" : "max-w-[560px]"} overflow-y-auto rounded-[10px] border-none bg-surface p-7 text-ink shadow-[0_24px_60px_-12px_color-mix(in_srgb,var(--color-shade)_45%,transparent)] backdrop:bg-shade/55`}
    >
      <div className="flex flex-col gap-4">
        <h2 className="m-0 font-heading text-[22px] font-bold tracking-[-0.01em]">{label}</h2>
        {children}
      </div>
    </dialog>
  );
}
