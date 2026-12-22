import { waitForGate, type SonarClient } from "./gatekeeper.js";
import { mergeIfProven, openOrReuse, type GitHubClient } from "./integrator.js";
import type { Ledger } from "./ledger.js";
import { deleteUnitBranch, pruneWorktrees, runPatchUnit, seedUnitCommit, type Exec } from "./patcher.js";
import type { ProbeOverrides } from "./probe-request.js";
import { probeRule, type HttpClient, type SeedResult } from "./prober.js";
import type { CrewGate, CrewIntegrator, CrewPatcher, CrewProber } from "./run.js";
import type { OpenApiSpec } from "./surveyor.js";
import { bundledTarget } from "./target.js";
import { createPlaywrightTestRunner, type PlaywrightTestRunnerOptions, type TestRunner } from "./test-runner.js";

/** PRs go to the fork, so the quality gate reads the fork's SonarQube project. */
export const DEFAULT_SONAR_PROJECT = bundledTarget().sonarProject;

/** Passing test runs in a row a live run asks of a unit (`run --soak`). */
export const DEFAULT_SOAK = 2;

/** The fork checkout `run` and `doctor` use without `--repo`. */
export const DEFAULT_REPO_DIR = ".";

/** The test runner of a live run: every unit is soaked unless `--soak 1` says otherwise. */
export function createCrewTestRunner(opts: PlaywrightTestRunnerOptions): TestRunner {
  return createPlaywrightTestRunner({ ...opts, soak: opts.soak ?? DEFAULT_SOAK });
}

/** Units start from the fork's latest base: the clone's local branch never moves. */
export const CREW_BASE_REF = `origin/${bundledTarget().baseBranch}`;

/** Binds the integrator's PR and merge functions to a GitHub client and the ledger. */
export function createCrewIntegrator(opts: {
  gh: GitHubClient;
  ledger: Ledger;
  autoMergeFixes?: boolean;
  now?: () => Date;
  /** The branch PRs are opened against. Defaults to the bundled target's. */
  base?: string;
}): CrewIntegrator {
  const { gh, ledger } = opts;
  const now = opts.now ? { now: opts.now } : {};
  const base = opts.base !== undefined ? { base: opts.base } : {};
  return {
    openPr: (input) => openOrReuse({ gh, ledger, ...input, ...base, ...now }),
    merge: (input) =>
      mergeIfProven({ gh, ledger, ...input, autoMergeFixes: opts.autoMergeFixes ?? false, ...now }),
    pushFixup: async ({ pr, branch, headSha }) => {
      await gh.push(branch);
      return { number: pr, headSha };
    },
  };
}

/** Binds the SonarQube gate wait to a client, a project and the ledger. */
export function createCrewGate(opts: {
  sonar: SonarClient;
  projectKey: string;
  ledger: Ledger;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  pollMs?: number;
  timeoutMs?: number;
  /** Lets the wait give up at once on a PR that conflicts with its base. */
  gh?: Pick<GitHubClient, "mergeState">;
}): CrewGate {
  const { sonar, projectKey, ledger, now, sleep, gh } = opts;
  return {
    wait: ({ unitId, pr, headSha }) =>
      waitForGate({
        sonar,
        projectKey,
        pr,
        headSha,
        now,
        sleep,
        ledger,
        unitId,
        ...(gh ? { isConflicting: async () => (await gh.mergeState(pr)) === "CONFLICTING" } : {}),
        ...(opts.pollMs !== undefined ? { pollMs: opts.pollMs } : {}),
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      }),
  };
}

/** Binds `runPatchUnit` to a fork checkout. The ladder arrives with each call. */
export function createCrewPatcher(opts: {
  repoDir: string;
  exec: Exec;
  lockedPaths?: readonly string[];
  timeoutSec: number;
  ledger?: Ledger;
  baseRef?: string;
  resultDir?: string;
  now?: () => Date;
  testRunner?: TestRunner;
  escalate?: boolean;
}): CrewPatcher {
  return {
    prune: () => pruneWorktrees(opts.repoDir, opts.exec),
    diff: async ({ headSha }) => {
      const range = `${opts.baseRef ?? CREW_BASE_REF}...${headSha}`;
      const res = await opts.exec("git", ["diff", "--no-color", "--no-ext-diff", range], { cwd: opts.repoDir });
      if (res.code !== 0) throw new Error(`git diff failed (exit ${res.code}): ${res.stderr.trim()}`);
      return res.stdout;
    },
    dropBranch: (unitId) => deleteUnitBranch(opts.repoDir, unitId, opts.exec),
    seedCommit: ({ unitId }) =>
      seedUnitCommit({ repoDir: opts.repoDir, unitId, exec: opts.exec, baseRef: opts.baseRef ?? CREW_BASE_REF }),
    patch: ({ unit, prompt, ladder, fixup }) =>
      runPatchUnit({
        ...(fixup ? { recordFailure: false } : {}),
        unit,
        repoDir: opts.repoDir,
        ladder,
        exec: opts.exec,
        prompt,
        lockedPaths: opts.lockedPaths ?? [],
        timeoutSec: opts.timeoutSec,
        ...(opts.ledger ? { ledger: opts.ledger } : {}),
        baseRef: opts.baseRef ?? CREW_BASE_REF,
        ...(opts.resultDir !== undefined ? { resultDir: opts.resultDir } : {}),
        ...(opts.now ? { now: opts.now } : {}),
        ...(opts.testRunner ? { testRunner: opts.testRunner } : {}),
        ...(opts.escalate !== undefined ? { escalate: opts.escalate } : {}),
      }),
  };
}

/**
 * Binds `probeRule` to a target. The seed is made on the first probe and reused until a write rule,
 * which may have changed or deleted it, so the next probe seeds afresh.
 */
export function createCrewProber(opts: {
  client: HttpClient;
  ledger: Ledger;
  /** `viewOnly` and `exMember`: the rule being probed also needs that identity. */
  seed: (options: { viewOnly: boolean; exMember: boolean }) => Promise<SeedResult>;
  resetDb?: () => Promise<void>;
  now?: () => Date;
  spec?: OpenApiSpec;
  overrides?: ProbeOverrides;
}): CrewProber {
  let seeded: Promise<SeedResult> | undefined;
  return {
    async probe(rule) {
      const seed = (): Promise<SeedResult> =>
        opts.seed({ viewOnly: rule.viewOnly === true, exMember: rule.exMember === true });
      // A cached seed may lack the view-only or ex-member identity; such a rule is a write on a team object, so seed it afresh.
      if (rule.viewOnly || rule.exMember) seeded = undefined;
      seeded ??= seed();
      const { identities, resources } = await seeded;
      try {
        return await probeRule(rule, {
          client: opts.client,
          ledger: opts.ledger,
          identities,
          resources,
          reseed: seed,
          ...(opts.resetDb ? { resetDb: opts.resetDb } : {}),
          ...(opts.now ? { now: opts.now } : {}),
          ...(opts.spec ? { spec: opts.spec } : {}),
          ...(opts.overrides ? { overrides: opts.overrides } : {}),
        });
      } finally {
        if (rule.action !== "view") seeded = undefined;
      }
    },
  };
}
