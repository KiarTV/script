// Dev-only browser preview (pnpm dev → /preview.html): fakes the Tauri backend with sample
// macros so the UI can be looked at and screenshotted without Rust. Never shipped.
// ?page=macros|send|account|settings, ?signed=admin|user|pending fakes the account,
// ?open=<id> opens the editor, ?first=1 shows the first-run note, ?ghub=0 = no G HUB (a
// friend's PC: no G-keys unless a macro sits on one), ?crowd=1 = Kiar's busy board.
import { mockIPC } from "@tauri-apps/api/mocks";
import type { Macro } from "../features/macros/types";

const base = {
  version: 1,
  window: null,
  code: null,
  code_manual: false,
  assets: [],
  asset_info: {},
  permissions: ["input"],
  light: null,
};

const macros: Macro[] = [
  {
    ...base,
    id: "fish",
    name: "Auto-fish",
    version: 3,
    enabled: true,
    trigger: { kind: "hotkey", keys: "F6", mode: "toggle" },
    window: { match: "process", value: "RobloxPlayerBeta.exe" },
    steps: [
      { kind: "watch_area", area: "middle" },
      { kind: "find_image", template: "bobber.png", similarity: 0.85, area: null, keep_looking: true, if_missing: "restart" },
      { kind: "click", at: "picture", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 },
      { kind: "read_text", area: "top_right", look_for: "Caught!", match: "contains", keep_looking: true, give_up_ms: 3000, if_missing: "go_to", go_to: 2 },
      { kind: "wait", ms: 400 },
    ],
    assets: ["bobber.png"],
    permissions: ["input", "screen"],
  },
  {
    ...base,
    id: "click",
    name: "Auto-click",
    enabled: true,
    trigger: { kind: "hotkey", keys: "Ctrl+Alt+C", mode: "toggle" },
    steps: [
      { kind: "click", at: "mouse", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 },
      { kind: "wait", ms: 80 },
    ],
  },
  {
    ...base,
    id: "sell",
    name: "Sell when bag is full",
    enabled: true,
    trigger: { kind: "hotkey", keys: "F13", mode: "toggle" },
    steps: [
      { kind: "read_text", area: "top_right", look_for: "Bag full", match: "contains", keep_looking: false, if_missing: "restart" },
      { kind: "do", action: "press_key", key: "G", times: 1, gap_ms: 0 },
      { kind: "wait", ms: 300 },
      { kind: "repeat", go_to: 1, times: 3 },
      { kind: "do", action: "run_macro", name: "Auto-fish", times: 1, gap_ms: 0 },
      { kind: "wait", ms: 1000 },
    ],
  },
  {
    ...base,
    id: "skill",
    name: "Skill check",
    enabled: true,
    trigger: { kind: "hotkey", keys: "F18", mode: "toggle" },
    steps: [
      {
        kind: "timing_click",
        marker: "#d5af53",
        marker_area: { x: 0.356, y: 0.825, w: 0.288, h: 0.003 },
        zone: "#fff7c7",
        zone_area: { x: 0.356, y: 0.851, w: 0.288, h: 0.003 },
        tolerance: 16,
        button: "left",
      },
      { kind: "wait", ms: 40 },
    ],
  },
  {
    ...base,
    id: "walk",
    name: "Hold W to walk",
    enabled: true,
    trigger: { kind: "hotkey", keys: "F14", mode: "hold" },
    steps: [{ kind: "do", action: "press_key", key: "W", times: 1, gap_ms: 0 }],
  },
  {
    // A plugin key (ADR 0035): on the board, not in the list.
    ...base,
    id: "mute",
    name: "Discord: mute",
    enabled: true,
    trigger: { kind: "hotkey", keys: "F15", mode: "toggle" },
    steps: [],
    plugin_key: { plugin: "discord", action: "mute" },
  },
  {
    // A rebound key: F9 presses F22 (Medal's clip key).
    ...base,
    id: "rebind",
    name: "Sends F22",
    enabled: true,
    trigger: { kind: "hotkey", keys: "F9", mode: "hold" },
    steps: [],
    sends: "F22",
  },
  {
    ...base,
    id: "spam",
    name: "Spam E to pick up",
    enabled: false,
    trigger: { kind: "hotkey", keys: "", mode: "toggle" },
    steps: [
      { kind: "do", action: "press_key", key: "E", times: 1, gap_ms: 0 },
      { kind: "wait", ms: 120 },
    ],
  },
  {
    ...base,
    id: "daily",
    name: "Claim daily reward",
    enabled: false,
    trigger: { kind: "screen_watch" },
    steps: [
      { kind: "find_image", template: "claim.png", similarity: 0.9, area: "whole_screen", keep_looking: false, if_missing: "stop" },
      { kind: "click", at: "picture", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 },
      {
        kind: "luau",
        code: '-- count the claims, across runs\nlocal n = recall("claims", 0) + 1\nremember("claims", n)\nnotify("Claimed " .. n .. " times")\n',
      },
    ],
    assets: ["claim.png"],
  },
  {
    ...base,
    id: "bite",
    name: "Reel on bite",
    enabled: true,
    trigger: { kind: "hotkey", keys: "1", mode: "toggle" },
    in_folder: "stream",
    steps: [
      {
        kind: "watch_pixels",
        spots: [{ x: 0.5, y: 0.42, color: "#e8c33a" }, { x: 0.52, y: 0.42, color: "#e8c33a" }],
        change: false,
        any: false,
        tolerance: 16,
        give_up_ms: 20000,
        if_missing: "restart",
        if_found: "continue",
      },
      { kind: "click", at: "mouse", x: 0.5, y: 0.5, button: "left", hold_ms: 0, times: 1, gap_ms: 0 },
    ],
    permissions: ["input", "screen"],
  },
  // A folder on F8 (ADR 0047): slot 1 above, slot 2 a rebind for a clip key.
  {
    ...base,
    id: "stream",
    name: "Stream",
    enabled: true,
    trigger: { kind: "hotkey", keys: "F8", mode: "toggle" },
    folder: { name: "Stream" },
    steps: [],
  },
  {
    ...base,
    id: "clip",
    name: "Sends F22",
    enabled: true,
    trigger: { kind: "hotkey", keys: "2", mode: "hold" },
    sends: "F22",
    in_folder: "stream",
    steps: [],
  },
];

