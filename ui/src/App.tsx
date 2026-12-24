import { useEffect } from "react";
import { MacroList } from "./features/macros/MacroList";
import { MacroEditor } from "./features/macros/editor/MacroEditor";
import { ClickerPage } from "./features/macros/ClickerPage";
import { isClicker } from "./features/macros/clicker";
import { useMacros } from "./features/macros/store";
import { Account } from "./features/account/Account";
import { useAccount } from "./features/account/store";
import { startSync } from "./features/cloud/sync";
import { startPluginUpdates } from "./features/plugins/store";
import { Admin } from "./features/admin/Admin";
import { AppSettings } from "./features/settings/AppSettings";
import { FirstRun } from "./features/settings/FirstRun";
import { UpdateToast } from "./features/settings/Update";
import { Rail, useNav, type PageId } from "./features/shell/Rail";
import { AppContextMenu } from "./features/shell/ContextMenu";

export function App() {
  const open = useMacros((s) => s.macros.find((m) => m.id === s.openId));
  const full = useMacros((s) => s.full);
  const page = useNav((s) => s.page);
  const role = useAccount((s) => s.role);
  const canShare = useAccount((s) => s.canShare);
  // Admins get the Admin page; others only when the admin lets everyone send.
  const pages: { id: PageId; label: string }[] = [
    { id: "macros", label: "Macros" },
    ...(canShare ? [{ id: "send" as const, label: role === "admin" ? "Admin" : "Send" }] : []),
    { id: "account", label: "Account" },
    { id: "settings", label: "Settings" },
  ];
  const shown = pages.some((p) => p.id === page) ? page : "macros";

  useEffect(() => {
    const { load, listen } = useMacros.getState();
    void load();
    const off = listen();
    const offSync = startSync();
    const offPlugins = startPluginUpdates();
    const offAccount = useAccount.getState().init();
    return () => {
      offPlugins();
      void off.then((f) => f());
      offAccount();
      offSync();
    };
  }, []);

  return (
    <div className="flex h-screen min-h-[520px] min-w-[720px] overflow-hidden">
      <Rail pages={pages} />
      {shown === "account" ? (
        <Account />
      ) : shown === "send" ? (
        <Admin />
      ) : shown === "settings" ? (
        <AppSettings />
      ) : open && isClicker(open) && !full ? (
        <ClickerPage key={open.id} saved={open} />
      ) : open ? (
        <MacroEditor key={open.id} saved={open} />
      ) : (
        <MacroList />
      )}
      <FirstRun />
      <UpdateToast />
      <AppContextMenu />
    </div>
  );
}
