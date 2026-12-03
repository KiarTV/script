import { expect, test, vi } from "vitest";

vi.mock("./client", () => ({ supabase: {} }));
vi.mock("../macros/api", () => ({ api: {} }));
const { decide, stable } = await import("./sync");

const live = (hash: string | null) => ({ hash, deleted: false });
const gone = (hash: string) => ({ hash, deleted: true });

test.each([
  // [local, base, remote, action]
  ["a", null, null, "push"], // new here
  [null, null, live("a"), "pull"], // new elsewhere
  ["a", "a", live("a"), "none"],
  ["b", "a", live("a"), "push"], // changed here
  ["a", "a", live("b"), "pull"], // changed elsewhere
  ["c", "a", live("b"), "push"], // changed in both: remote stays as the previous version
  ["b", null, live("a"), "push"], // never synced here, differs: keep both (push makes a new version)
  [null, "a", live("a"), "delete_remote"], // deleted here
  [null, "a", live("b"), "pull"], // deleted here but edited elsewhere: the edit wins
  ["a", "a", gone("a"), "delete_local"], // deleted elsewhere
  ["b", "a", gone("a"), "push"], // deleted elsewhere but edited here: the edit wins
  [null, "a", gone("a"), "none"],
  ["a", null, live(null), "push"], // a push that didn't finish
  [null, null, null, "none"],
] as const)("local %s, base %s, remote %o → %s", (local, base, remote, action) => {
  expect(decide(local, base, remote)).toBe(action);
});

test("stable JSON ignores key order", () => {
  expect(stable({ b: 1, a: [{ d: null, c: "x" }] })).toBe(stable({ a: [{ c: "x", d: null }], b: 1 }));
  expect(stable({ a: 1 })).not.toBe(stable({ a: 2 }));
});
