// Macros page (ADR 0006, 0014): a live board of macros on the left (running first; a row
// that just started or stopped stays flagged until you point at it), the keyboard with each
// hotkey's macro on the right, like the assignments view of Logitech's keyboard software.
//
// Drag a macro onto a key to put it there; a macro on a key is on (ADR 0008). Drag it off
// the board or use × to take it off.
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Menu, type MenuItem } from "../shell/ContextMenu";
import { usePlugins } from "../plugins/store";
import { KeyPage } from "../plugins/KeyPage";
import { RebindPage } from "./RebindPage";
import { onLayerKey, useMacros } from "./store";
import { placeLabel, sentence } from "./sentence";
import { Dialog, ErrorNote, InfoNote, Pills, Switch, field, outlineBtn, headerRow, pageHeader, pageTitle, primaryBtn } from "./parts";
import { WindowControls } from "../shell/WindowControls";
import { KeyboardMap } from "./KeyboardMap";
import { hotkeyFor, keyLabel, parseHotkey } from "./keyboard";
import { api, type Backlight } from "./api";
import { keyOnly, plainSlot, type Macro } from "./types";
import { ago, span } from "./time";
import { copyClip, macroClip, readClip } from "./clip";

interface Drag {
  id: string;
  from: "list" | "key";
  x: number;
  y: number;
  mods: { ctrl: boolean; alt: boolean; shift: boolean };
}

/** A drop that would share a key: asks Replace / Keep both first. */
interface Pending {
  id: string;
  keys: string;
  others: Macro[];
}

const keyAt = (x: number, y: number) =>
  (document.elementFromPoint(x, y)?.closest("[data-key]") as HTMLElement | null)?.dataset.key ?? null;

const sameKeys = onLayerKey;

