import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { safeUnitId } from "./unit-id.js";

const hash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 8);

describe("safeUnitId", () => {
  it("replaces special characters and appends the raw id's hash", () => {
    const raw = "test:POST /api/admin/teams/{teamId}/2fa";
    expect(safeUnitId(raw)).toBe(`test-POST-api-admin-teams-teamId-2fa-${hash(raw)}`);
    expect(safeUnitId("fix_1.2")).toBe(`fix_1.2-${hash("fix_1.2")}`);
  });

  it("keeps ids that clean to the same text apart", () => {
    const a = safeUnitId("test:a/b");
    const b = safeUnitId("test:a b");
    expect(a.slice(0, -9)).toBe(b.slice(0, -9));
    expect(a).not.toBe(b);
  });

  it("falls back to 'unit' and never yields a git-unsafe or leading-punctuation name", () => {
    expect(safeUnitId("::")).toBe(`unit-${hash("::")}`);
    expect(safeUnitId("../a..b.lock")).toBe(`a.b.lock-${hash("../a..b.lock")}`);
  });

  it("bounds long ids so the session id stays within 128 characters", () => {
    const id = safeUnitId(`test:GET /api/${"segment/".repeat(40)}`);
    expect(`cc-${id}-github-copilot`.length).toBeLessThanOrEqual(128);
    expect(id).toMatch(/[A-Za-z0-9]-[0-9a-f]{8}$/);
  });
});
