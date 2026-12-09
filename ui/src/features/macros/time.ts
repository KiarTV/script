// Short, plain durations for the macro list: "1 min 20 s", "2 min ago".

/** How long something lasted: "under a second", "45 s", "1 min 20 s", "2 h 5 min". */
export function span(ms: number): string {
  if (ms < 1000) return "under a second";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** How long ago, coarse: "just now", "40 s ago", "3 min ago", "2 h ago". */
export function ago(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ago`;
}