export function MacroList() {
  const macros = useMacros((s) => s.macros);
  const running = useMacros((s) => s.running);
  const lastError = useMacros((s) => s.lastError);
  const { create, open, assignKey, unassign, paste, remove } = useMacros.getState();
  /** The right-click menu: which macro, where. */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; keyboard: boolean } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  /** The right-click menu of a key on the board: a page per plugin to set it up (ADR 0035). */
  const [keyMenu, setKeyMenu] = useState<{ key: string; x: number; y: number; keyboard: boolean } | null>(null);
  const closeKeyMenu = useCallback(() => setKeyMenu(null), []);
  const [keyPage, setKeyPage] = useState<{ plugin: string; keys: string } | null>(null);
  /** The key whose rebind page is open: it presses another key instead. */
  const [rebind, setRebind] = useState<string | null>(null);
  const allPlugins = usePlugins((s) => s.plugins);
  const withActions = allPlugins.filter((p) => p.status.kind === "running" && p.manifest?.actions.length);
  useEffect(() => void usePlugins.getState().load(), []);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  /** A key clicked on the board: the list shows only the macros on it, in every bank. */
  const [picked, setPicked] = useState<string | null>(null);
  const [backlight, setBacklight] = useState<Backlight | null>(null);
  // The board shows the keyboard's real colours; read again on focus, after a change in G HUB.
  useEffect(() => {
    const load = () => {
      api.ghubBacklight().then(setBacklight, () => setBacklight(null));
    };
    load();
    window.addEventListener("focus", load);
    // The Logitech plugin sends new colours when G HUB's change.
    const off = listen<[string, string, Backlight | null]>("plugin-event", (e) => {
      if (e.payload[1] === "backlight") setBacklight(e.payload[2]);
    });
    return () => {
      window.removeEventListener("focus", load);
      void off.then((f) => f()).catch(() => {});
    };
  }, []);
  const bank = useMacros((s) => s.bank);
  const setBank = useMacros((s) => s.setBank);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  /** The folder layer shown (ADR 0047); null = the main board. */
  const layer = useMacros((s) => s.layer);
  const folders = macros.filter((m) => m.folder && m.trigger.kind === "hotkey");
  const folderOf = folders.find((f) => f.id === layer);
  /** Naming a new folder on `keys`, or renaming folder `id`. */
  const [naming, setNaming] = useState<{ keys: string; id?: string; name: string } | null>(null);
  /** Putting something on a key outside 1–0 in a folder: asks first. */
  const [warn, setWarn] = useState<{ keys: string; then: () => void } | null>(null);
  const guard = (keys: string, then: () => void) => (layer && !plainSlot(keys) ? setWarn({ keys, then }) : then());
  /** True for the click that ends a drag, so dropping doesn't also open the editor. */
  const dragged = useRef(false);

  const q = query.trim().toLowerCase();
  const onKey = (m: Macro) => (m.trigger.kind === "hotkey" ? parseHotkey(m.trigger.keys)?.main : undefined);
  // A plugin key (Discord: mute) or a rebound key is only its key: on the board, not in the list.
  const shown = macros.filter(
    (m) =>
      !keyOnly(m) &&
      (!picked || onKey(m) === picked) &&
      (m.name.toLowerCase().includes(q) ||
        (m.trigger.kind === "hotkey" && keyLabel(m.trigger.keys).toLowerCase().includes(q)) ||
        (m.trigger.kind === "hotkey" && m.trigger.keys.toLowerCase().includes(q))),
  );

  // What matters now first: running, then on, then off (list order inside each; sort is stable).
  const rank = (m: Macro) => (running.includes(m.id) ? 0 : m.enabled ? 1 : 2);
  const sorted = [...shown].sort((a, b) => rank(a) - rank(b));

  const fail = (id: string, e: unknown) =>
    useMacros.setState({ lastError: { id, message: String(e), line: null } });

  const place = (id: string, keys: string, replace: boolean) => {
    setPending(null);
    assignKey(id, keys, replace).catch((e) => fail(id, e));
  };

  const drop = (id: string, keys: string) => {
    const m = macros.find((x) => x.id === id);
    if (!m || sameKeys(m, keys)) return;
    const others = macros.filter((x) => x.id !== id && sameKeys(x, keys));
    guard(keys, () => (others.length ? setPending({ id, keys, others }) : place(id, keys, false)));
  };

  const takeOff = (id: string) => void unassign(id).catch((e) => fail(id, e));

  // Copy, paste and duplicate whole macros through the Windows clipboard (ADR 0032).
  const oops = (e: unknown) => setNote({ ok: false, text: String(e) });
  const copyMacro = (m: Macro) =>
    void macroClip(m)
      .then(copyClip)
      .then(() => setNote({ ok: true, text: `“${m.name}” copied. Ctrl+V pastes it here, also on another PC.` }))
      .catch(oops);
  const duplicate = (m: Macro) => {
    setNote(null);
    void macroClip(m).then(paste).catch(oops);
  };
  /** Pastes a copied macro as a new one; with `keys`, onto that key. */
  const pasteMacro = (keys?: string) => {
    setNote(null);
    void readClip()
      .then((clip) => {
        if (clip && "macro" in clip) return paste(clip, keys);
        oops(clip ? "That's a step: open a macro and press Ctrl+V there." : "Nothing to paste: copy a macro first.");
      })
      .catch(oops);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.repeat || !["c", "v", "d"].includes(k)) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable='true']")) return;
      const m = macros.find((x) => x.id === hot);
      if (k === "v") pasteMacro();
      else if (m && k === "d") duplicate(m);
      else if (m && k === "c" && !window.getSelection()?.toString()) copyMacro(m);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** Pointer down on a row, bound key or label: past 5 px it becomes a drag. */
  const grab = (from: Drag["from"]) => (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let active = false;
    const mods = (ev: PointerEvent) => ({ ctrl: ev.ctrlKey, alt: ev.altKey, shift: ev.shiftKey });
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      active = true;
      setDrag({ id, from, x: ev.clientX, y: ev.clientY, mods: mods(ev) });
      setOver(keyAt(ev.clientX, ev.clientY));
    };
    // Alt-Tab, a system prompt or a lost pointer ends the drag without dropping: else the
    // next click anywhere would land the macro on whatever key is under it.
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      setDrag(null);
      setOver(null);
    };
    const up = (ev: PointerEvent) => {
      end();
      if (!active) return;
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
      const target = keyAt(ev.clientX, ev.clientY);
      if (target) drop(id, hotkeyFor(target, bank, mods(ev)));
      else if (from === "key") takeOff(id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
  };

  const openUnlessDragged = (id: string) => {
    if (dragged.current) return;
    const m = macros.find((x) => x.id === id);
    // A folder opens its layer; a plugin key its plugin's page, a rebound key its own page.
    if (m?.folder) useMacros.getState().setLayer(m.id === layer ? null : m.id);
    else if (m?.plugin_key && m.trigger.kind === "hotkey") setKeyPage({ plugin: m.plugin_key.plugin, keys: m.trigger.keys });
    else if (m?.sends && m.trigger.kind === "hotkey") setRebind(m.trigger.keys);
    else open(id);
  };

  /** A key's menu: what's on it first, then what could go there. */
  const keyItems = (key: string): MenuItem[] => {
    const keys = hotkeyFor(key, bank, { ctrl: false, alt: false, shift: false });
    const here = macros.filter((m) => sameKeys(m, keys));
    const edit = here.map(
      (m): MenuItem => ({
        label: keyOnly(m) ? `Edit ${m.name}…` : `Edit ${m.name}`,
        onPick: () =>
          m.plugin_key ? setKeyPage({ plugin: m.plugin_key.plugin, keys }) : m.sends ? setRebind(keys) : open(m.id),
      }),
    );
    const folder = here.find((m) => m.folder);
    if (folder) {
      return [
        { label: `Open folder ${folder.name}`, onPick: () => useMacros.getState().setLayer(folder.id) },
        { label: "Rename folder…", onPick: () => setNaming({ keys, id: folder.id, name: folder.folder?.name ?? folder.name }) },
        {
          label: "Remove folder",
          gap: true,
          confirm: "Click again: its keys go off the board",
          onPick: () => void useMacros.getState().removeFolder(folder.id).catch(oops),
        },
      ];
    }
    const clear: MenuItem[] = here.length
      ? [
          {
            label: "Clear this key",
            confirm: "Click again to clear it",
            onPick: () => void Promise.all(here.map((m) => unassign(m.id))).catch(oops),
          },
        ]
      : [];
    const add: MenuItem[] = [
      { label: "New macro on this key", onPick: () => guard(keys, () => void create(keys).catch(oops)) },
      { label: "Paste a macro here", onPick: () => guard(keys, () => pasteMacro(keys)) },
      { label: "Send another key…", onPick: () => guard(keys, () => setRebind(keys)) },
      ...withActions.map((p) => ({
        label: `${p.manifest?.name ?? p.id}…`,
        onPick: () => guard(keys, () => setKeyPage({ plugin: p.id, keys })),
      })),
      // Folders sit on the main board only: no folders in folders.
      ...(layer ? [] : [{ label: "Make it a folder…", onPick: () => setNaming({ keys, name: "" }) }]),
    ];
    if (here.length) add[0] = { ...add[0], gap: true };
    return [...edit, ...clear, ...add];
  };

  if (keyPage) return <KeyPage {...keyPage} onBack={() => setKeyPage(null)} />;
  if (rebind) return <RebindPage keys={rebind} onBack={() => setRebind(null)} />;

  const draggedMacro = drag && macros.find((m) => m.id === drag.id);
  const menuMacro = menu && macros.find((m) => m.id === menu.id);
  const smallBtn =
    "min-h-11 cursor-pointer rounded-[6px] border-[1.5px] border-border bg-surface px-3 font-ui text-[13px] font-semibold text-ink hover:border-ink";

  return (
    <main
      className={`flex min-w-0 flex-1 flex-col overflow-hidden ${drag ? "cursor-grabbing select-none" : ""}`}
    >
      <header
        data-tauri-drag-region
        className={`${pageHeader} bg-surface`}
      >
        <div data-tauri-drag-region className={headerRow}>
        <h1 className={pageTitle}>Macros</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {macros.length > 0 && (
            <label className={`${field} flex w-[240px] items-center gap-2.5 text-muted focus-within:border-ink`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search macros"
                placeholder="Search macros"
                className="min-w-0 flex-1 border-none bg-transparent font-ui text-[15px] text-ink outline-none placeholder:text-muted"
              />
            </label>
          )}
          <button type="button" onClick={() => void create()} className={primaryBtn}>
            New macro
          </button>
        </div>
        </div>
        <WindowControls />
      </header>

      {lastError && (
        <div className="flex-none px-8 pt-4">
          <ErrorNote>
            {macros.find((m) => m.id === lastError.id)?.name ?? "A macro"}: {lastError.message}
          </ErrorNote>
        </div>
      )}
      {note && (
        <div className="flex-none px-8 pt-4">
          {note.ok ? <InfoNote>{note.text}</InfoNote> : <ErrorNote>{note.text}</ErrorNote>}
        </div>
      )}

      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <section
          aria-label="Your macros"
          className="box-border flex w-[380px] flex-none flex-col border-r border-border bg-surface max-lg:w-full max-lg:border-r-0 max-lg:border-b lg:overflow-y-auto"
        >
          {macros.length === 0 ? (
            <div className="flex flex-col items-start gap-3 px-6 py-8">
              <p className="m-0 font-heading text-[17px] font-semibold">No macros yet</p>
              <p className="m-0 text-[15px] leading-snug text-muted">
                A macro watches the screen and acts for you: find a picture, read some text, then click or press a
                key. Start with New macro.
              </p>
            </div>
          ) : (
            <>
              {picked && (
                <p className="m-0 flex min-h-14 flex-none items-center gap-2 border-b border-ink bg-ground px-5 text-[13px] font-semibold">
                  Macros on
                  <kbd className="rounded-[3px] bg-ink px-1.5 py-1 font-pixel text-[16px] leading-none font-normal text-surface">
                    {picked}
                  </kbd>
                  <button type="button" onClick={() => setPicked(null)} className={`ml-auto ${smallBtn}`}>
                    Show all
                  </button>
                </p>
              )}
              {sorted.length === 0 ? (
                <p className="m-0 px-6 py-8 text-[15px] text-muted">
                  {q ? `No macro matches “${query.trim()}”.` : `Nothing is on ${picked} yet. Drag a macro onto it.`}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col p-0">
                  {sorted.map((m) => (
                    <MacroRow
                      key={m.id}
                      m={m}
                      isRunning={running.includes(m.id)}
                      isHot={hot === m.id || drag?.id === m.id}
                      setHot={setHot}
                      onOpen={openUnlessDragged}
                      onGrab={grab("list")}
                      onMenu={(x, y, keyboard) => setMenu({ id: m.id, x, y, keyboard })}
                    />
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section aria-label="Keyboard" className="flex min-w-0 flex-1 flex-col justify-center gap-6 px-6 py-8">
          {folders.length > 0 && (
            <div role="group" aria-label="Board layer" className="flex flex-wrap items-center gap-3">
              <Pills
                value={layer ?? ""}
                options={[
                  { value: "", label: "Main board" },
                  ...folders.map((f) => ({ value: f.id, label: `${placeLabel(f)} ▸ ${f.folder?.name ?? f.name}` })),
                ]}
                onPick={(v) => useMacros.getState().setLayer(v || null)}
              />
              {folderOf && (
                <span className="text-sm text-muted">
                  Press {placeLabel(folderOf)}, then one of these keys. Esc or {placeLabel(folderOf)} closes it.
                </span>
              )}
            </div>
          )}
          <KeyboardMap
            // A folder shows its key and its slots; the main board shows a running slot on its folder's key.
            macros={layer ? macros.filter((m) => m.id === layer || m.in_folder === layer) : macros.filter((m) => !m.in_folder)}
            running={layer ? running : running.map((id) => macros.find((m) => m.id === id)?.in_folder ?? id)}
            hot={drag ? drag.id : hot}
            setHot={setHot}
            onOpen={openUnlessDragged}
            bank={bank}
            setBank={setBank}
            dropTarget={over}
            onGrab={grab("key")}
            onRemove={takeOff}
            backlight={backlight}
            picked={picked}
            onPickKey={(id) => {
              if (!dragged.current) setPicked((p) => (p === id ? null : id));
            }}
            onKeyMenu={(key, x, y, keyboard) => setKeyMenu({ key, x, y, keyboard })}
          />
          <p className="m-0 max-w-[62ch] text-sm leading-snug text-muted">
            Drag a macro onto a key to turn it on, and off the board to turn it off. Hold Ctrl, Alt or Shift while you
            drop it for a combo. Right-click a key for a new macro on it
            {withActions.length > 0 && `, or ${withActions.map((p) => p.manifest?.name ?? p.id).join(" or ")}`}.
          </p>
        </section>
      </div>

      {drag && draggedMacro && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 flex flex-col gap-1 rounded-[6px] bg-ink px-3 py-2 font-ui text-sm text-surface shadow-[0_10px_24px_-6px_color-mix(in_srgb,var(--color-shade)_45%,transparent)]"
          style={{ left: drag.x + 14, top: drag.y + 14 }}
        >
          <span className="font-semibold">{draggedMacro.name}</span>
          <span className="text-xs text-off">
            {over
              ? `Put it on ${keyLabel(hotkeyFor(over, bank, drag.mods))}`
              : drag.from === "key"
                ? "Let go here to take it off its key"
                : "Drop it on a key"}
          </span>
        </div>
      )}

      {menu && menuMacro && (
        <Menu
          {...menu}
          label={`${menuMacro.name}: actions`}
          close={closeMenu}
          items={[
            { label: "Copy", keys: "Ctrl+C", onPick: () => copyMacro(menuMacro) },
            { label: "Paste", keys: "Ctrl+V", onPick: () => pasteMacro() },
            { label: "Duplicate", keys: "Ctrl+D", onPick: () => duplicate(menuMacro) },
            {
              label: "Delete",
              gap: true,
              confirm: "Click again to delete",
              onPick: () => void remove(menuMacro.id).catch(oops),
            },
          ]}
        />
      )}

      {keyMenu && (
        <Menu
          {...keyMenu}
          label={`${keyLabel(hotkeyFor(keyMenu.key, bank, { ctrl: false, alt: false, shift: false }))}: actions`}
          close={closeKeyMenu}
          items={keyItems(keyMenu.key)}
        />
      )}

      {naming && (
        <Dialog label={naming.id ? "Rename folder" : "Make a folder"} onClose={() => setNaming(null)}>
          <p className="m-0 text-[15px] text-ink">
            Press <b className="font-pixel font-normal">{keyLabel(naming.keys)}</b> and the keys you put in this folder light up;
            press one of them to run what's on it. Esc or <b className="font-pixel font-normal">{keyLabel(naming.keys)}</b> closes
            it.
          </p>
          <input
            aria-label="Folder name"
            autoFocus
            value={naming.name}
            placeholder="Stream"
            onChange={(e) => setNaming({ ...naming, name: e.target.value })}
            className={field}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setNaming(null)} className={outlineBtn}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!naming.name.trim()}
              onClick={() => {
                const name = naming.name.trim();
                const f = naming.id && macros.find((m) => m.id === naming.id);
                const done = f
                  ? useMacros.getState().save({ ...f, name, folder: { name } }).then(() => undefined)
                  : useMacros
                      .getState()
                      .addFolder(naming.keys, name)
                      .then(() => {
                        const made = useMacros.getState().macros.find((m) => m.folder && onLayerKey(m, naming.keys));
                        if (made) useMacros.getState().setLayer(made.id);
                      });
                setNaming(null);
                void done.catch(oops);
              }}
              className={primaryBtn}
            >
              {naming.id ? "Rename" : "Make folder"}
            </button>
          </div>
        </Dialog>
      )}

      {warn && folderOf && (
        <Dialog label="Not a number key" onClose={() => setWarn(null)}>
          <p className="m-0 text-[15px] text-ink">
            <b className="font-pixel font-normal">{keyLabel(warn.keys)}</b> will only do this while the{" "}
            <b className="font-pixel font-normal">{placeLabel(folderOf)}</b> folder is open, and the game won't get{" "}
            <b className="font-pixel font-normal">{keyLabel(warn.keys)}</b> then.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setWarn(null)} className={outlineBtn}>
              Cancel
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => {
                setWarn(null);
                warn.then();
              }}
              className={primaryBtn}
            >
              Use {keyLabel(warn.keys)}
            </button>
          </div>
        </Dialog>
      )}

      {pending && (
        <Dialog label="Key already in use" onClose={() => setPending(null)}>
          <p className="m-0 text-[15px] text-ink">
            <b className="font-pixel font-normal">{keyLabel(pending.keys)}</b> already runs{" "}
            {pending.others.map((m) => `“${m.name}”`).join(" and ")}. Replace it, or keep both on the key so they start
            together?
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setPending(null)} className={outlineBtn}>
              Cancel
            </button>
            <button type="button" onClick={() => place(pending.id, pending.keys, false)} className={outlineBtn}>
              Keep both
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => place(pending.id, pending.keys, true)}
              className={primaryBtn}
            >
              Replace
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

/** "Stopped 2 min ago, ran for 1 min 20 s", kept current while the row is flagged. */
function ChangeNote({ change }: { change: { running: boolean; at: number; ran?: number } }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const when = `${change.running ? "Started" : "Stopped"} ${ago(now - change.at)}`;
  return <>{change.ran === undefined ? when : `${when}, ran for ${span(change.ran)}`}</>;
}

function MacroRow({
  m,
  isRunning,
  isHot,
  setHot,
  onOpen,
  onGrab,
  onMenu,
}: {
  m: Macro;
  isRunning: boolean;
  isHot: boolean;
  setHot: (id: string | null) => void;
  onOpen: (id: string) => void;
  onGrab: (e: ReactPointerEvent, id: string) => void;
  /** Right-click, or the menu key / Shift+F10 on the row: at the pointer or under the row. */
  onMenu: (x: number, y: number, keyboard: boolean) => void;
}) {
  const { setEnabled, seen } = useMacros.getState();
  const change = useMacros((s) => s.changed[m.id]);
  const keys = m.trigger.kind === "hotkey" ? m.trigger.keys : null;
  const summary = sentence(m)
    .map((p) => p.t)
    .join("");
  // Running is the one reversed plate; a fresh change holds a pink flag until you look.
  const tone = isRunning
    ? `bg-ink text-surface ${isHot ? "bg-[color-mix(in_srgb,var(--color-ink)_88%,var(--color-muted))]" : ""}`
    : change
      ? "bg-hot-soft"
      : isHot
        ? "bg-ground"
        : "";
  return (
    <li
      onMouseEnter={() => {
        setHot(m.id);
        seen(m.id);
      }}
      onMouseLeave={() => setHot(null)}
      onPointerDown={(e) => onGrab(e, m.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        // From the keyboard there's no pointer: open it under the row.
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX === 0 && e.clientY === 0) onMenu(r.left + 20, r.bottom, true);
        else onMenu(e.clientX, e.clientY, false);
      }}
      className={`grid min-h-12 cursor-grab touch-none grid-cols-[1fr_auto] items-center gap-x-4 border-b border-border px-5 select-none ${tone}`}
    >
      <button
        type="button"
        onClick={() => onOpen(m.id)}
        onFocus={() => {
          setHot(m.id);
          seen(m.id);
        }}
        onBlur={() => setHot(null)}
        aria-label={`Edit ${m.name}`}
        title={summary}
        className="flex min-h-11 min-w-0 cursor-pointer flex-col justify-center gap-0.5 border-none bg-transparent p-0 text-left text-inherit"
      >
        <span className={`truncate font-ui text-[15px] font-semibold ${!m.enabled && !isRunning ? "text-muted" : ""}`}>
          {m.name}
        </span>
        {/* One line per macro so a long list stays scannable; what it does is in the tooltip.
            A fresh start/stop adds a second line until you look. */}
        {change && (
          <span className={`text-[13px] leading-snug ${isRunning ? "text-surface" : "font-semibold text-ink"}`}>
            <span aria-hidden="true" className="mr-1.5 inline-block size-2 bg-hot align-[1px]" />
            <ChangeNote change={change} />
          </span>
        )}
      </button>
      <span className="flex items-center gap-2">
        {isRunning && <span aria-hidden="true" className="live-dot size-2 flex-none bg-hot" />}
        {keys === null ? (
          // Not a hotkey macro: it has no key to sit on, so it keeps its switch.
          <>
            <span className={`text-[13px] ${isRunning ? "text-off" : "text-muted"}`}>
              {m.trigger.kind === "always" ? "Always" : "Watches screen"}
            </span>
            <Switch small quiet on={m.enabled} label={m.name} onToggle={() => void setEnabled(m.id, !m.enabled)} />
          </>
        ) : (
          // The key is the state: no key means off (ADR 0008).
          keys.trim() && (
            <span
              className={`font-pixel text-[16px] leading-none ${
                isRunning ? "text-hot-ink" : m.enabled ? "text-ink" : "text-muted"
              }`}
            >
              {placeLabel(m)}
            </span>
          )
        )}
      </span>
    </li>
  );
}