const params = new URLSearchParams(location.search);
const running = ["fish"];
let ghub = true;
const manifest = (id: string, name: string, more: object) => ({
  id, name, version: "1.0.0", description: "", sha256: "", lighting: false, bank: false, actions: [], settings: [], ...more,
});
let plugins: { id: string; manifest: object | null; status: { kind: string; why?: string } }[] = [
  {
    id: "logitech",
    manifest: manifest("logitech", "Logitech", {
      description: "G-keys and key lights on Logitech keyboards, through G HUB.",
      lighting: true,
      bank: true,
      settings: [{ id: "import", label: "Import from G HUB" }, { id: "set_gkeys", label: "Set them in G HUB" }],
    }),
    status: { kind: "running" },
  },
  {
    id: "discord",
    manifest: manifest("discord", "Discord", {
      description: "Your voice in Discord on a key or in a macro.",
      // A copy of plugins/discord/plugin.json's actions.
      actions: [
        {"id": "mute", "label": "Mute", "switch": true, "group": "Your voice", "hint": "Your mic goes silent."},
        {"id": "talk", "label": "Push to talk", "switch": true, "group": "Your voice", "hint": "You're heard only while it's on. Best on Hold."},
        {"id": "deafen", "label": "Deafen", "switch": true, "group": "Your voice", "hint": "You hear no one, and no one hears you."},
        {"id": "mic_volume", "label": "Set mic volume", "group": "Volume", "hint": "Your mic at one level.", "value": {"min": 0, "max": 100, "unit": "%"}},
        {"id": "mic_volume_by", "label": "Mic volume up or down", "group": "Volume", "hint": "Each press changes it a bit.", "value": {"min": -100, "max": 100, "unit": "%"}},
        {"id": "sound_volume", "label": "Set sound volume", "group": "Volume", "hint": "Everyone else at one level.", "value": {"min": 0, "max": 200, "unit": "%"}},
        {"id": "sound_volume_by", "label": "Sound volume up or down", "group": "Volume", "hint": "Each press changes it a bit.", "value": {"min": -200, "max": 200, "unit": "%"}},
        {"id": "noise_suppression", "label": "Noise suppression", "switch": true, "group": "Mic clean-up", "hint": "Filters out keyboard and fan noise."},
        {"id": "echo_cancellation", "label": "Echo cancellation", "switch": true, "group": "Mic clean-up", "hint": "Stops your speakers coming back through the mic."},
        {"id": "auto_gain", "label": "Automatic gain", "switch": true, "group": "Mic clean-up", "hint": "Evens out loud and quiet speech."},
        {"id": "ptt_mode", "label": "Push-to-talk mode", "switch": true, "group": "Mic clean-up", "hint": "Switches Discord between push to talk and voice activity."},
        {"id": "join", "label": "Join a channel", "group": "Call", "hint": "Moves you there, even from another call.", "choose": "Voice channel"},
        {"id": "leave", "label": "Leave the call", "group": "Call", "hint": "Hangs up the voice channel you're in."},
        {"id": "share_game", "label": "Share the game", "switch": true, "group": "Call", "hint": "Go Live with the window in front. Press again to stop."},
      ],
      settings: [{ id: "connect", label: "Connect" }],
    }),
    status: { kind: "running" },
  },
  { id: "razer", manifest: null, status: { kind: "refused", why: "it isn't signed for Macro tool" } },
];

