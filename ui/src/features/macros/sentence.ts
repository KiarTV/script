// Turns a macro into the readable sentence the list and editor show (PLAN.md §7):
// pictures as lens-blue chips, read text highlighted, places underlined, keys as keycaps.
import { keyLabel } from "./keyboard";
import { gridName } from "./areaGrid";
import type { Action, Area, ClickStep, Macro, SpamStep, Step } from "./types";
import { useMacros } from "./store";

export type Part = { kind: "text" | "key" | "image" | "read" | "place"; t: string };

const T = (t: string): Part => ({ kind: "text", t });
const K = (t: string): Part => ({ kind: "key", t });
const I = (t: string): Part => ({ kind: "image", t: t.replace(/\.png$/, "") });
const R = (t: string): Part => ({ kind: "read", t });
const P = (t: string): Part => ({ kind: "place", t });

const PLACES: Record<string, string> = {
  middle: "the middle of the window",
  top_left: "the top left",
  top_right: "the top right",
  bottom_right: "the bottom right",
  whole_screen: "the window",
};

export function placeName(a: Area | null | undefined): string {
  if (!a) return "the window";
  return typeof a === "string" ? (PLACES[a] ?? a) : (gridName(a) ?? "a marked area");
}

function clickWords(s: ClickStep): string {
  const right = s.button === "right";
  if (s.hold_ms > 0) {
    const where = s.at === "picture" ? " on it" : s.at === "spot" ? " on a set spot" : "";
    return `hold the ${right ? "right button" : "mouse"} ${s.hold_ms} ms${where}`;
  }
  const verb = right ? "right-click" : s.at === "mouse" ? "left-click" : "click";
  return s.at === "picture" ? `${verb} it` : s.at === "spot" ? `${verb} a set spot` : verb;
}

/** "left-click 100 times a second", "press E 20 times a second, 50 times, then stop", "hold E down". */
export function spamParts(s: SpamStep): Part[] {
  const mouse = s.target === "left" || s.target === "right";
  const what: Part[] = mouse ? [T(s.hold ? `hold the ${s.target} button` : `${s.target}-click`)] : [T(s.hold ? "hold " : "press "), K(s.target || "?")];
  if (s.hold) return [...what, T(" down")];
  const limit = s.stop_after > 0 ? `, ${s.stop_after} times, then stop` : "";
  return [...what, T(` ${s.cps} times a second${limit}`)];
}

/** "discord mute", "discord mute on". */
export function pluginDo(a: Extract<Action, { action: "plugin" }>): string {
  const to = a.value != null ? ` ${a.value}` : a.to === true ? " on" : a.to === false ? " off" : "";
  return `${a.plugin} ${a.plugin_action}${to}`;
}

function actionParts(a: Action): Part[] {
  switch (a.action) {
    case "press_key":
      return [T("press "), K(a.key || "?")];
    case "type_text":
      return [T(`type “${a.text}”`)];
    case "run_macro":
      return [T(`run “${a.name}”`)];
    case "plugin":
      return [T(pluginDo(a))];
  }
}

function stepParts(s: Step, watch: Area | null, extra = 0): Part[] {
  switch (s.kind) {
    case "find_image":
      return [T(s.keep_looking ? "wait for " : "look for "), I(s.template), T(" in "), P(placeName(s.area ?? watch))];
    case "read_text":
      return [T(s.keep_looking ? "wait until " : "check that "), P(placeName(s.area ?? watch)), T(" reads "), R(s.look_for)];
    case "wait":
      return [T(`wait ${extra > 0 ? `${s.ms}–${s.ms + extra} ms` : s.ms >= 1000 ? `${s.ms / 1000} s` : `${s.ms} ms`}`)];
    case "click":
      return [T(s.times > 1 ? `${clickWords(s)} ${s.times} times` : clickWords(s))];
    case "do": {
      const parts = actionParts(s);
      return s.times > 1 ? [...parts, T(` ${s.times} times`)] : parts;
    }
    case "luau":
      return [T("run some code")];
    case "repeat":
      return [T(`repeat from step ${s.go_to + 2}, ${s.times} times in all`)];
    case "timing_click":
      return [T(`${s.button === "right" ? "right-click" : "click"} when the marker is on the zone`)];
    case "spam":
      return spamParts(s);
    case "watch_pixels": {
      const which = s.spots.length === 1 ? "a pixel" : s.any ? "any of " + s.spots.length + " pixels" : s.spots.length + " pixels";
      return [T(`wait until ${which} ${s.change ? "change" + (s.spots.length === 1 ? "s" : "") : s.spots.length === 1 ? "turns its colour" : "turn their colours"}`)];
    }
    default:
      return [];
  }
}

/** A macro's key as people say it: "F6", or "F8 › 1" for a slot in F8's folder (ADR 0047). */
export function placeLabel(m: Macro): string {
  const keys = m.trigger.kind === "hotkey" ? m.trigger.keys : "";
  const f = m.in_folder ? useMacros.getState().macros.find((x) => x.id === m.in_folder) : undefined;
  const at = f?.trigger.kind === "hotkey" ? `${keyLabel(f.trigger.keys)} › ` : "";
  return at + keyLabel(keys);
}

export function sentence(m: Macro): Part[] {
  const t = m.trigger;
  const lead: Part[] =
    t.kind !== "hotkey"
      ? [T("Always, ")]
      : !t.keys.trim()
        ? [T("Once it's on a key, ")]
        : t.mode === "toggle"
          ? [T("While "), K(placeLabel(m)), T(" is on, ")]
          : t.mode === "hold"
            ? [T("While you hold "), K(placeLabel(m)), T(", ")]
            : [T("When you press "), K(placeLabel(m)), T(", ")];

  if (m.code_manual) return [...lead, T("run code edited by hand.")];

  let watch: Area | null = null;
  const phrases: Part[][] = [];
  for (const s of m.steps) {
    if (s.kind === "watch_area") {
      watch = s.area;
      continue;
    }
    const p = stepParts(s, watch, m.wait_random_ms ?? 0);
    if (p.length) phrases.push(p);
  }
  if (phrases.length === 0) return [...lead, T("do nothing yet.")];

  const body = phrases.flatMap((p, i) => (i === 0 ? p : [T(", then "), ...p]));
  // Everything but a "once" hotkey starts its steps again when they end (ADR 0021).
  // A hold never ends, and an autoclick with a limit stops the macro.
  const last = m.steps.at(-1);
  const stops = last?.kind === "spam" && (last.hold || last.stop_after > 0);
  const repeats = !(t.kind === "hotkey" && t.mode === "once") && !stops;
  const tail = repeats ? ", and start again." : ".";
  return [...lead, ...body, T(tail)];
}

export function triggerLabel(m: Macro): string {
  const t = m.trigger;
  if (t.kind !== "hotkey") return "Always on";
  if (!t.keys.trim()) return "Not on a key";
  const key = placeLabel(m);
  if (t.mode === "toggle") return `${key} starts and stops it`;
  if (t.mode === "hold") return `Hold ${key} to run it`;
  return `${key} runs it once`;
}

export const windowLabel = (m: Macro) => m.window?.value || "Any window";

export const stepCount = (m: Macro) => `${m.steps.length} ${m.steps.length === 1 ? "step" : "steps"}`;
