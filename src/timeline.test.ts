import { describe, expect, it } from "vitest";
import type { LedgerEvent } from "./ledger.js";
import {
  createHeartbeat,
  createTimelinePrinter,
  HEARTBEAT_MS,
  MAX_TEXT,
  renderTimeline,
  timelineLine,
} from "./timeline.js";

const AT = "2026-12-20T17:02:11.456Z";
const RULE = "GET /api/websites/{websiteId}";
const UNIT = `test:${RULE}`;
const HEAD = "1a2b3c4d5e6f";

const lineOf = (event: LedgerEvent): string | undefined => timelineLine(event);

describe("timelineLine", () => {
  it("shows the event's own UTC time, the unit's rule and the fact", () => {
    expect(lineOf({ type: "GATE_VERDICT", at: AT, pr: 71, headSha: HEAD, analyzedSha: HEAD, status: "OK" })).toBe(
      "2026-12-20T17:02:11Z | gate OK on 1a2b3c4d (PR #71)",
    );
    const owned = new Map([[71, UNIT]]);
    const gate: LedgerEvent = { type: "GATE_VERDICT", at: AT, pr: 71, headSha: HEAD, analyzedSha: HEAD, status: "OK" };
    expect(timelineLine(gate, owned)).toBe(`2026-12-20T17:02:11Z ${RULE} | gate OK on 1a2b3c4d (PR #71)`);
  });

  it("marks the aspect of a swap or view-only unit", () => {
    const done: LedgerEvent = { type: "UNIT_DONE", at: AT, unitId: `swap:${RULE}`, detail: { merged: true, pr: 5 } };
    expect(lineOf(done)).toBe(`2026-12-20T17:02:11Z ${RULE} [swap] | done: merged PR #5`);
    expect(lineOf({ ...done, unitId: `view-only:${RULE}` })).toContain(`${RULE} [view-only] |`);
    expect(lineOf({ ...done, unitId: `ex-member:${RULE}` })).toContain(`${RULE} [ex-member] |`);
  });

  // One entry per event type: the table in timeline.ts does not compile without them either.
  const events: [LedgerEvent, string][] = [
    [{ type: "RUN_STARTED", at: AT, runId: "r1", policySha: "s", mode: "stub" }, "run r1 started (stub)"],
    [{ type: "RUN_FINISHED", at: AT, runId: "r1", reason: "queue_empty", counts: {} }, "run finished: queue_empty"],
    [{ type: "RUN_SLEPT", at: AT, until: "2026-12-20T18:00:00.000Z", reason: "all_tiers_cooling_down" }, "sleeping until 2026-12-20T18:00:00Z: all_tiers_cooling_down"],
    [{ type: "WORKTREES_PRUNED", at: AT, removed: ["a", "b"] }, "pruned 2 leftover worktree(s)"],
    [{ type: "WORKFLOW_RESUMED", at: AT, unitId: UNIT, runId: "r", completedSteps: ["a"] }, "resumed after 1 completed step(s)"],
    [{ type: "HANDOFF", at: AT, unitId: UNIT, from: "prober", to: "patcher", summary: "ok" }, "prober -> patcher: ok"],
    [{ type: "UNIT_STARTED", at: AT, unitId: UNIT, attempt: 2 }, "started, attempt 2"],
    [{ type: "UNIT_DONE", at: AT, unitId: UNIT, detail: { alreadyCovered: true, spec: "tests/api/a.spec.ts", title: "t" } }, "done: already covered by tests/api/a.spec.ts :: t"],
    [{ type: "UNIT_DONE", at: AT, unitId: UNIT, detail: { skipped: true, reason: "no route" } }, "done: skipped, no route"],
    [{ type: "UNIT_DONE", at: AT, unitId: UNIT, detail: { held: true, pr: 3, reasons: ["a", "b"] } }, "done: held (PR #3): a; b"],
    [{ type: "UNIT_DONE", at: AT, unitId: UNIT }, "done"],
    [{ type: "UNIT_FAILED", at: AT, unitId: UNIT, reason: "no_test_added" }, "failed: no_test_added"],
    [{ type: "PROBE_RESULT", at: AT, unitId: UNIT, phase: "before", verdict: "breach", detail: { identity: "hostile", status: 200, reason: "leak" } } as LedgerEvent, "probe hostile: HTTP 200, breach (leak)"],
    [{ type: "PROVIDER_SESSION", at: AT, unitId: UNIT, profile: "p", model: "m", sessionId: "s" }, "Tirion session on p (m)"],
    [{ type: "PROVIDER_FALLBACK", at: AT, unitId: UNIT, from: "a", to: "b", reason: "quota" } as LedgerEvent, "provider fallback a -> b: quota"],
    [{ type: "ESCALATED_TO_CLAUDE", at: AT, unitId: UNIT, fromProfile: "p", fromModel: "m", reason: "no_test_added" }, "escalated to Claude from p: no_test_added"],
    [{ type: "ESCALATED_PROVIDER_EXHAUSTED", at: AT, unitId: UNIT, cooldownUntil: {} }, "all providers are exhausted"],
    [{ type: "TEST_RUN", at: AT, unitId: UNIT, command: "c", files: [], newTests: ["x"], passed: [], failed: ["a", "b"], verdict: "fail" }, "test run fail, 1 new test(s), failed: a, b"],
    [{ type: "PR_OPENED", at: AT, unitId: UNIT, number: 71, headSha: HEAD }, "opened PR #71 at 1a2b3c4d"],
    [{ type: "REVIEW_VERDICT", at: AT, unitId: UNIT, pr: 71, headSha: HEAD, verdict: "hold", reasons: ["weak"], model: "m" }, "review hold on 1a2b3c4d (PR #71): weak"],
    [{ type: "REVIEW_VERDICT", at: AT, unitId: UNIT, pr: 71, headSha: HEAD, verdict: "approve", reasons: [], model: "m" }, "review approve on 1a2b3c4d (PR #71)"],
    [{ type: "MERGED", at: AT, unitId: UNIT, pr: 71, mergeSha: "abcdef0123456" } as LedgerEvent, "merged PR #71 as abcdef01"],
    [{ type: "SONAR_RED_SEEDED", at: AT, unitId: UNIT, branch: "b", headSha: HEAD, file: "f" }, "seeded a Sonar bug (demo) at 1a2b3c4d"],
    [{ type: "SONAR_FIXUP_STARTED", at: AT, unitId: UNIT, pr: 71, fromSha: HEAD, conditions: [], issues: [] }, "Sonar fix-up started on 1a2b3c4d (PR #71)"],
    [{ type: "SONAR_FIXUP_PUSHED", at: AT, unitId: UNIT, pr: 71, fromSha: HEAD, headSha: "ffffffff00" }, "Sonar fix-up pushed ffffffff (PR #71)"],
    [{ type: "SONAR_FIXUP_PASSED", at: AT, unitId: UNIT, pr: 71, fromSha: HEAD, headSha: "ffffffff00" }, "Sonar fix-up passed at ffffffff (PR #71)"],
    [{ type: "SONAR_FIXUP_FAILED", at: AT, unitId: UNIT, pr: 71, fromSha: HEAD, reason: "still red" }, "Sonar fix-up failed (PR #71): still red"],
    [{ type: "LESSONS_RECALLED", at: AT, unitId: UNIT, lessonUnitIds: ["a", "b", "c"], results: ["failure", "success", "failure"] }, "recalled 3 lesson(s), 2 from failures"],
    [{ type: "LESSONS_RECALLED", at: AT, unitId: UNIT, lessonUnitIds: ["a"] }, "recalled 1 lesson(s), 0 from failures"],
    [{ type: "LESSON_ERROR", at: AT, unitId: UNIT, error: "disk full" }, "lessons memory error: disk full"],
    [{ type: "NEEDS_YOU", at: AT, unitId: UNIT, reason: "PR held" }, "needs you: PR held"],
    [
      { type: "SPEND_RECORDED", at: AT, unitId: UNIT, profile: "claude_code", model: "claude-sonnet-5-5", usage: { inputTokens: 118115, outputTokens: 5561, totalTokens: 123676, usd: 0.16 } },
      "Tirion used 118115 in / 5561 out tokens on claude_code (claude-sonnet-5-5), about $0.16",
    ],
    [
      { type: "SPEND_RECORDED", at: AT, unitId: UNIT, profile: "p", model: "m", usage: { inputTokens: 5, outputTokens: 1, totalTokens: 6 } },
      "Tirion used 5 in / 1 out tokens on p (m)",
    ],
  ];

  it.each(events)("words %j", (event, fact) => {
    expect(lineOf(event)).toMatch(/^2026-12-20T17:02:11Z /);
    expect(lineOf(event)?.split(" | ").slice(1).join(" | ")).toBe(fact);
  });

  it("words the lesson and the certificate", () => {
    const lesson = { at: AT, unitId: UNIT, ruleId: RULE, kind: "test", resource: "website", outcome: "merged", files: [], text: "merged: new test." } as const;
    expect(lineOf({ type: "LESSON_RECORDED", at: AT, unitId: UNIT, lesson })).toContain("| lesson: merged: new test.");
    const certificate = { unitId: UNIT, ruleId: RULE, kind: "test", after: "pass", ok: true } as never;
    expect(lineOf({ type: "CERTIFICATE", at: AT, unitId: UNIT, pr: 71, certificate } as LedgerEvent)).toContain("| certificate ok (PR #71)");
  });

  it("leaves a queued unit out of the timeline", () => {
    expect(lineOf({ type: "UNIT_QUEUED", at: AT, unitId: UNIT })).toBeUndefined();
  });

  it("cuts outside text to one clean line of at most 160 characters", () => {
    const reason = `first\nsecond\u0007 \u202e${"x".repeat(400)}`;
    const line = lineOf({ type: "UNIT_FAILED", at: AT, unitId: UNIT, reason }) ?? "";
    expect(line).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    const fact = line.split(" | ")[1] ?? "";
    expect(fact.startsWith("failed: first second xxx")).toBe(true);
    expect(fact.length - "failed: ".length).toBeLessThanOrEqual(MAX_TEXT);
    expect(lineOf({ type: "UNIT_FAILED", at: AT, unitId: `test:a\nb${"y".repeat(300)}`, reason: "r" })).not.toContain("\n");
  });

  it("keeps a time it cannot read as it is", () => {
    expect(lineOf({ type: "NEEDS_YOU", at: "yesterday", unitId: UNIT, reason: "r" })).toContain("yesterday");
  });
});

