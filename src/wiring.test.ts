import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GitHubClient, PrState } from "./integrator.js";
import { createLadder, type Ladder } from "./ladder.js";
import { openLedger, type Ledger } from "./ledger.js";
import type { Exec } from "./patcher.js";
import type { HttpClient, SeedResult } from "./prober.js";
import type { PolicyRule } from "./surveyor.js";
import { safeUnitId } from "./unit-id.js";
import { openState, type State } from "./state.js";
import {
  createStubGate,
  createStubGitHub,
  createStubIntegrator,
  createStubPatcher,
  createStubProber,
  createStubSpawn,
  createStubTestRunner,
  stubSha,
} from "./stubs.js";
import {
  DEFAULT_SONAR_PROJECT,
  createCrewGate,
  createCrewIntegrator,
  createCrewPatcher,
  createCrewProber,
  createCrewTestRunner,
  DEFAULT_SOAK,
} from "./wiring.js";
import { makeCertificate } from "./integrator.js";

const RULE: PolicyRule = {
  id: "GET /api/websites/{websiteId}",
  method: "GET",
  path: "/api/websites/{websiteId}",
  resource: "website",
  action: "view",
  routeFile: "r.ts",
  expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
};

describe("wiring and stubs", () => {
  let dir: string;
  let ledger: Ledger;
  let state: State;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-wiring-"));
    ledger = openLedger(join(dir, "x.db"));
    state = openState(join(dir, "x.db"));
  });
  afterEach(() => {
    state.close();
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("createCrewTestRunner soaks twice unless told otherwise", async () => {
    expect(DEFAULT_SOAK).toBe(2);
    const exec: Exec = async () => ({ code: 0, stdout: "", stderr: "" });
    expect(() => createCrewTestRunner({ exec, state, baseUrl: "u" })).not.toThrow();
    expect(() => createCrewTestRunner({ exec, state, baseUrl: "u", soak: 0 })).toThrow("soak");
  });

  it("createCrewIntegrator opens a PR once and merges only with both proofs", async () => {
    const prs = new Map<number, PrState>();
    let created = 0;
    const gh: GitHubClient = {
      async push() {},
      async mergeState() {
        return "MERGEABLE";
      },
      async findOpenPr() {
        return undefined;
      },
      async createPr() {
        created++;
        prs.set(1, { number: 1, headSha: "h1", merged: false, state: "OPEN" });
        return { number: 1, headSha: "h1" };
      },
      async getPr(n) {
        return prs.get(n) as PrState;
      },
      async merge() {
        return { mergeSha: "m1" };
      },
    };
    const integrator = createCrewIntegrator({ gh, ledger, now: () => new Date(0) });
    const pr = await integrator.openPr({ unitId: "u", branch: "crosscheck/u", title: "t", body: "b" });
    await integrator.openPr({ unitId: "u", branch: "crosscheck/u", title: "t", body: "b" });
    expect(created).toBe(2); // the fake never reports an open PR; the ledger still records one event
    expect(ledger.list({ type: "PR_OPENED" })).toHaveLength(1);

    const receipt = { pr: 1, headSha: "h1", analyzedSha: "h1", status: "OK" as const, conditions: [], at: "t" };
    const testRun = { command: "c", newTests: ["t"], verdict: "pass" as const };
    const certificate = makeCertificate({ unitId: "u", ruleId: RULE.id, kind: "test", after: "pass", testRun });
    const review = { headSha: "h1", verdict: "approve" as const, reasons: [] };
    const held = await integrator.merge({ unitId: "u", pr: pr.number, certificate, receipt, kind: "fix", review });
    expect(held.kind).toBe("held");
    const merged = await integrator.merge({ unitId: "u", pr: pr.number, certificate, receipt, kind: "test", review });
    expect(merged).toEqual({ kind: "merged", mergeSha: "m1" });
  });

  it("createCrewIntegrator opens PRs against the given base, master by default", async () => {
    const bases: string[] = [];
    const gh = {
      ...createStubGitHub(state),
      push: async () => {},
      findOpenPr: async () => undefined,
      createPr: async ({ base }: { base: string }) => {
        bases.push(base);
        return { number: 1, headSha: "h" };
      },
    };
    const input = { unitId: "u", branch: "crosscheck/u", title: "t", body: "b" };
    await createCrewIntegrator({ gh, ledger }).openPr(input);
    await createCrewIntegrator({ gh, ledger, base: "main" }).openPr(input);
    expect(bases).toEqual(["master", "main"]);
  });

  it("createCrewIntegrator pushes a fix-up to the same PR without recording a second one", async () => {
    const pushes: string[] = [];
    const gh = { ...createStubGitHub(state), push: async (branch: string) => void pushes.push(branch) };
    const integrator = createCrewIntegrator({ gh, ledger });
    expect(await integrator.pushFixup({ unitId: "u", pr: 4, branch: "crosscheck/u", headSha: "new" })).toEqual({
      number: 4,
      headSha: "new",
    });
    expect(pushes).toEqual(["crosscheck/u"]);
    expect(ledger.list({ type: "PR_OPENED" })).toEqual([]);
  });

  it("stub integrator moves the stub PR's head when a fix-up is pushed", async () => {
    const integrator = createStubIntegrator(state, ledger);
    const pr = await integrator.openPr({ unitId: "u", branch: "crosscheck/u", title: "t", body: "b" });
    await integrator.pushFixup({ unitId: "u", pr: pr.number, branch: "crosscheck/u", headSha: "new" });
    expect(await createStubGitHub(state).getPr(pr.number)).toMatchObject({ headSha: "new" });
    await expect(integrator.pushFixup({ unitId: "u", pr: 1, branch: "b", headSha: "h" })).resolves.toMatchObject({
      number: 1,
    });
  });

  it("createCrewPatcher leaves a failed fix-up out of the ledger and can seed a commit", async () => {
    const calls: string[] = [];
    mkdirSync(join(dir, ".git"));
    const exec: Exec = async (_cmd, args) => {
      calls.push(args.join(" "));
      if (args[0] === "rev-parse") return { code: 0, stdout: ".git\n", stderr: "" };
      return { code: 1, stdout: "", stderr: "no git" };
    };
    const patcher = createCrewPatcher({ repoDir: dir, exec, timeoutSec: 5, ledger });
    const ladder: Ladder = {
      run: async () => ({ kind: "paused", resumeAt: 1 }),
      status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
      available: async () => false,
    };
    const out = await patcher.patch({ unit: { id: "test:x" }, rule: RULE, prompt: "p", ladder, fixup: true });
    expect(out).toMatchObject({ kind: "failed" });
    expect(ledger.list({ type: "UNIT_FAILED" })).toEqual([]);
    await expect(patcher.seedCommit?.({ unitId: "test:x", branch: "b" })).rejects.toThrow("fetch_base_failed: no git");
    // With no unit branch yet, the seed starts from the freshly fetched base, like a patch.
    expect(calls.at(-1)).toBe("fetch --quiet origin master");
  });

  it("defaults the Sonar project to the fork's, not the CrossCheck repo's", () => {
    expect(DEFAULT_SONAR_PROJECT).toBe("Sahvendra7_umami");
  });

  it("createCrewGate passes its timing through and times out with NEEDS_YOU", async () => {
    let t = 0;
    const gate = createCrewGate({
      sonar: async () => {
        throw new Error("down");
      },
      projectKey: "p",
      ledger,
      now: () => new Date(t),
      sleep: async (ms) => {
        t += ms;
      },
      pollMs: 10,
      timeoutMs: 30,
    });
    const receipt = await gate.wait({ unitId: "u1", pr: 4, headSha: "abc" });
    expect(receipt.status).toBe("TIMEOUT");
    expect(ledger.list({ type: "NEEDS_YOU" })[0]?.event).toMatchObject({ unitId: "u1" });
  });

  it("createCrewGate returns a verdict for the exact analyzed SHA", async () => {
    const gate = createCrewGate({
      sonar: async (path) =>
        path.startsWith("/api/project_pull_requests/list")
          ? { pullRequests: [{ key: "4", commit: { sha: "abc" } }] }
          : { projectStatus: { status: "OK", conditions: [] } },
      projectKey: "p",
      ledger,
      now: () => new Date(0),
      sleep: async () => {},
    });
    expect((await gate.wait({ unitId: "u1", pr: 4, headSha: "abc" })).status).toBe("OK");
  });

  it("createCrewGate reports a PR that conflicts with master without waiting", async () => {
    const asked: number[] = [];
    let slept = 0;
    const states = ["UNKNOWN", "CONFLICTING"] as const;
    const gate = createCrewGate({
      sonar: async () => ({ pullRequests: [] }),
      projectKey: "p",
      ledger,
      now: () => new Date(0),
      sleep: async () => void slept++,
      gh: { mergeState: async (pr) => states[asked.push(pr) - 1] ?? "UNKNOWN" },
    });
    expect((await gate.wait({ unitId: "u1", pr: 4, headSha: "abc" })).status).toBe("CONFLICT");
    expect(asked).toEqual([4, 4]);
    expect(slept).toBe(1);
  });

  it("createCrewPatcher bases real units on a freshly fetched origin/master", async () => {
    const calls: string[][] = [];
    mkdirSync(join(dir, ".git"));
    let fetchCode = 0;
    const exec: Exec = async (_cmd, args) => {
      calls.push(args);
      if (args[0] === "rev-parse") return { code: 0, stdout: ".git\n", stderr: "" };
      if (args[0] === "fetch") return { code: fetchCode, stdout: "", stderr: "offline\n" };
      return { code: 1, stdout: "", stderr: "no git" };
    };
    const patcher = createCrewPatcher({ repoDir: dir, exec, timeoutSec: 5 });
    const ladder: Ladder = {
      run: async () => ({ kind: "paused", resumeAt: 1 }),
      status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
      available: async () => false,
    };
    const patch = () => patcher.patch({ unit: { id: "test:x" }, rule: RULE, prompt: "p", ladder });

    await patch();
    expect(calls.map((args) => args[0])).toEqual(["rev-parse", "show-ref", "fetch", "worktree"]);
    expect(calls[2]).toEqual(["fetch", "--quiet", "origin", "master"]);
    expect(calls[3]?.at(-1)).toBe("origin/master");

    calls.length = 0;
    fetchCode = 128;
    expect(await patch()).toEqual({ kind: "failed", reason: "fetch_base_failed: offline" });
    expect(calls.map((args) => args[0])).not.toContain("worktree");
  });

  it("createCrewPatcher hands the unit to runPatchUnit with the per-call ladder", async () => {
    const calls: string[][] = [];
    mkdirSync(join(dir, ".git"));
    const exec: Exec = async (_cmd, args) => {
      calls.push(args);
      if (args[0] === "rev-parse") return { code: 0, stdout: ".git\n", stderr: "" };
      return { code: 1, stdout: "", stderr: "no git" };
    };
    const patcher = createCrewPatcher({
      repoDir: dir,
      exec,
      timeoutSec: 5,
      ledger,
      baseRef: "main",
      resultDir: join(dir, "r"),
      now: () => new Date(0),
      lockedPaths: ["a"],
    });
    const ladder: Ladder = {
      run: async () => ({ kind: "paused", resumeAt: 1 }),
      status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
      available: async () => false,
    };
    const out = await patcher.patch({ unit: { id: "test:x" }, rule: RULE, prompt: "p", ladder });
    expect(out).toMatchObject({ kind: "failed" });
    expect(calls[2]).toContain("main");
    expect(ledger.list({ type: "UNIT_FAILED" })).toHaveLength(1);

    const plain = createCrewPatcher({ repoDir: dir, exec, timeoutSec: 5 });
    expect(await plain.patch({ unit: { id: "test:y" }, rule: RULE, prompt: "p", ladder })).toMatchObject({ kind: "failed" });
  });

  it("createCrewPatcher reads the unit's diff against the base, and fails when git does", async () => {
    const calls: { args: string[]; cwd: string | undefined }[] = [];
    let code = 0;
    const exec: Exec = async (_cmd, args, options) => {
      calls.push({ args, cwd: options?.cwd });
      return { code, stdout: "+added\n", stderr: "bad revision\n" };
    };
    const patcher = createCrewPatcher({ repoDir: dir, exec, timeoutSec: 5, baseRef: "origin/main" });
    expect(await patcher.diff?.({ branch: "b", headSha: "abc" })).toBe("+added\n");
    expect(calls).toEqual([{ args: ["diff", "--no-color", "--no-ext-diff", "origin/main...abc"], cwd: dir }]);
    code = 128;
    await expect(patcher.diff?.({ branch: "b", headSha: "abc" })).rejects.toThrow("git diff failed (exit 128): bad revision");
  });

  it("createCrewPatcher prunes worktrees, drops branches and passes the test runner on", async () => {
    const calls: string[] = [];
    mkdirSync(join(dir, ".git"));
    mkdirSync(join(dir, ".crosscheck", "worktrees", "old"), { recursive: true });
    const exec: Exec = async (_cmd, args) => {
      calls.push(args.join(" "));
      return { code: 0, stdout: args.includes("--git-common-dir") ? ".git\n" : "", stderr: "" };
    };
    const patcher = createCrewPatcher({
      repoDir: dir,
      exec,
      timeoutSec: 5,
      testRunner: { run: async () => ({ kind: "failed", reason: "no_test_added" }) },
    });
    expect(await patcher.prune?.()).toEqual(["old"]);
    await patcher.dropBranch?.("test:x");
    expect(calls.at(-1)).toBe(`branch -D crosscheck/${safeUnitId("test:x")}`);
    const ladder: Ladder = {
      run: async () => ({ kind: "ok", profile: "p", resultFile: "r" }),
      status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
      available: async () => false,
    };
    expect(await patcher.patch({ unit: { id: "test:x" }, rule: RULE, prompt: "p", ladder })).toEqual({
      kind: "failed",
      reason: "no_test_added",
    });
  });

  it("createCrewProber seeds once, lazily, and probes through the client", async () => {
    let seeds = 0;
    const seed = async (): Promise<SeedResult> => {
      seeds++;
      const id = (n: string) => ({ id: n, username: n, token: `tok-${n}` });
      return {
        identities: { owner: id("o"), collaborator: id("c"), hostile: id("h") },
        resources: {
          privateSite: { id: "ps", name: "ps" },
          teamSite: { id: "ts", name: "ts" },
          team: { id: "tm", name: "tm", accessCode: "ac" },
        },
      };
    };
    const seen: string[] = [];
    const client: HttpClient = async ({ path, token }) => {
      seen.push(`${path}@${token}`);
      return { status: token === "tok-h" ? 403 : 200, body: {} };
    };
    const prober = createCrewProber({ client, ledger, seed, now: () => new Date(0), resetDb: async () => {} });
    expect(seeds).toBe(0);
    const first = await prober.probe(RULE, "before", {});
    await prober.probe(RULE, "after", {});
    expect(seeds).toBe(1);
    expect(first.verdict).toBe("pass");
    expect(seen).toContain("/api/websites/ps@tok-h");
    expect(ledger.list({ type: "PROBE_RESULT" })).toHaveLength(6);

    const bare = createCrewProber({ client, ledger, seed });
    expect((await bare.probe(RULE, "before", {})).verdict).toBe("pass");

    // A write rule may destroy what was seeded, so the next probe seeds afresh.
    seeds = 0;
    const reseeding = createCrewProber({ client, ledger, seed });
    await reseeding.probe({ ...RULE, method: "DELETE", action: "delete" }, "before", {});
    await reseeding.probe(RULE, "before", {});
    await reseeding.probe(RULE, "after", {});
    expect(seeds).toBe(2);
  });

  it("stub spawn writes a result file and exits 0; without --result-file it only exits", async () => {
    const waits: number[] = [];
    const spawn = createStubSpawn(5, async (ms) => void waits.push(ms));
    const file = join(dir, "deep", "r.json");
    const res = await spawn(["--result-file", file], {});
    expect(res).toEqual({ code: 0, stderr: "", resultFile: file });
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ exit_classification: "ok", stub: true });
    expect(await spawn([], {})).toEqual({ code: 0, stderr: "", resultFile: "" });
    expect(waits).toEqual([5, 5]);
    expect(existsSync(file)).toBe(true);
    // default delay and sleep are real but short enough to run
    expect((await createStubSpawn(1)(["--result-file", join(dir, "z.json")], {})).code).toBe(0);
  });

  it("stub prober breaches roughly one rule in five before a patch and never after", async () => {
    const prober = createStubProber(ledger);
    const rules = Array.from({ length: 60 }, (_, i) => ({ ...RULE, id: `GET /r${i}/{websiteId}` }));
    const before = await Promise.all(rules.map((r) => prober.probe(r, "before", {})));
    const breaches = before.filter((o) => o.verdict === "breach");
    expect(breaches.length).toBeGreaterThan(0);
    expect(breaches.length).toBeLessThan(60);
    expect(breaches[0]?.results[0]).toMatchObject({ reason: "deny_allowed", status: 200 });
    const after = await prober.probe(rules[0] as PolicyRule, "after", {});
    expect(after.verdict).toBe("pass");
    expect(ledger.list({ type: "PROBE_RESULT" })).toHaveLength(61);
    expect(ledger.list({ type: "PROBE_RESULT" })[0]?.event).toMatchObject({ detail: { expect: "deny" } });
    expect((await createStubProber(ledger, () => new Date(0)).probe(RULE, "after", {})).results[0]?.status).toBe(403);
  });

  it("stub patcher goes through the real ladder and the stub spawn", async () => {
    const ladder = createLadder({ ledger, state, spawnTirion: createStubSpawn(0) });
    const patcher = createStubPatcher({ resultDir: join(dir, "res"), cwd: dir });
    const out = await patcher.patch({ unit: { id: "test:GET /a" }, rule: RULE, prompt: "p", ladder });
    expect(out).toEqual({
      kind: "ok",
      branch: `crosscheck/${safeUnitId("test:GET /a")}`,
      headSha: stubSha(`crosscheck/${safeUnitId("test:GET /a")}`),
      committed: true,
      testRun: { command: "stub", newTests: ["stub test for test:GET /a"], verdict: "pass" },
    });

    const recorded = createStubPatcher({
      resultDir: join(dir, "res"),
      cwd: dir,
      testRunner: createStubTestRunner(ledger, () => new Date(0)),
    });
    await recorded.patch({ unit: { id: "u1", kind: "fix" }, rule: RULE, prompt: "p", ladder });
    expect(ledger.list({ type: "TEST_RUN" })[0]?.event).toMatchObject({ unitId: "u1", verdict: "pass" });
    const refusing = createStubPatcher({
      resultDir: join(dir, "res"),
      cwd: dir,
      testRunner: { run: async () => ({ kind: "failed", reason: "no_test_added" }) },
    });
    expect(await refusing.patch({ unit: { id: "u4" }, rule: RULE, prompt: "p", ladder })).toEqual({
      kind: "failed",
      reason: "no_test_added",
    });
    const untouched = createStubPatcher({
      resultDir: join(dir, "res"),
      cwd: dir,
      testRunner: { run: async () => ({ kind: "pass" }) },
    });
    const bare = await untouched.patch({ unit: { id: "u5", kind: "fix" }, rule: RULE, prompt: "p", ladder });
    expect(bare).not.toHaveProperty("testRun");

    const failing = createLadder({
      ledger,
      state,
      spawnTirion: async () => ({ code: 2, stderr: "bad", resultFile: "" }),
      readResult: () => undefined,
    });
    expect(await patcher.patch({ unit: { id: "u2" }, rule: RULE, prompt: "p", ladder: failing })).toMatchObject({ kind: "failed" });

    const paused: Ladder = {
      run: async () => ({ kind: "paused", resumeAt: 9 }),
      status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
      available: async () => false,
    };
    expect(await patcher.patch({ unit: { id: "u3" }, rule: RULE, prompt: "p", ladder: paused })).toEqual({ kind: "paused", resumeAt: 9 });
  });

  it("stub gate records an OK verdict for the exact head", async () => {
    const receipt = await createStubGate(ledger, () => new Date(0)).wait({ unitId: "u", pr: 3, headSha: "h" });
    expect(receipt).toMatchObject({ status: "OK", analyzedSha: "h" });
    expect(ledger.list({ type: "GATE_VERDICT" })).toHaveLength(1);
    await createStubGate(ledger).wait({ unitId: "u", pr: 3, headSha: "h" });
  });

  it("stub GitHub persists PRs in state so a restarted process sees them", async () => {
    const gh = createStubGitHub(state);
    await gh.push("b");
    expect(await gh.findOpenPr("crosscheck/a")).toBeUndefined();
    const pr = await gh.createPr({ head: "crosscheck/a", base: "master", title: "t", body: "b" });
    expect(pr.headSha).toBe(stubSha("crosscheck/a"));
    expect(await gh.findOpenPr("crosscheck/a")).toEqual(pr);
    expect(await gh.getPr(pr.number)).toMatchObject({ merged: false, state: "OPEN" });
    expect(await gh.mergeState(pr.number)).toBe("MERGEABLE");
    expect((await gh.merge(pr.number, { sha: pr.headSha })).mergeSha).toBe(stubSha(`merge-${pr.number}`));
    expect(await gh.getPr(pr.number)).toMatchObject({ merged: true });
    expect(await gh.findOpenPr("crosscheck/a")).toBeUndefined();
    await expect(gh.getPr(1)).rejects.toThrow(/does not exist/);

    // a second connection to the same db stands for the restarted process
    const again = createStubGitHub(openState(join(dir, "x.db")));
    expect(await again.getPr(pr.number)).toMatchObject({ merged: true });
  });
});
