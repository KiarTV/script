// Small pieces shared by the list and the editor, styled after the mockup.
import type { Part } from "./sentence";

export function Sentence({ parts, keySize = "text-[17px]" }: { parts: Part[]; keySize?: string }) {
  return (
    <>
      {parts.map((p, i) => {
        switch (p.kind) {
          case "key":
            return (
              <kbd
                key={i}
                className={`rounded-md border-2 border-b-4 border-ink bg-surface px-2 py-0.5 align-[2px] font-mono ${keySize}`}
              >
                {p.t}
              </kbd>
            );
          case "image":
            return (
              <span
                key={i}
                className="mx-0.5 inline-flex items-center rounded-full border-2 border-lens bg-lens-soft px-2.5 align-middle font-mono text-[0.65em] leading-relaxed text-lens-ink"
              >
                {p.t}
              </span>
            );
          case "read":
            return (
              <mark key={i} className="rounded bg-highlight px-1.5 text-ink">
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
      className="flex min-h-11 flex-none cursor-pointer items-center gap-2.5 border-none bg-transparent p-0 font-ui text-sm font-bold text-ink"
    >
      <span className={`relative block rounded-full ${track} ${on ? "bg-lens" : "bg-off"}`}>
        <span
          className={`absolute top-[3px] ${shift} ${knob} rounded-full bg-surface shadow-[0_1px_3px_rgba(15,21,32,0.3)]`}
        />
      </span>
      {!quiet && (on ? "On" : "Off")}
    </button>
  );
}

export const outlineBtn =
  "min-h-11 flex-none cursor-pointer rounded-[10px] border-2 border-border bg-surface px-[18px] font-ui text-[15px] font-bold text-ink hover:border-ink";

export function Dialog({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-6"
    >
      <div className="flex max-h-full w-full max-w-[560px] flex-col gap-4 overflow-y-auto rounded-2xl bg-surface p-6">
        <h2 className="m-0 font-heading text-[22px] font-extrabold">{label}</h2>
        {children}
      </div>
    </div>
  );
}
