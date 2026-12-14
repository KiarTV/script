// Every macro's pictures in one place: pick one for a picture step (another macro's is copied
// into this one), rename one everywhere it's used, delete one nothing uses.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { api } from "../api";
import { useMacros } from "../store";
import { Dialog, field, outlineBtn } from "../parts";
import { Menu } from "../../shell/ContextMenu";
import { PixelIcon } from "../../shell/PixelIcon";
import { keyOnly, type Macro, type Step } from "../types";

const MORE = ["........", "........", "........", ".##.##.#", ".##.##.#", "........", "........", "........"];

const quoted = (code: string, name: string) => code.includes(`"${name}"`) || code.includes(`'${name}'`);

/** Whether a step or the code uses picture `name` (as `Macro::uses_picture` in the engine). */
export function usesPicture(m: Macro, name: string): boolean {
  const inStep = (s: Step) => (s.kind === "find_image" ? s.template === name : s.kind === "luau" ? quoted(s.code, name) : false);
  return m.steps.some(inStep) || (m.code_manual && !!m.code && quoted(m.code, name));
}

/** What someone typed as a picture name, as a file name the engine accepts; "" if nothing's left. */
export function pictureFileName(typed: string): string {
  const base = typed
    .trim()
    .replace(/\.png$/i, "")
    .replace(/[^A-Za-z0-9_.-]+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(0, 60);
  return base ? `${base}.png` : "";
}

/** `name`, or `name-2.png`, `name-3.png`… whichever `taken` doesn't have. */
export function freeName(taken: string[], name: string): string {
  if (!taken.includes(name)) return name;
  const base = name.replace(/\.png$/, "");
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}.png`)) return `${base}-${n}.png`;
}

type Pic = { macro: Macro; name: string };

export function PictureLibrary(props: {
  draft: Macro;
  /** The picture the step has now. */
  current: string;
  /** Use this picture of the open macro (already copied in if it came from another). */
  onUse: (name: string) => void;
  /** The backend changed the open macro's pictures. */
  onMacro: (m: Macro) => void;
  /** A picture of the open macro was renamed: the saved macro and the renamed draft. */
  onRenamed: (saved: Macro, draft: Macro) => void;
  onClose: () => void;
}) {
  const { draft } = props;
  const macros = useMacros((s) => s.macros);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; keyboard: boolean; pic: Pic } | null>(null);
  const [renaming, setRenaming] = useState<Pic | null>(null);
  const [error, setError] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const groups = [
    { title: "This macro", macro: draft },
    ...macros
      .filter((m) => m.id !== draft.id && !keyOnly(m) && m.assets.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((m) => ({ title: m.name, macro: m })),
  ]
    .map((g) => ({
      ...g,
      names: g.macro.assets.filter((n) => !q || n.toLowerCase().includes(q) || g.title.toLowerCase().includes(q)),
    }))
    .filter((g) => g.names.length > 0);
  const total = macros.reduce((n, m) => n + (m.id === draft.id ? 0 : m.assets.length), draft.assets.length);

  const attempt = (work: () => Promise<void>) => {
    setError(null);
    work().catch((e: unknown) => setError(String(e)));
  };

  const pick = ({ macro, name }: Pic) =>
    attempt(async () => {
      if (macro.id === draft.id) return props.onUse(name);
      const bytes = Array.from(new Uint8Array(await api.templateBytes(macro.id, name)));
      const info = macro.asset_info[name];
      const as = freeName(draft.assets, name);
      props.onMacro(await api.uploadTemplate(draft.id, as, bytes, info ? [info.window_w, info.window_h] : undefined));
      props.onUse(as);
    });

  const rename = ({ macro, name }: Pic, typed: string) => {
    setRenaming(null);
    const to = pictureFileName(typed);
    if (!to || to === name) return;
    attempt(async () => {
      if (macro.id === draft.id) {
        const [saved, renamed] = await api.renamePicture(draft.id, name, to, draft);
        if (renamed) props.onRenamed(saved, renamed);
      } else {
        const [saved] = await api.renamePicture(macro.id, name, to);
        useMacros.getState().replace(saved);
      }
    });
  };

  const remove = ({ macro, name }: Pic) =>
    attempt(async () => {
      const m = await api.deletePicture(macro.id, name);
      if (macro.id === draft.id) props.onMacro(m);
      else useMacros.getState().replace(m);
    });

  const openMenu = (e: MouseEvent, pic: Pic, keyboard: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(keyboard || e.type === "click" ? { x: r.left, y: r.bottom + 4, keyboard, pic } : { x: e.clientX, y: e.clientY, keyboard, pic });
  };

  const used = menu ? usesPicture(menu.pic.macro, menu.pic.name) : false;

  return (
    <Dialog label="Picture library" wide onClose={props.onClose}>
      <p className="m-0 text-[15px] text-muted">
        Every picture of every macro. Pick one for this step; one from another macro is copied into this one.
      </p>
      <input
        type="search"
        aria-label="Search pictures"
        placeholder="Search pictures or macros"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className={`${field} w-full max-w-[360px]`}
      />
      {error && (
        <p role="alert" className="m-0 text-sm font-semibold text-danger">
          {error}
        </p>
      )}

      {total === 0 ? (
        <p className="m-0 py-6 text-[15px] text-muted">
          No pictures yet. Capture one from the screen or upload a PNG, and every macro's pictures show up here.
        </p>
      ) : groups.length === 0 ? (
        <p className="m-0 py-6 text-[15px] text-muted">No picture or macro matches “{query.trim()}”.</p>
      ) : (
        groups.map((g) => (
          <section key={g.macro.id} aria-label={g.title} className="flex flex-col gap-2.5 border-t border-border pt-4">
            <h3 className="m-0 font-heading text-[15px] font-semibold">{g.title}</h3>
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 p-0">
              {g.names.map((name) => {
                const pic = { macro: g.macro, name };
                const current = g.macro.id === draft.id && name === props.current;
                return (
                  <li
                    key={name}
                    onContextMenu={(e) => openMenu(e, pic, false)}
                    className={`flex flex-col overflow-hidden rounded-[6px] border ${current ? "border-ink" : "border-border hover:border-off"}`}
                  >
                    <button
                      type="button"
                      onClick={() => pick(pic)}
                      aria-label={`Use ${name}${g.macro.id === draft.id ? "" : ` from ${g.title}`}`}
                      className="flex aspect-[4/3] cursor-pointer items-center justify-center border-none bg-ground p-2"
                    >
                      <Thumb macroId={g.macro.id} name={name} />
                    </button>
                    <div className={`flex min-h-9 items-center gap-1 border-t border-border pl-2.5 ${current ? "bg-ink text-surface" : "bg-surface text-ink"}`}>
                      {renaming?.macro.id === g.macro.id && renaming.name === name ? (
                        <RenameField name={name} onDone={(typed) => (typed === null ? setRenaming(null) : rename(pic, typed))} />
                      ) : (
                        <span title={name} className="min-w-0 flex-1 truncate font-mono text-[13px]">
                          {name.replace(/\.png$/, "")}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`More for ${name}`}
                        aria-haspopup="menu"
                        onClick={(e) => openMenu(e, pic, e.detail === 0)}
                        className="flex size-8 flex-none cursor-pointer items-center justify-center rounded border-none bg-transparent p-0 text-current opacity-70 hover:opacity-100"
                      >
                        <PixelIcon rows={MORE} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <div className="flex justify-end">
        <button type="button" onClick={props.onClose} className={outlineBtn}>
          Close
        </button>
      </div>

      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          keyboard={menu.keyboard}
          label={`${menu.pic.name}: actions`}
          close={() => setMenu(null)}
          items={[
            { label: "Use for this step", onPick: () => pick(menu.pic) },
            { label: "Rename", onPick: () => setRenaming(menu.pic) },
            {
              label: used ? "Delete (a step uses it)" : "Delete",
              gap: true,
              disabled: used,
              confirm: "Click again to delete",
              onPick: () => remove(menu.pic),
            },
          ]}
        />
      )}
    </Dialog>
  );
}

function Thumb({ macroId, name }: { macroId: string; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api
      .templateUrl(macroId, name)
      .then((u) => live && setUrl(u))
      .catch(() => live && setUrl(null));
    return () => {
      live = false;
    };
  }, [macroId, name]);
  return url ? (
    <img src={url} alt="" className="max-h-full max-w-full object-contain" />
  ) : (
    <span className="text-xs text-muted">No preview</span>
  );
}

/** The name, editable in place: Enter or leaving it renames, Esc keeps the old name. */
function RenameField({ name, onDone }: { name: string; onDone: (typed: string | null) => void }) {
  const [text, setText] = useState(name.replace(/\.png$/, ""));
  // Enter or Esc takes the field away, which can blur it too: answer once.
  const answered = useRef(false);
  const done = (typed: string | null) => {
    if (answered.current) return;
    answered.current = true;
    onDone(typed);
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") done(text);
    if (e.key === "Escape") {
      e.preventDefault(); // not the dialog's Esc
      done(null);
    }
  };
  return (
    <input
      aria-label={`New name for ${name}`}
      autoFocus
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={key}
      onBlur={() => done(text)}
      onFocus={(e) => e.currentTarget.select()}
      className="min-w-0 flex-1 rounded-[4px] border-[1.5px] border-ink bg-surface px-1.5 py-0.5 font-mono text-[13px] text-ink outline-none"
    />
  );
}
