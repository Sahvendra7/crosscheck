import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EVAL_CASES,
  evalPolicy,
  evalRates,
  fakeUmami,
  probeCase,
  renderEvalMarkdown,
  runEval,
  runEvalCommand,
  type EvalCase,
} from "./eval.js";
import type { HttpClient } from "./prober.js";

// Runs the whole oracle and writes files: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const BENCHMARK = "runs/benchmarks/2026-12-19-a6c909f3";

const byId = (id: string): EvalCase => EVAL_CASES.find((c) => c.id === id) as EvalCase;

/** A case registered with the wrong expectation, so the run has something to fail. */
const wrong = (id: string, expected: EvalCase["expected"]): EvalCase => ({ ...byId(id), expected });

describe("oracle eval", () => {
  it("matches every registered case on the current oracle", async () => {
    const card = await runEval();
    expect(card.failed).toEqual([]);
    expect(card).toMatchObject({
      total: 18,
      passed: 18,
      confusion: { tp: 7, fp: 0, tn: 11, fn: 0 },
      precision: 1,
      recall: 1,
      falsePositiveRate: 0,
    });
    expect(new Set(EVAL_CASES.map((c) => c.id)).size).toBe(EVAL_CASES.length);
  });

  it("has every fake accept the derived admin password, with the scorecard unchanged", async () => {
    const logins: { password: unknown; status: number }[] = [];
    const recording =
      (client: HttpClient): HttpClient =>
      async (req) => {
        const res = await client(req);
        const body = req.body as { username?: string; password?: unknown } | undefined;
        if (req.path === "/api/auth/login" && body?.username === "admin") {
          logins.push({ password: body.password, status: res.status });
        }
        return res;
      };
    const card = await runEval({ cases: EVAL_CASES.map((c) => ({ ...c, server: () => recording(c.server()) })) });
    expect(card).toEqual(await runEval());
    expect(card).toMatchObject({ total: 18, passed: 18, failed: [] });
    expect(logins.length).toBeGreaterThanOrEqual(EVAL_CASES.length);
    for (const login of logins) {
      expect(login).toEqual({ password: expect.stringMatching(/^[0-9a-f]{32}$/), status: 200 });
    }
    // Every case starts from the same counter, so the derivation is deterministic.
    expect(new Set(logins.map((l) => l.password)).size).toBe(1);
  });

  it("gives byte-identical JSON on a second run", async () => {
    expect(JSON.stringify(await runEval())).toBe(JSON.stringify(await runEval()));
  });

  it.each(["red", "green"])("answers the segment probes as the %s benchmark did", async (colour) => {
    const evidence = JSON.parse(readFileSync(`${BENCHMARK}/probe-${colour}.json`, "utf8")) as {
      probes: { rule: string; identity: string; status: number; verdict: string; reason?: string }[];
    };
    const pick = ({ identity, status, verdict, reason }: (typeof evidence.probes)[number]) => ({
      identity,
      status,
      verdict,
      reason,
    });
    const policy = evalPolicy();
    for (const method of ["get", "post", "delete"]) {
      const outcome = await probeCase(byId(`segment-${method}-${colour}`), policy);
      const recorded = evidence.probes.filter((p) => p.rule === outcome.ruleId);
      expect(recorded).toHaveLength(4);
      expect(outcome.results.map(pick)).toEqual(recorded.map(pick));
    }
  });

  it("reaches the verdicts for the reasons the cases claim", async () => {
    const policy = evalPolicy();
    const hostile = async (id: string, identity = "hostile") =>
      (await probeCase(byId(id), policy)).results.find((r) => r.identity === identity);

    expect(await hostile("deceptive-401")).toMatchObject({ status: 401, verdict: "breach", reason: "state_changed" });
    expect(await hostile("honest-401")).toMatchObject({ status: 401, verdict: "pass" });
    expect(await hostile("public-recorder")).toMatchObject({ expect: "public", status: 200, verdict: "pass" });
    expect(await hostile("share-by-id")).toMatchObject({ expect: "deny", status: 401 });
    expect(await hostile("website-open-read")).toMatchObject({ status: 200, reason: "deny_allowed" });
    expect(await hostile("swap-null", "hostile-swap")).toMatchObject({ status: 200, shape: "null", body: "null" });
    expect(await hostile("swap-empty-list", "hostile-swap")).toMatchObject({ status: 200, shape: "[]" });
  });

  it("shows the view-only identity breaching where the global role is ignored, and refused otherwise", async () => {
    const policy = evalPolicy();
    const red = await probeCase(byId("view-only-red"), policy);
    expect(red.results.map((r) => `${r.identity}=${r.status}:${r.verdict}`)).toEqual([
      "hostile=401:pass",
      "hostile-swap=404:pass",
      "view-only=200:breach",
      // Probed against a fresh seed: the view-only delete really removed the first team segment.
      "collaborator=200:pass",
      "owner=200:pass",
    ]);
    expect(red.results[2]?.reason).toBe("view_only_allowed");
    const green = await probeCase(byId("view-only-green"), policy);
    expect(green.results.find((r) => r.identity === "view-only")).toMatchObject({ status: 401, verdict: "pass" });
  });

  it("shows the ex-member breaching where removal changes nothing, and refused otherwise", async () => {
    const policy = evalPolicy();
    const red = await probeCase(byId("ex-member-red"), policy);
    const probed = red.results.find((r) => r.identity === "ex-member");
    expect(probed).toMatchObject({ status: 200, verdict: "breach", reason: "ex_member_allowed" });
    const green = await probeCase(byId("ex-member-green"), policy);
    expect(green.verdict).toBe("pass");
    expect(green.results.find((r) => r.identity === "ex-member")).toMatchObject({ status: 401, verdict: "pass" });
  });

  it("reports mismatches, unknown rules and a server that cannot be seeded", async () => {
    const card = await runEval({
      cases: [
        wrong("segment-get-red", "pass"),
        wrong("segment-get-green", "breach"),
        { ...byId("honest-401"), id: "no-rule", ruleId: "GET /api/nope/{nopeId}" },
        { ...byId("honest-401"), id: "no-server", server: () => async () => ({ status: 500, body: null }) },
      ],
    });
    expect(card.confusion).toEqual({ tp: 0, fp: 1, tn: 2, fn: 1 });
    expect(card).toMatchObject({ total: 4, passed: 0, precision: 0, recall: 0, falsePositiveRate: 1 / 3 });
    expect(card.failed.map((f) => [f.id, f.got])).toEqual([
      ["segment-get-red", "breach"],
      ["segment-get-green", "pass"],
      ["no-rule", "skipped"],
      ["no-server", "broken"],
    ]);
    expect(card.failed[0]?.reason).toContain("hostile-swap=200(victim_data_returned)");
    expect(card.failed[2]?.reason).toBe("no such rule in the policy");
    expect(card.failed[3]?.reason).toContain('seed step "admin login" failed with status 500');
    const markdown = renderEvalMarkdown(card);
    expect(markdown).toContain("❌");
    expect(markdown).toContain("## Failures");
    expect(markdown).toContain("- `no-rule`: no such rule in the policy");
  });

  it("answers 404 to routes and shares it does not model", async () => {
    const client = fakeUmami();
    for (const path of ["/api/nope", "/api/share/id/missing", "/api/websites/missing"]) {
      expect((await client({ method: "GET", path })).status).toBe(404);
    }
  });

  it("computes the rates from a confusion matrix, with the 0/0 rules", () => {
    expect(evalRates({ tp: 6, fp: 2, tn: 8, fn: 4 })).toEqual({ precision: 0.75, recall: 0.6, falsePositiveRate: 0.2 });
    expect(evalRates({ tp: 0, fp: 0, tn: 0, fn: 0 })).toEqual({ precision: 1, recall: 1, falsePositiveRate: 0 });
  });

  it("renders the counts, the rates and a row per case", async () => {
    const card = await runEval();
    const markdown = renderEvalMarkdown(card);
    expect(markdown).toContain("18/18 cases match");
    expect(markdown).toContain("- Precision: 100.0%");
    expect(markdown).toContain("- Recall: 100.0%");
    expect(markdown).toContain("- False positive rate: 0.0%");
    expect(markdown).toContain("0/0");
    expect(markdown.split("\n").filter((l) => l.startsWith("| ✅ |"))).toHaveLength(card.total);
    for (const c of EVAL_CASES) expect(markdown).toContain(c.title);
    expect(markdown).not.toContain("## Failures");
  });
});

