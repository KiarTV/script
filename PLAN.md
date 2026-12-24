# Macro tool — build plan

Working name: **Macro tool** (rename later). Owner: Kiar (solo dev, admin).
This file is the source of truth for scope and order. Claude Code works through it
one phase at a time; nothing from a later phase gets built early.

---

## 1. What we're building

A Windows desktop app for general-purpose macros where **seeing the screen is the
core feature**: find a picture on screen (template matching), read text off the
screen (OCR), then act (click, press keys, type, run another macro). Plain hotkey
macros (auto-click, hold a key) exist too, but they're the simple case.

Later: accounts, cross-device sync, and sharing macros with friends (admin pushes,
friends accept).

Non-goals for now: macOS/Linux, mobile, a marketplace, AI/LLM features, kernel-level
input drivers, anything that injects into game processes.

---

## 2. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| App shell | **Tauri v2** | Small single .exe, Rust backend, web UI |
| UI | **React + TypeScript + Vite** | State: Zustand. Styling: Tailwind with the tokens in §7 |
| Engine | **Rust workspace crates** (see §3) | Testable without Tauri |
| Hotkeys | `tauri-plugin-global-shortcut` for simple combos; low-level keyboard hook via `windows` crate (`SetWindowsHookExW`) for hold detection | |
| Input simulation | `enigo` (fallback: `windows` crate `SendInput` directly) | |
| Screen capture | `windows-capture` (Windows Graphics Capture) | Works with borderless games; capture a window or a region |
| Image matching | `imageproc` template matching (normalized cross-correlation) on grayscale, region-limited, optional downscale | OpenCV only if it proves too slow |
| OCR | Windows OCR (`Windows.Media.Ocr` via `windows` crate) | **Spike in Phase 0**, see §9 risk 1 |
| Scripting | **Luau via `mlua`** with `sandbox(true)` | Luau = Roblox's Lua, built-in sandbox mode |
| Storage (local) | JSON files in the app data dir via `serde` | One file per macro + `settings.json` |
| Backend (Phase 4) | **Supabase**: Auth, Postgres + RLS, Storage, Realtime | |
| Lighting (Phase 3, optional) | Logitech LED SDK (`LogitechLedEnginesWrapper.dll`), OpenRGB later | Behind a trait so it can be absent |

Always check current crate/API versions with Context7 before adding a dependency.
Don't trust remembered APIs for Tauri v2, `windows`, `mlua` or `windows-capture`.

---

## 3. Repo layout

```
macro-tool/
├─ CLAUDE.md
├─ PLAN.md
├─ docs/
│  └─ decisions/                         # short ADRs, one per big decision
├─ crates/
│  ├─ engine/      # macro model, scheduler, runner, triggers, panic stop
│  ├─ input/       # hotkeys + input simulation (Windows impl behind traits)
│  ├─ vision/      # capture, template matching, OCR
│  ├─ script/      # Luau sandbox + the macro API (§5), steps→Luau codegen
│  └─ lighting/    # LightingBackend trait, Logitech impl (Phase 3)
├─ src-tauri/      # Tauri app: commands, events, tray, window, wiring
├─ ui/             # React app
└─ fixtures/       # test screenshots + templates for vision tests
```

Rules: `engine` doesn't depend on Tauri. Windows-specific code sits behind traits
(`InputBackend`, `CaptureBackend`, `OcrBackend`, `LightingBackend`) so the core can
be tested with fakes.

---

## 4. Macro model

A macro is data. Steps are the editable form, and Luau is what actually runs.

```jsonc
{
  "id": "uuid",
  "name": "Auto-fish",
  "version": 3,
  "enabled": true,
  "trigger": { "kind": "hotkey", "keys": "F8", "mode": "toggle" },
     // kind: hotkey {keys, mode: toggle|hold|once}; old screen_watch/always load as no key (ADR 0051)
  "window": { "match": "process", "value": "RobloxPlayerBeta.exe" }, // or null = any window
     // toggle/hold start the steps again when they end; once runs them once (ADR 0021)
  "steps": [
    { "kind": "watch_area", "area": "middle" },
    { "kind": "find_image", "template": "bobber.png", "similarity": 0.85, "keep_looking": true },
    { "kind": "click", "at": "picture" },
    { "kind": "read_text", "area": "top_right", "look_for": "Caught!", "match": "contains" },
    { "kind": "check", "if_yes": "cast_again", "if_no": "keep_watching" },
    { "kind": "wait", "ms": 400 }       // a pause before it starts again
  ],
  "code": null,            // string when edited by hand, else generated from steps
  "code_manual": false,    // true = steps no longer overwrite code
  "assets": ["bobber.png"],
  "permissions": ["input", "screen", "lighting", "plugins"]  // derived, shown before install
}
```

