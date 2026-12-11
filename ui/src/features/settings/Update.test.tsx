import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const calls: string[] = [];
let next: string | null = "0.2.0";
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string) => {
    calls.push(cmd);
    return Promise.resolve(cmd === "update_check" ? next : null);
  }),
}));

const { UpdateToast, useUpdate } = await import("./Update");

afterEach(() => {
  cleanup();
  calls.length = 0;
  useUpdate.setState({ next: null, dismissed: false, installing: false, error: null });
});

test("a new version shows a note, and its button installs it", async () => {
  next = "0.2.0";
  render(<UpdateToast />);
  expect(await screen.findByText("Version 0.2.0 is ready.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Update and restart" }));
  expect(calls).toEqual(["update_check", "update_install"]);
});

test("no update: nothing shows", async () => {
  next = null;
  render(<UpdateToast />);
  await vi.waitFor(() => expect(calls).toEqual(["update_check"]));
  expect(screen.queryByRole("status")).toBeNull();
});
