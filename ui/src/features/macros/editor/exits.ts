// A card's exits, like the outputs of an n8n IF node (ADR 0030): a picture or text card has
// "there" and, when it can miss, "not there"; a Repeat has "back". Each exit carries on,
// goes to a card, starts over or stops. Only data mapping here; the row draws them.
import type { IfMissing, Step } from "../types";

export type Which = "found" | "missing" | "repeat";
export interface Exit {
  card: number;
  which: Which;
}
/** Where an exit leads: a card (from 0), or what it does. */
export type Lead = { then: IfMissing; to?: number };

type Look = Extract<Step, { kind: "find_image" | "read_text" | "watch_pixels" }>;
const looks = (s: Step): s is Look => s.kind === "find_image" || s.kind === "read_text" || s.kind === "watch_pixels";

/** Waiting with no time limit always finds it: then there is no "not there". */
export const canMiss = (s: Look) => (s.kind !== "watch_pixels" && !s.keep_looking) || (s.give_up_ms ?? 0) > 0;

export function exitsOf(s: Step): Which[] {
  if (s.kind === "repeat") return ["repeat"];
  if (!looks(s)) return [];
  return canMiss(s) ? ["found", "missing"] : ["found"];
}

export function leadOf(s: Step, which: Which): Lead {
  if (s.kind === "repeat") return { then: "go_to", to: s.go_to };
  if (!looks(s)) return { then: "continue" };
  return which === "found" ? { then: s.if_found ?? "continue", to: s.found_go_to ?? 0 } : { then: s.if_missing, to: s.go_to ?? 0 };
}

export function setLead(s: Step, which: Which, lead: Lead): Step {
  if (s.kind === "repeat") return { ...s, go_to: lead.to ?? s.go_to };
  if (!looks(s)) return s;
  return which === "found"
    ? { ...s, if_found: lead.then, found_go_to: lead.to ?? s.found_go_to }
    : { ...s, if_missing: lead.then, go_to: lead.to ?? s.go_to };
}

/**
 * Dropping an exit on a card (n8n's connect): the next card is "carry on", the Hotkey card
 * "start over", itself nothing. A Repeat only goes back. Null = leave it as it is.
 */
export function leadFor(exit: Exit, target: number | "hotkey"): Lead | null {
  if (exit.which === "repeat") return typeof target === "number" && target < exit.card ? { then: "go_to", to: target } : null;
  if (target === "hotkey") return { then: "restart" };
  if (target === exit.card) return null;
  if (target === exit.card + 1) return { then: "continue" };
  return { then: "go_to", to: target };
}

/** Short words for the port: "carry on", "→ 4", "start over", "stop". Card numbers count the Hotkey as 1. */
export function leadWords(lead: Lead, cards: number): string {
  switch (lead.then) {
    case "continue":
      return "carry on";
    case "stop":
      return "stop";
    case "restart":
      return "start over";
    default:
      // A target that was removed is past the end: that pass ends and the next starts.
      return lead.to !== undefined && lead.to < cards ? `→ step ${lead.to + 2}` : "start over";
  }
}

/** The card a drawn connector ends at, if the exit goes to one. */
export function targetOf(s: Step, which: Which, cards: number): number | null {
  const lead = leadOf(s, which);
  return lead.then === "go_to" && lead.to !== undefined && lead.to < cards ? lead.to : null;
}
