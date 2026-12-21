import { describe, expect, it } from "vitest";
import { trimTrailing } from "./trim.js";

describe("trimTrailing", () => {
  it("strips only the trailing run of the character", () => {
    expect(trimTrailing("", "/")).toBe("");
    expect(trimTrailing("///", "/")).toBe("");
    expect(trimTrailing("a//", "/")).toBe("a");
    expect(trimTrailing("//a//b", "/")).toBe("//a//b");
    expect(trimTrailing("http://localhost:3100/", "/")).toBe("http://localhost:3100");
    expect(trimTrailing("a/ ", "/")).toBe("a/ ");
    expect(trimTrailing("done...", ".")).toBe("done");
    expect(trimTrailing("v1.2", ".")).toBe("v1.2");
  });
});
