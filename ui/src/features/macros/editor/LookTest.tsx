// "Test now" on a picture or text step (ADR 0023): looks at the game again and again until
// stopped, the latest look drawn on the screenshot with the % it got and the best so far,
// so you can move around in the game, pick the similarity and see the step works.
import { useEffect, useRef, useState } from "react";
import { api, type Spot, type Tested } from "../api";
import type { Macro, Step } from "../types";
import { ErrorNote, outlineBtn } from "../parts";

const DELAY_S = 3;
/** Pause between looks: several a second, without keeping a CPU core busy. */
const LOOK_EVERY_MS = 100;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const at = (s: Spot) => ({ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${s.w * 100}%`, height: `${s.h * 100}%` });

export function LookTest(props: { draft: Macro; step: Step; onSimilarity?: (similarity: number) => void }) {
  const { step } = props;
  const [countdown, setCountdown] = useState<number | null>(null);
  const [result, setResult] = useState<Tested | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [stats, setStats] = useState({ looks: 0, finds: 0, best: null as number | null });
  const stop = useRef(false);
  // Each look uses the settings as they are now: moving the % slider counts from the next look.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const hasWindow = props.draft.window !== null;
  const index = props.draft.steps.indexOf(step);
  // Another card picked (or this one moved): stop looking.
  useEffect(
    () => () => {
      stop.current = true;
    },
    [index],
  );

  const run = async () => {
    if (index < 0) return;
    let delay = hasWindow ? 0 : DELAY_S;
    stop.current = false;
    setLive(true);
    setResult(null);
    setError(null);
    setStats({ looks: 0, finds: 0, best: null });
    setCountdown(delay);
    const timer = window.setInterval(() => setCountdown((c) => (c === null ? c : Math.max(0, c - 1))), 1000);
    try {
      while (!stop.current) {
        const { draft, step: now } = latest.current;
        const r = await api.testLook(draft, draft.steps.indexOf(now), delay * 1000);
        if (delay) {
          window.clearInterval(timer);
          setCountdown(null);
          delay = 0;
        }
        const hit = now.kind === "find_image" && r.score !== null ? r.score >= now.similarity : r.found;
        setResult(r);
        setStats((s) => ({
          looks: s.looks + 1,
          finds: s.finds + (hit ? 1 : 0),
          best: r.score === null ? s.best : Math.max(s.best ?? 0, r.score),
        }));
        await new Promise((go) => window.setTimeout(go, LOOK_EVERY_MS));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      window.clearInterval(timer);
      setCountdown(null);
      setLive(false);
    }
  };

  // Pictures re-judge live, so moving the % slider shows at once what it would do.
  const similarity = step.kind === "find_image" ? step.similarity : null;
  const found = result && (similarity !== null && result.score !== null ? result.score >= similarity : result.found);
  // Suggested from the best look, so one bad frame doesn't set it too low.
  const top = stats.best ?? result?.score ?? null;
  const suggest = top !== null && similarity !== null && top < similarity && top >= 0.5 ? Math.max(50, Math.floor(top * 100) - 2) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {live ? (
          <button type="button" className={outlineBtn} onClick={() => (stop.current = true)}>
            Stop
          </button>
        ) : (
          <button type="button" className={outlineBtn} onClick={() => void run()}>
            Test now
          </button>
        )}
        <p className="m-0 text-[13px] leading-snug text-muted">
          {countdown !== null && countdown > 0
            ? `Switch to your game now. Looking in ${countdown} s…`
            : live || stats.looks
              ? `${live ? "Looking… " : ""}Found in ${stats.finds} of ${stats.looks} looks.`
              : "Keeps looking at the game with these settings until you stop it. Nothing is clicked."}
        </p>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {result && (
        <div className="flex flex-col gap-2">
          <p role="status" className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
            <span className={found ? "text-lens-ink" : "text-danger"}>{found ? "Found" : "Not found"}</span>
            {result.score !== null && similarity !== null && (
              <span className="font-mono text-[13px] font-normal text-muted">
                {found ? "" : "best spot "}
                {pct(result.score)} similar{stats.best !== null && stats.best > result.score ? ` · best ${pct(stats.best)}` : ""} · needs{" "}
                {pct(similarity)}
              </span>
            )}
            {result.score === null && result.text === null && (
              <span className="font-normal text-muted">The area is smaller than the picture.</span>
            )}
            {result.text !== null && (
              <span className="font-mono text-[13px] font-normal text-muted">read “{result.text || "nothing"}”</span>
            )}
            {suggest !== null && props.onSimilarity && (
              <button
                type="button"
                className="min-h-8 cursor-pointer rounded-[6px] border-[1.5px] border-border bg-surface px-3 font-ui text-[13px] font-semibold text-ink hover:border-ink"
                onClick={() => props.onSimilarity?.(suggest / 100)}
              >
                Set to {suggest}%
              </button>
            )}
          </p>
          {suggest !== null && <p className="m-0 text-[13px] leading-snug text-muted">Only if the box below is on the right thing.</p>}
          <div className="relative overflow-hidden rounded-[6px] border border-border">
            <img src={result.frame.data_url} alt="What the test saw" className="block h-auto w-full" />
            <div aria-hidden="true" className="absolute border-2 border-dashed border-highlight" style={at(result.area)} />
            {result.best && (
              <div
                aria-hidden="true"
                className={`absolute border-2 outline-2 outline-surface ${found ? "border-lens" : "border-danger"}`}
                style={at(result.best)}
              />
            )}
          </div>
          <p className="m-0 text-[13px] leading-snug text-muted">
            Dashed: where it looks.{result.best ? ` Solid: the most similar spot${found ? "" : ", not similar enough"}.` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
