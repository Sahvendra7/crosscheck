import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLedger, type LedgerEvent } from "./ledger.js";
import { renderMorningReport } from "./report.js";

const at = (m: number): string => new Date(Date.UTC(2026, 0, 1, 2, m)).toISOString();

describe("renderMorningReport", () => {
  let dir: string;
  let db: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-report-"));
    db = join(dir, "x.db");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function seed(events: LedgerEvent[]): void {
    const ledger = openLedger(db);
    for (const e of events) ledger.append(e);
    ledger.close();
  }

  it("renders a ledger with spend and measures, and one without, alike", () => {
    const base: LedgerEvent[] = [
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "PROVIDER_SESSION", at: at(1), unitId: "test:GET /a", profile: "p", model: "m", sessionId: "s" },
      { type: "GATE_VERDICT", at: at(2), pr: 3, headSha: "abc123", analyzedSha: "abc123", status: "OK" },
      { type: "RUN_FINISHED", at: at(3), runId: "r1", reason: "queue_empty" },
    ];
    seed(base);
    const plain = renderMorningReport(db);
    rmSync(db);
    seed([
      base[0] as LedgerEvent,
      base[1] as LedgerEvent,
      { type: "SPEND_RECORDED", at: at(1), unitId: "test:GET /a", profile: "p", model: "m", usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } },
      { ...(base[2] as LedgerEvent), measures: { new_coverage: "90.0" } } as LedgerEvent,
      { ...(base[3] as LedgerEvent), spend: { inputTokens: 1, outputTokens: 2, totalTokens: 3, usd: 0 } } as LedgerEvent,
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("hash chain intact");
    expect(md).toContain("queue_empty");
    expect(plain).toContain("hash chain intact");
  });

  it("says so when nothing has run", () => {
    const md = renderMorningReport(db);
    expect(md).toContain("# CrossCheck Morning Report");
    expect(md).toContain("No run has started.");
    expect(md).toContain("Nothing needs you.");
    expect(md).toContain("OK: 0 events, hash chain intact");
  });

  it("lists units that were already covered under their own heading, and counts failure lessons", () => {
    const lesson = { at: at(1), unitId: "u", ruleId: "r", kind: "test", resource: "w", outcome: "failed", files: [], text: "u failed: x." } as const;
    seed([
      { type: "UNIT_DONE", at: at(1), unitId: "swap:GET /a", detail: { alreadyCovered: true, spec: "tests/api/a.spec.ts", title: "swap is refused" } },
      { type: "LESSON_RECORDED", at: at(1), unitId: "u", lesson },
      { type: "LESSONS_RECALLED", at: at(2), unitId: "v", lessonUnitIds: ["u"], results: ["failure"] },
      { type: "LESSONS_RECALLED", at: at(3), unitId: "w", lessonUnitIds: ["u"], results: ["success"] },
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("## Already covered (1)");
    expect(md).toContain("tests/api/a.spec.ts");
    expect(md).toContain("swap is refused");
    expect(md).toContain("Prompts that received lessons: 2\nPrompts that received a failure lesson: 1");
  });

  it("shows the reviews, the handoffs and the resumed workflows", () => {
    const review = { type: "REVIEW_VERDICT" as const, at: at(1), model: "m" };
    seed([
      { ...review, unitId: "u1", pr: 7, headSha: "a1a1a1a1a1", verdict: "approve", reasons: [] },
      { ...review, unitId: "u2", pr: 8, headSha: "b2b2b2b2b2", verdict: "hold", reasons: ["weak", "skipped"] },
      { type: "HANDOFF", at: at(1), unitId: "u1", from: "prober", to: "patcher", summary: "probe before: pass" },
      { type: "WORKFLOW_RESUMED", at: at(2), unitId: "u2", runId: "w1", completedSteps: ["input", "patcher"] },
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("## Reviews (1 approved, 1 held)");
    expect(md).toContain("- #7 for `u1` at `a1a1a1a1`: approve\n");
    expect(md).toContain("- #8 for `u2` at `b2b2b2b2`: hold (weak; skipped)");
    expect(md).toContain("- Handoffs: 1\n- Resumed workflows: 1\n  - `u2`: 2 completed step(s) kept");
  });

  it("renders fallbacks, merges, breaches and Needs-you from a seeded ledger", () => {
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "UNIT_QUEUED", at: at(0), unitId: "test:GET /a" },
      { type: "UNIT_QUEUED", at: at(0), unitId: "test:GET /b" },
      {
        type: "PROBE_RESULT",
        at: at(1),
        unitId: "test:GET /a",
        verdict: "breach",
        detail: { ruleId: "GET /a", identity: "hostile", status: 200, reason: "deny_allowed" },
      },
      {
        type: "PROBE_RESULT",
        at: at(1),
        unitId: "test:GET /a",
        verdict: "breach",
        detail: { ruleId: "GET /a", identity: "hostile", status: 200, reason: "deny_allowed" },
      },
      { type: "PROBE_RESULT", at: at(1), unitId: "test:GET /b", verdict: "breach" },
      { type: "PROBE_RESULT", at: at(1), unitId: "test:GET /b", verdict: "pass" },
      { type: "PROVIDER_FALLBACK", at: at(2), unitId: "test:GET /a", from: "claude_code", to: "github-copilot", reason: "exit 1: rate limit" },
      { type: "PROVIDER_FALLBACK", at: at(3), unitId: "test:GET /b", from: "google", to: null, reason: "exit 75" },
      {
        type: "ESCALATED_PROVIDER_EXHAUSTED",
        at: at(3),
        unitId: "test:GET /b",
        cooldownUntil: { google: Date.UTC(2026, 0, 1, 4), claude_code: Date.UTC(2026, 0, 1, 3) },
      },
      { type: "PR_OPENED", at: at(4), unitId: "test:GET /a", number: 12, headSha: "abc123" },
      { type: "PR_OPENED", at: at(4), unitId: "test:GET /b", number: 13, headSha: "def456" },
      { type: "GATE_VERDICT", at: at(5), pr: 12, headSha: "abc123", analyzedSha: "abc123", status: "OK" },
      { type: "MERGED", at: at(6), unitId: "test:GET /a", pr: 12, mergeSha: "feed01" },
      { type: "UNIT_DONE", at: at(6), unitId: "test:GET /a" },
      { type: "UNIT_FAILED", at: at(7), unitId: "test:GET /b", reason: "gate_timeout" },
      { type: "NEEDS_YOU", at: at(7), unitId: "test:GET /b", reason: "Sign in again: claude auth login" },
      { type: "RUN_FINISHED", at: at(8), runId: "r1", reason: "queue_empty" },
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("Started: " + at(0));
    expect(md).toContain("Finished: " + at(8) + " (queue_empty)");
    expect(md).toContain("- Queued: 2");
    expect(md).toContain("- Done: 1");
    expect(md).toContain("- Failed: 1");
    expect(md).toContain("`test:GET /b`: gate_timeout");
    expect(md).toContain("## Breaches found (2)");
    expect(md).toContain("`GET /a` as hostile: status 200 (deny_allowed)");
    expect(md).toContain("`test:GET /b` as ?: status ?");
    expect(md).toContain("## PRs opened (2)");
    expect(md).toContain("#12 for `test:GET /a` at `abc123`, gate OK");
    expect(md).toContain("#13 for `test:GET /b` at `def456`\n");
    expect(md).toContain("## PRs merged (1)");
    expect(md).toContain("#12 for `test:GET /a`, merge commit `feed01`, no certificate recorded\n");
    expect(md).toContain("## Provider fallbacks (2)");
    expect(md).toContain("`claude_code` -> `github-copilot` on `test:GET /a`: exit 1: rate limit");
    expect(md).toContain("`google` -> none on `test:GET /b`: exit 75");
    expect(md).toContain("## Escalations: providers exhausted (1)");
    expect(md).toContain("claude_code until 2026-01-01T03:00:00.000Z, google until 2026-01-01T04:00:00.000Z");
    // A breach comes first in Needs you, ahead of the items Tirion asked for.
    expect(md).toContain("## Needs you\n\n- **Breach found:** `GET /a` as hostile");
    expect(md).toContain("- `test:GET /b`: Sign in again: claude auth login\n");
    expect(md).toContain("OK: 18 events, hash chain intact");
  });

  it("lists escalations to Claude and the periods slept", () => {
    seed([
      {
        type: "ESCALATED_TO_CLAUDE",
        at: at(1),
        unitId: "u1",
        fromProfile: "github-copilot",
        fromModel: "gpt-4.1",
        reason: "no_test_added",
      },
      { type: "RUN_SLEPT", at: at(2), until: at(62), reason: "all_tiers_cooling_down" },
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("## Escalated to Claude (1)");
    expect(md).toContain(`- ${at(1)}: \`u1\` from \`github-copilot\` (\`gpt-4.1\`): no_test_added`);
    expect(md).toContain("## Slept through cooldowns (1)");
    expect(md).toContain(`- ${at(2)} until ${at(62)}: all_tiers_cooling_down`);
  });

  it("notes a run that never finished", () => {
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "RUN_FINISHED", at: at(1), runId: "r1" },
      { type: "RUN_STARTED", at: at(2), runId: "r2" },
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("Finished: not recorded");
    expect(md).toContain("Runs: 2 started, 1 finished");
    expect(md).toContain("The last run did not finish.");
    expect(md).toContain("- 1 run started but never finished, so the crew probably crashed or was stopped.");
  });

  it("opens with a headline whose parts add up to the units, then the summary sections, then the details", () => {
    const opened = (unitId: string, number: number, kind: "test" | "fix"): LedgerEvent => ({
      type: "PR_OPENED", at: at(1), unitId, number, headSha: "h", kind,
    });
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      ...["a", "b", "c", "d", "e", "f", "g"].map((unitId): LedgerEvent => ({ type: "UNIT_QUEUED", at: at(0), unitId })),
      opened("a", 1, "test"),
      opened("b", 2, "fix"),
      opened("e", 3, "test"),
      { type: "MERGED", at: at(2), unitId: "a", pr: 1, mergeSha: "m1" },
      { type: "UNIT_DONE", at: at(2), unitId: "a" },
      { type: "MERGED", at: at(2), unitId: "b", pr: 2, mergeSha: "m2" },
      { type: "UNIT_DONE", at: at(2), unitId: "c", detail: { alreadyCovered: true, spec: "s", title: "t" } },
      { type: "UNIT_DONE", at: at(2), unitId: "d", detail: { skipped: true, reason: "no parent id" } },
      { type: "UNIT_DONE", at: at(2), unitId: "e", detail: { held: true, reasons: ["reviewer held: weak test"] } },
      { type: "UNIT_FAILED", at: at(2), unitId: "f", reason: "untrusted_node_modules" },
      { type: "NEEDS_YOU", at: at(2), unitId: "e", reason: "test PR #3 held" },
      { type: "RUN_FINISHED", at: at(125), runId: "r1", reason: "queue_empty" },
    ]);
    const md = renderMorningReport(db);
    const headline =
      "2 of 7 jobs ended in a merged pull request, 1 were already covered by an existing test, 1 could not be checked, " +
      "1 held for review, 1 failed, and 1 not finished. 1 item needs you. The crew ran for 2 hours 5 minutes and finished because the queue was empty.";
    expect(md.startsWith(`# CrossCheck Morning Report\n\n${headline}\n\n## Needs you\n\n- \`e\`: test PR #3 held (pull request #3)\n\n`)).toBe(true);
    expect(md).not.toContain("is open and not merged");
    expect(md).not.toContain("Pull request #1");
    expect(md).toContain("- 1 job stopped because the reviewer held the pull request: `e`.\n");
    expect(md).toContain("- 1 job stopped because Tirion created a node_modules folder");
    expect(md).toContain("- Merged: 2 pull requests (1 test, 1 fix)\n- Already covered by an existing test: 1\n");
    expect(md).toContain("## Not checked\n\n- 1 job could not be checked because no parent id: `d`.\n");
    expect(md).not.toContain("skipped");
    expect(md).toContain("- Reviewer: 0 approved, 0 held\n");
    expect(md.indexOf("## What went wrong")).toBeLessThan(md.indexOf("## Not checked"));
    expect(md.indexOf("## Not checked")).toBeLessThan(md.indexOf("## What the crew delivered"));
    expect(md.indexOf("## What the crew delivered")).toBeLessThan(md.indexOf("## Details\n\n## Run window"));
    expect(md.indexOf("## Details")).toBeLessThan(md.indexOf("## Units"));
  });

  it("leaves zero counts out of the headline and keeps skipped jobs apart from covered ones", () => {
    const done = (unitId: string, detail: Record<string, unknown>): LedgerEvent => ({ type: "UNIT_DONE", at: at(1), unitId, detail });
    seed([
      ...["a", "b", "c"].map((unitId): LedgerEvent => ({ type: "UNIT_QUEUED", at: at(0), unitId })),
      done("a", { skipped: true, reason: "path needs ids the seed does not provide: replayId" }),
      done("b", { skipped: true, reason: "path needs ids the seed does not provide: replayId" }),
      done("c", { skipped: true, reason: "no ex-member identity was seeded" }),
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("0 of 3 jobs ended in a merged pull request and 3 could not be checked.");
    expect(md).not.toContain("already covered by an existing test,");
    expect(md).toContain("- 2 jobs could not be checked because the crew has no replayId to test with: `a`, `b`.\n");
    expect(md).toContain("- 1 job could not be checked because the crew has no ex-member user to test with: `c`.\n");
    expect(md).not.toContain("the seed does not provide");
  });

  it("lists one Needs you entry per unit: its last reason, cleaned, with its open pull request", () => {
    const opened = (unitId: string, number: number): LedgerEvent => ({ type: "PR_OPENED", at: at(1), unitId, number, headSha: "h" });
    const needs = (unitId: string, reason: string): LedgerEvent => ({ type: "NEEDS_YOU", at: at(2), unitId, reason });
    seed([
      ...["p", "q", "r", "s"].map((unitId): LedgerEvent => ({ type: "UNIT_QUEUED", at: at(0), unitId })),
      opened("p", 4),
      opened("r", 5),
      opened("s", 6),
      needs("p", "first reason"),
      needs("p", "x".repeat(250)),
      needs("p", "look in /Users/me/My Project/a.ts please " + "y".repeat(250)),
      needs("q", "no pull request here"),
      needs("q", "still none"),
      { type: "MERGED", at: at(3), unitId: "s", pr: 6, mergeSha: "m" },
      { type: "UNIT_DONE", at: at(3), unitId: "s" },
    ]);
    const md = renderMorningReport(db);
    const section = md.slice(md.indexOf("## Needs you"), md.indexOf("## What went wrong"));
    const lines = section.split("\n").filter((l) => l.startsWith("- "));
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("- `p`: look in <path> please " + "y".repeat(200 - "look in <path> please ".length - 1) + "… (pull request #4)");
    expect(lines[1]).toBe("- `q`: still none");
    expect(lines[2]).toBe("- Pull request #5 for `r` at `h` is open and not merged");
    expect(md).not.toContain("first reason");
    expect(md).toContain("3 items need you.");
  });

  it("groups failures by plain cause, cleans other reasons and cuts the Units lines", () => {
    const fail = (unitId: string, reason: string): LedgerEvent => ({ type: "UNIT_FAILED", at: at(1), unitId, reason });
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "RUN_STARTED", at: at(1), runId: "r2" },
      { type: "RUN_FINISHED", at: at(2), runId: "r2" },
      { type: "PROVIDER_FALLBACK", at: at(1), unitId: "a", from: "x", to: "y", reason: "r" },
      { type: "PROVIDER_FALLBACK", at: at(1), unitId: "a", from: "y", to: null, reason: "r" },
      fail("a", "untrusted_node_modules"),
      fail("b", "untrusted_node_modules"),
      fail("c", "untrusted_node_modules"),
      fail("d", "no_test_added"),
      fail("e", "no_changes: tirion produced no edits"),
      fail("f", "generated_test_failed: playwright exited 1"),
      fail("g", "exit 1: stderr: because the model did not produce a usable result after retrying"),
      fail("h", "exit 143: timeout or termination"),
      fail("i", "locked_file_changed: package.json"),
      fail("j", "gate_timeout"),
      fail("k", "sonar fix-up failed: gate ERROR"),
      fail("x", "boom in /Users/me/My Project/src/x.ts failed"),
      fail("y", "z".repeat(300)),
      fail("z", ""),
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain(
      "- 3 jobs stopped because Tirion created a node_modules folder, which could hide a fake test runner, so the crew refused to run the tests: `a`, `b`, `c`.\n",
    );
    for (const cause of [
      "Tirion added no new test: `d`",
      "Tirion changed nothing: `e`",
      "the test Tirion wrote failed its own run: `f`",
      "the model gave no usable result: `g`",
      "the job ran out of time: `h`",
      "Tirion changed a locked file: `i`",
      "the Sonar quality check failed or timed out: `j`, `k`",
    ]) {
      expect(md).toContain("stopped because " + cause);
    }
    expect(md).toContain("- 3 jobs stopped for another reason:\n  - `x`: boom in <path> failed\n");
    expect(md).toContain("  - `y`: " + "z".repeat(119) + "…\n  - `z`: no reason recorded\n");
    expect(md).toContain("- The crew fell back to another provider 2 times.");
    expect(md).toContain("- 1 run started but never finished");
    expect(md).not.toContain("Nothing went wrong.");
    const units = md.split("\n").filter((l) => l.startsWith("  - `y`: "));
    expect(units.map((l) => l.length)).toEqual(["  - `y`: ".length + 120, "  - `y`: ".length + 200]);
    expect(md).not.toContain("/Users/me");
  });

  it("hides machine paths, even with spaces in folder names, but keeps API routes readable", () => {
    const fail = (unitId: string, reason: string): LedgerEvent => ({ type: "UNIT_FAILED", at: at(1), unitId, reason });
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      fail("a", "test PR #97 for test:GET /api/websites/{websiteId}/goals/{goalId}/stats held"),
      fail("b", "cannot open ~/Desktop/Night Shift/umami-fork/x held"),
      fail("c", "cannot open /Users/me/My Big Project/src/x.ts held"),
      fail("d", "see /tmp/out.log then GET /api/teams/{teamId}"),
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("  - `a`: test PR #97 for test:GET /api/websites/{websiteId}/goals/{goalId}/stats held\n");
    expect(md).toContain("  - `b`: cannot open <path> held\n");
    expect(md).toContain("  - `c`: cannot open <path> held\n");
    expect(md).toContain("  - `d`: see <path> then GET /api/teams/{teamId}\n");
    for (const left of ["Night", "Shift", "umami-fork", "Big", "Project", "/tmp", "/Users"]) expect(md).not.toContain(left);
  });

  it("says nothing went wrong, and nothing was delivered, on an empty night", () => {
    const md = renderMorningReport(db);
    expect(md).toContain("# CrossCheck Morning Report\n\nNo jobs were queued. Nothing needs you. No run has started.\n");
    expect(md).toContain("## What went wrong\n\nNothing went wrong.\n");
    expect(md).toContain("- Merged: 0 pull requests\n- Already covered by an existing test: 0\n- Reviewer: 0 approved, 0 held\n");
  });

  it("keeps the stub warning above the headline", () => {
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "s1", mode: "stub" },
      { type: "UNIT_QUEUED", at: at(0), unitId: "u" },
    ]);
    const banner =
      "> STUB DRILL: Tirion, the prober, GitHub and Sonar were simulated. Breaches, PR numbers and SHAs below are not real.";
    expect(renderMorningReport(db).startsWith(
      `# CrossCheck Morning Report\n\n${banner}\n\n0 of 1 job ended in a merged pull request and 1 not finished. Nothing needs you. The last run did not finish.\n`,
    )).toBe(true);
  });

  it("prints a finish time without a reason", () => {
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "RUN_FINISHED", at: at(1), runId: "r1" },
    ]);
    expect(renderMorningReport(db)).toContain(`Finished: ${at(1)}\n`);
  });

  it("has no stub banner or tags when every run is live or pre-dates the mode field", () => {
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "RUN_STARTED", at: at(1), runId: "r2", mode: "live" },
      { type: "UNIT_STARTED", at: at(2), unitId: "test:GET /a", runId: "r2" },
      { type: "PR_OPENED", at: at(3), unitId: "test:GET /a", number: 5, headSha: "aa" },
    ]);
    const md = renderMorningReport(db);
    expect(md).not.toContain("STUB");
    expect(md).not.toContain("(stub)");
  });

  it("banners stub runs under the title and tags only their PRs, merges and breaches", () => {
    seed([
      { type: "RUN_STARTED", at: at(0), runId: "live1", mode: "live" },
      { type: "UNIT_STARTED", at: at(0), unitId: "test:GET /live", runId: "live1" },
      { type: "RUN_STARTED", at: at(1), runId: "stub1", mode: "stub" },
      { type: "UNIT_STARTED", at: at(1), unitId: "test:GET /fake", runId: "stub1" },
      {
        type: "PROBE_RESULT",
        at: at(2),
        unitId: "test:GET /fake",
        verdict: "breach",
        detail: { ruleId: "GET /fake", identity: "hostile", status: 200 },
      },
      {
        type: "PROBE_RESULT",
        at: at(2),
        unitId: "test:GET /live",
        verdict: "breach",
        detail: { ruleId: "GET /live", identity: "hostile", status: 200 },
      },
      { type: "PR_OPENED", at: at(3), unitId: "test:GET /fake", number: 7, headSha: "f1" },
      { type: "PR_OPENED", at: at(3), unitId: "test:GET /live", number: 8, headSha: "l1" },
      { type: "MERGED", at: at(4), unitId: "test:GET /fake", pr: 7, mergeSha: "m1" },
      { type: "MERGED", at: at(4), unitId: "test:GET /live", pr: 8, mergeSha: "m2" },
    ]);
    const md = renderMorningReport(db);
    const banner =
      "> STUB DRILL: Tirion, the prober, GitHub and Sonar were simulated. Breaches, PR numbers and SHAs below are not real.";
    expect(md.startsWith(`# CrossCheck Morning Report\n\n${banner}\n`)).toBe(true);
    expect(md).toContain("Stub runs: 1 of 2");
    expect(md).toContain("`GET /fake` as hostile: status 200 (stub)");
    expect(md).toContain("`GET /live` as hostile: status 200\n");
    expect(md).toContain("#7 for `test:GET /fake` at `f1` (stub)");
    expect(md).toContain("#8 for `test:GET /live` at `l1`\n");
    expect(md).toContain("#7 for `test:GET /fake`, merge commit `m1`, no certificate recorded (stub)");
    expect(md).toContain("#8 for `test:GET /live`, merge commit `m2`, no certificate recorded\n");
  });

  it("lists each merged PR's certificate, test-run verdict and new-test count", () => {
    const cert = (pr: number, ok: boolean, newTests?: string[]): LedgerEvent => ({
      type: "CERTIFICATE",
      at: at(1),
      unitId: `u${pr}`,
      pr,
      headSha: "h",
      certificate: {
        unitId: `u${pr}`,
        ruleId: "r",
        kind: "fix",
        after: "pass",
        lockedFiles: [],
        ...(newTests ? { testRun: { command: "c", newTests, verdict: "pass" } } : {}),
        ok,
      },
    });
    seed([
      cert(1, false),
      cert(1, true, ["a", "b"]),
      { type: "MERGED", at: at(2), unitId: "u1", pr: 1, mergeSha: "m1" },
      cert(2, true),
      { type: "MERGED", at: at(2), unitId: "u2", pr: 2, mergeSha: "m2" },
      cert(3, true),
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("#1 for `u1`, merge commit `m1`, certificate ok: true, test run: pass, new tests: 2\n");
    expect(md).toContain("#2 for `u2`, merge commit `m2`, certificate ok: true, test run: none, new tests: 0\n");
    expect(md).not.toContain("#3 for");
  });

  it("says when there were no Sonar fix-ups", () => {
    expect(renderMorningReport(db)).toContain("## Sonar fix-ups (red → green)\n\nNo Sonar fix-ups this run.\n");
  });

  it("lists each fix-up with its heads, rules, outcome and the seeded label", () => {
    const issue = { rule: "ts:S1764", severity: "MAJOR", type: "BUG", message: "m", component: "c", line: 1 };
    const start = (unitId: string, pr: number, issues = [issue, issue]): LedgerEvent => ({
      type: "SONAR_FIXUP_STARTED", at: at(1), unitId, pr, fromSha: "1111111111", conditions: [], issues,
    });
    seed([
      { type: "SONAR_RED_SEEDED", at: at(0), unitId: "u1", branch: "b", headSha: "1111111111", file: "f" },
      { type: "PR_OPENED", at: at(0), unitId: "u1", number: 5, headSha: "1111111111" },
      start("u1", 5),
      { type: "SONAR_FIXUP_PUSHED", at: at(2), unitId: "u1", pr: 5, fromSha: "1111111111", headSha: "2222222222" },
      { type: "SONAR_FIXUP_PASSED", at: at(3), unitId: "u1", pr: 5, fromSha: "1111111111", headSha: "2222222222" },
      start("u2", 6, []),
      { type: "SONAR_FIXUP_FAILED", at: at(4), unitId: "u2", pr: 6, fromSha: "1111111111", reason: "gate ERROR\non x" },
      start("u3", 7),
    ]);
    const md = renderMorningReport(db);
    expect(md).toContain("- sonarFixups: 3\n- sonarFixupsPassed: 1\n");
    expect(md).toContain("- #5 for `u1`: `11111111` → `22222222`, rules: `ts:S1764`, passed (seeded red (demo))\n");
    expect(md).toContain("- #6 for `u2`: `11111111` → —, rules: none listed, failed: gate ERROR on x\n");
    expect(md).toContain("- #7 for `u3`: `11111111` → —, rules: `ts:S1764`, not finished\n");
    expect(md).toContain("#5 for `u1` at `1111111111` (seeded red (demo))");
  });

  it("shows a broken chain", () => {
    seed([
      { type: "UNIT_QUEUED", at: at(0), unitId: "u1" },
      { type: "UNIT_QUEUED", at: at(0), unitId: "u2" },
    ]);
    const raw = new DatabaseSync(db);
    raw.prepare("DELETE FROM cc_ledger WHERE seq = 0").run();
    raw.close();
    expect(renderMorningReport(db)).toContain("BROKEN at seq 1 (non_contiguous_seq) after 0 valid events");
  });
});
