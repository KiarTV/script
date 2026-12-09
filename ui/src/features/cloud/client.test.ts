import { expect, test } from "vitest";
import { errText } from "./client";

test("errText reads Supabase's plain error objects, not [object Object]", () => {
  expect(errText({ message: "permission denied for table profiles", code: "42501" })).toBe(
    "permission denied for table profiles",
  );
  expect(errText(new Error("offline"))).toBe("offline");
  expect(errText("timeout")).toBe("timeout");
});
