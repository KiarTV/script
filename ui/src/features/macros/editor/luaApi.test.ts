import { expect, test } from "vitest";
import rust from "../../../../../crates/script/src/lib.rs?raw";
import { LUA_API, apiAt } from "./luaApi";

test("the help finds the API name under the pointer, dots included", () => {
  const line = '  mouse.left_click(); key.press("E")';
  expect(apiAt(line, 4)?.help.label).toBe("mouse.left_click");
  expect(apiAt(line, 12)).toMatchObject({ from: 2, to: 18 });
  expect(apiAt(line, 23)?.help.label).toBe("key.press");
  expect(apiAt("local fish = 1", 8)).toBeNull();
});

test("every function in the help is one the sandbox registers", () => {
  for (const c of LUA_API.filter((c) => c.type === "function" && !c.label.startsWith("math."))) {
    const name = c.label.split(".").at(-1) ?? "";
    expect(rust, c.label).toContain(`"${name}"`);
  }
});
