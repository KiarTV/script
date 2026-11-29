import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MacroList } from "./MacroList";

afterEach(cleanup);

test("empty list shows the empty state and the legend", () => {
  render(<MacroList />);
  expect(screen.getByRole("heading", { level: 1, name: "Macros" })).toBeTruthy();
  expect(screen.getByText("No macros yet.")).toBeTruthy();
  expect(screen.getByText("Nothing is running.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "How to read a macro" })).toBeTruthy();
});
