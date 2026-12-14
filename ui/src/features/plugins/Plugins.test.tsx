import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Plugins } from "./Plugins";
import type { PluginInfo } from "./store";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));
const calls: [string, unknown][] = [];
let list: PluginInfo[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: unknown) => {
    calls.push([cmd, args]);
    if (cmd === "plugins_list") return Promise.resolve(list);
    if (cmd === "plugin_setting") return Promise.resolve(["Connected as kiar.", 0]);
    return Promise.resolve(null);
  }),
}));

afterEach(cleanup);

const discord: PluginInfo = {
  id: "discord",
  manifest: {
    id: "discord",
    name: "Discord",
    version: "1.0.0",
    description: "Mute from a key.",
    sha256: "",
    lighting: false,
    bank: false,
    actions: [{ id: "mute", label: "Discord: mute", switch: true }],
    settings: [{ id: "connect", label: "Connect" }],
  },
  status: { kind: "running" },
};

test("a plugin's card: what it adds, its buttons with their answer, on/off; a blocked one says why", async () => {
  list = [discord, { id: "evil", manifest: null, status: { kind: "refused", why: "it isn't signed for Macro tool" } }];
  render(<Plugins onBack={() => {}} />);

  const card = await screen.findByRole("region", { name: "Discord" });
  expect(card.textContent).toContain("Discord: mute");
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  expect(await screen.findByText("Connected as kiar.")).toBeTruthy();
  expect(calls).toContainEqual(["plugin_setting", { id: "discord", setting: "connect" }]);

  fireEvent.click(screen.getByRole("button", { name: "Discord is on" }));
  await waitFor(() => expect(calls).toContainEqual(["plugin_set_on", { id: "discord", on: false }]));

  expect(screen.getByText("Blocked: it isn't signed for Macro tool")).toBeTruthy();
  // Installing from a folder is Kiar's tool only.
  expect(screen.queryByRole("region", { name: "Install from a folder" })).toBeNull();
});
