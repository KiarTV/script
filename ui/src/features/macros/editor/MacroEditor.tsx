// Full-screen macro editor.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { api } from "../api";
import { useMacros } from "../store";
import { clock, lineText } from "../log";
import { placeName, pluginDo, sentence, triggerLabel } from "../sentence";
import { Dialog, Sentence, Switch, outlineBtn as dialogBtn, primaryBtn } from "../parts";
import { CROSS, PixelIcon } from "../../shell/PixelIcon";
import { exitsOf, leadFor, leadOf, leadWords, setLead, type Exit, type Lead } from "./exits";
import { EXIT_WORD, ExitStrip, exitId, laneRoom, links, Wires, type Pull } from "./Wires";
import { keyLabel } from "../keyboard";
import { keyOnly, type HotkeyMode, type Macro, type Step } from "../types";
import { ACTIONS, NEW_STEPS, STEP_LOOK, StepSettings, TriggerSettings } from "./Settings";
import { CodeEditor, editCode, resetToSteps } from "./CodeEditor";
import { addCard, fromFlow, insertCard, moveCard, removeCard, setCard, setGap, toFlow, type Flow } from "./flow";
import { cardClip, cardFor, copyClip, fromBase64, readClip } from "../clip";
import { useHistory } from "./history";

/** The trigger card, or a step card by its place among the cards (waits are gaps, not cards). */
type Selected = "trigger" | number;

