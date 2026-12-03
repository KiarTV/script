// "Import from G HUB" with the one-time G-key setup inside (ADR 0008, 0011). Not on the
// Macros page: it belongs on the Settings screen planned after Phase 4 (PLAN.md §8).
import { useState } from "react";
import { useMacros } from "./store";
import { Dialog, outlineBtn } from "./parts";
import { api, type GhubReport } from "./api";

export function GhubImport() {
  const [report, setReport] = useState<GhubReport | string | null>(null);
  const [importing, setImporting] = useState(false);

  const runImport = async () => {
    setImporting(true);
    try {
      setReport(await useMacros.getState().importGhub());
    } catch (e) {
      setReport(String(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => void runImport()} disabled={importing} className={outlineBtn}>
        {importing ? "Importing…" : "Import from G HUB"}
      </button>
      {report !== null && (
        <Dialog label="Import from G HUB" onClose={() => setReport(null)}>
          <ImportResult report={report} />
          <div className="flex justify-end">
            <button
              type="button"
              autoFocus
              onClick={() => setReport(null)}
              className="min-h-11 cursor-pointer rounded-[10px] border-none bg-lens px-[18px] font-ui text-[15px] font-bold text-surface"
            >
              Done
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function ImportResult({ report }: { report: GhubReport | string }) {
  // One-time G910 setup (ADR 0011): G HUB gets told which keystroke each G-key sends.
  const [gkeysMsg, setGkeysMsg] = useState<string | null>(null);
  const setGkeys = async () => {
    setGkeysMsg("Setting them in G HUB…");
    try {
      const [n, backup] = await api.setGhubGkeys();
      setGkeysMsg(
        `Done: G HUB sends these on ${n} G-${n === 1 ? "key" : "keys"}. Its old settings are backed up in ${backup}.`,
      );
    } catch (e) {
      setGkeysMsg(`G HUB couldn't be set: ${String(e)}`);
    }
  };
  if (typeof report === "string") {
    return <p className="m-0 text-[15px] font-bold text-lens-ink">The import didn't work: {report}</p>;
  }
  const n = report.imported.length;
  const onKeys = report.imported.filter((m) => m.enabled).length;
  return (
    <>
      <p className="m-0 text-[15px] text-ink">
        {n === 0
          ? "Nothing new to import."
          : `${n} ${n === 1 ? "macro" : "macros"} imported${onKeys ? `, ${onKeys} of them already on their G-key` : ""}.`}
      </p>
      {report.g_hub_keys.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="m-0 font-heading text-[16px] font-bold">One step left in G HUB</h3>
          <p className="m-0 text-sm text-muted">
            Each G-key has to send its keystroke instead of the old G HUB macro. "Set them in G HUB" does that once for
            all G-keys (G1–G9, M1–M3), replacing whatever G HUB had on them, Discord actions included.
          </p>
          <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-1 p-0 font-mono text-sm sm:grid-cols-3">
            {report.g_hub_keys.map(([key, stroke]) => (
              <li key={key}>
                {key} → <b>{stroke}</b>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void setGkeys()} className={outlineBtn}>
              Set them in G HUB
            </button>
            {gkeysMsg && (
              <p role="status" className="m-0 flex-1 text-sm text-ink">
                {gkeysMsg}
              </p>
            )}
          </div>
        </div>
      )}
      {report.skipped.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="m-0 font-heading text-[16px] font-bold">Left out</h3>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted">
            {report.skipped.map(([name, why]) => (
              <li key={name}>
                <b className="text-ink">{name}</b>: {why}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
