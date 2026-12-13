#!/usr/bin/env node
/* global process */
// `pnpm tauri dev`'s beforeDevCommand: the UI (vite) and every plugin's dev build
// (`scripts/plugin.mjs dev`, ADR 0036) in one go. Either one ending ends both.

import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = (script, ...args) =>
  spawn(process.execPath, [path.join(ROOT, script), ...args], { cwd: ROOT, stdio: "inherit" });

const kids = [run("node_modules/vite/bin/vite.js"), run("scripts/plugin.mjs", "dev")];
const stop = (code) => {
  for (const k of kids) if (k.exitCode === null) k.kill();
  process.exit(code ?? 0);
};
for (const k of kids) k.on("exit", stop);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => stop(0));