describe("crosscheck eval", () => {
  const argv = process.argv;
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-eval-"));
    vi.stubEnv("CROSSCHECK_ALLOWED_ROOT", dir);
  });
  afterEach(() => {
    process.argv = argv;
    process.exitCode = undefined;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Importing the CLI runs it; it reports the outcome through `process.exitCode`. */
  async function cli(...args: string[]) {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    process.argv = ["node", "crosscheck", "eval", ...args];
    process.exitCode = undefined;
    vi.resetModules();
    await import("./cli.js");
    await vi.waitFor(() => expect(process.exitCode).toBeDefined(), { timeout: 10_000 });
    return { code: process.exitCode, output: lines.join("\n") };
  }

  it("prints the scorecard, writes both files and exits 0", async () => {
    const json = join(dir, "out", "eval.json");
    const md = join(dir, "out", "eval.md");
    const res = await cli("--json", json, "--md", md);
    expect(res.code).toBe(0);
    expect(res.output).toContain("18/18 cases match");
    expect(JSON.parse(readFileSync(json, "utf8"))).toEqual(await runEval());
    expect(readFileSync(md, "utf8")).toBe(`${res.output}\n`);
  });

  it("exits 1 when a case does not match the given policy", async () => {
    const policy = evalPolicy();
    const path = join(dir, "policy.json");
    const rules = policy.rules.filter((r) => r.id !== byId("honest-401").ruleId);
    writeFileSync(path, JSON.stringify({ ...policy, rules }));
    const res = await cli("--policy", path);
    expect(res.code).toBe(1);
    expect(res.output).toContain("16/18 cases match");
  });

  it("exits 1 on a file that is not a policy", async () => {
    const path = join(dir, "bad.json");
    writeFileSync(path, "{}");
    const res = await cli("--policy", path);
    expect(res).toEqual({ code: 1, output: `not a policy file: ${path}` });
  });

  it("returns 1 from the command when a case fails", async () => {
    const lines: string[] = [];
    const cases = [wrong("honest-401", "breach")];
    expect(await runEvalCommand({ cases, log: (text) => lines.push(text) })).toBe(1);
    expect(lines.join("\n")).toContain("0/1 cases match");
  });
});