// A drawn stand-in for a game frame, with a "bobber" a bit off from the template.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><rect width="1920" height="1080" fill="#2d5b6e"/><rect y="700" width="1920" height="380" fill="#1d3f52"/><circle cx="960" cy="560" r="46" fill="#e8443a"/><circle cx="960" cy="560" r="18" fill="#fff"/><text x="1500" y="120" font-size="54" fill="#fff" font-family="sans-serif">Caught!</text></svg>`;
const frame = `data:image/svg+xml,${encodeURIComponent(svg)}`;

let autostart = false;

mockIPC(
  (cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    switch (cmd) {
      case "list_macros":
        return macros;
      case "running_ids":
        return running;
      case "put_macro":
        return a.m;
      case "create_macro":
        return { ...base, id: crypto.randomUUID(), name: a.name, enabled: false, trigger: { kind: "hotkey", keys: "", mode: "toggle" }, steps: [] };
      case "template_bytes":
        return new Uint8Array([137, 80, 78, 71]).buffer;
      case "upload_template": {
        const m = macros.find((x) => x.id === a.id);
        return m && { ...m, assets: [...m.assets, a.name] };
      }
      case "save_macro":
      case "set_enabled":
        return a.m ?? { ...macros.find((m) => m.id === a.id), enabled: a.enabled };
      case "window_programs":
        return [
          { exe: "Discord.exe", title: "Discord" },
          { exe: "ROB RUN.exe", title: "ROB RUN" },
          { exe: "RobloxPlayerBeta.exe", title: "Roblox" },
          { exe: "vivaldi.exe", title: "NoWay4u_Sir - Twitch - Vivaldi" },
        ];
      case "step_code":
        return "if hit then click(hit) end\n";
      case "preview_code":
        return "-- generated from steps\nevery_ms(400, function()\n  local hit = find_image(\"bobber.png\", { area = area(\"middle\"), similarity = 0.85 })\n  if hit then click(hit) end\nend)\n";
      case "ghub_backlight":
        return ghub ? { base: "#2b59ff", keys: { F6: "#ffe14d" } } : null;
      case "gkey_bank":
        return 1;
      case "plugins_list":
        return plugins;
      case "plugin_set_on": {
        const p = plugins.find((x) => x.id === a.id);
        if (p) p.status = a.on ? { kind: "running" } : { kind: "off" };
        return null;
      }
      case "plugin_setting":
        return ["Connected to Discord as kiar.", 0];
      case "plugin_choices":
        return [
          { value: "1100000000000000002", label: "Gaming", group: "Friends" },
          { value: "1100000000000000003", label: "Chill", group: "Friends" },
          { value: "1200000000000000001", label: "Raid night", group: "Guild" },
        ];
      case "plugin_action":
        return a.value == null ? true : null;
      // Admin → Publish a plugin: the picked folder is Discord, one version up.
      case "plugin_check":
        return { ...plugins.find((x) => x.id === "discord")?.manifest, version: "1.2.0" };
      case "plugin_remove":
        plugins = plugins.filter((x) => x.id !== a.id);
        return null;
      case "open_log_folder":
        return null;
      // A pretend update so the note and Settings → Updates show in the preview.
      case "update_check":
        return "0.2.0";
      case "update_install":
        return new Promise(() => {});
      case "plugin:app|version":
        return "0.1.0";
      case "autostart_get":
        return autostart;
      case "autostart_set":
        autostart = a.on === true;
        return null;
      case "template_url":
        return frame;
      case "capture_window":
        return { data_url: frame, width: 1920, height: 1080 };
      case "test_look": {
        const step = (a.m as Macro).steps[a.index as number];
        const text = step.kind === "read_text";
        return {
          frame: { data_url: frame, width: 1920, height: 1080 },
          area: text ? { x: 0.75, y: 0, w: 0.25, h: 0.2 } : { x: 0.3, y: 0.25, w: 0.4, h: 0.5 },
          best: text ? null : { x: 0.476, y: 0.476, w: 0.048, h: 0.085 },
          score: text ? null : 0.78,
          text: text ? "Caught!" : null,
          found: text,
        };
      }
      default:
        return null;
    }
  },
  { shouldMockEvents: true },
);

