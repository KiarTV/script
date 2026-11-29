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
    "&": { backgroundColor: "#0F1520", color: "#E7ECF5", fontSize: "14px", borderRadius: "14px", minHeight: "420px" },
    ".cm-content": { fontFamily: "'Fragment Mono', monospace", caretColor: "#FFE14D", padding: "16px 0" },
    ".cm-gutters": { backgroundColor: "#0F1520", color: "#6B7487", border: "none", borderRadius: "14px 0 0 14px" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "rgba(255,255,255,0.04)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "rgba(255,225,77,0.25)" },
    "&.cm-focused": { outline: "3px solid #2B59FF", outlineOffset: "2px" },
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
