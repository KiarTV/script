import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppContextMenu } from "./ContextMenu";

afterEach(cleanup);

const rightClick = (el: Element) => !fireEvent.contextMenu(el, { clientX: 40, clientY: 40 });

test("a text field gets the app's edit menu instead of the browser's", () => {
  render(
    <>
      <input aria-label="Name" defaultValue="Shadowmane" />
      <AppContextMenu />
    </>,
  );
  const prevented = rightClick(screen.getByLabelText("Name"));
  expect(prevented).toBe(true);
  expect(screen.getByRole("group", { name: "Edit" })).toBeTruthy();
  // Nothing selected: nothing to cut or copy yet.
  expect(screen.getByRole("button", { name: /Cut/ }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: /Paste/ }).hasAttribute("disabled")).toBe(false);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Edit" })).toBeNull();
});

test("elsewhere the browser's menu is gone and no menu shows; a feature's own menu wins", () => {
  render(
    <>
      <p>Plain text</p>
      <div data-testid="row" onContextMenu={(e) => e.preventDefault()} />
      <AppContextMenu />
    </>,
  );
  expect(rightClick(screen.getByText("Plain text"))).toBe(true);
  expect(screen.queryByRole("group")).toBeNull();
  rightClick(screen.getByTestId("row"));
  expect(screen.queryByRole("group")).toBeNull();
});
