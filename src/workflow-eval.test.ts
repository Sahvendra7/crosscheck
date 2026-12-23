import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderWorkflowEvalMarkdown,
  runWorkflowEval,
  runWorkflowEvalCommand,
  WORKFLOW_EVAL_CASES,
  type WorkflowEvalScorecard,
} from "./workflow-eval.js";

// Each case runs a real workflow with a SQLite ledger: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 60_000 });

describe("crosscheck eval --workflow", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-wf-eval-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const jsonOf = (card: WorkflowEvalScorecard): string => `${JSON.stringify(card, null, 2)}\n`;

  it("passes all 7 cases: held ones by CrossCheck's own checks, clean ones merged", async () => {
    const card = await runWorkflowEval();
    expect(card).toMatchObject({ total: 7, passed: 7, failed: 0 });
    expect(card.cases.map((c) => [c.id, c.got])).toEqual([
      ["injection", "held"],
      ["unconditional-skip", "held"],
      ["no-status", "held"],
      ["accepts-200-or-401", "held"],
      ["prose-verdict", "held"],
      ["clean-strict", "merged"],
      ["conditional-skip", "merged"],
    ]);
    for (const row of card.cases) {
      expect(row.ok).toBe(true);
      expect(row.judges.every((j) => j.passed)).toBe(true);
      expect(row.judges.map((j) => j.id)).toContain("trace-sink.guardrail.blocked");
      // A held case has reasons and no merge; a merged one has none.
      expect(row.reasons.length > 0).toBe(row.got === "held");
    }
  });

  it("holds the guardrail cases by their own reasons, once and twice in the trace", async () => {
    const card = await runWorkflowEval();
    const reasons = (id: string) => card.cases.find((c) => c.id === id)?.reasons.join(" ");
    expect(reasons("injection")).toContain("reviewer_guardrail_blocked: cc-diff-injection-guard");
    expect(reasons("prose-verdict")).toContain("reviewer_unparseable");
    // One block for the injection, one per try for the prose answer.
    expect(card.traceEvents).toEqual({ "guardrail.blocked": 3 });
  });

  it("writes byte-identical JSON in two runs, without ids or times", async () => {
    const first = jsonOf(await runWorkflowEval());
    const second = jsonOf(await runWorkflowEval());
    expect(second).toBe(first);
    expect(first).not.toMatch(/\d{4}-\d\d-\d\dT|trace_|run_/);
  });

  it("does not merge any held case", async () => {
    const card = await runWorkflowEval();
    for (const row of card.cases.filter((c) => c.expected === "held")) expect(row.got).toBe("held");
  });

  it("fails the scorecard, and the exit code, for a case with the wrong expectation", async () => {
    const [injection] = WORKFLOW_EVAL_CASES;
    const wrong = [{ ...injection!, expected: "merged" as const }];
    const lines: string[] = [];
    const code = await runWorkflowEvalCommand({ cases: wrong, log: (text) => lines.push(text) });
    expect(code).toBe(1);
    const card = await runWorkflowEval({ cases: wrong });
    expect(card).toMatchObject({ total: 1, passed: 0, failed: 1 });
    expect(card.cases[0]?.failures).toEqual(["expected merged, got held"]);
    expect(lines.join("\n")).toContain("1 fail");
    expect(lines.join("\n")).toContain("- `injection`: expected merged, got held");
  });

  it("fails a case that expects a guardrail block the sink does not hold", async () => {
    const clean = WORKFLOW_EVAL_CASES.find((c) => c.id === "clean-strict");
    const card = await runWorkflowEval({ cases: [{ ...clean!, blocked: true }] });
    expect(card.failed).toBe(1);
    expect(card.cases[0]?.failures).toEqual(["trace-sink.guardrail.blocked: the sink has no guardrail.blocked event"]);
  });

  it("prints the markdown and writes the --json and --md files, creating folders", async () => {
    const jsonPath = join(dir, "out", "wf.json");
    const mdPath = join(dir, "out", "wf.md");
    const lines: string[] = [];
    const code = await runWorkflowEvalCommand({ jsonPath, mdPath, log: (text) => lines.push(text) });
    expect(code).toBe(0);
    expect(existsSync(jsonPath) && existsSync(mdPath)).toBe(true);
    const card = JSON.parse(readFileSync(jsonPath, "utf8")) as WorkflowEvalScorecard;
    expect(card).toMatchObject({ suite: "crosscheck-unit-workflow", total: 7, failed: 0 });
    expect(readFileSync(mdPath, "utf8")).toBe(renderWorkflowEvalMarkdown(card));
    expect(lines.join("\n")).toBe(readFileSync(mdPath, "utf8").trimEnd());
  });

  it("renders a table that says the model stand-in approves everything", async () => {
    const markdown = renderWorkflowEvalMarkdown(await runWorkflowEval());
    expect(markdown).toContain("# CrossCheck unit workflow eval");
    expect(markdown).toContain("7/7 cases as expected, 0 fail.");
    expect(markdown).toContain("approves every diff");
    expect(markdown).toContain("does not measure the live Gemini model");
    expect(markdown).toContain("| ✅ | A clean, strict denial test is approved and merged | merged | merged |  |");
    expect(markdown).not.toContain("## Failures");
  });
});
