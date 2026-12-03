// CodeMirror 6 with Lua highlighting. The parent owns the text; an error line gets
// selected and scrolled into view.
import { useEffect, useRef } from "react";
import { EditorView, basicSetup } from "codemirror";
import { StreamLanguage } from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import type { Macro } from "../types";

export const editCode = (m: Macro, code: string): Macro => ({ ...m, code, code_manual: true });
export const resetToSteps = (m: Macro): Macro => ({ ...m, code: null, code_manual: false });

const theme = EditorView.theme(
  {
    // Tokens only (PLAN.md §7): the dark editor is ink with ground-coloured text.
    "&": { backgroundColor: "var(--color-ink)", color: "var(--color-ground)", fontSize: "14px", borderRadius: "14px", minHeight: "420px" },
    ".cm-content": { fontFamily: "var(--font-mono)", caretColor: "var(--color-highlight)", padding: "16px 0" },
    ".cm-gutters": { backgroundColor: "var(--color-ink)", color: "var(--color-off)", border: "none", borderRadius: "14px 0 0 14px" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "color-mix(in srgb, var(--color-surface) 4%, transparent)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "color-mix(in srgb, var(--color-highlight) 25%, transparent)",
    },
    "&.cm-focused": { outline: "3px solid var(--color-lens)", outlineOffset: "2px" },
  },
  { dark: true },
);

export function CodeEditor(props: { value: string; label: string; errorLine: number | null; onChange: (v: string) => void }) {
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
        StreamLanguage.define(lua),
        theme,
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
