#!/usr/bin/env node
/* global process */
// App releases (ADR 0041): pnpm release <version>
//
// Builds the NSIS installer signed with the update key (%USERPROFILE%\.macro-tool\updater.key,
// never in the repo), commits the version, pushes, and publishes a GitHub release on this repo
// with the installer and latest.json. Installed apps read latest.json from the newest release
// and update themselves. The installer itself is not Windows code-signed (PLAN.md §10).
//
// Needs: a clean git tree, `gh` signed in, the update key.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEY = path.join(os.homedir(), ".macro-tool", "updater.key");
const CONF = path.join(ROOT, "src-tauri", "tauri.conf.json");
const REPO = "KiarTV/script";

function die(msg) {
  console.error(msg);
  process.exit(1);
}
const run = (cmd, env) => execSync(cmd, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
const out = (cmd) => execSync(cmd, { cwd: ROOT, encoding: "utf8" }).trim();

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) die("Usage: pnpm release <version>, e.g. pnpm release 0.2.0");
if (!fs.existsSync(KEY)) die(`No update key at ${KEY}. Without it no installed app accepts an update.`);
if (out("git status --porcelain")) die("Commit or stash your changes first: a release is built from a clean tree.");

const conf = JSON.parse(fs.readFileSync(CONF, "utf8"));
const parts = (v) => v.split(".").map(Number);
const newer = (x, y) => x.map((n, i) => n - y[i]).find((d) => d !== 0) > 0;
if (!newer(parts(version), parts(conf.version)))
  die(`${version} isn't newer than ${conf.version}: installed apps would never take it.`);
conf.version = version;
fs.writeFileSync(CONF, JSON.stringify(conf, null, 2) + "\n");

run("pnpm tauri build", { TAURI_SIGNING_PRIVATE_KEY: KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" });

const dir = path.join(ROOT, "target", "release", "bundle", "nsis");
const built = fs.readdirSync(dir).find((f) => f.includes(`_${version}_`) && f.endsWith("-setup.exe"));
if (!built || !fs.existsSync(path.join(dir, `${built}.sig`))) die(`No signed installer for ${version} in ${dir}`);
// GitHub turns spaces in asset names into dots, which would break the URL: no spaces.
const asset = `macro-tool_${version}_x64-setup.exe`;
const dist = path.join(ROOT, "target", "release-upload");
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(path.join(dir, built), path.join(dist, asset));
const latest = {
  version,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: fs.readFileSync(path.join(dir, `${built}.sig`), "utf8").trim(),
      url: `https://github.com/${REPO}/releases/download/v${version}/${asset}`,
    },
  },
};
fs.writeFileSync(path.join(dist, "latest.json"), JSON.stringify(latest, null, 2) + "\n");

run(`git commit -m "Release ${version}" -- src-tauri/tauri.conf.json`);
run("git push origin HEAD");
const sha = out("git rev-parse HEAD");
run(
  `gh release create v${version} --repo ${REPO} --target ${sha} --latest --title "Macro tool ${version}" ` +
    `--notes "Installed apps update themselves. First install: run ${asset}." ` +
    `"${path.join(dist, asset)}" "${path.join(dist, "latest.json")}"`,
);
console.log(`\nReleased ${version}. Friends' first install: https://github.com/${REPO}/releases/latest`);
