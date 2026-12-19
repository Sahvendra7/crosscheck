import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLedger, type LedgerEvent } from "./ledger.js";
import { verifyRun } from "./verify.js";

const AT = "2026-01-01T00:00:00.000Z";

describe("verifyRun", () => {
  let dir: string;
  let db: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-verify-"));
    db = join(dir, "x.db");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function seed(events: LedgerEvent[]): void {
    const ledger = openLedger(db);
    for (const e of events) ledger.append(e);
    ledger.close();
  }

  it("accepts an empty ledger", () => {
    expect(verifyRun(db)).toEqual({
      ok: true,
      chain: { ok: true, checked: 0 },
      duplicatePrs: [],
      duplicateMerges: [],
      unitsQueued: 0,
      unitsDone: 0,
      unitsFailed: 0,
      fallbacks: 0,
      escalations: 0,
    });
  });

  it("counts units, fallbacks and escalations", () => {
    seed([
      { type: "UNIT_QUEUED", at: AT, unitId: "u1" },
      { type: "UNIT_QUEUED", at: AT, unitId: "u2" },
      { type: "UNIT_QUEUED", at: AT, unitId: "u3" },
      { type: "UNIT_STARTED", at: AT, unitId: "u1" },
      { type: "UNIT_DONE", at: AT, unitId: "u1" },
      { type: "UNIT_FAILED", at: AT, unitId: "u2", reason: "x" },
      { type: "PR_OPENED", at: AT, unitId: "u1", number: 5, headSha: "a" },
      { type: "MERGED", at: AT, unitId: "u1", pr: 5, mergeSha: "m" },
      { type: "PROVIDER_FALLBACK", at: AT, unitId: "u1", from: "a", to: "b", reason: "r" },
      { type: "PROVIDER_FALLBACK", at: AT, unitId: "u2", from: "b", to: null, reason: "r" },
      { type: "ESCALATED_PROVIDER_EXHAUSTED", at: AT, unitId: "u2", cooldownUntil: {} },
    ]);
    expect(verifyRun(db)).toMatchObject({
      ok: true,
      unitsQueued: 3,
      unitsDone: 1,
      unitsFailed: 1,
      fallbacks: 2,
      escalations: 1,
      duplicatePrs: [],
      duplicateMerges: [],
    });
  });

  it("detects a second PR for a unit", () => {
    seed([
      { type: "PR_OPENED", at: AT, unitId: "u1", number: 5, headSha: "a" },
      { type: "PR_OPENED", at: AT, unitId: "u1", number: 6, headSha: "b" },
      { type: "PR_OPENED", at: AT, unitId: "u2", number: 7, headSha: "c" },
    ]);
    expect(verifyRun(db)).toMatchObject({ ok: false, duplicatePrs: ["u1"], duplicateMerges: [] });
  });

  it("detects a unit merged twice and a PR merged for two units", () => {
    seed([
      { type: "MERGED", at: AT, unitId: "u1", pr: 5, mergeSha: "m1" },
      { type: "MERGED", at: AT, unitId: "u1", pr: 6, mergeSha: "m2" },
      { type: "MERGED", at: AT, unitId: "u2", pr: 5, mergeSha: "m3" },
    ]);
    const res = verifyRun(db);
    expect(res.ok).toBe(false);
    expect(res.duplicateMerges).toEqual(["PR #5", "u1"]);
  });

  it("fails on a broken hash chain even with no duplicates", () => {
    seed([
      { type: "UNIT_QUEUED", at: AT, unitId: "u1" },
      { type: "UNIT_QUEUED", at: AT, unitId: "u2" },
    ]);
    const raw = new DatabaseSync(db);
    raw.prepare("UPDATE cc_ledger SET event = ? WHERE seq = 0").run(
      JSON.stringify({ type: "UNIT_QUEUED", at: AT, unitId: "tampered" }),
    );
    raw.close();
    const res = verifyRun(db);
    expect(res.ok).toBe(false);
    expect(res.chain).toMatchObject({ ok: false, brokenAt: 0, reason: "content_hash_mismatch" });
  });
});
