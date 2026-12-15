// The Test run log. A looping run checks a picture many times a second; lines that only say
// "still looking" (misses, reads, step changes) merge until something happens, so a find, a
// click or a key press is never buried.

export interface LogLine {
  /** When it first happened (ms since epoch). */
  t: number;
  /** The latest line as the engine said it. */
  text: string;
  /** How many times, merged. */
  n: number;
  /** Misses: the most similar it got, in %. */
  best?: number;
}

const MISS = /^(.+) not found \(best (\d+)% similar\)$/;
const STEP = /^Step (\d+)$/;
const READ = "read “";
/** Most lines kept per macro. */
const KEEP = 500;

/** What a "still looking" line merges by; null for lines that are events. */
function quietKey(text: string): string | null {
  const miss = MISS.exec(text);
  if (miss) return `miss ${miss[1]}`;
  if (text.startsWith(READ)) return "read";
  return STEP.test(text) ? text : null;
}

/** The log with `text` added at time `t`. */
export function addLine(log: LogLine[], text: string, t: number): LogLine[] {
  const pct = Number(MISS.exec(text)?.[2] ?? NaN);
  const best = Number.isNaN(pct) ? undefined : pct;
  const key = quietKey(text);
  let at = -1;
  if (key) {
    // Back through the quiet lines since the last event, for the same kind.
    for (let i = log.length - 1; i >= 0 && quietKey(log[i].text) !== null; i--) {
      if (quietKey(log[i].text) === key) {
        at = i;
        break;
      }
    }
  } else if (log.at(-1)?.text === text) {
    at = log.length - 1;
  }
  if (at < 0) return [...log, { t, text, n: 1, best }].slice(-KEEP);
  const old = log[at];
  const merged = { ...old, text, n: old.n + 1, best: best === undefined ? old.best : Math.max(best, old.best ?? 0) };
  return log.map((l, i) => (i === at ? merged : l));
}

/** The line as the log shows it; `stepTitle` names a step by its number. */
export function lineText(l: LogLine, stepTitle: (num: number) => string | undefined): string {
  const miss = MISS.exec(l.text);
  if (miss) return `${miss[1]} not found · best ${l.best}%`;
  const step = STEP.exec(l.text);
  const title = step && stepTitle(Number(step[1]));
  return title ? `${l.text} · ${title}` : l.text;
}

/** "23:14:05.3" */
export function clock(t: number): string {
  const d = new Date(t);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${Math.floor(d.getMilliseconds() / 100)}`;
}
