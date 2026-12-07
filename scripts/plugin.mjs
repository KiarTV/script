#!/usr/bin/env node
/* global process, Buffer */
// Plugins (ADR 0034): Kiar's signing key and signed plugin packages.
//
//   node scripts/plugin.mjs keygen      make Kiar's key (once): the private half goes to
//                                       %USERPROFILE%\.macro-tool\plugin-key.pem, never into
//                                       the repo; prints the public half for verify.rs
//   node scripts/plugin.mjs pack <id>   build plugins/<id>, sign it, write
//                                       dist/plugins/<id>/{plugin.exe,manifest.json,manifest.sig}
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

function pack(id) {
  if (!/^[a-z][a-z0-9_]{0,31}$/.test(id ?? "")) die("usage: node scripts/plugin.mjs pack <id>");
  if (!fs.existsSync(KEY)) die(`No key at ${KEY}: run keygen first (on Kiar's PC only).`);
  const src = path.join(ROOT, "plugins", id);
  const meta = JSON.parse(fs.readFileSync(path.join(src, "plugin.json"), "utf8"));
  if (meta.id !== id) die(`plugins/${id}/plugin.json says id ${meta.id}`);
  const bin = `plugin-${id}`;
  execFileSync("cargo", ["build", "--release", "-p", bin], { cwd: ROOT, stdio: "inherit" });
  const exe = fs.readFileSync(path.join(ROOT, "target", "release", `${bin}.exe`));
  const sha256 = crypto.createHash("sha256").update(exe).digest("hex");
  const manifest = Buffer.from(JSON.stringify({ ...meta, sha256 }, null, 2));
  const sig = crypto.sign(null, manifest, crypto.createPrivateKey(fs.readFileSync(KEY)));
  const out = path.join(ROOT, "dist", "plugins", id);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "plugin.exe"), exe);
  fs.writeFileSync(path.join(out, "manifest.json"), manifest);
  fs.writeFileSync(path.join(out, "manifest.sig"), sig);
  console.log(`${meta.name} ${meta.version} signed: ${out}`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "keygen") keygen();
else if (cmd === "pack") pack(arg);
else die("usage: node scripts/plugin.mjs keygen | pack <id>");
