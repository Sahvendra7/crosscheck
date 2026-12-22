import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLedger, type LedgerEvent } from "./ledger.js";
import { escapeHtml, renderHtmlReport } from "./report-html.js";
import { bundledTarget } from "./target.js";

const at = (m: number): string => new Date(Date.UTC(2026, 0, 1, 2, m)).toISOString();
const HEAD = "a1".repeat(20);
const MERGE = "b2".repeat(20);

/** The value shown in one KPI card. */
const kpi = (html: string, label: string): string | undefined =>
  html.split(`<dt>${label}</dt><dd>`)[1]?.split("</dd>")[0];

const cert = (pr: number, unitId: string, headSha: string, ok: boolean): LedgerEvent => ({
  type: "CERTIFICATE",
  at: at(5),
  unitId,
  pr,
  headSha,
  certificate: { unitId, ruleId: "r", kind: "fix", after: "pass", lockedFiles: [], ok },
});

const fixture: LedgerEvent[] = [
  { type: "RUN_STARTED", at: at(0), runId: "r1", mode: "live" },
  { type: "UNIT_QUEUED", at: at(0), unitId: "u1" },
  { type: "UNIT_STARTED", at: at(1), unitId: "u1", runId: "r1" },
  { type: "PROBE_RESULT", at: at(1), unitId: "u1", verdict: "breach", detail: { ruleId: "GET /a" } },
  { type: "PROBE_RESULT", at: at(1), unitId: "u1", verdict: "breach", detail: { ruleId: "GET /a" } },
  { type: "PROVIDER_SESSION", at: at(2), unitId: "u1", profile: "claude_code", model: "m-1", sessionId: "s1" },
  { type: "PROVIDER_FALLBACK", at: at(2), unitId: "u1", from: "claude_code", to: "github-copilot", reason: "exit 75" },
  { type: "PROVIDER_SESSION", at: at(2), unitId: "u1", profile: "github-copilot", model: "m-2", sessionId: "s2" },
  { type: "PROVIDER_SESSION", at: at(3), unitId: "u1", profile: "github-copilot", model: "m-2", sessionId: "s2" },
  { type: "PROVIDER_FALLBACK", at: at(3), unitId: "u2", from: "google", to: null, reason: "quota" },
  { type: "TEST_RUN", at: at(3), unitId: "u1", command: "c", files: [], newTests: ["a", "b"], passed: [], failed: [], verdict: "pass" },
  { type: "PR_OPENED", at: at(4), unitId: "u1", number: 12, headSha: HEAD },
  { type: "GATE_VERDICT", at: at(4), pr: 12, headSha: HEAD, analyzedSha: HEAD, status: "OK" },
  cert(12, "u1", HEAD, true),
  { type: "MERGED", at: at(6), unitId: "u1", pr: 12, mergeSha: MERGE },
  { type: "UNIT_DONE", at: at(6), unitId: "u1", detail: { kind: "fix", merged: true } },
  { type: "PR_OPENED", at: at(6), unitId: "u2", number: 13, headSha: "c3c3c3c3c3" },
  { type: "GATE_VERDICT", at: at(6), pr: 13, headSha: "c3c3c3c3c3", analyzedSha: "dddd", status: "ERROR" },
  { type: "UNIT_DONE", at: at(7), unitId: "u2", detail: { kind: "test", held: true, reasons: ["gate ERROR", "moved"] } },
  { type: "UNIT_FAILED", at: at(7), unitId: "u3", reason: "probe_broken" },
  { type: "NEEDS_YOU", at: at(7), unitId: "u2", reason: "look at PR 13" },
  { type: "ESCALATED_PROVIDER_EXHAUSTED", at: at(7), unitId: "u3", cooldownUntil: {} },
  { type: "LESSON_RECORDED", at: at(7), unitId: "u1", lesson: lesson("u1", "older lesson") },
  { type: "LESSON_RECORDED", at: at(8), unitId: "u2", lesson: lesson("u2", "newer lesson") },
  { type: "LESSONS_RECALLED", at: at(8), unitId: "u3", lessonUnitIds: ["u1"] },
  { type: "RUN_FINISHED", at: at(65), runId: "r1", reason: "queue_empty" },
];

