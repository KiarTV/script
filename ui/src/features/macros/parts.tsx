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
}: {
  on: boolean;
  label: string;
  onToggle: () => void;
  small?: boolean;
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
        <span className={`absolute top-[3px] ${shift} ${knob} rounded-full bg-surface shadow-[0_1px_3px_rgba(15,21,32,0.3)]`} />
      </span>
      {on ? "On" : "Off"}
    </button>
  );
}

export function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-chip px-2.5 py-[3px]">{children}</span>;
}