Step kinds: `watch_area`, `find_image`, `read_text`, `check`, `click` (mouse | found
picture | spot, left/right, quick or held, ADR 0019), `do` (press_key | type_text |
run_macro), `repeat` (back to card `go_to` until it ran `times` times, ADR 0027), `hotkey`,
`luau` (raw code block), `spam` (autoclicker: a key or button N times a second, or held;
on a key from its right-click menu it's an autoclicker, ADR 0048, 0050).
`find_image`/`read_text` either look once or wait until it shows (`keep_looking`), optionally
giving up after `give_up_ms`; then "if it's not there": restart | stop | continue | go_to
(card `go_to`, e.g. to redo a missed click). "If it's there" (`if_found`, default continue)
has the same choices, so a look-once step is an "If … then" (ADR 0022, 0026).
Areas are named presets (`middle`, `top_left`, `top_right`, `bottom_right`,
`whole_screen`) or a custom rect in fractions of the window (0–1), so macros survive
resolution changes.

**Steps ↔ code rule (decided):** steps generate Luau. Once the user edits the code by
hand, `code_manual = true`, step edits stop overwriting it, and "Reset to steps" clears
it. Luau that doesn't map to a step shows up as a `luau` step in the steps view.

---

## 5. Luau macro API (sandboxed)

The only globals a macro gets. No `os`, `io`, `require`, `loadstring`, network,
file paths or process access.

```lua
area(name_or_rect) -> Area
find_image(template, { area = Area, similarity = 0.85 }) -> Match? -- {x, y, w, h, score}
read_text(area) -> Text            -- Text:contains(s), Text:equals(s), tostring(text)
pixel(x, y) -> {r, g, b}
find_color({r, g, b}, { area = Area, tolerance = 16 }) -> {x, y, w}?  -- one capture; w = run width
wait_pixels({ {x, y, color = {r, g, b}?}, ... }, { tolerance = 16, any = false, ms = 0 }) -> bool
  -- frame by frame until each spot is its colour (no colour: changed); false after ms (ADR 0046)
timing_click({ marker, marker_area, zone, zone_area, tolerance, button }) -> bool  -- skill checks (ADR 0040)
click(match_or_xy, button?)        -- default left
mouse.move(x, y) / mouse.left_click() / mouse.right_click()
key.press(k) / key.down(k) / key.up(k)   -- k: a key ("E") or a combo ("Ctrl+A")
type_text(s[, "keys"|"text"]) (default real key presses; "text" = Unicode text)
wait(ms, { jitter = 0 })
spam(target, { cps = 20, jitter = 0, times = 0 }) -- "left"|"right" up to 200, a key up to 1000 a second, until stopped (ADR 0048)
hold(target)                        -- down until stopped; up while its window isn't in front
every(seconds, fn) / every_ms(ms, fn)
forever(fn)                         -- fn again each time it ends (10 ms floor), until stopped
toggle_with(keys, fn)
run_macro(name)
notify(text)
light(key_or_zone, color)          -- no-op when no lighting backend
running() -> bool                  -- false once stopped or panic key pressed
step(n)                            -- "now on card n": lights the card in the editor (ADR 0025)
now() -> ms                        -- since the script started (ADR 0028)
read_number(area) -> number?       -- first number in the text read there
remember(name, v) / recall(name, default) -- numbers/text/bools kept across runs until
                                   -- the app closes; 100 names, 1000 chars each
math.random(a, b)                  -- Luau's own, already allowed
<plugin>.<action>(on? | n) -> bool? -- installed plugins' actions, e.g. discord.mute(), discord.mic_volume(80) (ADR 0034, 0035)
```

Limits: a per-tick instruction budget and a memory cap (Luau interrupts) so a bad
script can't hang the app. Every call checks the stop flag.

---

## 6. Safety rules (non-negotiable, every phase)

1. **Panic key** (default `Pause`) stops every macro immediately. It's a global hook
   that can't be overridden by a macro.
2. Scripts run in the Luau sandbox with only the §5 API.
3. Nothing from another user installs or runs without explicit consent. Every update
   needs to be accepted again, with permissions and a diff shown first.
4. No telemetry and no network calls from scripts. The app only talks to Supabase
   (Phase 4).
5. The app shows a clear warning that macros in online games can break ToS and get
   accounts banned.
6. Supabase: RLS on every table, the service key never ships in the client, and
   storage buckets are private with signed URLs.

---

## 7. UI (from the approved mockup)

Reference: DESIGN.md and ADR 0014 (the first mockup was deleted on 2026-12-09; it is
in git history).

**Frame (ADR 0014):** an ink rail on the left with the pages (Macros, Send/Admin, Account,
Settings), what's running, and Stop all · Pause pinned at the bottom on every page.

**Screens:**
- **Macros:** a live board of macros (key, name, its sentence, state in words), running
  first; a macro that started or stopped while you were away stays flagged until you point
  at it. Beside it the keyboard: drag a macro onto a key to turn it on (ADR 0006, 0008).
  Kiar's local G910 photo on his PC; a drawn generic board for everyone else, G-keys only
  with G HUB.
- **Editor (full screen)**, opened by clicking a macro: a switcher with "All macros", a
  header with name, trigger chip, Test run, Save changes and Delete, the sentence summary,
  and **Steps | Code** tabs.
  - **Steps:** a horizontal row of step cards with arrows that animate while the
    macro runs, a loop indicator underneath, an "Add step" button, and a settings
    panel for the selected step (choice pills, text inputs, similarity slider,
    "Capture from screen" / "Upload picture").
  - **Code:** a Luau editor (CodeMirror 6) with line numbers and the manual-edit banner
    plus "Reset to steps".
- **Account, Admin, Settings:** settings-style pages, one hairline section per topic.
- Later: Inbox (shared macros, consent flow); Send comes back with it (ADR 0051).

**Design tokens (2026-12 redesign, ADR 0014; DESIGN.md has the details):**
- Colors: ground `#F1F1F4`, surface `#FFFFFF`, ink `#0B0B0F`, muted `#55555F`,
  border `#E3E3E8`, hot pink (live/running, focus, the rail's still brand mark) `#FF2E7E` on `#FFE8F1`,
  lens blue (pictures, selection) `#3355FF` on `#EEF1FF`, highlighter (read text)
  `#FFE14D`, off `#C6C6CF`, errors only `#C4122F` on `#FFF0F2` (ADR 0013)
- Step colors: watch area `#E3E3E8`, find picture `#3355FF`, read text `#FFE14D`,
  do `#0B0B0F`, check = white with border
- Dark theme (ADR 0018, Settings → Look, default like Windows): the same world as a
  negative. Surface `#0B0B0F`, ground `#141419`, ink `#F5F5F7`, muted `#8E8E9A`,
  border `#25252C`, off `#45454F`, chip `#1C1C22`, lens `#7088FF` on `#141A36`
  (ink `#B3C0FF`), hot-soft `#2A0D1A`, hot-ink `#D6005A` (pink key on the white running
  plate), danger `#FF6B80` on `#2E0E14`. Pink and yellow don't change. The ink rail
  stays; the drawn keyboard turns dark, white caps holding macros. `shade`
  `#0B0B0F` (shadows, scrims) is dark in both
- Type: Silkscreen (bitmap: page titles, keys, text the macro reads; whole pixels only),
  Geist (everything you write and all UI text), Geist Mono (code, values)
- Touch targets ≥ 44px, visible focus ring (3px hot pink), respect
  `prefers-reduced-motion`

---

## 8. Phases

Each phase ends with its acceptance checks passing, `pnpm check` clean (fmt, clippy
`-D warnings`, cargo test, eslint, tsc, vitest), and a short note in `docs/decisions/`
for anything decided along the way.

### Phase 0 — Setup and spikes
- Cargo workspace + Tauri v2 app + React/Vite/TS UI, pnpm, Tailwind with the tokens.
- CI-style local scripts: `pnpm check` runs fmt, clippy, tests, lint and typecheck.
- **Spikes (throwaway, deleted since; results in ADR 0002):**
  1. Windows OCR reads text from a fixture PNG **on Kiar's PC (AtlasOS)**.
  2. `windows-capture` grabs a single window at ≥ 30 fps.
  3. `imageproc` finds `fixtures/bobber.png` in a 1920×1080 fixture in < 30 ms
     within a region.
  4. `mlua` Luau sandbox: a script calling a Rust function works, and `os.execute`
     fails.
- **Done when:** the app window opens with the empty list screen and all four spikes
  have a written result (pass/fail plus numbers).

### Phase 1 — Local core (no vision yet)
- `input`: global hotkeys (toggle/hold/once), input simulation, panic key.
- `engine`: macro model (§4), storage, scheduler, runner, stop flags, active window
  detection (process name) for `window` filters.
- Tauri: commands (list/get/save/toggle/run/stop_all), events (macro started,
  stopped, error), system tray with "Stop all" and running count.
- UI: Macros list + full-screen editor with Steps for `hotkey` and `do` steps; Code
  tab read-only for now.
- **Done when:** an Auto-click macro (Ctrl+Alt+C toggle, click every 80 ms) works in
  any window, `Pause` stops it instantly, and it survives an app restart.

### Phase 2 — Vision + scripting (the main part)
- `vision`: capture, template matching, OCR, area presets/custom rects, debug overlay
  images for tests.
- `script`: Luau sandbox, the full §5 API, steps→Luau codegen, editable Code tab with
  the manual flag, and errors with line numbers in the UI.
- UI: all step kinds and their settings panels, "Capture from screen" (drag a box on
  a frozen screenshot to make a template), Test run with a result ("found
  bobber.png 91%", "read 'Caught!'").
- **Done when:** Kiar's fishing macro (currently `fish_macro.py` in
  `D:\Coding\Script\OCR`) is rebuilt in the app and catches fish in a real session,
  and "Sell when bag is full" works via OCR.

### Phase 3 — Lighting (optional)
- `LightingBackend` trait, Logitech LED SDK implementation, per-macro colour,
  running macros light their key. Missing SDK or G HUB = silent no-op.
- **Done when:** a running macro lights its G-key on the G910 and the light turns off
  when it stops.

### Phase 4 — Accounts, sync, sharing
- Supabase schema: `profiles` (role admin/user), `devices`, `groups`,
  `group_members`, `macros`, `macro_versions`, `assets`, `shares`, `installs`. RLS
  on every table.
- Auth in the app, sync own macros across devices, admin pushes to a user or group,
  Realtime for push notifications, Inbox screen with the consent flow
  (permissions + diff + ban warning).
- **Done when:** Kiar pushes Auto-fish v3 to a test friend account on a second PC,
  the friend sees it in the Inbox, nothing runs before Install, and after Install it
  works and Undo goes back to v2.

### Phase 4b — Plugins (ADR 0034)
- Plugins are signed helper programs from Kiar's store, managed in Settings → Plugins:
  1. Plugin host + Plugins page, install from a packed folder (`crates/plugins`,
     `crates/plugin-sdk`, `scripts/plugin.mjs`). **Done.**
  2. Logitech plugin: G-keys, M-bank, G HUB import/set and lighting move out of the app.
     **Done.**
  3. The store: Supabase table + private bucket (admin writes), publish from the Admin
     page, install and silent updates. **Done.**
  4. Discord plugin: right-click a key → "Discord…" → a page for that key (mute, push to
     talk, deafen, volumes, mic clean-up, leave the call; press or hold; lit while on), as
     a step and in scripts. **Built** (ADR 0035); waits for a test on Kiar's PC.
  5. Wooting lighting plugin (untested without a Wooting). Plan: `plugins/wooting`,
     `lighting: true` only. Wooting's `wooting-rgb-sdk.dll` (MPL-2.0, prebuilt release) is
     embedded in the signed exe and written next to it at start, so the signature covers it.
     The SDK only knows a 6 × 21 row/column matrix: the plugin maps our key names to it
     (table + unit test). No pulse in the SDK: the plugin fades the key itself (~30 fps
     thread); clear = `wooting_rgb_direct_reset_key`, stop = `wooting_rgb_close`. Unknown:
     whether it fights with Wootility. Ships as 0.x until a friend with a Wooting tests it.
- **Done when:** a friend installs Discord from the store, mutes with a G-key, and a
  tampered plugin file is refused.

### Phase 5 — Ship
- **First, right after Phase 4:** a Settings screen holding "Import from G HUB" and its
  one-time G-key setup "Set them in G HUB" (`ui/src/features/macros/GhubImport.tsx`,
  ADR 0011). **Done** with the redesign (ADR 0014), together with the first-run note
  (panic key, ban warning).
- Tauri updater + NSIS installer from GitHub Releases, `pnpm release <version>`; no code
  signing for now (ADR 0041). Crash logs stored locally only: still to do.

---

## 9. Known risks

1. **AtlasOS strips Windows components.** Windows OCR (and maybe some WinRT pieces)
   could be missing. The Phase 0 spike decides. Fallback: bundled Tesseract or
   PaddleOCR via ONNX (`ort`) behind the same `OcrBackend` trait.
2. **Anti-cheat / ToS.** Some games detect `SendInput`. Out of scope to work around
   it, and we don't. Warn users.
3. **Antivirus false positives** (global hooks + input simulation). Signed builds,
   no packers, clear name and description.
4. **Template matching speed.** Always use regions, grayscale and optional downscale.
   Measure in the Phase 0 spike.
5. **DPI / resolution.** Areas are fractions of the window. Templates are stored
   with the resolution they were captured at, and matching scales them when the
   window size differs.

---

## 10. Open decisions (ask Kiar before the phase that needs them)

- Final app name (Phase 5, but used in the identifier earlier: keep it configurable).
- Supabase vs. self-hosting on the homelab (Phase 4; current pick: Supabase).
- ~~Code-signing approach and budget (Phase 5).~~ Decided 2026-12-11: unsigned for now (ADR 0041).
- Whether friends may share with each other or only Kiar pushes (Phase 4).