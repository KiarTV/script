// CodeMirror 6 with Lua highlighting. The parent owns the text; an error line gets
// selected and scrolled into view.
import { useEffect, useRef } from "react";
import { EditorView, basicSetup } from "codemirror";
import { completeFromList } from "@codemirror/autocomplete";
import { StreamLanguage } from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { hoverTooltip } from "@codemirror/view";
import type { Macro } from "../types";
import { LUA_API, apiAt } from "./luaApi";

export const editCode = (m: Macro, code: string): Macro => ({ ...m, code, code_manual: true });
export const resetToSteps = (m: Macro): Macro => ({ ...m, code: null, code_manual: false });

const theme = EditorView.theme(
  {
    // Tokens only (PLAN.md §7): the dark editor is ink with ground-coloured text.
    "&": { backgroundColor: "var(--color-ink)", color: "var(--color-ground)", fontSize: "14px", borderRadius: "10px" },
    ".cm-content": { fontFamily: "var(--font-mono)", caretColor: "var(--color-highlight)", padding: "16px 0" },
    ".cm-gutters": { backgroundColor: "var(--color-ink)", color: "var(--color-off)", border: "none", borderRadius: "10px 0 0 10px" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "color-mix(in srgb, var(--color-surface) 4%, transparent)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "color-mix(in srgb, var(--color-highlight) 25%, transparent)",
    },
    "&.cm-focused": { outline: "3px solid var(--color-lens)", outlineOffset: "2px" },
    // Completion list and hover help: a light card, like the rest of the app's popups.
    ".cm-tooltip": {
      backgroundColor: "var(--color-surface)",
      color: "var(--color-ink)",
      border: "1px solid var(--color-border)",
      borderRadius: "6px",
      fontFamily: "var(--font-ui)",
    },
    ".cm-tooltip-autocomplete > ul > li": { fontFamily: "var(--font-mono)", padding: "4px 8px" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--color-ink)", color: "var(--color-surface)" },
    ".cm-completionDetail": { color: "var(--color-muted)", fontStyle: "normal", marginLeft: "8px" },
    ".cm-completionInfo": { padding: "8px 10px", maxWidth: "320px" },
    ".api-help": { padding: "8px 10px", maxWidth: "360px", fontSize: "13px", lineHeight: "1.4" },
    ".api-help code": { fontFamily: "var(--font-mono)", fontWeight: "600" },
  },
  { dark: true },
);

const luaLang = StreamLanguage.define(lua);

/** The §5 API: completion while typing, and its help when the pointer rests on a name. */
const apiHelp = [
  luaLang.data.of({ autocomplete: completeFromList(LUA_API) }),
  hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const hit = apiAt(line.text, pos - line.from);
    if (!hit) return null;
    return {
      pos: line.from + hit.from,
      end: line.from + hit.to,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "api-help";
        const sig = dom.appendChild(document.createElement("code"));
        sig.textContent = `${hit.help.label}${hit.help.detail ?? ""}`;
        dom.appendChild(document.createElement("div")).textContent = String(hit.help.info ?? "");
        return { dom };
      },
    };
  }),
];

export function CodeEditor(props: {
  value: string;
  label: string;
  errorLine: number | null;
  onChange: (v: string) => void;
  /** 420px for the Code tab; a Code card is smaller. */
  minHeight?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChange = useRef(props.onChange);
  useEffect(() => {
    onChange.current = props.onChange;
  });

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      doc: props.value,
      parent: host.current,
      extensions: [
        basicSetup,
        luaLang,
        apiHelp,
        theme,
        EditorView.theme({ "&": { minHeight: props.minHeight ?? "420px" } }),
        EditorView.contentAttributes.of({ "aria-label": props.label }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && u.transactions.some((t) => t.isUserEvent("input") || t.isUserEvent("delete") || t.isUserEvent("undo") || t.isUserEvent("redo") || t.isUserEvent("move"))) {
            onChange.current(u.state.doc.toString());
          }
        }),
      ],
    });
    view.current = v;
    return () => v.destroy();
    // The editor is created once; later value changes are pushed in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== props.value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: props.value } });
    }
  }, [props.value]);

  useEffect(() => {
    const v = view.current;
    if (!v || props.errorLine === null || props.errorLine < 1 || props.errorLine > v.state.doc.lines) return;
    const line = v.state.doc.line(props.errorLine);
    v.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true });
  }, [props.errorLine]);

  return <div ref={host} />;
}