describe("renderTimeline", () => {
  it("summarises the queued units as one count and names the unit of a PR-only event", () => {
    const events: LedgerEvent[] = [
      { type: "UNIT_QUEUED", at: AT, unitId: "test:a" },
      { type: "UNIT_QUEUED", at: AT, unitId: "test:b" },
      { type: "PR_OPENED", at: AT, unitId: "test:a", number: 9, headSha: HEAD },
      { type: "GATE_VERDICT", at: AT, pr: 9, headSha: HEAD, analyzedSha: HEAD, status: "OK" },
    ];
    expect(renderTimeline(events)).toEqual([
      "2026-12-20T17:02:11Z | 2 unit(s) queued",
      "2026-12-20T17:02:11Z a | opened PR #9 at 1a2b3c4d",
      "2026-12-20T17:02:11Z a | gate OK on 1a2b3c4d (PR #9)",
    ]);
    expect(renderTimeline([])).toEqual([]);
  });
});

describe("createTimelinePrinter", () => {
  it("prints each event as it comes and nothing for noise", () => {
    const lines: string[] = [];
    const printer = createTimelinePrinter((line) => lines.push(line));
    printer.print({ type: "UNIT_QUEUED", at: AT, unitId: "test:a" });
    printer.remember({ type: "PR_OPENED", at: AT, unitId: "test:a", number: 4, headSha: HEAD });
    printer.print({ type: "MERGED", at: AT, pr: 4, mergeSha: "abcdef0123", unitId: "test:a" } as LedgerEvent);
    expect(lines).toEqual(["2026-12-20T17:02:11Z a | merged PR #4 as abcdef01"]);
  });
});

describe("createHeartbeat", () => {
  it("speaks at most once per interval, only after a long wait, and says how long", () => {
    let clock = 0;
    const lines: string[] = [];
    const heartbeat = createHeartbeat({ log: (line) => lines.push(line), now: () => clock });
    heartbeat.beat();
    heartbeat.enter("test:a", "gatekeeper");
    clock = HEARTBEAT_MS;
    heartbeat.beat();
    expect(lines).toEqual([]);
    clock = 7 * 60_000;
    heartbeat.beat();
    heartbeat.beat();
    expect(lines).toEqual(["still waiting: test:a at gatekeeper, 7m"]);
    clock = 7 * 60_000 + HEARTBEAT_MS;
    heartbeat.beat();
    expect(lines).toHaveLength(1);
    clock += 1;
    heartbeat.beat();
    expect(lines).toEqual(["still waiting: test:a at gatekeeper, 7m", "still waiting: test:a at gatekeeper, 12m"]);
    heartbeat.leave();
    clock += 10 * HEARTBEAT_MS;
    heartbeat.beat();
    expect(lines).toHaveLength(2);
  });
});
