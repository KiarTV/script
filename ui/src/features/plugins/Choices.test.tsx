import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: { action: string }) =>
    cmd === "plugin_choices" && args.action === "join"
      ? Promise.resolve([
          { value: "1100000000000000002", label: "Gaming", group: "Friends" },
          { value: "1200000000000000001", label: "Raid night", group: "Guild" },
        ])
      : Promise.reject(new Error("press Connect on the Discord plugin first")),
  ),
}));
vi.mock("../cloud/client", () => ({ supabase: {} }));

const { ChoicePicker } = await import("./Choices");

afterEach(cleanup);

test("the list comes from the plugin, grouped, and a pick passes its id and name", async () => {
  const onPick = vi.fn();
  render(<ChoicePicker plugin="discord" action="join" heading="Voice channel" value={null} onPick={onPick} />);
  const select = screen.getByRole("combobox", { name: "Voice channel" });
  expect(await screen.findByRole("option", { name: "Gaming" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Guild" })).toBeTruthy();
  fireEvent.change(select, { target: { value: "1200000000000000001" } });
  expect(onPick).toHaveBeenCalledWith("1200000000000000001", "Raid night");
});

test("when the plugin can't list, it says why", async () => {
  render(<ChoicePicker plugin="discord" action="other" heading="Voice channel" value={null} onPick={() => {}} />);
  expect(await screen.findByText(/press Connect/)).toBeTruthy();
});
