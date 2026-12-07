import { expect, test, vi } from "vitest";

const calls: [string, unknown, unknown][] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: unknown, opts: unknown) => {
    calls.push([cmd, args, opts]);
    if (cmd === "plugins_list")
      return Promise.resolve([
        { id: "logitech", manifest: { version: "1.0.0" }, status: { kind: "running" } },
        { id: "discord", manifest: { version: "1.2.0" }, status: { kind: "off" } },
      ]);
    return Promise.resolve(null);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));
const store = [
  { id: "logitech", name: "Logitech", version: "1.0.1", manifest: '{"id":"logitech"}', signature: "c2ln" },
  { id: "discord", name: "Discord", version: "1.2.0", manifest: "{}", signature: "c2ln" },
  { id: "wooting", name: "Wooting", version: "1.0.0", manifest: "{}", signature: "c2ln" },
];
const downloads: string[] = [];
vi.mock("../cloud/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ order: () => Promise.resolve({ data: store, error: null }) }) }),
    storage: {
      from: () => ({
        download: (path: string) => {
          downloads.push(path);
          return Promise.resolve({ data: new Blob([new Uint8Array([77, 90])]), error: null });
        },
      }),
    },
  },
}));

const { updatePlugins } = await import("./store");

test("silent updates: only installed plugins whose store version differs, checked by the app", async () => {
  await updatePlugins();
  // Discord is current and Wooting isn't installed: neither is touched.
  expect(downloads).toEqual(["logitech/1.0.1/plugin.exe"]);
  const install = calls.find(([cmd]) => cmd === "plugin_install");
  expect(install?.[1]).toEqual(new Uint8Array([77, 90]));
  expect(install?.[2]).toEqual({
    headers: { "x-manifest": btoa('{"id":"logitech"}'), "x-signature": "c2ln" },
  });
});
