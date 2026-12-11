---
type: memory
description: Current state of the build — phase, in progress, next up. Update after every milestone.
inject: always
updated: 2026-12-11
---
# Now

Seeded 2026-12-04 from git log and PLAN.md. Keep this short; overwrite stale lines
instead of appending history (history goes in `sessions/`).

## State
- Phases 0–4 built: local core, vision + Luau, G910 lighting, Supabase accounts/sync,
  admin push to Inbox. Phase 5 Settings screen (G HUB import, first-run note) done with
  the redesign (ADR 0014).
- Current work (2026-12-06): macro flow and scripting. New macros start empty; the
  running card lights up [[0025-the-editor-shows-which-step-is-running]]; picture/text
  steps branch with "If it's there" / "Go to a step" [[0026-picture-and-text-steps-can-go-to-any-step-found-or-not]];
  Repeat card [[0027-a-repeat-card-goes-back-over-earlier-cards-n-times]]; now(),
  read_number(), remember/recall [[0028-scripts-get-now-read-number-and-remember]];
  "Turn into code" per card and the real editor with API help in Code cards
  [[0029-code-where-you-need-it-one-card-turns-into-code-code-cards-get-a-real-editor]]; branches are exits on the cards, connected like n8n, and a quieter
  step panel [[0030-branches-are-exits-on-the-cards-connected-like-n8n]]; 3×3 area grid and
  a capture window with zoom and an editable box [[0031-the-area-is-a-3x3-grid-captures-zoom-and-the-box-is-editable]];
  copy/paste/duplicate of cards and whole macros through the Windows clipboard, a
  right-click menu on macro rows [[0032-copy-and-paste-cards-and-macros-through-the-windows-clipboar]];
  the app's own right-click menu everywhere, no browser menu [[0033-right-click-menus-in-the-apps-own-look-everywhere]].

## In progress
- Timing click block (2026-12-10) for skill checks [[0040-a-timing-click-block-for-skill-checks]]:
  built and tested with a simulated bar, not yet tried in the game. Kiar's own
  "Pyramids skill check" macro is still the Code-card version.
- QoL batch (2026-12-09), on phase-4, not yet tried in the real app: unsaved-edits guard +
  Ctrl+S, undo/redo on steps, waits vary at random [[0037-waits-can-vary-at-random-set-once-per-macro]], hotkey recorded by pressing
  it, single instance, toasts while hidden, tray left-click, Start with Windows, window
  state, Open log folder. Kiar tests: second launch, toast on AtlasOS, autostart (release
  build). Skipped for now: bigger keyboard map / cut-off callouts at 1280×800.
- Phase 4b Plugins (PLAN §8, [[0034-plugins-are-signed-helper-programs-from-kiars-store]]):
  steps 1–3 done (host, signing, Settings → Plugins; Logitech plugin, installed on Kiar's
  PC from dist/plugins/logitech; the store: migration applied, Admin publish, silent
  updates). The plugin store RLS checks in supabase/tests/rls_test.sql were not run on the
  hosted DB (Kiar declined the run). 4 Discord built [[0035-discord-mute-and-deafen-through-a-plugin-on-a-key-or-as-a-st]]
  (right-click a key → "Discord…" → a page per key: mute, push to talk, deafen, volumes,
  mic clean-up, leave; press/hold; light colour; Try it + Connect. Do step "Use a plugin").
  Discord 1.1.0 packed to dist/plugins/discord (keeps its connection open: Discord undoes
  settings on disconnect); next Kiar publishes it from Admin and tests Connect + a key.
  Plugin dev loop: `pnpm plugin dev <id>` + `pnpm tauri dev`, rebuild on save, unsigned in
  the debug app only [[0036-plugin-dev-builds-run-unsigned-in-the-debug-app-and-restart-]].
  Discord link rebuilt from Kiar's timings (one kept connection Connect reuses, no GET per
  press, VOICE_SETTINGS_UPDATE followed, read deadlines), then changes sent without waiting
  for Discord's answer (as Elgato's Stream Deck plugin). Kiar retests with
  `pnpm plugin dev discord`; the log has per-press timings. Then repack + publish.
  Key menu: what's on the key, Clear, New macro on this key, Paste, Discord….
  Next: 5 Wooting.
- Kiar's signing key: `%USERPROFILE%\.macro-tool\plugin-key.pem` (public half in
  `crates/plugins/src/verify.rs`). Must be backed up; never in the repo.

## Next
- Phase 5: auto-update built (2026-12-11) [[0041-app-updates-come-from-github-releases-installers-unsigned]]:
  `pnpm release <version>` → GitHub Releases on KiarTV/script (public since 2026-12-11), unsigned
  NSIS. Update key `%USERPROFILE%\.macro-tool\updater.key`: back it up. Not yet tried
  end to end (install 0.1.x, release the next, click Update). Then: local crash logs.

## Open decisions (ask Kiar)
- See PLAN.md §10: app name, code-signing budget, friends sharing with each other.
