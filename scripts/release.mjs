#!/usr/bin/env node
/* global process */
// App releases (ADR 0041): pnpm release <version>, or pnpm release beta (ADR 0049)
//
// beta: the next x.y.z-beta.N, published on the one rolling prerelease `beta` (its files are
// replaced each time). Only admin accounts' apps look there. A full release also points the
// beta channel at itself, so beta users move on to it.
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
import { execSync, spawnSync } from "node:child_process";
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

const arg = process.argv[2];
const beta = arg === "beta";
if (!beta && !/^\d+\.\d+\.\d+$/.test(arg ?? "")) die("Usage: pnpm release beta, or pnpm release <version>, e.g. 0.2.0");
if (!fs.existsSync(KEY)) die(`No update key at ${KEY}. Without it no installed app accepts an update.`);
if (out("git status --porcelain")) die("Commit or stash your changes first: a release is built from a clean tree.");

const conf = JSON.parse(fs.readFileSync(CONF, "utf8"));
/** [x, y, z, beta number]; a full release counts as beta Infinity, so it beats its betas (like semver). */
function parts(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(v);
  if (!m) die(`Can't read version ${v}`);
  return [+m[1], +m[2], +m[3], m[4] === undefined ? Infinity : +m[4]];
}
const newer = (x, y) => {
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
};
const [a, b, c, n] = parts(conf.version);
const version = !beta ? arg : n === Infinity ? `${a}.${b}.${c + 1}-beta.1` : `${a}.${b}.${c}-beta.${n + 1}`;
if (!newer(parts(version), parts(conf.version)))
  die(`${version} isn't newer than ${conf.version}: installed apps would never take it.`);
const before = fs.readFileSync(CONF, "utf8");
conf.version = version;
fs.writeFileSync(CONF, JSON.stringify(conf, null, 2) + "\n");

try {
  run("pnpm tauri build", { TAURI_SIGNING_PRIVATE_KEY: KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" });
} catch {
  fs.writeFileSync(CONF, before); // back to a clean tree, so the next try can start
  die(`The build failed; the version is back to ${JSON.parse(before).version}.`);
}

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
      url: `https://github.com/${REPO}/releases/download/${beta ? "beta" : `v${version}`}/${asset}`,
    },
  },
};
fs.writeFileSync(path.join(dist, "latest.json"), JSON.stringify(latest, null, 2) + "\n");

run(`git commit -m "${beta ? "Beta" : "Release"} ${version}" -- src-tauri/tauri.conf.json`);
run("git push origin HEAD");
const sha = out("git rev-parse HEAD");
const exe = `"${path.join(dist, asset)}"`;
const json = `"${path.join(dist, "latest.json")}"`;
const hasBeta = spawnSync("gh", ["release", "view", "beta", "--repo", REPO], { cwd: ROOT, stdio: "ignore" }).status === 0;

/** The beta release's installers other than `keep`: a beta has one, the newest. */
const oldBetaInstallers = (keep) =>
  JSON.parse(out(`gh release view beta --repo ${REPO} --json assets`))
    .assets.map((x) => x.name)
    .filter((name) => name.endsWith("-setup.exe") && name !== keep);

if (beta) {
  if (!hasBeta)
    run(
      `gh release create beta --repo ${REPO} --target ${sha} --prerelease --latest=false --title "Macro tool ${version} (beta)" ` +
        `--notes "Builds between releases, for admin accounts. Replaced by each new beta." ${exe} ${json}`,
    );
  else {
    // New files first, so the channel always points at an installer that's there.
    run(`gh release upload beta --repo ${REPO} --clobber ${exe} ${json}`);
    for (const old of oldBetaInstallers(asset)) run(`gh release delete-asset beta "${old}" --repo ${REPO} -y`);
    run(`gh release edit beta --repo ${REPO} --title "Macro tool ${version} (beta)"`);
  }
  console.log(`\nBeta ${version} is out: admin accounts' apps offer it.`);
} else {
  run(
    `gh release create v${version} --repo ${REPO} --target ${sha} --latest --title "Macro tool ${version}" ` +
      `--notes "Installed apps update themselves. First install: run ${asset}." ${exe} ${json}`,
  );
  if (hasBeta) {
    // Beta users move on to this release: same latest.json, its installer is on v<version>.
    run(`gh release upload beta --repo ${REPO} --clobber ${json}`);
    for (const old of oldBetaInstallers("")) run(`gh release delete-asset beta "${old}" --repo ${REPO} -y`);
    run(`gh release edit beta --repo ${REPO} --title "Macro tool ${version} (beta: same as the release)"`);
  }
  console.log(`\nReleased ${version}. Friends' first install: https://github.com/${REPO}/releases/latest`);
}
