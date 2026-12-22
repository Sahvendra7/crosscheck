import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { SonarReceipt } from "./gatekeeper.js";
import type { GitHubClient, PrRef, PrState } from "./integrator.js";
import type { SpawnTirion } from "./ladder.js";
import type { Ledger } from "./ledger.js";
import { safeUnitId } from "./patcher.js";
import type { ProbeResult, RuleOutcome } from "./prober.js";
import type { CrewGate, CrewIntegrator, CrewPatcher, CrewProber } from "./run.js";
import type { State } from "./state.js";
import type { TestRunner } from "./test-runner.js";
import { createCrewIntegrator } from "./wiring.js";

/*
 * Offline, deterministic stand-ins used by `--stub-tirion` drills: no model quota, no network,
 * no git and no GitHub or Sonar traffic. Everything derives from the unit or rule id.
 */

export function stubSha(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 40);
}

/** The fixed `usage.turn` of a stub session, so the offline drill records spend. */
const STUB_USAGE_TURN = {
  input_tokens: 1200,
  output_tokens: 300,
  cached_input_tokens: 800,
  estimated_usd_micros: 4500,
};

/** Writes a fake Tirion result file after a short delay and exits 0. */
export function createStubSpawn(delayMs = 200, sleep: (ms: number) => Promise<void> = (ms) => delay(ms)): SpawnTirion {
  return async (args) => {
    const idx = args.indexOf("--result-file");
    const resultFile = idx >= 0 ? (args[idx + 1] ?? "") : "";
    await sleep(delayMs);
    if (resultFile !== "") {
      mkdirSync(dirname(resultFile), { recursive: true });
      writeFileSync(resultFile, `${JSON.stringify({ exit_classification: "ok", stub: true, usage: { turn: STUB_USAGE_TURN } })}\n`);
    }
    return { code: 0, stderr: "", resultFile };
  };
}

/** One rule in five shows a breach before the patch; every rule passes after it. */
export function createStubProber(ledger: Ledger, now: () => Date = () => new Date()): CrewProber {
  return {
    async probe(rule, phase) {
      const breach = phase === "before" && Number.parseInt(stubSha(rule.id).slice(0, 2), 16) % 5 === 0;
      const result: ProbeResult = {
        identity: "hostile",
        expect: "deny",
        method: rule.method,
        path: rule.path,
        status: breach ? 200 : 403,
        verdict: breach ? "breach" : "pass",
        ...(breach ? { reason: "deny_allowed" } : {}),
      };
      ledger.append({
        type: "PROBE_RESULT",
        at: now().toISOString(),
        unitId: `test:${rule.id}`,
        verdict: result.verdict,
        detail: { ruleId: rule.id, identity: result.identity, expect: result.expect, status: result.status, phase },
      });
      const outcome: RuleOutcome = { ruleId: rule.id, results: [result], verdict: result.verdict };
      return outcome;
    },
  };
}

/** A test runner that runs nothing and passes. */
export function createStubTestRunner(ledger?: Ledger, now: () => Date = () => new Date()): TestRunner {
  return {
    async run({ unitId }) {
      const testRun = { command: "stub", newTests: [`stub test for ${unitId}`], verdict: "pass" as const };
      ledger?.append({
        type: "TEST_RUN",
        at: now().toISOString(),
        unitId,
        files: [],
        passed: testRun.newTests,
        failed: [],
        ...testRun,
      });
      return { kind: "pass", testRun };
    },
  };
}

/** Runs the real ladder (so the stub spawn is exercised) but touches no git. */
export function createStubPatcher(opts: { resultDir: string; cwd: string; testRunner?: TestRunner }): CrewPatcher {
  const testRunner = opts.testRunner ?? createStubTestRunner();
  return {
    async patch({ unit, prompt, ladder }) {
      const outcome = await ladder.run({
        unitId: unit.id,
        kind: unit.kind ?? "test",
        prompt,
        cwd: opts.cwd,
        timeoutSec: 60,
        resultDir: opts.resultDir,
      });
      if (outcome.kind === "paused") return { kind: "paused", resumeAt: outcome.resumeAt };
      if (outcome.kind === "unit_failed") return { kind: "failed", reason: outcome.reason };
      const branch = `crosscheck/${safeUnitId(unit.id)}`;
      const tested = await testRunner.run({
        unitId: unit.id,
        kind: unit.kind ?? "test",
        repoDir: opts.cwd,
        worktree: opts.cwd,
        baseSha: stubSha("base"),
      });
      if (tested.kind === "failed") return { kind: "failed", reason: tested.reason };
      return {
        kind: "ok",
        branch,
        headSha: stubSha(branch),
        committed: true,
        ...(tested.testRun ? { testRun: tested.testRun } : {}),
      };
    },
  };
}

export function createStubGate(ledger: Ledger, now: () => Date = () => new Date()): CrewGate {
  return {
    async wait({ pr, headSha }) {
      const at = now().toISOString();
      const measures = { new_coverage: "100.0", new_security_rating: "1.0" };
      ledger.append({ type: "GATE_VERDICT", at, pr, headSha, analyzedSha: headSha, status: "OK", measures });
      const receipt: SonarReceipt = { pr, headSha, analyzedSha: headSha, status: "OK", conditions: [], at, measures };
      return receipt;
    },
  };
}

/** The crew integrator over the stub GitHub; a pushed fix-up also moves the stub PR's head. */
export function createStubIntegrator(state: State, ledger: Ledger): CrewIntegrator {
  const integrator = createCrewIntegrator({ gh: createStubGitHub(state), ledger });
  return {
    ...integrator,
    async pushFixup(input) {
      const key = `stubgh:pr:${input.pr}`;
      const pr = await state.get<PrState>(key);
      if (pr) await state.set(key, { ...pr, headSha: input.headSha });
      return integrator.pushFixup(input);
    },
  };
}

/** In-memory-free fake GitHub: PRs live in `state` so a killed process sees them again. */
export function createStubGitHub(state: State): GitHubClient {
  const byHead = (head: string): string => `stubgh:head:${head}`;
  const byNumber = (n: number): string => `stubgh:pr:${n}`;
  return {
    async push() {},
    async mergeState() {
      return "MERGEABLE" as const;
    },
    async findOpenPr(head): Promise<PrRef | undefined> {
      const number = await state.get<number>(byHead(head));
      if (number === undefined) return undefined;
      const pr = await state.get<PrState>(byNumber(number));
      return pr && !pr.merged ? { number: pr.number, headSha: pr.headSha } : undefined;
    },
    async createPr({ head }): Promise<PrRef> {
      const number = 1 + Number.parseInt(stubSha(head).slice(0, 7), 16);
      const pr: PrState = { number, headSha: stubSha(head), merged: false, state: "OPEN" };
      await state.set(byHead(head), number);
      await state.set(byNumber(number), pr);
      return { number, headSha: pr.headSha };
    },
    async getPr(number): Promise<PrState> {
      const pr = await state.get<PrState>(byNumber(number));
      if (!pr) throw new Error(`stub PR #${number} does not exist`);
      return pr;
    },
    async merge(number): Promise<{ mergeSha: string }> {
      const pr = await this.getPr(number);
      await state.set(byNumber(number), { ...pr, merged: true, state: "MERGED" });
      return { mergeSha: stubSha(`merge-${number}`) };
    },
  };
}
