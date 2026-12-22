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

  const gate = (pr: number, headSha: string): LedgerEvent => ({
    type: "GATE_VERDICT", at: AT, pr, headSha, analyzedSha: headSha, status: "OK",
  });
  const cert = (pr: number, headSha: string, ok = true): LedgerEvent => ({
    type: "CERTIFICATE", at: AT, unitId: "u1", pr, headSha,
    certificate: { unitId: "u1", ruleId: "r", kind: "test", after: "pass", lockedFiles: [], ok },
  });
  const merged: LedgerEvent = { type: "MERGED", at: AT, unitId: "u1", pr: 5, mergeSha: "m" };

  it("accepts a merge after a Sonar fix-up: red first head, certificate and verdict for the final one", () => {
    const red: LedgerEvent = { type: "GATE_VERDICT", at: AT, pr: 5, headSha: "a", analyzedSha: "a", status: "ERROR" };
    const step = { at: AT, unitId: "u1", pr: 5, fromSha: "a" };
    seed([
      { type: "PR_OPENED", at: AT, unitId: "u1", number: 5, headSha: "a" },
      red,
      { type: "SONAR_FIXUP_STARTED", ...step, conditions: [], issues: [] },
      { type: "SONAR_FIXUP_PUSHED", ...step, headSha: "b" },
      gate(5, "b"),
      { type: "SONAR_FIXUP_PASSED", ...step, headSha: "b" },
      cert(5, "b"),
      merged,
    ]);
    expect(verifyRun(db)).toMatchObject({ ok: true, duplicatePrs: [], uncertifiedMerges: [] });
  });

  it("accepts a merge with an earlier ok certificate for the gated head", () => {
    seed([gate(5, "a"), cert(5, "a"), merged]);
    expect(verifyRun(db)).toMatchObject({ ok: true, uncertifiedMerges: [] });
  });

  it.each<[string, LedgerEvent[]]>([
    ["no certificate", [gate(5, "a"), merged]],
    ["a certificate with ok: false", [gate(5, "a"), cert(5, "a", false), merged]],
    ["a later refusal after an ok certificate", [gate(5, "a"), cert(5, "a"), cert(5, "a", false), merged]],
    ["a certificate only after the merge", [gate(5, "a"), merged, cert(5, "a")]],
    ["a certificate for another PR", [gate(5, "a"), cert(6, "a"), merged]],
    ["a certificate for another head SHA", [gate(5, "a"), cert(5, "b"), merged]],
    ["no gate verdict", [cert(5, "a"), merged]],
  ])("fails on a merge with %s", (_name, events) => {
    seed(events);
    expect(verifyRun(db)).toMatchObject({ ok: false, uncertifiedMerges: ["PR #5"] });
  });

  const omega: LedgerEvent = { type: "RUN_STARTED", at: AT, runId: "r", workflow: "omega" };
  const review = (headSha: string, verdict: "approve" | "hold" = "approve"): LedgerEvent => ({
    type: "REVIEW_VERDICT", at: AT, unitId: "u1", pr: 5, headSha, verdict, reasons: [], model: "m",
  });

  it("accepts an Omega run's merge with an earlier approval of the gated head", () => {
    seed([omega, gate(5, "a"), review("a"), cert(5, "a"), merged]);
    expect(verifyRun(db)).toMatchObject({ ok: true, unreviewedMerges: [] });
  });

  it.each<[string, LedgerEvent[]]>([
    ["no review", [gate(5, "a"), cert(5, "a"), merged]],
    ["a hold", [gate(5, "a"), review("a", "hold"), cert(5, "a"), merged]],
    ["a later hold after an approval", [gate(5, "a"), review("a"), review("a", "hold"), cert(5, "a"), merged]],
    ["an approval of another head", [gate(5, "a"), review("b"), cert(5, "a"), merged]],
    ["an approval only after the merge", [gate(5, "a"), cert(5, "a"), merged, review("a")]],
  ])("fails on an Omega run's merge with %s", (_name, events) => {
    seed([omega, ...events]);
    expect(verifyRun(db)).toMatchObject({ ok: false, unreviewedMerges: ["PR #5"] });
  });

  it("still verifies an older ledger, and merges made before the first Omega run", () => {
    seed([{ type: "RUN_STARTED", at: AT, runId: "old" }, gate(5, "a"), cert(5, "a"), merged, omega]);
    expect(verifyRun(db)).toMatchObject({ ok: true, unreviewedMerges: [] });
  });

  it("ignores spend and measures, and verifies a ledger without them alike", () => {
    const spend: LedgerEvent = {
      type: "SPEND_RECORDED", at: AT, unitId: "u1", profile: "p", model: "m",
      usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3, usd: 0.1 },
    };
    const measured: LedgerEvent = { ...gate(5, "a"), measures: { new_security_rating: "1.0" } } as LedgerEvent;
    const finished: LedgerEvent = {
      type: "RUN_FINISHED", at: AT, runId: "r", spend: { inputTokens: 1, outputTokens: 2, totalTokens: 3, usd: 0.1 },
    };
    seed([spend, measured, cert(5, "a"), merged, finished]);
    expect(verifyRun(db)).toMatchObject({ ok: true, uncertifiedMerges: [] });
  });

  it("accepts an empty ledger", () => {
    expect(verifyRun(db)).toEqual({
      ok: true,
      chain: { ok: true, checked: 0 },
      duplicatePrs: [],
      duplicateMerges: [],
      uncertifiedMerges: [],
      unreviewedMerges: [],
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
      gate(5, "a"),
      cert(5, "a"),
      merged,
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
