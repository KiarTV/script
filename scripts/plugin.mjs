#!/usr/bin/env node
/* global process, Buffer */
// Plugins (ADR 0034): Kiar's signing key and signed plugin packages.
//
//   node scripts/plugin.mjs keygen      make Kiar's key (once): the private half goes to
//                                       %USERPROFILE%\.macro-tool\plugin-key.pem, never into
//                                       the repo; prints the public half for verify.rs
//   node scripts/plugin.mjs pack <id> [version]
//                                       (pnpm plugin pack discord 1.2.1) with a version, write it
//                                       to plugin.json and Cargo.toml first; build plugins/<id>,
//                                       sign it, write packed/<id>/{plugin.exe,manifest.json,
//                                       manifest.sig}: Admin → Publish a plugin takes that folder
//   node scripts/plugin.mjs dev [id…]   (pnpm plugin dev discord) build plugins/<id> (all
//                                       without ids) and rebuild on every save; the app from
//                                       `pnpm tauri dev` runs each build unsigned in place of
//                                       the installed plugin and restarts it (ADR 0036).
//                                       `pnpm tauri dev` already runs this for all plugins.
//                                       Ctrl+C: the app goes back to the installed one.
//
// No dependencies; plain Node (node:crypto does Ed25519).

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEY = path.join(os.homedir(), ".macro-tool", "plugin-key.pem");

function die(msg) {
  console.error(msg);
  process.exit(1);
}

function keygen() {
  if (fs.existsSync(KEY)) die(`A key already exists at ${KEY}. A new one would orphan every published plugin.`);
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  fs.mkdirSync(path.dirname(KEY), { recursive: true });
  fs.writeFileSync(KEY, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url");
  console.log(`Private key: ${KEY} (back it up somewhere safe, never commit it)`);
  console.log(`Public key for crates/plugins/src/verify.rs:\npub const KIAR_KEY: [u8; 32] = [${[...raw].join(", ")}];`);
}

function pack(id, version) {
  if (!/^[a-z][a-z0-9_]{0,31}$/.test(id ?? "")) die("usage: node scripts/plugin.mjs pack <id> [version]");
  if (version !== undefined && !/^\d+\.\d+\.\d+$/.test(version)) die(`${version} isn't a version like 1.2.1`);
  if (!fs.existsSync(KEY)) die(`No key at ${KEY}: run keygen first (on Kiar's PC only).`);
  const src = path.join(ROOT, "plugins", id);
  const meta = JSON.parse(fs.readFileSync(path.join(src, "plugin.json"), "utf8"));
  if (meta.id !== id) die(`plugins/${id}/plugin.json says id ${meta.id}`);
  if (version !== undefined) {
    const parts = (v) => v.split(".").map(Number);
    const newer = parts(version).map((n, i) => n - parts(meta.version)[i]).find((d) => d !== 0) > 0;
    if (!newer) die(`${version} isn't newer than ${meta.version}: installed copies would never take it.`);
    meta.version = version;
    // The first version line of each, in place: the files keep their own layout.
    const bump = (file, re, line) => {
      const f = path.join(src, file);
      fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(re, line));
    };
    bump("plugin.json", /"version":\s*"[^"]*"/, `"version": "${version}"`);
    bump("Cargo.toml", /^version = "[^"]*"/m, `version = "${version}"`);
  }
  const bin = `plugin-${id}`;
  execFileSync("cargo", ["build", "--release", "-p", bin], { cwd: ROOT, stdio: "inherit" });
  const exe = fs.readFileSync(path.join(ROOT, "target", "release", `${bin}.exe`));
  const sha256 = crypto.createHash("sha256").update(exe).digest("hex");
  const manifest = Buffer.from(JSON.stringify({ ...meta, sha256 }, null, 2));
  const sig = crypto.sign(null, manifest, crypto.createPrivateKey(fs.readFileSync(KEY)));
  // Not dist/: the app's own build empties that.
  const out = path.join(ROOT, "packed", id);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "plugin.exe"), exe);
  fs.writeFileSync(path.join(out, "manifest.json"), manifest);
  fs.writeFileSync(path.join(out, "manifest.sig"), sig);
  console.log(`${meta.name} ${meta.version} signed: ${out}`);
  console.log(`Publish: Admin → Publish a plugin → pick the folder packed\\${id}`);
}

const DEV = path.join(ROOT, "target", "dev-plugins");

/** One debug build into target/dev-plugins/<id>/: a new exe each time (Windows can't
 * overwrite the one running), then the manifest, which tells the app to restart it. */
function devBuild(id) {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", id, "plugin.json"), "utf8"));
  const bin = `plugin-${id}`;
  try {
    execFileSync("cargo", ["build", "-p", bin], { cwd: ROOT, stdio: "inherit" });
  } catch {
    console.error(`✗ ${id}: the build failed; the app keeps the last good one`);
    return;
  }
  const exe = fs.readFileSync(path.join(ROOT, "target", "debug", `${bin}.exe`));
  const out = path.join(DEV, id);
  fs.mkdirSync(out, { recursive: true });
  const name = `plugin-${Date.now()}.exe`;
  fs.writeFileSync(path.join(out, name), exe);
  const sha256 = crypto.createHash("sha256").update(exe).digest("hex");
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ ...meta, sha256 }, null, 2));
  for (const f of fs.readdirSync(out).filter((f) => f.endsWith(".exe") && f !== name)) {
    try {
      fs.unlinkSync(path.join(out, f));
    } catch {
      // still running until the app restarts it: gone after the next build
    }
  }
  console.log(`✓ ${meta.name} built: the app restarts it (needs pnpm tauri dev running)`);
}

function dev(ids) {
  const all = fs.readdirSync(path.join(ROOT, "plugins")).filter((d) => fs.existsSync(path.join(ROOT, "plugins", d, "plugin.json")));
  const picked = ids.length ? ids : all;
  for (const id of picked) if (!all.includes(id)) die(`no plugins/${id}/plugin.json (have: ${all.join(", ")})`);
  for (const id of picked) devBuild(id);

  // Rebuild on save: a plugin's own folder rebuilds it, the SDK rebuilds them all.
  const due = new Set();
  let timer = null;
  const later = (ids) => {
    for (const id of ids) due.add(id);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const now = [...due];
      due.clear();
      for (const id of now) devBuild(id);
    }, 300);
  };
  for (const id of picked) fs.watch(path.join(ROOT, "plugins", id), { recursive: true }, () => later([id]));
  fs.watch(path.join(ROOT, "crates", "plugin-sdk", "src"), { recursive: true }, () => later(picked));

  // Ctrl+C: no manifest = no dev build, so the app runs the installed plugin again.
  process.on("SIGINT", () => {
    for (const id of picked) fs.rmSync(path.join(DEV, id, "manifest.json"), { force: true });
    console.log("Dev builds off: the app is back on the installed plugins.");
    process.exit(0);
  });
  console.log(`Watching ${picked.map((id) => `plugins/${id}`).join(", ")}. Ctrl+C to stop.`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "keygen") keygen();
else if (cmd === "pack") pack(args[0], args[1]);
else if (cmd === "dev") dev(args);
else die("usage: node scripts/plugin.mjs keygen | pack <id> [version] | dev [id…]");