export function MacroEditor({ saved }: { saved: Macro }) {
  const macros = useMacros((s) => s.macros);
  const isRunning = useMacros((s) => s.running.includes(saved.id));
  const running = useMacros((s) => s.running);
  const lastError = useMacros((s) => (s.lastError?.id === saved.id ? s.lastError : null));
  const traces = useMacros((s) => s.traces[saved.id]);
  const at = useMacros((s) => (isRunning ? s.at[saved.id] : undefined));
  const notice = useMacros((s) => (s.notice?.id === saved.id ? s.notice.text : null));
  const leaving = useMacros((s) => s.leaving);
  const { open, save, remove, setEnabled, testRun, replace } = useMacros.getState();

  const [draft, setDraft] = useState<Macro>(saved);
  const [sel, setSel] = useState<Selected>("trigger");
  const [tab, setTab] = useState<"steps" | "code">("steps");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  const [generated, setGenerated] = useState("");
  const [tested, setTested] = useState(false);
  const [runs, setRuns] = useState(0);
  /** The step being dragged by its top bar; the cards reorder live under the pointer. */
  const [dragging, setDragging] = useState<number | null>(null);
  /** The exit whose strip is open, the wire being pulled from one, and the exit a new step connects to (ADR 0030). */
  const [exit, setExit] = useState<Exit | null>(null);
  const [pull, setPull] = useState<Pull | null>(null);
  const [pending, setPending] = useState<Exit | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const history = useHistory(draft, setDraft);

  useEffect(() => {
    if (tab !== "code" || draft.code_manual) return;
    let live = true;
    void api.previewCode(draft).then((c) => live && setGenerated(c.trimEnd()));
    return () => {
      live = false;
    };
  }, [tab, draft]);

  const update = (patch: Partial<Macro>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setStatus(null);
  };
  const flow = toFlow(draft.steps);
  const setFlow = (f: Flow) => update({ steps: fromFlow(f) });
  const onMacro = (m: Macro) => {
    replace(m);
    setDraft((d) => ({ ...d, assets: m.assets, asset_info: m.asset_info }));
  };

  // On/off and pictures change on the saved macro right away, not through the draft.
  const unsaved =
    JSON.stringify({ ...draft, enabled: saved.enabled, assets: saved.assets, asset_info: saved.asset_info }) !==
    JSON.stringify(saved);
  useEffect(() => useMacros.setState({ unsaved }), [unsaved]);
  useEffect(() => () => useMacros.setState({ unsaved: false, leaving: null }), []);

  const doSave = async (): Promise<boolean> => {
    try {
      const m = await save({ ...draft, enabled: saved.enabled });
      setDraft(m);
      setStatus({ ok: true, text: "Changes saved." });
      return true;
    } catch (e) {
      setStatus({ ok: false, text: String(e) });
      return false;
    }
  };

  const doTestRun = async () => {
    if (await doSave()) {
      setTested(true);
      setRuns((n) => n + 1);
      await testRun(draft.id);
      setStatus(null);
    }
  };

  /** A pasted or duplicated card goes right after card `i` (-1: first) and is selected. */
  const insertAfter = (i: number, s: Step) => {
    setDraft((d) => ({ ...d, steps: fromFlow(insertCard(toFlow(d.steps), i + 1, s)) }));
    setStatus(null);
    setExit(null);
    setSel(i + 1);
  };
  const fail = (e: unknown) => setStatus({ ok: false, text: String(e) });
  const runDone = tested && !!(traces?.length || lastError) && !isRunning;
  const log = traces ?? [];
  const logBox = useRef<HTMLElement>(null);
  // "Changes saved." and the like go by themselves; problems stay until closed.
  useEffect(() => {
    if (!status?.ok) return;
    const t = setTimeout(() => setStatus(null), 4000);
    return () => clearTimeout(t);
  }, [status]);

  /** The answer to "Save changes?" when leaving with unsaved edits: go on, or stay (null). */
  const answerLeave = async (keep: boolean | null) => {
    const go = useMacros.getState().leaving;
    if (keep === null || !go) return useMacros.setState({ leaving: null });
    if (keep && !(await doSave())) return useMacros.setState({ leaving: null });
    useMacros.setState({ unsaved: false, leaving: null });
    go();
  };

  // Ctrl+C / Ctrl+V / Ctrl+D on the selected card, through the Windows clipboard (ADR 0032).
  // Not while typing, and Ctrl+C leaves selected text to the browser.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const k = e.key.toLowerCase();
      // Ctrl+S saves from anywhere in the editor, typing included.
      if (e.ctrlKey && !e.altKey && !e.shiftKey && k === "s") {
        e.preventDefault();
        if (!e.repeat && unsaved) void doSave();
        return;
      }
      // Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) on the steps; typing fields and code keep their own.
      if (e.ctrlKey && !e.altKey && (k === "z" || k === "y") && tab === "steps") {
        if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable='true']")) return;
        e.preventDefault();
        const redo = k === "y" || e.shiftKey;
        const back = redo ? history.redo() : history.undo();
        if (!back) return setStatus({ ok: true, text: redo ? "Nothing to redo." : "Nothing to undo." });
        const cards = toFlow(back.steps).cards.length;
        setSel((s) => (typeof s === "number" && s >= cards ? "trigger" : s));
        setExit(null);
        setStatus({ ok: true, text: redo ? "Redone." : "Undone. Ctrl+Y redoes it." });
        return;
      }
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.repeat || !["c", "v", "d"].includes(k)) return;
      if (tab !== "steps" || draft.code_manual) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable='true']")) return;
      const i = typeof sel === "number" && flow.cards[sel] ? sel : null;
      if (k === "v") {
        e.preventDefault();
        void (async () => {
          const clip = await readClip();
          if (!clip) return setStatus({ ok: false, text: "Nothing to paste: copy a step first." });
          if (!("card" in clip)) return setStatus({ ok: false, text: "That's a whole macro: paste it on the Macros page." });
          const { card, pictures } = cardFor(draft, clip);
          for (const p of pictures)
            onMacro(await api.uploadTemplate(draft.id, p.name, fromBase64(p.png), [p.window_w, p.window_h]));
          insertAfter(i ?? -1, card);
        })().catch(fail);
      } else if (i !== null && k === "d") {
        e.preventDefault();
        insertAfter(i, flow.cards[i]);
      } else if (i !== null && k === "c" && !window.getSelection()?.toString()) {
        e.preventDefault();
        cardClip(draft, flow.cards[i])
          .then(copyClip)
          .then(() => setStatus({ ok: true, text: `Step ${i + 2} copied. Ctrl+V pastes it after the selected step, here or in another macro.` }))
          .catch(fail);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const setLeadAt = (e: Exit, lead: Lead) => setFlow(setCard(flow, e.card, setLead(flow.cards[e.card], e.which, lead)));

  const addStep = (step: Step) => {
    let f = addCard(flow, step);
    // Made from an exit's "New step": that exit goes to it, like n8n's "+".
    const lead = pending && leadFor(pending, flow.cards.length);
    if (pending && lead) f = setCard(f, pending.card, setLead(f.cards[pending.card], pending.which, lead));
    setFlow(f);
    setSel(flow.cards.length);
    setAdding(false);
    setPending(null);
    setExit(null);
  };

  /** Pointer down on an exit: past 5 px it pulls a wire; let go on a card to connect, on Add step to make one. */
  const pullWire = (e: ReactPointerEvent, ex: Exit) => {
    const box = row.current;
    if (e.button !== 0 || !box) return;
    const start = { x: e.clientX, y: e.clientY };
    const port = e.currentTarget.getBoundingClientRect();
    let over: string | null = null;
    let active = false;
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      active = true;
      const c = box.getBoundingClientRect();
      over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-card-box]")?.dataset.cardBox ?? null;
      setPull({
        x1: port.left + port.width / 2 - c.left,
        y1: port.bottom - c.top,
        x2: ev.clientX - c.left,
        y2: ev.clientY - c.top,
        over,
      });
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      setPull(null);
      if (!active || over === null) return;
      if (over === "add") {
        setPending(ex);
        setAdding(true);
        return;
      }
      const lead = leadFor(ex, over === "hotkey" ? "hotkey" : Number(over));
      if (lead) setLeadAt(ex, lead);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
  };

  const ports = (s: Step, i: number) => {
    const list = exitsOf(s);
    if (list.length === 0) return undefined;
    return (
      <span className="flex border-t border-border">
        {list.map((which) => {
          const ex = { card: i, which };
          const words = leadWords(leadOf(s, which), flow.cards.length);
          const open = exit?.card === i && exit.which === which;
          return (
            <button
              key={which}
              type="button"
              data-exit={exitId(ex)}
              onPointerDown={(e) => pullWire(e, ex)}
              onClick={() => setExit(open ? null : ex)}
              aria-expanded={open}
              aria-label={`Exit of step ${i + 2}, ${which === "repeat" ? "goes back" : `if it's ${EXIT_WORD[which]}`}: ${words}`}
              title="Click to choose, or drag onto a card"
              className={`flex min-h-10 flex-1 cursor-grab touch-none flex-col items-center justify-center gap-0.5 border-none px-1 font-ui text-[11px] leading-tight ${open ? "bg-ink text-surface" : "bg-surface text-ink hover:bg-chip"}`}
            >
              <span className="flex items-center gap-1 font-semibold whitespace-nowrap">
                <span
                  aria-hidden="true"
                  className={`size-2 rounded-full border-[1.5px] border-current ${which === "missing" ? "" : "bg-current"}`}
                />
                {EXIT_WORD[which]}
              </span>
              <span className={open ? "" : "text-muted"}>{words}</span>
            </button>
          );
        })}
      </span>
    );
  };

  // Functional: a drag moves several times before the next render.
  const moveStep = (from: number, to: number) => {
    setDraft((d) => ({
      ...d,
      steps: fromFlow(moveCard(toFlow(d.steps), from, to)),
    }));
    setStatus(null);
    setExit(null);
    // The selection follows its step; the ones in between shift by one.
    setSel((s) =>
      s === from ? to : typeof s === "number" && s >= Math.min(from, to) && s <= Math.max(from, to) ? s + (from < to ? -1 : 1) : s,
    );
  };

  /** Pointer down on a step's top bar: past 5 px it drags, swapping places with the card under it. */
  const grab = (e: ReactPointerEvent, i: number) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let at = i;
    let active = false;
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      active = true;
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-card]");
      const to = over ? Number(over.dataset.card) : at;
      if (to !== at) {
        moveStep(at, to);
        at = to;
      }
      setDragging(at);
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      setDragging(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
  };

  /** Keyboard twin of the drag: Alt+Left / Alt+Right on a focused card. */
  const nudge = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowRight" ? i + 1 : -1;
    if (!e.altKey || to < 0 || to >= flow.cards.length) return;
    e.preventDefault();
    moveStep(i, to);
    // Cards are keyed by position, so focus the card's new place.
    setTimeout(() => document.querySelector<HTMLElement>(`[data-card="${to}"] button`)?.focus(), 0);
  };

  const close = () => {
    setAdding(false);
    setPending(null);
  };
  const wires = links(flow.cards);

  // Everything but a "once" hotkey starts its steps again when they end (ADR 0021).
  const repeats = !(draft.trigger.kind === "hotkey" && draft.trigger.mode === "once");

  const back = (cls: string) => (
    <button
      type="button"
      onClick={() => open(null)}
      className={`min-h-11 flex-none cursor-pointer items-center gap-2 rounded-[6px] border border-border bg-surface px-2.5 font-ui text-sm font-semibold text-ink ${cls}`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      All macros
    </button>
  );

  return (
    // Under 880px (list 240 + editor 640) the list column goes and the editor keeps the
    // whole width, with "All macros" in its header. flex-wrap: a wrapping line grows with
    // its content, so both columns reach the bottom of the scroll and the editor's bottom
    // padding shows (a single line is only as tall as the sheet). They never actually wrap.
    <div className="sheet @container flex min-w-0 flex-1 flex-wrap items-stretch overflow-y-auto bg-surface">
      <aside
        aria-label="All macros"
        className="box-border flex max-w-[280px] flex-[1_1_240px] flex-col gap-1.5 border-r border-border bg-ground px-3.5 py-5 @max-[880px]:hidden"
      >
        {back("mb-2.5 flex")}
        {/* Plugin keys have their own page (from the board), not the editor (ADR 0035). */}
        {macros.filter((m) => !keyOnly(m)).map((m) => {
          const current = m.id === saved.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => open(m.id)}
              aria-pressed={current}
              className={`flex min-h-[58px] cursor-pointer flex-col gap-[3px] rounded-[6px] border-2 px-3 py-[9px] text-left font-ui text-ink ${current ? "border-ink bg-surface" : "border-transparent bg-transparent"}`}
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <span
                  aria-hidden="true"
                  className={`box-border size-2.5 flex-none ${
                    running.includes(m.id) ? "live-dot bg-hot" : m.enabled ? "bg-ink" : "border-2 border-muted"
                  }`}
                />
                {m.name}
              </span>
              <span className="text-xs text-muted">
                {m.enabled ? "On" : "Off"} · {triggerLabel(m)}
              </span>
            </button>
          );
        })}
      </aside>

      <section aria-label={`Edit ${draft.name}`} className="box-border flex min-w-0 flex-[999_1_640px] flex-col gap-5 pt-5 pr-8 pb-9 pl-9">
        {/* Name and actions share one row; the actions wrap under the name when it's narrow.
            No window × here: next to the name it reads as "close this macro" (ADR 0015). */}
        {back("hidden self-start @max-[880px]:flex")}
        <div data-tauri-drag-region className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center">
            <h1 className="sr-only">{draft.name}</h1>
            <input
              aria-label="Macro name"
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              className="field-sizing-content min-w-[4ch] rounded-[6px] border-[1.5px] border-transparent bg-transparent px-1 font-heading text-[30px] font-bold tracking-[-0.02em] text-ink hover:border-border focus:border-ink"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Hotkey macros are on while they sit on a key (ADR 0008); only the rest switch. */}
            {saved.trigger.kind !== "hotkey" && (
              <Switch small on={saved.enabled} label={saved.name} onToggle={() => void setEnabled(saved.id, !saved.enabled)} />
            )}
            {/* Test run starts it as its hotkey would, so a looping macro runs until stopped. */}
            {isRunning ? (
              <button type="button" onClick={() => void api.stopMacro(saved.id)} className={outlineBtn}>
                Stop
              </button>
            ) : (
              <button type="button" onClick={() => void doTestRun()} className={outlineBtn}>
                Test run
              </button>
            )}
            <button
              type="button"
              onClick={() => void doSave()}
              disabled={!unsaved}
              aria-keyshortcuts="Control+S"
              className="min-h-11 cursor-pointer rounded-[6px] border-2 border-ink bg-ink px-[18px] font-ui text-sm font-semibold text-surface disabled:cursor-default disabled:border-off disabled:bg-off disabled:text-muted"
            >
              Save changes
            </button>
            <button
              type="button"
              onClick={() => (confirmDelete ? void remove(saved.id) : setConfirmDelete(true))}
              onBlur={() => setConfirmDelete(false)}
              className={`min-h-11 cursor-pointer border-none bg-transparent px-1 font-ui text-sm font-semibold underline underline-offset-4 ${confirmDelete ? "text-danger" : "text-muted hover:text-ink"}`}
            >
              {confirmDelete ? "Click again to delete" : "Delete"}
            </button>
          </div>
        </div>

        <p className="m-0 font-heading text-lg leading-[1.6] font-semibold text-ink">
          <Sentence parts={sentence(draft)} keySize="text-sm" />
        </p>

        <div role="group" aria-label="View" className="flex gap-1 self-start rounded-[6px] bg-chip p-1">
          {(["steps", "code"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={`min-h-11 cursor-pointer rounded-[4px] border-none px-[18px] font-ui text-sm font-semibold text-ink ${tab === t ? "bg-surface shadow-[0_1px_3px_color-mix(in_srgb,var(--color-shade)_15%,transparent)]" : "bg-transparent"}`}
            >
              {t === "steps" ? "Steps" : "Code"}
            </button>
          ))}
        </div>

        {tab === "steps" && draft.code_manual && (
          <div className="flex flex-col gap-3">
            <ManualBanner onReset={() => update(resetToSteps(draft))} />
            <div className="flex">
              <StepCard
                box="manual"
                num={1}
                kind="luau"
                title="Edited by hand"
                detail="Open the Code tab to change it."
                selected
                onPick={() => setTab("code")}
              />
            </div>
          </div>
        )}

        {tab === "steps" && !draft.code_manual && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col">
              <div
                ref={row}
                style={{
                  rowGap: 16 + laneRoom(wires.length),
                  paddingBottom: laneRoom(wires.length),
                }}
                className={`relative flex flex-wrap items-stretch ${dragging === null && pull === null ? "" : "cursor-grabbing select-none"}`}
              >
                <Wires row={row} list={wires} pull={pull} mine={typeof sel === "number" ? sel : null} />
                <StepCard
                  box="hotkey"
                  drop={pull?.over === "hotkey"}
                  num={1}
                  kind="hotkey"
                  title="Hotkey"
                  detail={
                    draft.trigger.kind === "hotkey" ? `${modeWord(draft.trigger.mode)} · ${keyLabel(draft.trigger.keys)}` : "Always on"
                  }
                  selected={sel === "trigger"}
                  onPick={() => setSel("trigger")}
                />
                {flow.cards.map((s, i) => (
                  <div key={i} data-card={i} className="flex items-stretch">
                    <Gap
                      running={isRunning}
                      ms={flow.gaps[i] ?? 0}
                      label={`Wait before step ${i + 2}, in ms`}
                      onChange={(ms) => setFlow(setGap(flow, i, ms))}
                    />
                    <StepCard
                      box={String(i)}
                      drop={pull?.over === String(i)}
                      ports={ports(s, i)}
                      num={i + 2}
                      kind={s.kind}
                      title={cardTitle(s)}
                      detail={cardDetail(s)}
                      selected={sel === i}
                      active={at === i + 1}
                      onPick={() => setSel(i)}
                      lifted={dragging === i}
                      onGrab={(e) => grab(e, i)}
                      onKeyDown={(e) => nudge(e, i)}
                    />
                  </div>
                ))}
                <Gap
                  running={isRunning}
                  ms={flow.gaps[flow.cards.length] ?? 0}
                  label="Wait after the last step, in ms"
                  onChange={(ms) => setFlow(setGap(flow, flow.cards.length, ms))}
                />
                <div
                  data-card-box="add"
                  className="relative flex"
                  onKeyDown={(e) => e.key === "Escape" && close()}
                  onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && close()}
                >
                  <button
                    type="button"
                    onClick={() => (adding ? close() : setAdding(true))}
                    aria-expanded={adding}
                    className={`min-h-[120px] w-24 cursor-pointer rounded-[6px] border-2 border-dashed bg-transparent font-ui text-sm font-semibold text-muted ${pull?.over === "add" ? "border-hot" : "border-off"}`}
                  >
                    Add step
                  </button>
                  {adding && (
                    <div
                      role="group"
                      aria-label="Step types"
                      className="absolute top-full left-0 z-10 mt-2 flex w-52 flex-col gap-1 rounded-[6px] border border-border bg-surface p-2 shadow-[0_8px_24px_color-mix(in_srgb,var(--color-shade)_15%,transparent)]"
                    >
                      {pending && (
                        <span className="px-2 pt-1 text-xs text-muted">
                          Step {pending.card + 2}, {pending.which === "repeat" ? "back" : `if it's ${EXIT_WORD[pending.which]}`}, goes to it
                        </span>
                      )}
                      {/* Waits live on the lines between cards, not in this menu. */}
                      {NEW_STEPS.filter((n) => n.kind !== "wait").map((n) => (
                        <button
                          key={n.label}
                          type="button"
                          onClick={() => addStep(n.make())}
                          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[6px] border-none bg-transparent px-2 text-left font-ui text-sm text-ink hover:bg-chip"
                        >
                          <span
                            className="size-3 rounded-sm border"
                            style={{
                              background: STEP_LOOK[n.kind].head,
                              borderColor: STEP_LOOK[n.kind].line,
                            }}
                          />
                          {n.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {repeats && (
                <div className="mx-[70px] flex flex-col">
                  <div aria-hidden="true" className="h-[22px] rounded-b-[10px] border-2 border-t-0 border-dashed border-muted" />
                  <span className="-mt-[11px] self-center bg-surface px-2.5 font-mono text-xs">then starts again</span>
                </div>
              )}
            </div>

            {exit && flow.cards[exit.card] && (
              <ExitStrip
                exit={exit}
                step={flow.cards[exit.card]}
                names={flow.cards.map((c, j) => `${j + 2} · ${cardTitle(c)}`)}
                onLead={(lead) => setLeadAt(exit, lead)}
                onNew={() => {
                  setPending(exit);
                  setAdding(true);
                }}
                onClose={() => setExit(null)}
              />
            )}

            <div className="flex flex-col gap-[18px] border-t border-ink pt-6">
              {sel === "trigger" ? (
                <TriggerSettings draft={draft} update={update} />
              ) : flow.cards[sel] ? (
                <StepSettings
                  num={sel + 2}
                  cards={flow.cards.map((c, j) => `${j + 2} · ${cardTitle(c)}`)}
                  self={sel}
                  step={flow.cards[sel]}
                  draft={draft}
                  onMacro={onMacro}
                  onRenamed={(m, d) => {
                    replace(m);
                    setDraft(d);
                  }}
                  onChange={(s) => setFlow(setCard(flow, sel, s))}
                  onDuplicate={() => insertAfter(sel, flow.cards[sel])}
                  onRemove={() => {
                    setFlow(removeCard(flow, sel));
                    setSel("trigger");
                    setExit(null);
                    setStatus({ ok: true, text: `Step ${sel + 2} removed. Ctrl+Z brings it back.` });
                  }}
                />
              ) : null}
            </div>
          </div>
        )}

        {tab === "code" && (
          <div className="flex flex-col gap-3">
            {draft.code_manual ? (
              <ManualBanner onReset={() => update(resetToSteps(draft))} />
            ) : (
              <p className="m-0 text-sm text-muted">
                Built from the steps. Edit it to take full control; your steps then stay as they are.
              </p>
            )}
            {lastError?.line && (
              <p role="alert" className="m-0 rounded-[6px] bg-danger-soft px-4 py-2 font-mono text-sm font-semibold text-danger">
                Line {lastError.line}: {lastError.message}
              </p>
            )}
            <CodeEditor
              label={`Lua code for ${draft.name}`}
              value={draft.code_manual ? (draft.code ?? "") : generated}
              errorLine={lastError?.line ?? null}
              onChange={(text) => setDraft((d) => editCode(d, text))}
            />
            <span className="text-[13px] text-muted">
              Lua · sandboxed: input, screen, pictures, text and lighting only. No files, network or other programs.
            </span>
          </div>
        )}

        {tested && (log.length > 0 || lastError) && (
          <section ref={logBox} aria-label="Test run log" className="flex scroll-mt-6 flex-col gap-3 border-t border-border pt-6">
            <h2 className="m-0 font-heading text-xl font-semibold">Test run log</h2>
            <ol className="m-0 flex max-h-[40vh] list-none flex-col overflow-y-auto p-0 font-mono text-[13px] leading-relaxed text-ink">
              {log.map((l, i) => (
                <li key={i} className="flex items-baseline gap-3 border-b border-border py-1 last:border-none">
                  <span className="flex-none text-muted">{clock(l.t)}</span>
                  <span className="min-w-0 flex-1 break-words">
                    {lineText(l, (num) => {
                      const card = flow.cards[num - 2];
                      return card && cardTitle(card);
                    })}
                  </span>
                  {l.n > 1 && <span className="flex-none text-muted">×{l.n}</span>}
                </li>
              ))}
              {lastError && (
                <li className="py-1 font-semibold text-danger">
                  {lastError.line ? `Line ${lastError.line}: ` : ""}
                  {lastError.message}
                </li>
              )}
            </ol>
          </section>
        )}

        {/* Toasts: one or two lines about what just happened, pinned to the bottom of the
            view so a long macro or a small window can't hide them. The log stays on the page. */}
        {(runDone || status || notice) && (
          <div className="pointer-events-none sticky bottom-5 z-10 mt-auto flex flex-col items-end gap-2">
            {runDone && (
              <Toast
                key={`run-${runs}`}
                tone={lastError ? "bad" : "ok"}
                onClose={() => setTested(false)}
                action={{
                  label: traces?.length ? `Show log (${traces.length})` : "Show log",
                  onClick: () => logBox.current?.scrollIntoView({ behavior: "smooth" }),
                }}
              >
                {lastError
                  ? `Test run stopped${lastError.line ? ` at line ${lastError.line}` : ""}: ${lastError.message}`
                  : "Test run finished."}
              </Toast>
            )}
            {status && (
              <Toast key={status.text} tone={status.ok ? "ok" : "bad"} onClose={() => setStatus(null)}>
                {status.text}
              </Toast>
            )}
            {notice && (
              <Toast key={notice} tone="notice" onClose={() => useMacros.setState({ notice: null })}>
                {notice}
              </Toast>
            )}
          </div>
        )}
      </section>

      {leaving && (
        <Dialog label={`Save changes to ${draft.name}?`} onClose={() => void answerLeave(null)}>
          <p className="m-0 text-[15px] text-ink">You changed this macro. Save it before you leave, or leave without the changes?</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => void answerLeave(null)} className={dialogBtn}>
              Cancel
            </button>
            <button type="button" onClick={() => void answerLeave(false)} className={dialogBtn}>
              Don't save
            </button>
            <button type="button" autoFocus onClick={() => void answerLeave(true)} className={primaryBtn}>
              Save
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function ManualBanner({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
      <span>You edited this code by hand, so changes to the steps won't overwrite it.</span>
      <button
        type="button"
        onClick={onReset}
        className="min-h-11 cursor-pointer rounded-[6px] border border-off bg-surface px-3.5 font-ui text-[13px] font-semibold text-ink"
      >
        Reset to steps
      </button>
    </div>
  );
}

const outlineBtn = "min-h-11 cursor-pointer rounded-[6px] border-2 border-ink bg-surface px-4 font-ui text-sm font-semibold text-ink";

const modeWord = (m: HotkeyMode) => ({ toggle: "Toggle", hold: "Hold", once: "Once" })[m];

function cardTitle(s: Step): string {
  switch (s.kind) {
    case "watch_area":
      return "Watch an area";
    case "find_image":
      return s.keep_looking ? "Wait for a picture" : "Find a picture";
    case "read_text":
      return s.keep_looking ? "Wait for text" : "Read text";
    case "wait":
      return "Wait";
    case "click":
      return `${s.hold_ms > 0 ? "Hold " : ""}${s.button === "right" ? "right click" : "click"}`.replace(/^./, (c) => c.toUpperCase());
    case "do":
      return ACTIONS.find((a) => a.name === s.action)?.label ?? s.action;
    case "luau":
      return "Code";
    case "repeat":
      return "Repeat";
    case "timing_click":
      return "Timing click";
    case "watch_pixels":
      return s.spots.length === 1 ? "Watch a pixel" : "Watch pixels";
    case "spam":
      return s.hold ? "Hold down" : "Autoclick";
    default:
      return "Not supported yet";
  }
}

function doDetail(s: Extract<Step, { kind: "do" }>): string {
  switch (s.action) {
    case "press_key":
      return s.key;
    case "type_text":
      return `“${s.text}”`;
    case "run_macro":
      return s.name;
    case "plugin":
      return pluginDo(s);
  }
}

const CLICK_PLACE = {
  mouse: "wherever the mouse is",
  picture: "the found picture",
  spot: "a set spot",
} as const;

function clickDetail(s: Extract<Step, { kind: "click" }>): string {
  return [CLICK_PLACE[s.at], s.hold_ms > 0 ? `${s.hold_ms} ms` : "", s.times > 1 ? `${s.times}×` : ""].filter(Boolean).join(" · ");
}

function cardDetail(s: Step): string {
  switch (s.kind) {
    case "watch_area":
      return placeName(s.area);
    case "find_image":
      return `${s.template || "no picture yet"} · ${Math.round(s.similarity * 100)}%`;
    case "read_text":
      return `“${s.look_for}” · ${s.match}`;
    case "wait":
      return `${s.ms} ms`;
    case "click":
      return clickDetail(s);
    case "do":
      return s.times > 1 ? `${doDetail(s)} · ${s.times}×` : doDetail(s);
    case "luau":
      return `${s.code.split("\n").length} lines`;
    case "repeat":
      return `${s.times}× in all`;
    case "timing_click":
      return s.marker && s.zone ? `${s.marker} → ${s.zone}` : "not set up yet";
    case "watch_pixels":
      return s.spots.length === 0 ? "no spots yet" : s.change ? "until it changes" : s.spots.map((p) => p.color).join(" ");
    case "spam": {
      const what = s.target === "left" || s.target === "right" ? `${s.target} button` : s.target;
      return s.hold ? what : [what, `${s.cps}/s`, s.stop_after > 0 ? `${s.stop_after}×` : ""].filter(Boolean).join(" · ");
    }
    default:
      return "";
  }
}

/** The line between two cards. A wait is a number typed over it; the gap grows to fit just that number. */
function Gap({ running, ms, label, onChange }: { running: boolean; ms: number; label: string; onChange: (ms: number) => void }) {
  const set = ms > 0;
  return (
    <label className={`group relative flex flex-none cursor-text items-center justify-center ${set ? "px-2" : "w-6"}`}>
      <span aria-hidden="true" className={`absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 ${running ? "flow" : "bg-off"}`} />
      {/* The global focus ring goes on the whole chip, not the bare input inside it. */}
      <span
        className={`flex items-baseline gap-1 rounded-[4px] border bg-surface px-1.5 py-1 font-mono text-xs text-ink tabular-nums has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-hot ${
          set
            ? "relative border-border group-hover:border-ink"
            : "absolute top-1/2 left-1/2 z-10 -translate-1/2 border-ink opacity-0 group-hover:opacity-100 focus-within:opacity-100"
        }`}
      >
        <input
          inputMode="numeric"
          aria-label={label}
          value={set ? String(ms) : ""}
          placeholder="wait"
          onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "").slice(0, 6)))}
          className="field-sizing-content min-w-[2ch] border-none bg-transparent p-0 text-right font-mono text-xs text-ink outline-none placeholder:text-muted focus-visible:outline-none!"
        />
        {set && <span className="text-muted">ms</span>}
      </span>
    </label>
  );
}

function StepCard(props: {
  /** What the box is for wires and drops: a card number, "hotkey" or "manual". */
  box: string;
  /** An exit's wire is over this card. */
  drop?: boolean;
  /** Its exits, under the card (ADR 0030). */
  ports?: ReactNode;
  num: number;
  kind: keyof typeof STEP_LOOK;
  title: string;
  detail: string;
  selected: boolean;
  onPick: () => void;
  /** Movable steps only: dragging starts on the top bar. */
  onGrab?: (e: ReactPointerEvent) => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  lifted?: boolean;
  /** The running macro is on this card (ADR 0025). */
  active?: boolean;
}) {
  const look = STEP_LOOK[props.kind];
  const edge = props.drop || props.active ? "border-hot" : props.selected ? "border-ink" : "border-border hover:border-ink";
  return (
    <div
      data-card-box={props.box}
      className={`flex flex-[0_0_142px] flex-col overflow-hidden rounded-[6px] border-2 bg-surface ${props.selected ? "border-[3px]" : ""} ${edge} ${props.active ? "live-dot" : ""} ${props.lifted ? "relative z-10 -translate-y-1 shadow-[0_10px_24px_-6px_color-mix(in_srgb,var(--color-shade)_45%,transparent)]" : ""}`}
    >
      <button
        type="button"
        onClick={props.onPick}
        onKeyDown={props.onKeyDown}
        aria-pressed={props.selected}
        aria-keyshortcuts={props.onKeyDown ? "Alt+ArrowLeft Alt+ArrowRight Control+C Control+V Control+D Control+Z Control+Y" : undefined}
        aria-label={`Step ${props.num}: ${props.title}${props.active ? " (running)" : ""}`}
        aria-current={props.active ? "step" : undefined}
        className="flex flex-1 cursor-pointer flex-col border-none bg-surface p-0 text-left font-ui text-ink"
      >
        <span
          onPointerDown={props.onGrab}
          className={`box-border w-full border-b px-2.5 py-1.5 text-sm leading-tight font-semibold ${props.onGrab ? "cursor-grab touch-none" : ""}`}
          style={{
            background: look.head,
            color: look.ink,
            borderColor: look.line,
          }}
        >
          {props.title}
        </span>
        <span className="box-border flex w-full flex-col gap-2 p-2.5">
          <span className="text-xs leading-snug break-words text-muted">{props.detail}</span>
          {/* hot-ink is made for the ink plate (as on the running row); on paper pink text is 3.5:1. */}
          {props.active && <span className="self-start rounded-[3px] bg-ink px-1.5 py-0.5 text-xs font-semibold text-hot-ink">Running</span>}
        </span>
      </button>
      {props.ports}
    </div>
  );
}

const TOAST_MARK = { ok: "bg-surface", bad: "bg-danger", notice: "bg-highlight" } as const;

/** What just happened, on an ink plate (DESIGN.md: plate, not shadow): a mark, a line or two, maybe one action. */
export function Toast(props: {
  tone: keyof typeof TOAST_MARK;
  onClose: () => void;
  action?: { label: string; onClick: () => void };
  children: ReactNode;
}) {
  return (
    <div
      role={props.tone === "bad" ? "alert" : "status"}
      className="toast-in pointer-events-auto flex w-max max-w-[min(520px,100%)] items-start gap-3 rounded-[6px] bg-ink py-2.5 pr-2 pl-4 font-ui text-sm text-surface shadow-[0_10px_24px_-6px_color-mix(in_srgb,var(--color-shade)_45%,transparent)]"
    >
      <span aria-hidden="true" className={`mt-[5px] size-2.5 flex-none ${TOAST_MARK[props.tone]}`} />
      <span className="line-clamp-2 min-w-0 flex-1 py-px leading-snug font-semibold break-words">{props.children}</span>
      {props.action && (
        <button
          type="button"
          onClick={props.action.onClick}
          className="-my-1 min-h-8 flex-none cursor-pointer rounded border-none bg-transparent px-2 font-ui text-sm font-semibold whitespace-nowrap text-surface underline underline-offset-4 hover:no-underline"
        >
          {props.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={props.onClose}
        aria-label="Close message"
        className="-my-1 flex size-8 flex-none cursor-pointer items-center justify-center rounded border-none bg-transparent p-0 text-surface opacity-70 hover:opacity-100"
      >
        <PixelIcon rows={CROSS} />
      </button>
    </div>
  );
}
