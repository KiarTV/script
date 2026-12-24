# 0051: Send waits for the Inbox, and old always or screen-watch macros load as not on a key

Date: 2026-12-24 · Status: accepted

## Context

A repo audit (2026-12-24) found two things the app showed but didn't do:

- The Send/Admin page put a macro in `shares` and said "It waits in their Inbox", but the app
  has no Inbox (PLAN.md: "Later"). Nobody could ever see what was sent.
- `always` and `screen_watch` triggers were in the model, but nothing started them and no
  screen made one. Old files with them showed "Always" / "Watches screen" in the list and
  only ran on Test run.

## Decision

- **Send is gone from the app** until the Inbox exists: the Send box, the "Who can send macros"
  switch, `canShare` and the admin store's send/recipients/mode. The page is Admin only
  (People, Publish a plugin). The database (`shares`, `installs`, `can_share`, the sharing
  mode) stays as it is, for the Inbox. Git has the removed UI.
- **Old trigger kinds load as a hotkey with no key** (`From<MacroFile>`): the macro shows in
  the list as off, not on a key, like any other. The Rust variants stay only so old files
  still read; the TS `Trigger` is hotkey only.

## Consequences

- Building the Inbox brings Send back with it (consent flow, PLAN.md Phase 4).
- An old always-on macro needs a key to run, which is what it needed in practice already.
- Many UI `trigger.kind === "hotkey"` checks are now always true; they're harmless and go
  whenever that code is touched.
