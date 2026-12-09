import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PictureLibrary, freeName, pictureFileName, usesPicture } from "./PictureLibrary";
import { useMacros } from "../store";
import { autoClick } from "../testMacro";
import type { Macro } from "../types";

vi.mock("../api", () => ({
  api: {
    templateUrl: vi.fn(async () => "data:,"),
    templateBytes: vi.fn(async () => new Uint8Array([1, 2]).buffer),
    uploadTemplate: vi.fn(async (_id: string, name: string) => ({ ...open, assets: [...open.assets, name] })),
  },
}));
const { api } = await import("../api");

const open: Macro = { ...autoClick, id: "1", assets: ["bobber.png"] };
const other: Macro = { ...autoClick, id: "2", name: "Fisher", assets: ["bobber.png", "boss.png"], asset_info: { "boss.png": { window_w: 800, window_h: 600 } } };

afterEach(() => {
  cleanup();
  useMacros.setState({ macros: [] });
});

test("picture names become file names the engine takes", () => {
  expect(pictureFileName(" Boss bar! ")).toBe("Boss-bar-.png");
  expect(pictureFileName("alpha.PNG")).toBe("alpha.png");
  expect(pictureFileName("...")).toBe("");
  expect(freeName(["a.png", "a-2.png"], "a.png")).toBe("a-3.png");
  expect(freeName(["b.png"], "a.png")).toBe("a.png");
});

test("a picture is used by a picture step or quoted in code", () => {
  const m: Macro = { ...autoClick, steps: [{ kind: "luau", code: 'find_image("x.png")' }] };
  expect(usesPicture(m, "x.png")).toBe(true);
  expect(usesPicture(m, "y.png")).toBe(false);
});

test("picking another macro's picture copies it in, with its window size, under a free name", async () => {
  useMacros.setState({ macros: [open, other] });
  const onUse = vi.fn();
  render(<PictureLibrary draft={open} current="" onUse={onUse} onMacro={vi.fn()} onRenamed={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Use bobber.png from Fisher" }));
  await waitFor(() => expect(onUse).toHaveBeenCalledWith("bobber-2.png"));
  expect(api.uploadTemplate).toHaveBeenCalledWith("1", "bobber-2.png", [1, 2], undefined);

  fireEvent.click(screen.getByRole("button", { name: "Use boss.png from Fisher" }));
  await waitFor(() => expect(onUse).toHaveBeenCalledWith("boss.png"));
  expect(api.uploadTemplate).toHaveBeenCalledWith("1", "boss.png", [1, 2], [800, 600]);
});
