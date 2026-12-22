import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkQueue } from "@future-agi/omega-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SonarReceipt } from "./gatekeeper.js";
import type { GitHubClient, PrState } from "./integrator.js";
import type { Ladder } from "./ladder.js";
import { openLedger, type Ledger, type LedgerEvent } from "./ledger.js";
import { LessonsMemory, type Lessons } from "./lessons.js";
import { createStubReviewer } from "./reviewer.js";
import type { PatchOutcome } from "./patcher.js";
import type { RuleOutcome, RuleVerdict } from "./prober.js";
import {
  buildPrompt,
  buildSonarFixupPrompt,
  runCrew,
  type CrewGate,
  type CrewIntegrator,
  type CrewPatcher,
  type CrewProber,
  type RunCrewOptions,
} from "./run.js";
import { renderMorningReport } from "./report.js";
import { renderHtmlReport } from "./report-html.js";
import { openState } from "./state.js";
import { bundledTarget } from "./target.js";
import { openUnitQueue, queueUnits, UNIT_LEASE_MS, writePolicy, type Policy, type PolicyRule } from "./surveyor.js";
import { createCrewIntegrator } from "./wiring.js";
import { verifyRun } from "./verify.js";

// Real SQLite and file I/O: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const T0 = Date.parse("2026-03-01T00:00:00.000Z");

function rule(path: string, over: Partial<PolicyRule> = {}): PolicyRule {
  return {
    id: `GET ${path}`,
    method: "GET",
    path,
    resource: "website",
    action: "view",
    routeFile: "src/app/api/x/route.ts",
    expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
    ...over,
  };
}

const RULE_A = rule("/api/a/{websiteId}");
const RULE_B = rule("/api/b/{websiteId}");
const TEST_RUN = { command: "c", newTests: ["t"], verdict: "pass" as const };

function outcome(r: PolicyRule, verdict: RuleVerdict, reason?: string): RuleOutcome {
  return {
    ruleId: r.id,
    verdict,
    results:
      verdict === "pass" || verdict === "skipped"
        ? []
        : [{ identity: "hostile", expect: "deny", method: "GET", path: r.path, status: 200, verdict, ...(reason ? { reason } : {}) }],
    ...(verdict === "skipped" ? { reason: "no ids" } : {}),
  };
}

/** A fake GitHub that outlives "processes": it stands for the remote. */
function fakeGitHub(): GitHubClient & { created: string[]; bodies: string[]; merges: number[]; prs: Map<number, PrState> } {
  const prs = new Map<number, PrState>();
  const byHead = new Map<string, number>();
  const created: string[] = [];
  const merges: number[] = [];
  const bodies: string[] = [];
  return {
    created,
    bodies,
    merges,
    prs,
    async push() {},
    async mergeState() {
      return "MERGEABLE";
    },
    async findOpenPr(head) {
      const n = byHead.get(head);
      const pr = n === undefined ? undefined : prs.get(n);
      return pr && !pr.merged ? { number: pr.number, headSha: pr.headSha } : undefined;
    },
    async createPr({ head, body }) {
      bodies.push(body);
      const number = 100 + prs.size;
      created.push(head);
      byHead.set(head, number);
      prs.set(number, { number, headSha: `sha-${head}`, merged: false, state: "OPEN" });
      return { number, headSha: `sha-${head}` };
    },
    async getPr(number) {
      const pr = prs.get(number);
      if (!pr) throw new Error("no such PR");
      return pr;
    },
    async merge(number) {
      merges.push(number);
      const pr = prs.get(number) as PrState;
      prs.set(number, { ...pr, merged: true, state: "MERGED" });
      return { mergeSha: `merge-${number}` };
    },
  };
}

const ladder: Ladder = {
  run: async () => {
    throw new Error("the fake patcher never reaches the ladder");
  },
  status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
  available: async () => false,
};

