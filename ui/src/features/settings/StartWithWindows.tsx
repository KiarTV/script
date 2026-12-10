import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Switch } from "../macros/parts";

export function StartWithWindows() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    invoke<boolean>("autostart_get").then((v) => setOn(v === true), () => {});
  }, []);
  const toggle = () => {
    const next = !on;
    invoke("autostart_set", { on: next }).then(() => setOn(next), () => {});
  };
  return <Switch on={on} label="Start with Windows" onToggle={toggle} />;
}