const role = params.get("signed");
const { useAccount } = await import("../features/account/store");
// The real init would sign us out again (no session here): keep the faked account.
useAccount.setState({ init: () => () => {} });
if (role) {
  useAccount.setState({
    userId: "00000000-0000-4000-8000-000000000001",
    email: "kiar@example.com",
    role: role as "admin",
    canShare: role === "admin",
    deviceId: "pc1",
    devices: [
      { id: "pc1", name: "KIAR-DESKTOP", last_seen: new Date().toISOString() },
      { id: "pc2", name: "KIAR-LAPTOP", last_seen: "2026-11-28T18:00:00Z" },
    ] as never,
  });
}

if (params.get("first") === "1") localStorage.removeItem("macro-tool:first-run-seen");
else localStorage.setItem("macro-tool:first-run-seen", "1");
// ?board=us-60: a drawn board in that language and size, photo off (else the saved choice).
const board = params.get("board")?.split("-");
if (board) localStorage.setItem("macro-tool:board", JSON.stringify({ photo: false, lang: board[0], size: board[1] }));
// ?theme=light|dark|system: the Settings choice (else the saved one).
const theme = params.get("theme");
if (theme) localStorage.setItem("macro-tool:theme", theme);
if (params.get("ghub") === "0") {
  ghub = false;
  // A friend's PC: the G-key macros live on ordinary keys.
  for (const [id, keys] of [["sell", "F8"], ["walk", "Ctrl+W"]] as const) {
    const m = macros.find((x) => x.id === id);
    if (m?.trigger.kind === "hotkey") m.trigger.keys = keys;
  }
}

// ?crowd=1: Kiar's board, every G-key and F5–F7 bound (crowded callouts).
if (params.get("crowd") === "1") {
  macros.splice(0, macros.length);
  const names = ["Fast left click spam", "Discord: Mute", "Discord: Deafen", "E spam", "right click spam", "Pyramids skill check", "Transfer All Auto", "Velonasaur Stalk", "Shadowmane Prowl"];
  names.forEach((name, i) => macros.push({ ...base, id: `g${i + 1}`, name, enabled: true, trigger: { kind: "hotkey", keys: `F${13 + i}`, mode: "toggle" }, steps: [] }));
  ["Auto-fish", "Steal an Egg Hotbar", "Input Output SF4"].forEach((name, i) =>
    macros.push({ ...base, id: `f${i}`, name, enabled: true, trigger: { kind: "hotkey", keys: `F${5 + i}`, mode: "toggle" }, steps: [] }),
  );
}

await import("../main");

const page = params.get("page");
if (page) {
  const { useNav } = await import("../features/shell/Rail");
  // ?sub=plugins: a subpage (Settings → Plugins).
  useNav.setState({ page: page as "macros", sub: params.get("sub") === "plugins" ? "plugins" : null });
}
// Kiar's store, without the network.
{
  const { usePlugins } = await import("../features/plugins/store");
  const row = { id: "wooting", name: "Wooting", version: "1.0.0", manifest: "", signature: "", published_at: "" };
  const store = [
    { ...row, description: "Key lights on Wooting keyboards." },
    { ...row, id: "discord", name: "Discord", version: "1.1.0", description: "Your voice in Discord on a key or in a macro." },
  ];
  usePlugins.setState({ loadStore: async () => usePlugins.setState({ store }) });
}
const { useMacros } = await import("../features/macros/store");
// A macro that stopped while you were in the game: flagged until you point at it.
setTimeout(() => useMacros.setState({ changed: { click: { running: false, at: Date.now() - 60000, ran: 754000 } } }), 300);

