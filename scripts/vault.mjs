#!/usr/bin/env node
/* global process */
// Project memory in the Obsidian vault at docs/ (ADR 0020).
//
//   node scripts/vault.mjs context          print memory for Claude (SessionStart hook)
//   node scripts/vault.mjs log <text>       add a line to today's session note
//   node scripts/vault.mjs next <text>      add a line under "Next" in today's note
//   node scripts/vault.mjs adr <title>      create the next docs/decisions/NNNN-title.md
//
// No dependencies; plain Node. `context` never fails: a broken vault must not block a
// Claude Code session from starting.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VAULT = path.join(ROOT, "docs");
const MEMORY = path.join(VAULT, "memory");
const SESSIONS = path.join(VAULT, "sessions");
const DECISIONS = path.join(VAULT, "decisions");
const TEMPLATES = path.join(VAULT, "templates");

const LIMITS = {
  total: 12000, // whole context block, characters
  note: 2500, // one injected memory note
  session: 1800, // one session note
  sessions: 2, // how many recent session notes
};

const read = (file) => {
  try {
    return fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  } catch {
    return null;
  }
};

const list = (dir, ext = ".md") => {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(ext))
      .sort();
  } catch {
    return [];
  }
};

function parse(text) {
  const meta = {};
  let body = text;
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (m) {
    body = text.slice(m[0].length);
    for (const line of m[1].split("\n")) {
      const kv = line.match(/^([\w-]+):\s*(.*)$/);
      if (kv) meta[kv[1]] = kv[2].trim();
    }
  }
  return { meta, body: body.trim() };
}

function clip(text, max) {
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/\n[^\n]*$/, "") + "\n… (cut, open the file for the rest)";
}

const pad = (n) => String(n).padStart(2, "0");
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function now() {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const rel = (file) => path.relative(ROOT, file).split(path.sep).join("/");

// ---------- context ----------

function context() {
  const out = [];
  out.push("# Project memory (Obsidian vault in docs/)");
  out.push(
    "Loaded by the SessionStart hook. Rules for reading and writing it: .claude/skills/vault/SKILL.md. " +
      "Update docs/memory/now.md and log to today's session note after each milestone.",
  );

  const always = [];
  const others = [];
  for (const f of list(MEMORY)) {
    const text = read(path.join(MEMORY, f));
    if (text === null) continue;
    const { meta, body } = parse(text);
    const entry = { file: path.join(MEMORY, f), meta, body };
    (meta.inject === "always" ? always : others).push(entry);
  }
  // now.md first, the rest alphabetical
  always.sort((a, b) => (a.file.endsWith("now.md") ? -1 : b.file.endsWith("now.md") ? 1 : 0));

  for (const n of always) {
    out.push(`\n## ${rel(n.file)}${n.meta.updated ? ` (updated ${n.meta.updated})` : ""}`);
    out.push(clip(n.body.replace(/^# .*\n+/, ""), LIMITS.note));
  }

  if (others.length) {
    out.push("\n## Other memory notes (read when relevant)");
    for (const n of others) out.push(`- ${rel(n.file)} — ${n.meta.description || "(no description)"}`);
  }

  const sessions = list(SESSIONS).slice(-LIMITS.sessions).reverse();
  if (sessions.length) {
    out.push("\n## Recent sessions");
    for (const f of sessions) {
      const { body } = parse(read(path.join(SESSIONS, f)) || "");
      out.push(`\n### ${rel(path.join(SESSIONS, f))}`);
      out.push(clip(body.replace(/^# .*\n+/, ""), LIMITS.session));
    }
  }

  const adrs = list(DECISIONS);
  if (adrs.length) {
    out.push("\n## Decisions (docs/decisions — read the file before changing related code)");
    for (const f of adrs) {
      const text = read(path.join(DECISIONS, f)) || "";
      const title = text.match(/^#\s+(.*)$/m)?.[1] ?? f;
      const status = text.match(/Status:\s*([\w-]+)/i)?.[1] ?? "";
      out.push(`- ${title}${status && status !== "accepted" ? ` [${status}]` : ""}`);
    }
  }

  let text = out.join("\n");
  if (text.length > LIMITS.total) text = clip(text, LIMITS.total);
  process.stdout.write(text + "\n");
}

// ---------- session notes ----------

function sessionFile() {
  fs.mkdirSync(SESSIONS, { recursive: true });
  const date = today();
  const file = path.join(SESSIONS, `${date}.md`);
  if (!fs.existsSync(file)) {
    const tpl =
      read(path.join(TEMPLATES, "session.md")) ||
      "---\ntype: session\ndate: {{date}}\n---\n# {{date}}\n\n## Log\n\n## Next\n";
    fs.writeFileSync(file, tpl.replaceAll("{{date}}", date));
  }
  return file;
}

function addUnder(heading, line) {
  const file = sessionFile();
  let text = read(file);
  const lines = text.split("\n");
  let i = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (i === -1) {
    lines.push("", `## ${heading}`);
    i = lines.length - 1;
  }
  // end of this section = next heading or end of file
  let end = lines.findIndex((l, j) => j > i && /^##\s/.test(l));
  if (end === -1) end = lines.length;
  // drop empty "- " placeholders and trailing blank lines inside the section
  const section = lines.slice(i + 1, end).filter((l) => l.trim() !== "-");
  while (section.length && section[section.length - 1].trim() === "") section.pop();
  section.push(line);
  const after = lines.slice(end);
  text = [...lines.slice(0, i + 1), ...section, ...(after.length ? ["", ...after] : [])].join("\n");
  fs.writeFileSync(file, text.replace(/\n*$/, "\n"));
  process.stdout.write(`${rel(file)}: ${line}\n`);
}

// ---------- ADRs ----------

function adr(title) {
  const nums = list(DECISIONS)
    .map((f) => parseInt(f.slice(0, 4), 10))
    .filter((n) => !Number.isNaN(n));
  const num = String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, "0");
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .slice(0, 60);
  const file = path.join(DECISIONS, `${num}-${slug}.md`);
  const tpl =
    read(path.join(TEMPLATES, "decision.md")) ||
    "# NNNN: {{title}}\n\nDate: {{date}} · Status: accepted\n\n## Context\n\n## Decision\n\n## Consequences\n";
  fs.writeFileSync(
    file,
    tpl.replace("NNNN", num).replaceAll("{{title}}", title).replaceAll("{{date}}", today()),
    { flag: "wx" },
  );
  process.stdout.write(rel(file) + "\n");
}

// ---------- main ----------

const [cmd, ...rest] = process.argv.slice(2);
const arg = rest.join(" ").trim();

try {
  if (cmd === "context") context();
  else if (cmd === "log" && arg) addUnder("Log", `- ${now()} ${arg}`);
  else if (cmd === "next" && arg) addUnder("Next", `- ${arg}`);
  else if (cmd === "adr" && arg) adr(arg);
  else {
    process.stderr.write(
      "usage: node scripts/vault.mjs context | log <text> | next <text> | adr <title>\n",
    );
    process.exit(2);
  }
} catch (err) {
  process.stderr.write(`vault: ${err instanceof Error ? err.message : String(err)}\n`);
  // never block a session start
  process.exit(cmd === "context" ? 0 : 1);
}
