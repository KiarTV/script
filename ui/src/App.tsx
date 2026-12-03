import { useEffect, useState } from "react";
import { MacroList } from "./features/macros/MacroList";
import { MacroEditor } from "./features/macros/editor/MacroEditor";
import { useMacros } from "./features/macros/store";
import { Account } from "./features/account/Account";
import { useAccount } from "./features/account/store";
import { startSync } from "./features/cloud/sync";
import { Admin } from "./features/admin/Admin";

export function App() {
  const open = useMacros((s) => s.macros.find((m) => m.id === s.openId));
  const [page, setPage] = useState("Macros");
  const role = useAccount((s) => s.role);
  const canShare = useAccount((s) => s.canShare);
  // Admins get the Admin page; others only when the admin lets everyone send.
  const sendPage = canShare ? (role === "admin" ? "Admin" : "Send") : null;
  const pages = sendPage ? ["Macros", sendPage, "Account"] : ["Macros", "Account"];

  useEffect(() => {
    const { load, listen } = useMacros.getState();
    void load();
    const off = listen();
    const offSync = startSync();
    const offAccount = useAccount.getState().init();
    return () => {
      void off.then((f) => f());
      offAccount();
      offSync();
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col">
      <nav
        aria-label="Main"
        className="flex min-h-[60px] flex-wrap items-center gap-6 border-b border-border bg-surface px-10"
      >
        <span className="font-heading text-lg font-extrabold">Macro tool</span>
        <div className="flex gap-1">
          {pages.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPage(p)}
              aria-current={p === page ? "page" : undefined}
              className={`flex min-h-11 cursor-pointer items-center rounded-lg border-none px-3 font-ui text-[15px] font-bold ${
                p === page ? "bg-lens-soft text-lens-ink" : "bg-transparent text-muted hover:text-ink"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </nav>
      {page === "Account" ? (
        <Account />
      ) : page === sendPage ? (
        <Admin />
      ) : open ? (
        <MacroEditor key={open.id} saved={open} />
      ) : (
        <MacroList />
      )}
    </div>
  );
}
