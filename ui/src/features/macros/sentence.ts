// Turns a macro into the readable sentence the list and editor show (PLAN.md §7).
import type { Action, Macro } from "./types";

export type Part = { kind: "text" | "key"; t: string };

const T = (t: string): Part => ({ kind: "text", t });
const K = (t: string): Part => ({ kind: "key", t });

function actionParts(a: Action): Part[] {
  switch (a.action) {
    case "left_click":
      return [T("left-click")];
    case "right_click":
      return [T("right-click")];
    case "press_key":
      return [T("press "), K(a.key || "?")];
    case "type_text":
      return [T(`type “${a.text}”`)];
    case "run_macro":
      return [T(`run “${a.name}”`)];
  }
}

export function sentence(m: Macro): Part[] {
  const t = m.trigger;
  const lead: Part[] =
    t.kind !== "hotkey"
      ? [T("Always, ")]
      : t.mode === "toggle"
        ? [T("While "), K(t.keys), T(" is on, ")]
        : t.mode === "hold"
          ? [T("While you hold "), K(t.keys), T(", ")]
          : [T("When you press "), K(t.keys), T(", ")];

  const actions = m.steps.flatMap((s) => (s.kind === "do" ? [s as Action] : []));
  if (actions.length === 0) return [...lead, T("do nothing yet.")];

  const body = actions.flatMap((a, i) => (i === 0 ? actionParts(a) : [T(", then "), ...actionParts(a)]));
  const repeats = m.loop !== null && !(t.kind === "hotkey" && t.mode === "once");
  const clicks = actions.some((a) => a.action === "left_click" || a.action === "right_click");
  const tail = `${repeats ? ` every ${m.loop?.every_ms} ms` : ""}${clicks ? " wherever the mouse is" : ""}.`;
  return [...lead, ...body, T(tail)];
}

export function triggerLabel(m: Macro): string {
  const t = m.trigger;
  if (t.kind !== "hotkey") return "Always on";
  if (t.mode === "toggle") return `${t.keys} starts and stops it`;
  if (t.mode === "hold") return `Hold ${t.keys} to run it`;
  return `${t.keys} runs it once`;
}

export const windowLabel = (m: Macro) => m.window?.value || "Any window";

export const stepCount = (m: Macro) => `${m.steps.length} ${m.steps.length === 1 ? "step" : "steps"}`;
