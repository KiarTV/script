import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FirstRun, useFirstRun } from "./FirstRun";
import { AppSettings } from "./AppSettings";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

test("first start: the panic key and the ban warning, once", () => {
  useFirstRun.setState({ open: true });
  render(<FirstRun />);
  const dialog = screen.getByRole("dialog", { name: "Before you start" });
  expect(dialog.textContent).toContain("Pause stops every macro");
  expect(dialog.textContent).toContain("can get your account banned");
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(localStorage.getItem("macro-tool:first-run-seen")).toBe("1");
});

test("Settings can show it again", () => {
  useFirstRun.setState({ open: false });
  render(
    <>
      <AppSettings />
      <FirstRun />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Show the first-start note" }));
  expect(screen.getByRole("dialog", { name: "Before you start" })).toBeTruthy();
});
