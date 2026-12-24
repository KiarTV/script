# 0049: Beta builds for admin accounts on one rolling prerelease

Date: 2026-12-24 · Status: accepted

## Context

Kiar uses the installed app, not `pnpm tauri dev`: closing it to try a change in the dev
server is a chore. He wants every change as a beta that only his account gets, until he says
to release the full version, without a pile of GitHub releases.

## Decision

- **The admin role is the beta key.** No new column: an admin account's app checks
  `releases/download/beta/latest.json` instead of `releases/latest/download/latest.json`
  (`update_check(beta)`, `UpdaterBuilder::endpoints`). Everyone else stays on full releases.
  The app checks again once the role has loaded, one check at a time, so a slow check from
  before the account loaded can't win.
- **One rolling prerelease, tag `beta`.** `pnpm release beta` builds the next
  `x.y.z-beta.N` (after 0.1.8: 0.1.9-beta.1, then beta.2…), commits "Beta <v>", uploads the
  installer and latest.json with `--clobber`, and deletes the older installer. The releases
  list gets one beta entry, never marked latest, so friends' `latest.json` isn't touched.
- **A full release ends the betas.** `pnpm release 0.1.9` beats every 0.1.9-beta (semver,
  which the updater uses), and also puts its latest.json on `beta`, so admin apps move on to
  it. The next beta is 0.1.10-beta.1.
- Claude ships a beta after every change without asking, until Kiar says to release.

## Consequences

- Prerelease versions only work with NSIS (MSI needs numeric ones); this app builds NSIS only.
- The `beta` tag stays on the commit of the first beta; each build's commit is "Beta <v>".
- Friends could get betas later with a per-account flag instead of the role.
