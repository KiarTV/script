import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GhubImport } from "./GhubImport";
import { useMacros } from "./store";
import { autoClick } from "./testMacro";

vi.mock("./api", () => ({
  api: { importGhub: vi.fn(), setGhubGkeys: vi.fn() },
}));
const { api } = await import("./api");

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [] });
});

const fish = { ...autoClick, id: "2", name: "Auto-fish" };

test("import shows what came over and which keystrokes to set in G HUB", async () => {
  vi.mocked(api.importGhub).mockResolvedValue({
    imported: [{ ...fish, enabled: true }],
    skipped: [["Password", "it looks like it types a password; it stays in G HUB"]],
    g_hub_keys: [["G4 · M1", "F16"]],
  });
  render(<GhubImport />);
  fireEvent.click(screen.getByRole("button", { name: "Import from G HUB" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Import from G HUB",
  });
  expect(dialog.textContent).toContain("1 macro imported, 1 of them already on their G-key.");
  expect(dialog.textContent).toContain("G4 · M1 sends F16");
  expect(dialog.textContent).toContain("Password: it looks like it types a password");
  expect(useMacros.getState().macros.map((m) => m.name)).toEqual(["Auto-fish"]);
});

test("the G HUB step lives in the import dialog: sets the G-keys, says how many and where the backup is, or why not", async () => {
  vi.mocked(api.importGhub).mockResolvedValue({
    imported: [],
    skipped: [],
    g_hub_keys: [["G1 · M1", "F13"]],
  });
  render(<GhubImport />);
  fireEvent.click(screen.getByRole("button", { name: "Import from G HUB" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Import from G HUB",
  });
  vi.mocked(api.setGhubGkeys).mockResolvedValue([3, "C:\\backup\\1"]);
  fireEvent.click(screen.getByRole("button", { name: "Set them in G HUB" }));
  await waitFor(() => expect(dialog.textContent).toContain("on 3 G-keys"));
  expect(dialog.textContent).toContain("C:\\backup\\1");
  vi.mocked(api.setGhubGkeys).mockRejectedValue("G HUB didn't answer");
  fireEvent.click(screen.getByRole("button", { name: "Set them in G HUB" }));
  await waitFor(() => expect(dialog.textContent).toContain("couldn't be set: G HUB didn't answer"));
});
