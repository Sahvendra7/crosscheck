import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openState } from "./state.js";

describe("state", () => {
  let dir: string;
  let db: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-state-"));
    db = join(dir, "state.db");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("round-trips values", async () => {
    const s = openState(db);
    await s.set("a", { n: 1, list: ["x", "y"] });
    await s.set("b", 42);
    expect(await s.get("a")).toEqual({ n: 1, list: ["x", "y"] });
    expect(await s.get<number>("b")).toBe(42);
    await s.set("b", 43);
    expect(await s.get<number>("b")).toBe(43);
    s.close();
  });

  it("returns undefined for a missing key", async () => {
    const s = openState(db);
    expect(await s.get("nope")).toBeUndefined();
    s.close();
  });

  it("survives close and reopen", async () => {
    const s = openState(db);
    await s.set("k", { v: "persisted" });
    s.close();
    const s2 = openState(db);
    expect(await s2.get("k")).toEqual({ v: "persisted" });
    s2.close();
  });

  it("rejects values that cannot be serialized", async () => {
    const s = openState(db);
    await expect(s.set("u", undefined)).rejects.toThrow(TypeError);
    s.close();
  });
});