function lesson(unitId: string, text: string) {
  return { at: at(7), unitId, ruleId: "r", kind: "fix" as const, resource: "x", outcome: "merged" as const, files: [], text };
}

// Real disk I/O: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

describe("renderHtmlReport", () => {
  let dir: string;
  let db: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-html-"));
    db = join(dir, "x.db");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function seed(events: LedgerEvent[]): string {
    const ledger = openLedger(db);
    for (const e of events) ledger.append(e);
    ledger.close();
    return renderHtmlReport(db);
  }

  it("shows the KPI numbers, run window and duration of the fixture ledger", () => {
    const html = seed(fixture);
    expect(html).toContain(`Run window: ${at(0)} → ${at(65)}</p>`);
    expect(kpi(html, "Total duration")).toBe("1h 5m 0s");
    expect(kpi(html, "Units done")).toBe("2");
    expect(kpi(html, "Units failed")).toBe("1");
    expect(kpi(html, "Units held (of done)")).toBe("1");
    expect(kpi(html, "Breaches found")).toBe("1");
    expect(kpi(html, "PRs opened")).toBe("2");
    expect(kpi(html, "PRs merged")).toBe("1");
  });

  it("renders a ledger with spend and measures like the fixture", () => {
    const html = seed([
      ...fixture.slice(0, 12),
      { type: "SPEND_RECORDED", at: at(2), unitId: "u1", profile: "claude_code", model: "m-1", usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3, usd: 0.1 } },
      { ...(fixture[12] as LedgerEvent), measures: { new_coverage: "90.0" } } as LedgerEvent,
      ...fixture.slice(13, -1),
      { type: "RUN_FINISHED", at: at(65), runId: "r1", reason: "queue_empty", spend: { inputTokens: 1, outputTokens: 2, totalTokens: 3, usd: 0.1 } },
    ]);
    expect(html).toContain(`Run window: ${at(0)} → ${at(65)}</p>`);
    expect(kpi(html, "PRs merged")).toBe("1");
    expect(kpi(html, "Units done")).toBe("2");
  });

  it("shows the reviews, the handoffs and the resumed workflows", () => {
    const html = seed([
      {
        type: "REVIEW_VERDICT", at: at(1), unitId: "u1", pr: 7, headSha: "a1a1a1a1a1",
        verdict: "hold", reasons: ["<weak>"], model: "m",
      },
      { type: "HANDOFF", at: at(1), unitId: "u1", from: "prober", to: "patcher", summary: "probe before: pass" },
      { type: "WORKFLOW_RESUMED", at: at(2), unitId: "u1", runId: "w1", completedSteps: ["input", "patcher"] },
    ]);
    expect(html).toContain("<h2>Reviews</h2>");
    expect(html).toContain("<td>hold</td><td>&lt;weak&gt;</td>");
    expect(html).toContain("/commit/a1a1a1a1a1");
    expect(html).toContain("<p>Handoffs: 1 · Resumed workflows: 1</p>");
    expect(html).toContain(`<td>u1</td><td>2</td><td>${at(2)}</td>`);
  });

  it("lists each PR with its receipts and links", () => {
    const html = seed(fixture);
    expect(html).toContain('<a href="https://github.com/Sahvendra7/umami/pull/12">#12</a></td><td>u1</td><td>fix</td>');
    expect(html).toContain(`<code title="${HEAD}">a1a1a1a1</code></td><td>pass, 2 new</td><td>ok</td>`);
    expect(html).toContain(
      'href="https://sonarcloud.io/summary/new_code?id=Sahvendra7_umami&amp;pullRequest=12">OK</a>',
    );
    expect(html).toContain("✓ SHA match");
    expect(html).toContain(`href="https://github.com/Sahvendra7/umami/commit/${MERGE}"`);
    expect(html).toContain('<td>u2</td><td>test</td><td><code title="c3c3c3c3c3">c3c3c3c3</code></td><td>—</td><td>missing</td>');
    expect(html).toContain("✗ SHA mismatch</span></td><td>—</td>");
  });

  it("links the given target's fork and Sonar project", () => {
    seed(fixture);
    const html = renderHtmlReport(db, { ...bundledTarget(), fork: "acme/shop", sonarProject: "acme:shop" });
    expect(html).toContain('href="https://github.com/acme/shop/pull/12"');
    expect(html).toContain(`href="https://github.com/acme/shop/commit/${MERGE}"`);
    expect(html).toContain("new_code?id=acme%3Ashop&amp;pullRequest=12");
    expect(html).not.toContain("Sahvendra7");
  });

  it("counts units and session starts per tier and lists fallbacks and lessons", () => {
    const html = seed(fixture);
    expect(html).toContain("<td>claude_code</td><td>m-1</td><td>1</td><td>1</td>");
    expect(html).toContain("<td>github-copilot</td><td>m-2</td><td>1</td><td>2</td>");
    expect(html).toContain(`<td>claude_code → github-copilot</td><td>exit 75</td><td>u1</td><td>${at(2)}</td>`);
    expect(html).toContain("<td>google → none</td><td>quota</td>");
    expect(html.indexOf("newer lesson")).toBeLessThan(html.indexOf("older lesson"));
    expect(html).toContain(`<td>older lesson</td><td>u1</td><td>${at(7)}</td><td>1</td>`);
  });

  it("lists what needs you", () => {
    const html = seed(fixture);
    expect(html).toContain("<td>Failed unit</td><td>u3</td><td>probe_broken</td>");
    expect(html).toContain("<td>Held unit</td><td>u2</td><td>gate ERROR; moved</td>");
    expect(html).toContain("<td>Escalation</td><td>u2</td><td>look at PR 13</td>");
    expect(html).toContain(`<td>Escalation</td><td>u3</td><td>all providers exhausted at ${at(7)}</td>`);
    expect(html).toContain("<td>Sonar not OK</td><td>PR #13</td><td>ERROR at");
    expect(html).not.toContain("<td>Verify failure</td>");
  });

  it("lists escalations to Claude and the periods slept in the provider ladder section", () => {
    const html = seed([
      {
        type: "ESCALATED_TO_CLAUDE",
        at: at(1),
        unitId: "u1",
        fromProfile: "github-copilot",
        fromModel: "gpt-4.1",
        reason: "<bad>",
      },
      { type: "RUN_SLEPT", at: at(2), until: at(62), reason: "all_tiers_cooling_down" },
    ]);
    const ladder = html.split("<h2>Provider ladder</h2>")[1]?.split("</section>")[0] ?? "";
    expect(ladder).toContain(`<td>u1</td><td>github-copilot (gpt-4.1)</td><td>&lt;bad&gt;</td><td>${at(1)}</td>`);
    expect(ladder).toContain(`<td>${at(2)}</td><td>${at(62)}</td><td>1h 0m 0s</td><td>all_tiers_cooling_down</td>`);
  });

  it("keeps only the 20 newest lessons", () => {
    const html = seed(
      Array.from({ length: 22 }, (_, i): LedgerEvent => ({
        type: "LESSON_RECORDED",
        at: at(i),
        unitId: `u${i}`,
        lesson: lesson(`u${i}`, `lesson-${i}.`),
      })),
    );
    expect(html).toContain("lesson-21.");
    expect(html).toContain("lesson-2.");
    expect(html).not.toContain("lesson-1.");
  });

  it("shows a green verify badge for a sound ledger", () => {
    const html = seed(fixture);
    expect(html).toContain(
      `<p class="badge ok">chain verified: ${fixture.length} events, 0 duplicate PRs, 0 duplicate merges, 0 uncertified merges</p>`,
    );
  });

  it("shows a red badge naming every failing part, and repeats them under Needs you", () => {
    seed([
      { type: "PR_OPENED", at: at(0), unitId: "u1", number: 5, headSha: "aaaa" },
      { type: "PR_OPENED", at: at(0), unitId: "u1", number: 6, headSha: "aaaa" },
      { type: "MERGED", at: at(1), unitId: "u1", pr: 5, mergeSha: "bbbb" },
      { type: "MERGED", at: at(1), unitId: "u1", pr: 6, mergeSha: "cccc" },
    ]);
    let html = renderHtmlReport(db);
    expect(html).toContain('class="badge bad"');
    expect(html).not.toContain('class="badge ok"');
    expect(html).toContain("duplicate PRs: u1; duplicate merges: u1; uncertified merges: PR #5, PR #6");
    expect(html).toContain("<td>Uncertified merge</td><td>PR #5</td>");
    expect(html).toContain("<td>Verify failure</td><td>ledger</td><td>duplicate PRs: u1</td>");

    const raw = new DatabaseSync(db);
    raw.prepare("DELETE FROM cc_ledger WHERE seq = 0").run();
    raw.close();
    html = renderHtmlReport(db);
    expect(html).toContain("chain broken at seq 1 (non_contiguous_seq) after 0 valid events");
  });

  it("renders — for everything an empty ledger does not record", () => {
    const html = renderHtmlReport(db);
    expect(html).toContain("Run window: —</p>");
    for (const label of [
      "Total duration",
      "Units done",
      "Units failed",
      "Units held (of done)",
      "Breaches found",
      "PRs opened",
      "PRs merged",
    ]) {
      expect(kpi(html, label)).toBe("—");
    }
    expect(html).toContain("— (no provider sessions recorded)");
    expect(html).toContain("Nothing needs you.");
  });

  it("renders — for missing cells and ends an unfinished run at the last event", () => {
    const html = seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "MERGED", at: at(2), unitId: "u9", pr: 9, mergeSha: "" },
    ]);
    expect(html).toContain(`${at(0)} → ${at(2)} (last event; the last run did not finish)`);
    expect(kpi(html, "Total duration")).toBe("2m 0s");
    expect(html).toContain("<td>u9</td><td>—</td><td>—</td><td>—</td><td>missing</td><td>—</td><td>—</td>");
  });

  it("formats a short duration and rejects an unreadable time", () => {
    const short = seed([
      { type: "RUN_STARTED", at: at(0), runId: "r1" },
      { type: "RUN_FINISHED", at: new Date(Date.parse(at(0)) + 9000).toISOString(), runId: "r1" },
    ]);
    expect(kpi(short, "Total duration")).toBe("9s");
    const bad = seed([{ type: "RUN_STARTED", at: "not a time", runId: "r2" }]);
    expect(kpi(bad, "Total duration")).toBe("—");
  });

  it("banners stub runs and links nothing about their PRs", () => {
    const html = seed([
      { type: "RUN_STARTED", at: at(0), runId: "s", mode: "stub" },
      { type: "UNIT_STARTED", at: at(0), unitId: "u1", runId: "s" },
      { type: "PR_OPENED", at: at(1), unitId: "u1", number: 7, headSha: HEAD },
      { type: "GATE_VERDICT", at: at(1), pr: 7, headSha: HEAD, analyzedSha: HEAD, status: "OK" },
      { type: "MERGED", at: at(1), unitId: "u1", pr: 7, mergeSha: MERGE },
    ]);
    expect(html).toContain("STUB DRILL");
    expect(html).toContain("<td>u1 (stub)</td>");
    expect(html).not.toContain("<a ");
  });

  it("shows the Sonar fix-ups with the seeded label and drops the resolved red verdict from Needs you", () => {
    const to = "c3".repeat(20);
    const step = { at: at(5), unitId: "u1", pr: 12, fromSha: HEAD };
    const issue = { rule: "ts:<S1>", severity: "MAJOR", type: "BUG", message: "m", component: "c", line: 1 };
    const html = seed([
      { type: "SONAR_RED_SEEDED", at: at(1), unitId: "u1", branch: "b", headSha: HEAD, file: "f" },
      { type: "PR_OPENED", at: at(2), unitId: "u1", number: 12, headSha: HEAD },
      { type: "GATE_VERDICT", at: at(3), pr: 12, headSha: HEAD, analyzedSha: HEAD, status: "ERROR" },
      { type: "SONAR_FIXUP_STARTED", ...step, conditions: [], issues: [issue] },
      { type: "SONAR_FIXUP_PUSHED", ...step, headSha: to },
      { type: "GATE_VERDICT", at: at(6), pr: 12, headSha: to, analyzedSha: to, status: "OK" },
      { type: "SONAR_FIXUP_PASSED", ...step, headSha: to },
    ]);
    const section = html.split("<h2>Sonar fix-ups (red → green)</h2>")[1]?.split("</section>")[0] ?? "";
    expect(section).toContain("<td>u1 (seeded red (demo))</td>");
    expect(section).toContain("a1a1a1a1</code> → <code");
    expect(section).toContain("<td>ts:&lt;S1&gt;</td><td>passed</td>");
    expect(kpi(html, "Sonar fix-ups")).toBe("1");
    expect(kpi(html, "Sonar fix-ups passed")).toBe("1");
    expect(html).not.toContain("<td>Sonar not OK</td>");
  });

  it("says when there were no Sonar fix-ups", () => {
    expect(seed(fixture)).toContain('<p class="empty">No Sonar fix-ups this run.</p>');
  });

  it("escapes hostile ledger strings and emits no script or foreign URL", () => {
    const hostile = `<script src="http://evil.example/x.js">alert('&')</script>`;
    const html = seed([
      ...fixture,
      { type: "UNIT_FAILED", at: hostile, unitId: hostile, reason: hostile },
      { type: "PROVIDER_FALLBACK", at: at(9), unitId: "u", from: hostile, to: hostile, reason: "HTTPS://evil.example" },
      { type: "PR_OPENED", at: at(9), unitId: hostile, number: 99, headSha: `"><img src=x>` },
      { type: "MERGED", at: at(9), unitId: hostile, pr: 99, mergeSha: "https://evil.example" },
      { type: "LESSON_RECORDED", at: at(9), unitId: "u", lesson: lesson("u", hostile) },
    ]);
    expect(html).toContain("&lt;script src=&quot;http&#58;//evil.example/x.js&quot;&gt;alert(&#39;&amp;&#39;)&lt;/script&gt;");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain("<img");
    const urls = html.match(/https?:\/\/[^\s"<]+/gi) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(
        /^https:\/\/(github\.com\/Sahvendra7\/umami\/(pull\/\d+|commit\/[0-9a-f]+)|sonarcloud\.io\/summary\/new_code\?id=Sahvendra7_umami&amp;pullRequest=\d+)$/,
      );
    }
  });

  it("escapes the five special characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  describe("crosscheck report", () => {
    const argv = process.argv;
    beforeEach(() => {
      vi.resetModules();
      vi.stubEnv("CROSSCHECK_ALLOWED_ROOT", dir);
    });
    afterEach(() => {
      process.argv = argv;
      process.exitCode = 0;
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });

    /** Runs the real CLI entry point and waits for it to set its exit code. */
    async function cli(...args: string[]): Promise<{ code: unknown; stdout: string; stderr: string }> {
      let stdout = "";
      let stderr = "";
      vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
        stdout += String(chunk);
        return true;
      });
      vi.spyOn(console, "error").mockImplementation((line) => {
        stderr += String(line);
      });
      process.argv = ["node", "cli", "report", ...args];
      process.exitCode = undefined;
      await import("./cli.js");
      await vi.waitFor(() => expect(process.exitCode).toBeDefined(), { timeout: 10_000 });
      return { code: process.exitCode, stdout, stderr };
    }

    it("prints markdown and, with --html, writes the HTML file", async () => {
      seed(fixture);
      const out = join(dir, "out", "report.html");
      const res = await cli("--db", db, "--html", out);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain("# CrossCheck Morning Report");
      expect(readFileSync(out, "utf8")).toBe(renderHtmlReport(db));
    });

    it("writes no file without --html", async () => {
      seed(fixture);
      const res = await cli("--db", db);
      expect(res.code).toBe(0);
      expect(existsSync(join(dir, "out"))).toBe(false);
    });

    it.each([
      ["the database itself", () => db, /must not be the ledger database/],
      ["outside the allowed roots", () => "/etc/cc-report.html", /outside the allowed roots/],
    ])("refuses an --html path that is %s", async (_name, path, message) => {
      seed(fixture);
      const res = await cli("--db", db, "--html", path());
      expect(res.code).toBe(1);
      expect(res.stderr).toMatch(message);
      expect(res.stdout).toBe("");
    });
  });
});