describe("runCrew", () => {
  let dir: string;
  let db: string;
  let clock: number;
  let ledger: Ledger;
  let queue: WorkQueue;
  let policyPath: string;
  let policySha: string;
  let gh: ReturnType<typeof fakeGitHub>;
  let probes: { rule: string; phase: string }[];
  let patches: string[];
  let prompts: string[];
  let verdicts: Record<string, RuleVerdict>;
  let afterVerdict: RuleVerdict;
  let patchScript: (unitId: string) => PatchOutcome;
  let gateStatus: SonarReceipt["status"];
  let gateHook: () => void;

  const prober: CrewProber = {
    async probe(r, phase) {
      probes.push({ rule: r.id, phase });
      return outcome(r, phase === "after" ? afterVerdict : (verdicts[r.id] ?? "pass"), "deny_allowed");
    },
  };
  const patcher: CrewPatcher = {
    async patch({ unit, prompt }) {
      patches.push(unit.id);
      prompts.push(prompt);
      return patchScript(unit.id);
    },
  };
  const gate: CrewGate = {
    async wait({ pr, headSha }) {
      gateHook();
      const analyzedSha = gateStatus === "TIMEOUT" ? "" : headSha;
      // Like the real gate, record the verdict: verify matches certificates against it.
      ledger.append({ type: "GATE_VERDICT", at: new Date(clock).toISOString(), pr, headSha, analyzedSha, status: gateStatus });
      return {
        pr,
        headSha,
        analyzedSha,
        status: gateStatus,
        conditions: [],
        at: new Date(clock).toISOString(),
      };
    },
  };

  const events = (type: LedgerEvent["type"]): LedgerEvent[] => ledger.list({ type }).map((e) => e.event);

  function options(over: Partial<RunCrewOptions> = {}): RunCrewOptions {
    return {
      dbPath: db,
      policyPath,
      policySha,
      queue,
      ledger,
      ladder,
      prober,
      patcher,
      gate,
      integrator: createCrewIntegrator({ gh, ledger, now: () => new Date(clock) }),
      reviewer: createStubReviewer(),
      now: () => clock,
      ...over,
    };
  }

  function seed(rules: PolicyRule[]): void {
    const policy: Policy = { version: 1, generatedFrom: { spec: "s", roles: "r" }, rules };
    policySha = writePolicy(policy, policyPath);
    queueUnits({ policy, ledger, queue, now: () => new Date(clock) });
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-run-"));
    db = join(dir, "crosscheck.db");
    policyPath = join(dir, "policy.json");
    clock = T0;
    ledger = openLedger(db);
    queue = openUnitQueue(db, () => clock);
    gh = fakeGitHub();
    probes = [];
    patches = [];
    prompts = [];
    verdicts = {};
    afterVerdict = "pass";
    gateStatus = "OK";
    gateHook = () => {};
    patchScript = (id) => ({
      kind: "ok",
      branch: `crosscheck/${id}`,
      headSha: `head-${id}`,
      committed: true,
      testRun: TEST_RUN,
    });
  });
  afterEach(() => {
    queue.close?.();
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  describe("spend", () => {
    const usage = { inputTokens: 10, outputTokens: 2, totalTokens: 12, usd: 0.5 };
    const session = (unitId: string): LedgerEvent => ({
      type: "SPEND_RECORDED",
      at: new Date(clock).toISOString(),
      unitId,
      profile: "p",
      model: "unlisted",
      usage,
    });

    it("puts the whole ledger's spend on RUN_FINISHED, sessions before a crash included", async () => {
      seed([RULE_A]);
      ledger.append(session("before-the-crash"));
      const reporting: CrewPatcher = {
        async patch(input) {
          ledger.append(session(input.unit.id));
          return patcher.patch(input);
        },
      };
      await runCrew(options({ patcher: reporting }));
      expect(events("RUN_FINISHED")[0]).toMatchObject({ spend: { inputTokens: 20, outputTokens: 4, totalTokens: 24, usd: 1 } });
    });

    it("leaves spend out when no session reported usage", async () => {
      seed([RULE_A]);
      await runCrew(options());
      expect(events("RUN_FINISHED")[0]).not.toHaveProperty("spend");
    });
  });

  it("runs every unit through probe, patch, PR, gate and merge", async () => {
    seed([RULE_A, RULE_B]);
    const res = await runCrew(options());
    expect(res.reason).toBe("queue_empty");
    expect(res.counts).toMatchObject({ processed: 2, done: 2, failed: 0, merged: 2, held: 0 });
    expect(events("RUN_STARTED")).toHaveLength(1);
    expect(events("RUN_STARTED")[0]).toMatchObject({ policySha, mode: "live" });
    expect(events("UNIT_STARTED")).toHaveLength(2);
    expect(events("PR_OPENED")).toHaveLength(2);
    expect(events("MERGED")).toHaveLength(2);
    expect(events("UNIT_DONE")).toHaveLength(2);
    expect(events("RUN_FINISHED")[0]).toMatchObject({ reason: "queue_empty", counts: { merged: 2 } });
    expect(queue.list({ state: "done" })).toHaveLength(2);
    expect(prompts[0]).toContain("regression test");
    expect(verifyRun(db).ok).toBe(true);
  });

  it("tells each queued aspect unit what its test has to pin, and keeps the hostile prompt", async () => {
    const policy: Policy = {
      version: 1,
      generatedFrom: { spec: "s", roles: "r" },
      rules: [{ ...RULE_A, swap: true, viewOnly: true }],
    };
    policySha = writePolicy(policy, policyPath);
    queueUnits({ policy, ledger, queue, now: () => new Date(clock), aspects: ["hostile", "swap", "view-only"] });
    await runCrew(options());

    const byUnit = Object.fromEntries(patches.map((id, i) => [id, prompts[i] as string]));
    expect(Object.keys(byUnit).sort()).toEqual([`swap:${RULE_A.id}`, `test:${RULE_A.id}`, `view-only:${RULE_A.id}`]);
    expect(byUnit[`test:${RULE_A.id}`]).toBe(buildPrompt(RULE_A, "test", []).replace(/Before-probe evidence: [^\n]*/, "Before-probe evidence: no per-identity statuses were recorded."));
    expect(byUnit[`swap:${RULE_A.id}`]).toContain("pins the parent-swap denial");
    expect(byUnit[`view-only:${RULE_A.id}`]).toContain("pins the view-only denial");
  });

  it("writes the patch prompts from the target it was given", async () => {
    seed([RULE_A]);
    const bundled = bundledTarget();
    await runCrew(options({ target: { ...bundled, prompt: { ...bundled.prompt, stack: "The repository is Shop." } } }));
    expect(prompts[0]).toContain("The repository is Shop. API tests live in");
  });

  it("turns an aspect unit whose rule breaches into a fix, as for a hostile unit", async () => {
    verdicts[RULE_A.id] = "breach";
    const policy: Policy = { version: 1, generatedFrom: { spec: "s", roles: "r" }, rules: [{ ...RULE_A, viewOnly: true }] };
    policySha = writePolicy(policy, policyPath);
    queueUnits({ policy, ledger, queue, now: () => new Date(clock), aspects: ["view-only"] });
    await runCrew(options());
    expect(prompts[0]).toContain("a cross-user authorization gap was proven");
    expect(probes.map((p) => p.phase)).toEqual(["before", "after"]);
  });

  it("states the test run in the PR body", async () => {
    seed([RULE_A]);
    patchScript = () => ({
      kind: "ok",
      branch: "b",
      headSha: "h",
      committed: true,
      testRun: { command: "playwright test a.spec.ts", newTests: ["denies\nviewer", "allows owner"], verdict: "pass" },
    });
    await runCrew(options());
    expect(gh.bodies[0]).toContain(
      "Before: pass\nAfter: pass\nTest run: pass (2 new test(s): denies viewer, allows owner) — playwright test a.spec.ts\n",
    );
  });

  it("states that a fix unit with no spec had no test run", async () => {
    verdicts[RULE_A.id] = "breach";
    patchScript = () => ({ kind: "ok", branch: "b", headSha: "h", committed: true });
    seed([RULE_A]);
    await runCrew(options());
    expect(gh.bodies[0]).toContain("Before: breach\nAfter: pass\nTest run: none\n");
  });

  it("puts the replay card above the pre-merge certificate in the PR body", async () => {
    verdicts[RULE_A.id] = "breach";
    const testRun = { ...TEST_RUN, soak: { runs: 2, required: 2 } };
    patchScript = () => ({ kind: "ok", branch: "b", headSha: "h", committed: true, testRun });
    seed([RULE_A]);
    await runCrew(options());
    const body = gh.bodies[0] ?? "";
    const card = body.indexOf("### Attack Replay Card");
    const certificate = body.indexOf("### DifferentialAuthCertificate (pre-merge)");
    expect(body.indexOf(`Unit test:${RULE_A.id}`)).toBe(0);
    expect(card).toBeGreaterThan(body.indexOf("Test run: pass"));
    expect(certificate).toBeGreaterThan(card);
    expect(body).toContain("| Hostile | victim's object | deny | HTTP 200 | breach |");
    expect(body).toContain("| Owner | — | — | not probed | — |");
    const json = body.slice(certificate).split("```json\n")[1]?.split("\n```")[0] ?? "";
    expect(JSON.parse(json)).toEqual({
      unitId: `test:${RULE_A.id}`,
      ruleId: RULE_A.id,
      kind: "fix",
      before: "breach",
      after: "pass",
      testRun: { verdict: "pass", soak: { runs: 2, required: 2 } },
      ok: true,
    });
    // The certificate decided on at merge time keeps the whole test run.
    expect(events("CERTIFICATE")[0]).toMatchObject({ certificate: { testRun } });
  });

  it("records the tier override and the escalation switch on RUN_STARTED, and reports them", async () => {
    seed([RULE_A]);
    const tiers = [{ profile: "ollama", model: "qwen3.5:9b" }];
    await runCrew(options({ tiers, escalate: false }));
    expect(events("RUN_STARTED")[0]).toMatchObject({ tiers, escalate: false });
    const report = renderMorningReport(db);
    expect(report).toContain("## Provider ladder overrides");
    expect(report).toContain("tiers `ollama:qwen3.5:9b`, escalation to Claude off");
    const html = renderHtmlReport(db);
    const ladderSection = html.split("<h2>Provider ladder</h2>")[1]?.split("</section>")[0] ?? "";
    expect(ladderSection).toContain("<td>ollama:qwen3.5:9b</td><td>off</td>");
  });

  it("records escalation on and no override by default", async () => {
    seed([RULE_A]);
    await runCrew(options());
    expect(events("RUN_STARTED")[0]).toMatchObject({ escalate: true });
    expect(events("RUN_STARTED")[0]).not.toHaveProperty("tiers");
    expect(renderMorningReport(db)).not.toContain("Provider ladder overrides");
    expect(renderHtmlReport(db)).not.toContain("<h3>Overrides</h3>");
  });

  it("records mode stub on RUN_STARTED when the run is simulated", async () => {
    seed([RULE_A]);
    await runCrew(options({ mode: "stub" }));
    expect(events("RUN_STARTED")[0]).toMatchObject({ mode: "stub" });
  });

  it("treats a breach as a fix unit: re-probes after the patch and holds the PR for a human", async () => {
    verdicts[RULE_A.id] = "breach";
    seed([RULE_A]);
    const res = await runCrew(options());
    expect(res.counts).toMatchObject({ done: 1, held: 1, merged: 0 });
    expect(probes.map((p) => p.phase)).toEqual(["before", "after"]);
    expect(prompts[0]).toContain("cross-user authorization gap");
    expect(prompts[0]).toContain("Before-probe evidence: hostile: HTTP 200 (expected deny, breach).");
    expect(gh.merges).toEqual([]);
    const needs = events("NEEDS_YOU");
    expect(needs).toHaveLength(1);
    expect(events("UNIT_DONE")[0]).toMatchObject({ detail: { held: true, kind: "fix" } });
  });

  it("holds a fix whose after-probe still fails the certificate", async () => {
    verdicts[RULE_A.id] = "breach";
    afterVerdict = "breach";
    seed([RULE_A]);
    const res = await runCrew(options({ integrator: createCrewIntegrator({ gh, ledger, autoMergeFixes: true }) }));
    expect(res.counts).toMatchObject({ held: 1, merged: 0 });
    expect(gh.merges).toEqual([]);
  });

  it("merges a proven fix when fixes may auto-merge", async () => {
    verdicts[RULE_A.id] = "breach";
    seed([RULE_A]);
    const res = await runCrew(options({ integrator: createCrewIntegrator({ gh, ledger, autoMergeFixes: true }) }));
    expect(res.counts).toMatchObject({ merged: 1, held: 0 });
  });

  it("announces a held test PR once when the gate does not pass", async () => {
    gateStatus = "ERROR";
    seed([RULE_A]);
    const res = await runCrew(options());
    expect(res.counts).toMatchObject({ held: 1, merged: 0, done: 1 });
    expect(events("NEEDS_YOU")).toHaveLength(1);
    expect(gh.merges).toEqual([]);
  });

  it("finishes skipped rules, and fails broken probes, failed patches, empty patches and unknown rules", async () => {
    const skipped = rule("/api/s/{websiteId}");
    const broken = rule("/api/br/{websiteId}");
    const failing = rule("/api/f/{websiteId}");
    const empty = rule("/api/e/{websiteId}");
    verdicts[skipped.id] = "skipped";
    verdicts[broken.id] = "broken";
    patchScript = (id) =>
      id === `test:${failing.id}`
        ? { kind: "failed", reason: "worktree_failed: boom" }
        : { kind: "ok", branch: "b", headSha: "h", committed: false };
    seed([skipped, broken, failing, empty]);
    queue.enqueue({ idempotencyKey: "test:ghost", kind: "test", payload: { ruleId: "ghost" } }, { now: clock });

    const res = await runCrew(options());
    expect(res.counts).toMatchObject({ processed: 5, done: 1, failed: 4 });
    const reasons = events("UNIT_FAILED").map((e) => (e as { reason: string }).reason);
    expect(reasons).toEqual(
      expect.arrayContaining([
        "probe_broken: hostile:deny_allowed",
        "worktree_failed: boom",
        "no_changes: tirion produced no edits",
        "unknown_rule: ghost",
      ]),
    );
    expect(events("UNIT_DONE")[0]).toMatchObject({ detail: { skipped: true, reason: "no ids" } });
    expect(queue.list({ state: "failed" })).toHaveLength(4);
  });

  it("defers the unit and stops cleanly when the ladder is paused, then resumes later", async () => {
    seed([RULE_A, RULE_B]);
    const resumeAt = T0 + 60_000;
    patchScript = () => ({ kind: "paused", resumeAt });
    const first = await runCrew(options());
    expect(first.reason).toBe("providers_cooling_down");
    expect(first.counts).toMatchObject({ processed: 1, deferred: 1, done: 0 });
    expect(queue.list({ state: "queued" })).toHaveLength(2);
    expect(queue.list({ state: "queued" }).find((i) => i.notBefore !== undefined)?.notBefore).toBe(resumeAt);
    expect(events("RUN_FINISHED")[0]).toMatchObject({ reason: "providers_cooling_down" });

    // Still cooling down: the deferred unit is not leasable, the other one runs into the same pause.
    clock = T0 + 1_000;
    const second = await runCrew(options());
    expect(second.reason).toBe("providers_cooling_down");

    clock = resumeAt + 1;
    patchScript = (id) => ({ kind: "ok", branch: `crosscheck/${id}`, headSha: "h", committed: true, testRun: TEST_RUN });
    const third = await runCrew(options());
    expect(third.reason).toBe("queue_empty");
    expect(queue.list({ state: "done" })).toHaveLength(2);
    expect(verifyRun(db).ok).toBe(true);
  });

  describe("a live unit outlasts Omega's default 30 s lease", () => {
    const LIVE_MS = 45 * 60_000;

    /** The unit takes 45 minutes of the fake clock before it answers. */
    const takingLong = (answer: (id: string) => PatchOutcome): ((id: string) => PatchOutcome) => {
      return (id) => {
        clock += LIVE_MS;
        return answer(id);
      };
    };

    it("ends a unit done when 45 minutes pass during it", async () => {
      seed([RULE_A]);
      patchScript = takingLong(patchScript);
      const res = await runCrew(options());
      expect(res.counts).toMatchObject({ processed: 1, done: 1, failed: 0, merged: 1 });
      expect(queue.list({ state: "done" })).toHaveLength(1);
      expect(verifyRun(db).ok).toBe(true);
    });

    it("ends a unit failed when 45 minutes pass during it", async () => {
      seed([RULE_A]);
      patchScript = takingLong(() => ({ kind: "failed", reason: "worktree_failed: boom" }));
      const res = await runCrew(options());
      expect(res.counts).toMatchObject({ processed: 1, done: 0, failed: 1 });
      expect(queue.list({ state: "failed" })).toHaveLength(1);
    });

    it("defers a unit that pauses after 45 minutes and finishes it when it is resumed", async () => {
      seed([RULE_A]);
      let resumeAt = 0;
      patchScript = takingLong(() => {
        resumeAt = clock + 60_000;
        return { kind: "paused", resumeAt };
      });
      const first = await runCrew(options());
      expect(first.reason).toBe("providers_cooling_down");
      expect(queue.list({ state: "queued" }).map((i) => i.notBefore)).toEqual([resumeAt]);

      clock = resumeAt + 1;
      patchScript = takingLong((id) => ({ kind: "ok", branch: `crosscheck/${id}`, headSha: "h", committed: true, testRun: TEST_RUN }));
      const second = await runCrew(options());
      expect(second.reason).toBe("queue_empty");
      expect(second.counts).toMatchObject({ done: 1, failed: 0 });
      expect(queue.list({ state: "done" })).toHaveLength(1);
    });

    it("still recovers a killed run's lease at once, without moving any other queue time", async () => {
      seed([RULE_A]);
      const killed = queue.lease("killed-run", { now: clock });
      expect(killed?.item.leaseExpiresAt).toBe(clock + UNIT_LEASE_MS);
      const res = await runCrew(options());
      expect(res.counts).toMatchObject({ recovered: 1, done: 1, failed: 0 });
      const [done] = queue.list({ state: "done" });
      expect(done).toMatchObject({ attempts: 1 });
      expect(done?.notBefore).toBeUndefined();
    });
  });

  describe("sleeping through cooldowns", () => {
    const COOLDOWN = 60_000;
    let waits: number[];

    beforeEach(() => {
      waits = [];
    });

    const sleep = async (ms: number): Promise<void> => {
      waits.push(ms);
      clock += ms;
    };

    /** Every tier is cooling down on the first patch only. */
    const pauseOnce = (): void => {
      let paused = false;
      const ok = patchScript;
      patchScript = (id) => {
        if (paused) return ok(id);
        paused = true;
        return { kind: "paused", resumeAt: clock + COOLDOWN };
      };
    };

    it("sleeps until the cooldown ends, then retries the paused unit", async () => {
      seed([RULE_A]);
      pauseOnce();
      const res = await runCrew(options({ stopAt: T0 + 10 * COOLDOWN, sleep, maxUnits: 1 }));
      expect(waits).toEqual([COOLDOWN]);
      expect(patches).toEqual([`test:${RULE_A.id}`, `test:${RULE_A.id}`]);
      expect(res.counts).toMatchObject({ processed: 1, done: 1 });
      expect(res.counts).not.toHaveProperty("deferred");
      expect(events("RUN_SLEPT")).toEqual([
        {
          type: "RUN_SLEPT",
          at: new Date(T0).toISOString(),
          until: new Date(T0 + COOLDOWN).toISOString(),
          reason: "all_tiers_cooling_down",
        },
      ]);
      expect(verifyRun(db).ok).toBe(true);
    });

    it("sleeps again when a timer fires early", async () => {
      seed([RULE_A]);
      pauseOnce();
      const early = async (ms: number): Promise<void> => sleep(Math.max(1, ms - 1));
      const res = await runCrew(options({ stopAt: T0 + 10 * COOLDOWN, sleep: early }));
      expect(waits).toEqual([COOLDOWN - 1, 1]);
      expect(res.reason).toBe("queue_empty");
    });

    it("sleeps no later than stopAt and ends the run there", async () => {
      seed([RULE_A]);
      pauseOnce();
      const res = await runCrew(options({ stopAt: T0 + 5_000, sleep }));
      expect(waits).toEqual([5_000]);
      expect(res.reason).toBe("stop_at");
      expect(patches).toHaveLength(1);
      expect(events("RUN_SLEPT")).toMatchObject([{ until: new Date(T0 + 5_000).toISOString() }]);
      expect(queue.list({ state: "queued" })).toHaveLength(1);
    });

    it("waits on a real timer by default", async () => {
      seed([RULE_A]);
      const started = Date.now();
      const realClock = (): number => T0 + (Date.now() - started);
      // The real-time window opens when the unit pauses, so slow set-up cannot eat it.
      const WINDOW_MS = 100;
      let pausedAt: number | undefined;
      const opts = options({ now: realClock });
      patchScript = () => {
        pausedAt = realClock();
        opts.stopAt = pausedAt + WINDOW_MS;
        return { kind: "paused", resumeAt: pausedAt + 60_000 };
      };
      const res = await runCrew(opts);
      expect(res.reason).toBe("stop_at");
      expect(pausedAt).toBeDefined();
      expect(realClock()).toBeGreaterThanOrEqual((pausedAt ?? 0) + WINDOW_MS);
      expect(events("RUN_SLEPT")).toHaveLength(1);
    });

    it("does not sleep without stopAt", async () => {
      seed([RULE_A]);
      pauseOnce();
      const res = await runCrew(options({ sleep }));
      expect(res.reason).toBe("providers_cooling_down");
      expect(waits).toEqual([]);
      expect(events("RUN_SLEPT")).toEqual([]);
    });
  });

  it("reports units_deferred when only not-yet-leasable units remain", async () => {
    seed([RULE_A]);
    patchScript = () => ({ kind: "paused", resumeAt: T0 + 60_000 });
    await runCrew(options());
    const again = await runCrew(options({ maxUnits: 5 }));
    expect(again.reason).toBe("units_deferred");
  });

  it("honours maxUnits and stopAt", async () => {
    seed([RULE_A, RULE_B]);
    const limited = await runCrew(options({ maxUnits: 1 }));
    expect(limited.reason).toBe("max_units");
    expect(limited.counts["processed"]).toBe(1);
    const stopped = await runCrew(options({ stopAt: clock }));
    expect(stopped.reason).toBe("stop_at");
    expect(stopped.counts["processed"]).toBe(0);
    expect(queue.list({ state: "queued" })).toHaveLength(1);
  });

  it("rejects a policy whose hash differs from the pre-registered one", async () => {
    seed([RULE_A]);
    await expect(runCrew(options({ policySha: "0".repeat(64) }))).rejects.toThrow(/policy hash mismatch/);
    expect(events("RUN_STARTED")).toHaveLength(0);
  });

  it("prunes at startup and drops branches only of merged and failed units", async () => {
    const dropped: string[] = [];
    let leftovers = ["old"];
    const hygienic: CrewPatcher = {
      ...patcher,
      prune: async () => leftovers,
      dropBranch: async (id) => void dropped.push(id),
    };
    const failing = rule("/api/f/{websiteId}");
    const held = rule("/api/h/{websiteId}");
    verdicts[held.id] = "breach";
    const ok = patchScript;
    patchScript = (id) => (id === `test:${failing.id}` ? { kind: "failed", reason: "boom" } : ok(id));
    seed([RULE_A, failing, held]);
    await runCrew(options({ patcher: hygienic }));
    expect(dropped.sort()).toEqual([`test:${RULE_A.id}`, `test:${failing.id}`].sort());
    expect(events("WORKTREES_PRUNED")).toEqual([expect.objectContaining({ removed: ["old"] })]);

    leftovers = [];
    await runCrew(options({ patcher: hygienic }));
    expect(events("WORKTREES_PRUNED")).toHaveLength(1);
  });

  it("holds a test unit whose patch carries no passing test run", async () => {
    patchScript = () => ({ kind: "ok", branch: "b", headSha: "h", committed: true });
    seed([RULE_A]);
    const res = await runCrew(options());
    expect(res.counts).toMatchObject({ held: 1, merged: 0 });
    expect(gh.merges).toEqual([]);
  });

  describe("sonar fix-up round", () => {
    const UNIT = `test:${RULE_A.id}`;
    const BRANCH = `crosscheck/${UNIT}`;
    const NEW_RUN = { command: "c2", newTests: ["t2"], verdict: "pass" as const };
    const ISSUE = { rule: "ts:S1764", severity: "MAJOR", type: "BUG", message: "same\noperands", component: "src/a.ts", line: 3 };

    let statuses: SonarReceipt["status"][];
    let waited: string[];
    let pushed: string[];
    let fixupFlags: boolean[];
    let seeded: string[];
    /** What the second `patch` call of a unit returns. */
    let fixupOutcome: PatchOutcome;

    const fixPatcher: CrewPatcher = {
      async patch({ unit, prompt, fixup }) {
        patches.push(unit.id);
        prompts.push(prompt);
        fixupFlags.push(fixup === true);
        return fixup ? fixupOutcome : patchScript(unit.id);
      },
      async seedCommit({ unitId, branch }) {
        seeded.push(unitId);
        return { branch, headSha: `seed-${unitId}`, file: "src/lib/crosscheck-sonar-drill.ts" };
      },
    };

    const redGate: CrewGate = {
      async wait({ pr, headSha }) {
        gateHook();
        const status = statuses.shift() ?? "OK";
        waited.push(headSha);
        const analyzedSha = status === "TIMEOUT" || status === "CONFLICT" ? "" : headSha;
        const at = new Date(clock).toISOString();
        ledger.append({ type: "GATE_VERDICT", at, pr, headSha, analyzedSha, status });
        const red = status === "ERROR";
        const conditions = red
          ? [
              { status: "ERROR", metricKey: "new_bugs", actualValue: "1", errorThreshold: "0" },
              { status: "OK", metricKey: "new_coverage" },
            ]
          : [];
        return { pr, headSha, analyzedSha, status, conditions, ...(red ? { issues: [ISSUE] } : {}), at };
      },
    };

    /** The real integrator; pushing a fix-up also moves the fake PR's head, as GitHub would. */
    function fixIntegrator(autoMergeFixes = false): CrewIntegrator {
      const real = createCrewIntegrator({ gh, ledger, autoMergeFixes, now: () => new Date(clock) });
      return {
        ...real,
        async pushFixup(input) {
          pushed.push(input.headSha);
          gh.prs.set(input.pr, { ...(gh.prs.get(input.pr) as PrState), headSha: input.headSha });
          return real.pushFixup(input);
        },
      };
    }

    const run = (over: Partial<RunCrewOptions> = {}) =>
      runCrew(options({ patcher: fixPatcher, gate: redGate, integrator: fixIntegrator(), ...over }));

    const story = (): string[] =>
      ledger
        .list()
        .map((e) => e.event)
        .flatMap((e) => {
          if (e.type === "GATE_VERDICT") return [`${e.type} ${e.status}`];
          return e.type.startsWith("SONAR_") || e.type === "MERGED" ? [e.type] : [];
        });

    const crashOnce = (): (() => void) => {
      let crashed = false;
      return () => {
        if (crashed) return;
        crashed = true;
        throw new Error("simulated SIGKILL");
      };
    };

    beforeEach(() => {
      statuses = ["ERROR", "OK"];
      waited = [];
      pushed = [];
      fixupFlags = [];
      seeded = [];
      fixupOutcome = { kind: "ok", branch: BRANCH, headSha: "green", committed: true, testRun: NEW_RUN };
    });

    it("fixes a red gate once and merges with the new head and the new test run", async () => {
      seed([RULE_A]);
      const res = await run();
      expect(res.counts).toMatchObject({ merged: 1, held: 0 });
      expect(story()).toEqual([
        "GATE_VERDICT ERROR",
        "SONAR_FIXUP_STARTED",
        "SONAR_FIXUP_PUSHED",
        "GATE_VERDICT OK",
        "SONAR_FIXUP_PASSED",
        "MERGED",
      ]);
      const fromSha = `sha-${BRANCH}`;
      expect(events("SONAR_FIXUP_STARTED")[0]).toMatchObject({
        unitId: UNIT,
        fromSha,
        conditions: [{ metricKey: "new_bugs", actualValue: "1", errorThreshold: "0" }],
        issues: [ISSUE],
      });
      expect(events("SONAR_FIXUP_PUSHED")[0]).toMatchObject({ fromSha, headSha: "green" });
      expect(events("CERTIFICATE")).toEqual([
        expect.objectContaining({ headSha: "green", certificate: expect.objectContaining({ testRun: NEW_RUN }) }),
      ]);
      expect(waited).toEqual([fromSha, "green"]);
      expect(fixupFlags).toEqual([false, true]);
      expect(prompts[1]).toContain("- ts:S1764 MAJOR src/a.ts:3 same operands");
      expect(events("PR_OPENED")).toHaveLength(1);
      expect(events("NEEDS_YOU")).toEqual([]);
      expect(verifyRun(db).ok).toBe(true);
    });

    it("holds with NEEDS_YOU when the gate stays red, and never tries a second round", async () => {
      statuses = ["ERROR", "ERROR"];
      seed([RULE_A]);
      const res = await run();
      expect(res.counts).toMatchObject({ held: 1, merged: 0, done: 1, failed: 0 });
      expect(events("SONAR_FIXUP_FAILED")).toEqual([expect.objectContaining({ reason: "gate ERROR on green" })]);
      expect(events("NEEDS_YOU")).toHaveLength(1);
      expect(events("UNIT_DONE")[0]).toMatchObject({ detail: { held: true } });
      expect(events("MERGED")).toEqual([]);
      await run();
      expect(patches).toHaveLength(2);
      expect(events("SONAR_FIXUP_STARTED")).toHaveLength(1);
    });

    const ok = { kind: "ok" as const, branch: BRANCH, headSha: "green", committed: true, testRun: NEW_RUN };
    it.each<[string, PatchOutcome, string]>([
      ["fails", { kind: "failed", reason: "generated_test_failed: t" }, "generated_test_failed: t"],
      ["commits nothing", { ...ok, committed: false }, "no_changes: tirion produced no new commit"],
      ["leaves the head where it was", { ...ok, headSha: `head-${UNIT}` }, "no_changes: tirion produced no new commit"],
      ["has no passing test run", { kind: "ok", branch: BRANCH, headSha: "green", committed: true }, "test_run_not_pass"],
    ])("holds the unit when the fix-up patch %s", async (_name, result, reason) => {
      fixupOutcome = result;
      seed([RULE_A]);
      const res = await run();
      expect(res.counts).toMatchObject({ held: 1, merged: 0, failed: 0 });
      expect(events("SONAR_FIXUP_FAILED")).toEqual([expect.objectContaining({ reason })]);
      expect(events("NEEDS_YOU")).toHaveLength(1);
      expect(events("UNIT_FAILED")).toEqual([]);
      expect(pushed).toEqual([]);
      expect(waited).toHaveLength(1);
      expect(gh.merges).toEqual([]);
    });

    it.each<SonarReceipt["status"]>(["TIMEOUT", "CONFLICT", "WARN", "NONE"])("holds a %s gate without a fix-up", async (status) => {
      statuses = [status];
      seed([RULE_A]);
      const res = await run();
      expect(res.counts).toMatchObject({ held: 1, merged: 0 });
      expect(patches).toHaveLength(1);
      expect(events("SONAR_FIXUP_STARTED")).toEqual([]);
    });

    it("re-probes a fix unit on the new head and holds it when the probe does not pass", async () => {
      verdicts[RULE_A.id] = "breach";
      fixupOutcome = { kind: "ok", branch: BRANCH, headSha: "green", committed: true };
      let afterCalls = 0;
      const flaky: CrewProber = {
        async probe(r, phase) {
          probes.push({ rule: r.id, phase });
          const verdict = phase === "before" || ++afterCalls > 1 ? "breach" : "pass";
          return outcome(r, verdict, "deny_allowed");
        },
      };
      seed([RULE_A]);
      const res = await run({ prober: flaky, integrator: fixIntegrator(true) });
      expect(res.counts).toMatchObject({ held: 1, merged: 0 });
      expect(events("SONAR_FIXUP_FAILED")).toEqual([expect.objectContaining({ reason: "after_probe breach on green" })]);
      expect(waited).toHaveLength(1);
    });

    it("merges a fix unit after a passing after-probe on the new head", async () => {
      verdicts[RULE_A.id] = "breach";
      fixupOutcome = { kind: "ok", branch: BRANCH, headSha: "green", committed: true };
      seed([RULE_A]);
      const res = await run({ integrator: fixIntegrator(true) });
      expect(res.counts).toMatchObject({ merged: 1 });
      expect(probes.map((p) => p.phase)).toEqual(["before", "after", "after"]);
    });

    it("defers a paused fix-up and finishes the same round later", async () => {
      fixupOutcome = { kind: "paused", resumeAt: T0 + 60_000 };
      seed([RULE_A]);
      expect((await run()).reason).toBe("providers_cooling_down");
      clock = T0 + 60_001;
      fixupOutcome = ok;
      expect((await run()).counts).toMatchObject({ merged: 1 });
      expect(events("SONAR_FIXUP_STARTED")).toHaveLength(1);
      expect(waited).toEqual([`sha-${BRANCH}`, "green"]);
    });

    it("resumes after a crash that follows the fix-up push without a second fix-up", async () => {
      let waits = 0;
      const crash = crashOnce();
      gateHook = () => {
        if (++waits === 2) crash();
      };
      seed([RULE_A]);
      await expect(run()).rejects.toThrow("simulated SIGKILL");
      expect(events("SONAR_FIXUP_PUSHED")).toHaveLength(1);
      const res = await run();
      expect(res.counts).toMatchObject({ merged: 1, recovered: 1 });
      expect(patches).toHaveLength(2);
      expect(pushed).toEqual(["green"]);
      expect(events("SONAR_FIXUP_STARTED")).toHaveLength(1);
      expect(events("SONAR_FIXUP_PUSHED")).toHaveLength(1);
      expect(verifyRun(db).ok).toBe(true);
    });

    it("resumes after a crash between the passed fix-up and the merge", async () => {
      const crash = crashOnce();
      const real = fixIntegrator();
      const integrator: CrewIntegrator = {
        ...real,
        async merge(input) {
          crash();
          return real.merge(input);
        },
      };
      seed([RULE_A]);
      await expect(run({ integrator })).rejects.toThrow("simulated SIGKILL");
      expect((await run({ integrator })).counts).toMatchObject({ merged: 1 });
      expect(events("SONAR_FIXUP_PASSED")).toHaveLength(1);
      expect(events("CERTIFICATE")[0]).toMatchObject({ headSha: "green" });
      expect(waited).toHaveLength(2);
    });

    it("keeps a recorded fix-up failure after a crash, without patching again", async () => {
      fixupOutcome = { kind: "failed", reason: "boom" };
      const crash = crashOnce();
      const append = ledger.append.bind(ledger);
      const dying: Ledger = {
        ...ledger,
        append(event) {
          if (event.type === "NEEDS_YOU") crash();
          return append(event);
        },
      };
      seed([RULE_A]);
      await expect(run({ ledger: dying })).rejects.toThrow("simulated SIGKILL");
      expect((await run()).counts).toMatchObject({ held: 1 });
      expect(patches).toHaveLength(2);
      expect(events("SONAR_FIXUP_FAILED")).toHaveLength(1);
      expect(events("NEEDS_YOU")).toHaveLength(1);
    });

    it("seeds the demo bug once, on the first unit that commits, before its PR", async () => {
      statuses = ["OK", "OK"];
      seed([RULE_A, RULE_B]);
      await run({ seedSonarRed: true });
      expect(seeded).toHaveLength(1);
      expect(events("SONAR_RED_SEEDED")).toEqual([
        expect.objectContaining({
          unitId: seeded[0],
          headSha: `seed-${seeded[0]}`,
          branch: `crosscheck/${seeded[0]}`,
          file: "src/lib/crosscheck-sonar-drill.ts",
        }),
      ]);
      const types = ledger.list().map((e) => e.event.type);
      expect(types.indexOf("SONAR_RED_SEEDED")).toBeLessThan(types.indexOf("PR_OPENED"));
    });

    it("does not seed unless asked, and refuses a patcher that cannot seed", async () => {
      seed([RULE_A]);
      await expect(runCrew(options({ seedSonarRed: true }))).rejects.toThrow("can seed a commit");
      await run();
      expect(seeded).toEqual([]);
    });

    it("announces a failed seed and carries on with the unit", async () => {
      statuses = ["OK"];
      seed([RULE_A]);
      const patcher: CrewPatcher = {
        ...fixPatcher,
        async seedCommit() {
          throw new Error("hook said no");
        },
      };
      expect((await run({ patcher, seedSonarRed: true })).counts).toMatchObject({ merged: 1 });
      expect(events("SONAR_RED_SEEDED")).toEqual([]);
      expect(events("NEEDS_YOU")[0]).toMatchObject({ reason: "seeding the Sonar demo bug failed: hook said no" });
    });

    it("writes a prompt that names every failed condition and finding", () => {
      const receipt: SonarReceipt = {
        pr: 1,
        headSha: "h",
        analyzedSha: "h",
        status: "ERROR",
        conditions: [{ status: "ERROR", metricKey: "new_coverage" }, { status: "OK", metricKey: "new_bugs" }],
        issues: [ISSUE, { ...ISSUE, rule: "ts:S2", line: null }],
        at: "t",
      };
      const text = buildSonarFixupPrompt(RULE_A, "fix", receipt);
      expect(text).toContain("- new_coverage: actual unknown, error threshold unknown");
      expect(text).not.toContain("new_bugs");
      expect(text).toContain("- ts:S1764 MAJOR src/a.ts:3 same operands");
      expect(text).toContain("- ts:S2 MAJOR src/a.ts same operands");
      expect(text).toContain("Do not weaken, skip or delete the unit's tests, and do not touch unrelated files.");
      expect(text).toContain("`git diff --name-only origin/master...HEAD`");
      expect(text).toContain("`<name>.test.ts`");
      expect(text).not.toContain("route.test.ts");

      const bare = buildSonarFixupPrompt(RULE_A, "test", { ...receipt, conditions: [], issues: [] });
      expect(bare).toContain("- none listed: fix what the failed conditions describe");
      expect(bare).not.toContain("route.test.ts");
      expect(bare).not.toContain("git diff");

      const bugs = buildSonarFixupPrompt(RULE_A, "fix", {
        ...receipt,
        conditions: [{ status: "ERROR", metricKey: "new_bugs" }],
      });
      expect(bugs).not.toContain("git diff");
      expect(bugs).not.toContain(".test.ts");
    });
  });

  describe("crash recovery", () => {
    it("a crash after the PR is opened leaves no duplicate PR, patch or merge on the next run", async () => {
      seed([RULE_A, RULE_B]);
      let crash = true;
      gateHook = () => {
        if (crash) {
          crash = false;
          throw new Error("simulated SIGKILL");
        }
      };
      await expect(runCrew(options())).rejects.toThrow("simulated SIGKILL");
      expect(events("RUN_FINISHED")).toHaveLength(0);
      expect(queue.list({ state: "leased" })).toHaveLength(1);
      expect(events("PR_OPENED")).toHaveLength(1);

      const res = await runCrew(options());
      expect(res.reason).toBe("queue_empty");
      expect(res.counts).toMatchObject({ recovered: 1, done: 2, merged: 2 });
      expect(patches).toHaveLength(2); // the crashed unit was not patched again
      expect(gh.created).toHaveLength(2);
      expect(gh.merges).toHaveLength(2);
      expect(events("PR_OPENED")).toHaveLength(2);
      expect(events("MERGED")).toHaveLength(2);
      const verdict = verifyRun(db);
      expect(verdict).toMatchObject({ ok: true, duplicatePrs: [], duplicateMerges: [], unitsDone: 2 });
    });

    it("a crash between the merge and the lease completion does not merge again", async () => {
      seed([RULE_A]);
      const inner = createCrewIntegrator({ gh, ledger });
      let crash = true;
      const integrator: CrewIntegrator = {
        openPr: (i) => inner.openPr(i),
        async merge(i) {
          const out = await inner.merge(i);
          if (crash) {
            crash = false;
            throw new Error("killed after merge");
          }
          return out;
        },
      };
      await expect(runCrew(options({ integrator }))).rejects.toThrow("killed after merge");
      const res = await runCrew(options({ integrator }));
      expect(res.counts).toMatchObject({ done: 1, merged: 1 });
      expect(gh.merges).toHaveLength(1);
      expect(events("MERGED")).toHaveLength(1);
      expect(verifyRun(db).ok).toBe(true);
    });

    it("a crash after the PR event but before the progress save reuses the ledger's PR", async () => {
      seed([RULE_A]);
      const inner = createCrewIntegrator({ gh, ledger });
      let crash = true;
      const integrator: CrewIntegrator = {
        merge: (i) => inner.merge(i),
        async openPr(i) {
          const pr = await inner.openPr(i);
          if (crash) {
            crash = false;
            throw new Error("killed after PR event");
          }
          return pr;
        },
      };
      await expect(runCrew(options({ integrator }))).rejects.toThrow("killed after PR event");
      // Progress survived only up to the patch; the PR comes back from the ledger.
      const res = await runCrew(options({ integrator }));
      expect(res.counts).toMatchObject({ done: 1, merged: 1 });
      expect(gh.created).toHaveLength(1);
      expect(patches).toHaveLength(1);
      expect(events("PR_OPENED")).toHaveLength(1);
    });

    it("completes a lease whose verdict is already in the ledger without running the unit", async () => {
      seed([RULE_A, RULE_B]);
      ledger.append({ type: "UNIT_DONE", at: new Date(clock).toISOString(), unitId: `test:${RULE_A.id}` });
      ledger.append({ type: "UNIT_FAILED", at: new Date(clock).toISOString(), unitId: `test:${RULE_B.id}`, reason: "earlier" });
      const res = await runCrew(options());
      expect(res.counts["processed"]).toBe(2);
      expect(probes).toEqual([]);
      expect(queue.list({ state: "done" })).toHaveLength(1);
      expect(queue.list({ state: "failed" })).toHaveLength(1);
    });

    it("fails a unit whose retries are exhausted after repeated crashes", async () => {
      queue.enqueue(
        { idempotencyKey: "test:doomed", kind: "test", payload: { ruleId: RULE_A.id }, maxAttempts: 1 },
        { now: clock },
      );
      seed([RULE_A]);
      const leased = queue.lease("w", { now: clock, idempotencyKey: "test:doomed" });
      expect(leased).toBeDefined();
      // A second crash on the same unit exhausts its single retry.
      queue.expireLeases({ now: clock + UNIT_LEASE_MS + 1 });
      const again = queue.lease("w", { now: clock + UNIT_LEASE_MS + 1, idempotencyKey: "test:doomed" });
      expect(again).toBeDefined();
      const res = await runCrew(options({ now: () => clock + UNIT_LEASE_MS + 2 }));
      expect(res.counts["recovered"]).toBe(1);
      expect(events("UNIT_FAILED")[0]).toMatchObject({ unitId: "test:doomed" });
      expect((events("UNIT_FAILED")[0] as { reason: string }).reason).toMatch(/^retries_exhausted/);
      expect(queue.list({ state: "dead" })).toHaveLength(1);
    });

    it("accepts an injected state store and leaves it open", async () => {
      seed([RULE_A]);
      const state = openState(db);
      const res = await runCrew(options({ state }));
      expect(res.counts["merged"]).toBe(1);
      expect(await state.get(`unit:test:${RULE_A.id}`)).toMatchObject({ before: "pass" });
      state.close();
    });
  });

  describe("lessons memory", () => {
    const memory = (): LessonsMemory => new LessonsMemory(join(dir, "lessons"));
    const lessonsOf = () => events("LESSON_RECORDED").map((e) => (e as Extract<LedgerEvent, { type: "LESSON_RECORDED" }>).lesson);

    it("records each unit's lesson and feeds it into later prompts", async () => {
      seed([RULE_A, RULE_B]);
      patchScript = () => ({
        kind: "ok",
        branch: "b",
        headSha: "h",
        committed: true,
        testRun: TEST_RUN,
        changes: { files: ["tests/api/a.spec.ts"], helpers: [{ from: "./fixtures", names: ["viewer"] }] },
      });
      await runCrew(options({ lessons: memory() }));
      expect(lessonsOf().map((l) => l.outcome)).toEqual(["merged", "merged"]);
      expect(prompts[0]).not.toContain("Lessons from earlier units:");
      expect(prompts[1]).toContain(`Lessons from earlier units:\n- ${lessonsOf()[0]?.text}\n`);
      expect(lessonsOf()[0]?.text).toContain("using viewer from ./fixtures");
      expect(events("LESSONS_RECALLED")).toEqual([
        expect.objectContaining({ unitId: `test:${RULE_B.id}`, lessonUnitIds: [`test:${RULE_A.id}`] }),
      ]);
      const report = renderMorningReport(db);
      expect(report).toContain("## Lessons learned (2)");
      expect(report).toContain("(injected into 1 prompt(s))");
      expect(report).toContain("Prompts that received lessons: 1");
      expect(report.indexOf(lessonsOf()[1]?.text ?? "?")).toBeLessThan(report.indexOf(lessonsOf()[0]?.text ?? "?"));
    });

    it("teaches why a unit failed and what a later merge did differently, and counts failure lessons", async () => {
      seed([RULE_A, RULE_B]);
      const ok = patchScript;
      patchScript = (id) => {
        if (id === `test:${RULE_A.id}`) {
          const first = { type: "TEST_RUN" as const, at: "a", unitId: id, command: "c", files: [], newTests: [] };
          ledger.append({ ...first, passed: [], failed: ["x"], verdict: "fail", assertion: "expected 404 but got 200" });
          return { kind: "failed", reason: "generated_test_failed: x" };
        }
        const changes = { files: ["tests/api/b.spec.ts"], helpers: [{ from: "./fixtures", names: ["viewer"] }] };
        return { ...(ok(id) as Extract<PatchOutcome, { kind: "ok" }>), changes };
      };
      await runCrew(options({ lessons: memory() }));
      const [failure, merged] = lessonsOf();
      expect(failure?.text).toBe(
        `test:${RULE_A.id} failed TEST_RUN: generated_test_failed: x; assertion: expected 404 but got 200.`,
      );
      expect(merged?.text).toContain(`unlike the failed test:${RULE_A.id} it used viewer`);
      expect(events("LESSONS_RECALLED")).toEqual([
        expect.objectContaining({ unitId: `test:${RULE_B.id}`, lessonUnitIds: [`test:${RULE_A.id}`], results: ["failure"] }),
      ]);
      expect(renderMorningReport(db)).toContain("Prompts that received a failure lesson: 1");
    });

    it("names the reviewer's hold reasons in the lesson of a held unit", async () => {
      seed([RULE_A]);
      const reviewer = createStubReviewer(JSON.stringify({ verdict: "hold", reasons: ["hostile sent by admin"] }));
      await runCrew(options({ reviewer, lessons: memory() }));
      expect(lessonsOf()[0]?.text).toBe(`test:${RULE_A.id} was not merged, reviewer held: hostile sent by admin.`);
    });

    it("classifies test-run, other, Sonar and held endings", async () => {
      const failing = rule("/api/f/{websiteId}");
      const other = rule("/api/o/{websiteId}");
      const held = rule("/api/h/{websiteId}");
      const skipped = rule("/api/s/{websiteId}");
      verdicts[held.id] = "breach";
      verdicts[skipped.id] = "skipped";
      const ok = patchScript;
      patchScript = (id) => {
        if (id === `test:${failing.id}`) return { kind: "failed", reason: "generated_test_failed: x" };
        if (id === `test:${other.id}`) return { kind: "failed", reason: "exit 1" };
        return ok(id);
      };
      seed([failing, other, held, skipped]);
      await runCrew(options({ lessons: memory() }));
      const byUnit = Object.fromEntries(lessonsOf().map((l) => [l.ruleId, [l.kind, l.outcome]]));
      expect(byUnit).toEqual({
        [failing.id]: ["test", "test_run_failed"],
        [other.id]: ["test", "failed"],
        [held.id]: ["fix", "failed"],
      });
    });

    it("records the failing Sonar conditions", async () => {
      seed([RULE_A]);
      const failingGate: CrewGate = {
        async wait({ pr, headSha }) {
          const conditions = [
            { status: "ERROR", metricKey: "new_coverage" },
            { status: "OK", metricKey: "new_bugs" },
          ];
          return { pr, headSha, analyzedSha: headSha, status: "ERROR", conditions, at: "" };
        },
      };
      await runCrew(options({ gate: failingGate, lessons: memory() }));
      expect(lessonsOf()[0]).toMatchObject({ outcome: "sonar_failed", sonarFailures: ["new_coverage"] });
    });

    it("records units whose retries ran out", async () => {
      queue.enqueue(
        { idempotencyKey: "test:doomed", kind: "test", payload: { ruleId: RULE_A.id }, maxAttempts: 1 },
        { now: clock },
      );
      seed([RULE_A]);
      queue.lease("w", { now: clock, idempotencyKey: "test:doomed" });
      queue.expireLeases({ now: clock + UNIT_LEASE_MS + 1 });
      queue.lease("w", { now: clock + UNIT_LEASE_MS + 1, idempotencyKey: "test:doomed" });
      await runCrew(options({ now: () => clock + UNIT_LEASE_MS + 2, lessons: memory() }));
      expect(lessonsOf()[0]).toMatchObject({ unitId: "test:doomed", outcome: "failed" });
    });

    it("logs LESSON_ERROR and still completes the units when the store throws", async () => {
      seed([RULE_A]);
      const broken: Lessons = {
        record: async () => {
          throw new Error("disk full");
        },
        recall: async () => {
          throw "unreadable";
        },
      };
      const res = await runCrew(options({ lessons: broken }));
      expect(res.counts).toMatchObject({ done: 1, merged: 1, failed: 0 });
      expect(events("LESSON_ERROR").map((e) => (e as { error: string }).error)).toEqual(["unreadable", "disk full"]);
      expect(events("LESSON_RECORDED")).toEqual([]);
      expect(prompts[0]).not.toContain("Lessons from earlier units:");
      expect(renderMorningReport(db)).toContain("Lessons memory errors: 2");
      expect(verifyRun(db).ok).toBe(true);
    });
  });

  it("reports an already merged PR as merged work", async () => {
    seed([RULE_A]);
    const integrator: CrewIntegrator = {
      openPr: async () => ({ number: 7, headSha: "h" }),
      merge: async () => ({ kind: "already_merged" }),
    };
    const res = await runCrew(options({ integrator }));
    expect(res.counts).toMatchObject({ merged: 1, done: 1 });
    expect(events("UNIT_DONE")[0]).toMatchObject({ detail: { alreadyMerged: true } });
  });
});

describe("buildPrompt", () => {
  const evidence = [
    { identity: "hostile", expect: "deny", status: 401, verdict: "pass" },
    { identity: "owner", expect: "allow", status: 200, verdict: "pass" },
  ] as const;

  it.each(["test", "fix"] as const)("gives a %s unit the repository, rule, evidence and command rules", (kind) => {
    const text = buildPrompt(RULE_A, kind, evidence);
    for (const part of [
      "The repository is Umami (Next.js + Prisma). API tests live in `tests/api/*.spec.ts`.",
      "`tests/api/fixtures.ts`, `tests/api/client.ts` and `tests/api/paths.ts`",
      "`viewer`, who owns nothing",
      "Umami answers a denied signed-in user with 401.",
      "Policy for GET /api/a/{websiteId} (resource website, action view): owner allow, collaborator allow, hostile deny.",
      "Before-probe evidence: hostile: HTTP 401 (expected deny, pass); owner: HTTP 200 (expected allow, pass).",
      "Never install packages, never use the network, and never run the Umami test suite",
      "no `node -e`, no `$(...)`, no `eval`",
      "Finish with a one-paragraph summary.",
    ]) {
      expect(text).toContain(part);
    }
  });

  it("fills a missing expectation from the rule and denies a swapped child", () => {
    const records = [
      { identity: "owner", status: 200, verdict: "pass" },
      { identity: "collaborator", status: 200, verdict: "pass", reason: "not_printed" },
      { identity: "hostile", status: 401, verdict: "pass" },
      { identity: "hostile-swap", status: 200, verdict: "breach", reason: "victim_data_returned" },
    ] as const;
    const text = buildPrompt(RULE_A, "fix", records);
    expect(text.split("\n").find((l) => l.startsWith("Before-probe evidence"))).toBe(
      "Before-probe evidence: owner: HTTP 200 (expected allow, pass); collaborator: HTTP 200 (expected allow, pass); " +
        "hostile: HTTP 401 (expected deny, pass); hostile-swap: HTTP 200 (expected deny, breach: victim_data_returned).",
    );
    expect(text).not.toContain("undefined");
  });

  it("limits a fix to the route, its unit test and the permission file", () => {
    const text = buildPrompt(RULE_A, "fix", evidence);
    expect(text).toContain(
      "Edit only the route file src/app/api/x/route.ts, its sibling unit test src/app/api/x/route.test.ts and, if needed, the permission file src/permissions/website.ts.",
    );
    expect(text).toContain("Do not edit any other test, policy.json or any locked file.");
  });

  it("asks a larger fix for a Vitest route test, and a test unit for none", () => {
    const fix = buildPrompt(RULE_A, "fix", evidence);
    expect(fix).toContain(
      "If your change adds 20 or more lines under src/, also add or update the Vitest unit test next to the route file (`route.test.ts` in the same folder), written like the existing `src/app/api/**/route.test.ts` files (same mocking of `@/queries/prisma`, `@/permissions` and `parseRequest`), so the new lines are covered. Do not run it.",
    );
    expect(fix).toContain("src/app/api/x/route.test.ts");

    const test = buildPrompt(RULE_A, "test", evidence);
    expect(test).not.toContain("route.test.ts");
    expect(test).not.toContain("20 or more lines");
  });

  it("asks a test unit for one denial test under tests/", () => {
    const text = buildPrompt(RULE_A, "test", evidence);
    expect(text).toContain("Add ONE focused test to the spec file that matches the route's area");
    expect(text).toContain("the hostile identity is denied on `GET /api/a/{websiteId}` using an ID owned by another");
    expect(text).toContain("the allowed identities in the policy get 2xx");
    expect(text).toContain("Edit files under `tests/` only.");
    expect(text).not.toContain("admin route");
  });

  it("names admin as the allowed identity on admin routes", () => {
    const admin = rule("/api/admin/users", { expect: { owner: "n/a", collaborator: "deny", hostile: "deny" } });
    expect(buildPrompt(admin, "test", evidence)).toContain("the `admin` identity is the allowed one");
  });

  it("does not ask for a denial on a public route", () => {
    const open = rule("/api/config", { expect: { owner: "public", collaborator: "public", hostile: "public" } });
    const text = buildPrompt(open, "test", []);
    expect(text).toContain("public by contract: the hostile identity gets 2xx");
    expect(text).not.toContain("hostile identity is denied");
    expect(text).toContain("Before-probe evidence: no per-identity statuses were recorded.");
  });

  it("falls back to the saved probe note", () => {
    expect(buildPrompt(RULE_A, "fix", "hostile:deny_allowed")).toContain("Before-probe evidence: hostile:deny_allowed.");
    expect(buildPrompt(RULE_A, "fix", "")).toContain("no per-identity statuses were recorded");
  });
});
