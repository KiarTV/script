import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Rail, useNav } from "./Rail";
import { useMacros } from "../macros/store";
import { autoClick } from "../macros/testMacro";

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [], running: [] });
  useNav.setState({ page: "macros" });
});

const pages = [
  { id: "macros" as const, label: "Macros" },
  { id: "settings" as const, label: "Settings" },
];

test("says what's running in words, and Stop all stops everything", () => {
  const stopAll = vi.fn(async () => {});
  useMacros.setState({ macros: [autoClick], running: ["1"], stopAll });
  render(<Rail pages={pages} />);
  expect(screen.getByRole("status").textContent).toBe("Auto-click is running");
  fireEvent.click(screen.getByRole("button", { name: /Stop all/ }));
  expect(stopAll).toHaveBeenCalledOnce();
});

test("nothing running is said too; pages switch and leaving Macros closes the open macro", () => {
  useMacros.setState({ openId: "1" });
  render(<Rail pages={pages} />);
  expect(screen.getByRole("status").textContent).toBe("Nothing is running");
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(useNav.getState().page).toBe("settings");
  expect(useMacros.getState().openId).toBeNull();
  expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")).toBe("page");
});
