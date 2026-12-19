import { describe, expect, it } from "vitest";
import { compareCodePoints } from "./compare.js";

describe("compareCodePoints", () => {
  it("returns -1, 0 or 1", () => {
    expect(compareCodePoints("a", "b")).toBe(-1);
    expect(compareCodePoints("b", "a")).toBe(1);
    expect(compareCodePoints("a", "a")).toBe(0);
  });

  it("orders by code point, not by locale, matching the default sort", () => {
    const keys = ["é", "a", "B", "ab", "", "Z"];
    expect([...keys].sort(compareCodePoints)).toEqual(["", "B", "Z", "a", "ab", "é"]);
    expect([...keys].sort(compareCodePoints)).toEqual([...keys].sort());
  });
});