// ?layer=<folder id> shows that folder's keys on the board (ADR 0047).
const layerParam = params.get("layer");
if (layerParam) useMacros.setState({ layer: layerParam });

const open = params.get("open");
if (open) {
  const has = (st: ReturnType<typeof useMacros.getState>) => st.macros.some((m) => m.id === open);
  if (has(useMacros.getState())) useMacros.getState().open(open);
  else {
    // Unsubscribe before opening: open() sets state, which would call this again.
    const unsub = useMacros.subscribe((st) => {
      if (!has(st)) return;
      unsub();
      st.open(open);
    });
  }
}

// The running Auto-fish walks its cards, like `step(n)` events from a real run (ADR 0025).
// ?card=N holds it on card N (for screenshots).
let card = Number(params.get("card") ?? 1) - 1;
const walk = () => useMacros.setState((s) => ({ running: ["fish"], at: { ...s.at, fish: (card % 4) + 1 } }));
setTimeout(walk, 500);
if (!params.has("card")) setInterval(() => (card++, walk()), 1200);
// ?pick=N clicks card N (from 0) once the editor is up, to screenshot its settings.
const pick = params.get("pick");
if (pick) setTimeout(() => document.querySelector<HTMLElement>(`[data-card="${pick}"] button`)?.click(), 1500);
// ?exit=2-missing opens that exit's strip (for screenshots).
const exitParam = params.get("exit");
if (exitParam) setTimeout(() => document.querySelector<HTMLElement>(`[data-exit="${exitParam}"]`)?.click(), 1700);
// ?menu=<id> right-clicks that macro's row on the Macros page, ?menu=<label> that field
// (e.g. "Search macros"), for screenshots.
const menuParam = params.get("menu");
if (menuParam)
  setTimeout(() => {
    const name = macros.find((m) => m.id === menuParam)?.name;
    const row = document.querySelector<HTMLElement>(name ? `[aria-label="Edit ${name}"]` : `[aria-label="${menuParam}"]`);
    const r = row?.getBoundingClientRect();
    if (r) row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.left + 60, clientY: r.top + 30 }));
  }, 1500);
// ?capture opens "Capture from screen" on the picked card (for screenshots).
if (params.has("capture")) setTimeout(() => [...document.querySelectorAll("button")].find((b) => ["Capture from screen", "Set up again", "Pick again"].includes(b.textContent ?? ""))?.click(), 1900);
// …and drags a box on it, so the handles and the cut-out show.
if (params.has("capture"))
  setTimeout(() => {
    const img = document.querySelector<HTMLImageElement>('img[alt="Frozen screenshot of the window"]');
    const r = img?.getBoundingClientRect();
    if (!img || !r) return;
    const at = (fx: number, fy: number) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true, button: 0 });
    img.dispatchEvent(new PointerEvent("pointerdown", at(0.47, 0.47)));
    window.dispatchEvent(new PointerEvent("pointermove", at(0.53, 0.57)));
    window.dispatchEvent(new PointerEvent("pointerup", at(0.53, 0.57)));
  }, 2600);
// ?publish=1 (with ?signed=admin&page=send): picks a packed folder in Admin → Publish a plugin.
if (params.get("publish") === "1")
  setTimeout(() => {
    const input = document.querySelector<HTMLInputElement>('section[aria-label="Publish a plugin"] input[type=file]');
    if (!input) return;
    const files = new DataTransfer();
    for (const [name, size] of [["manifest.json", 900], ["manifest.sig", 64], ["plugin.exe", 1_400_000]] as const)
      files.items.add(new File([new Uint8Array(size)], name));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, 1500);
// ?keypage=<macro id>&do=<action label> opens that plugin key's page and picks the action
// (for screenshots).
const keyPageParam = params.get("keypage");
if (keyPageParam) {
  const name = macros.find((m) => m.id === keyPageParam)?.name;
  setTimeout(() => document.querySelector<HTMLElement>(`[aria-label="Edit ${name}"]`)?.click(), 1500);
  const doParam = params.get("do");
  if (doParam)
    setTimeout(() => [...document.querySelectorAll("label")].find((b) => b.textContent?.startsWith(doParam))?.click(), 2600);
}
