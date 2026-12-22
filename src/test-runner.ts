import { existsSync, lstatSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSandboxEnv, SECRET_ENV } from "./child-env.js";
import { compareCodePoints } from "./compare.js";
import type { TestRunSummary } from "./integrator.js";
import type { Ledger } from "./ledger.js";
import type { Exec } from "./patcher.js";
import type { State } from "./state.js";
import { safeUnitId } from "./unit-id.js";

export const TEST_TIMEOUT_MS = 600_000;
const PLAYWRIGHT_BIN = "node_modules/.bin/playwright";
const PLAYWRIGHT_CONFIG = "playwright.api.config.ts";

export type TestStatus = "passed" | "failed" | "flaky" | "skipped";

export interface TestCaseResult {
  title: string;
  file: string;
  status: TestStatus;
  /** The first line of the failure, when there was one. */
  error?: string;
}

export interface TestRunInput {
  unitId: string;
  kind: "test" | "fix";
  repoDir: string;
  worktree: string;
  /** Commit (or ref) the unit's branch started from. */
  baseSha: string;
}

export type TestRunResult =
  /** `testRun` is absent only for a fix unit that touched no spec file. */
  | { kind: "pass"; testRun?: TestRunSummary }
  | { kind: "failed"; reason: string };

/** The words a swap test's title needs to count as an existing test: its attacker owns the parent it sends. */
export const SWAP_OWNER_PHRASE = "attacker who owns";

/** The words an ex-member test's title needs to count as an existing test: its user was removed from the team. */
export const EX_MEMBER_PHRASE = "removed from the team";

/** A test already in the repository, as Tirion names it. */
export interface ExistingTest {
  spec: string;
  title: string;
}

export type ExistingTestInput = ExistingTest & Pick<TestRunInput, "unitId" | "repoDir" | "worktree">;

export interface TestRunner {
  run(input: TestRunInput): Promise<TestRunResult>;
  /** Runs the one spec of a named test; true only when the spec and that test pass. */
  runExisting?(input: ExistingTestInput): Promise<boolean>;
}

export function isSpecFile(path: string): boolean {
  return path.startsWith("tests/api/") && path.endsWith(".spec.ts");
}

/**
 * One answer line, with the markdown Tirion may put around it: a list dash, star or quote mark, then bold or
 * backticks around the line, the path or the title. Every part is bounded or runs one way, so it stays linear.
 */
const EXISTING_TEST =
  /^(?:[-+>*] +|>)*([*`]{0,3})EXISTING_TEST:[*`]{0,3} +[*`]?([^\s`*]+)[*`]? +:: +([*`]{0,3})(\S.*)$/gm;

/** The title without the closing markers that match the ones opened before it. */
function unwrapTitle(text: string, opened: number): string {
  let end = text.trimEnd().length;
  for (let left = opened; left > 0 && /[*`]/.test(text.charAt(end - 1)); left--) end--;
  return text.slice(0, end);
}

/** The one `EXISTING_TEST: <spec file> :: <test title>` line of an answer; none or two different ones name nothing. */
export function parseExistingTest(text: string): ExistingTest | undefined {
  const named = new Map<string, ExistingTest>();
  for (const [, lead = "", spec = "", titleLead = "", rest = ""] of text.matchAll(EXISTING_TEST)) {
    const title = unwrapTitle(rest, lead.length + titleLead.length);
    if (spec && title) named.set(`${spec}\n${title}`, { spec, title });
  }
  const [only] = named.size === 1 ? named.values() : [];
  return only;
}

/** Where a test starts, as `test("…")`, `test.only("…")`, `test.skip("…")` or `test.fixme("…")`. */
const TEST_START = /(?<![\w.$])test(?:\.(only|skip|fixme))?\s*\(\s*(["'`])((?:\\.|(?!\2)[^\\])*)\2/g;

interface SpecTest {
  title: string;
  /** From the test's declaration up to the next one in the file. */
  source: string;
}

/** The tests a spec file in the worktree declares; a skipped or fixme test pins nothing, but still ends the one before. */
function specTests(worktree: string, spec: string): SpecTest[] {
  if (!isSpecFile(spec) || spec.split("/").includes("..")) return [];
  const path = join(worktree, spec);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return [];
  // A commented-out test pins nothing; wrongly cutting a real one only makes the unit fail as before.
  const code = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
  const starts = [...code.matchAll(TEST_START)];
  return starts.flatMap((m, i) => {
    if (m[1] === "skip" || m[1] === "fixme") return [];
    const end = starts[i + 1]?.index ?? code.length;
    return [{ title: (m[3] as string).replace(/\\(.)/g, "$1"), source: code.slice(m.index, end) }];
  });
}

/** Whether the spec file exists in the worktree and declares a test of exactly this title. */
export function declaresTest(worktree: string, { spec, title }: ExistingTest): boolean {
  return specTests(worktree, spec).some((t) => t.title === title);
}

/** How a spec calls one HTTP method, as in `viewer.post(`; the target's test client also spells DELETE `.del(`. */
const METHOD_CALLS = new Map(
  ["get", "post", "put", "patch", "delete|del"].map((m) => [
    m.split("|")[0]!.toUpperCase(),
    new RegExp(`[\\w$)\\]]\\s*\\.(?:${m})\\s*\\(`),
  ]),
);

/** Whether the named test's own source calls the HTTP method (any case) the way these specs do. */
export function callsMethod(worktree: string, { spec, title }: ExistingTest, method: string | undefined): boolean {
  const call = METHOD_CALLS.get((method ?? "").toUpperCase());
  return call !== undefined && specTests(worktree, spec).some((t) => t.title === title && call.test(t.source));
}

interface JsonTest {
  status?: string;
  expectedStatus?: string;
  results?: { error?: { message?: string } }[];
}
interface JsonSpec {
  title?: string;
  file?: string;
  tests?: JsonTest[];
}
interface JsonSuite {
  title?: string;
  file?: string;
  specs?: JsonSpec[];
  suites?: JsonSuite[];
}

export interface PlaywrightReport {
  tests: TestCaseResult[];
  errors: string[];
}

/** `expected` only counts as a pass when the test was not declared to fail (`test.fail`). */
function statusOf(test: JsonTest): TestStatus {
  if (test.status === "skipped") return "skipped";
  if (test.status === "flaky") return "flaky";
  const expectedPass = test.expectedStatus === undefined || test.expectedStatus === "passed";
  return test.status === "expected" && expectedPass ? "passed" : "failed";
}

/** Terminal colour codes: an escape character, then `[…m`. */
const COLOUR = /\p{Cc}\[[\d;]*m/gu;

function errorLineOf(test: JsonTest): string | undefined {
  const message = test.results?.map((r) => r.error?.message).find(Boolean);
  const line = message?.replace(COLOUR, "").split("\n").find((l) => l.trim() !== "");
  return line?.trim().slice(0, 200);
}

function collect(suite: JsonSuite, describes: string[], file: string, out: TestCaseResult[]): void {
  for (const spec of suite.specs ?? []) {
    const title = [...describes, spec.title ?? ""].join(" › ");
    for (const test of spec.tests ?? []) {
      const error = errorLineOf(test);
      out.push({ title, file: spec.file ?? file, status: statusOf(test), ...(error ? { error } : {}) });
    }
  }
  for (const child of suite.suites ?? []) {
    collect(child, [...describes, child.title ?? ""], child.file ?? file, out);
  }
}

/** Parses the output of `--reporter=json`; `undefined` when there is no readable report. */
export function parsePlaywrightReport(stdout: string): PlaywrightReport | undefined {
  // Global setup may log before the report; the report itself opens with a brace on its own line.
  const start = /^\{/m.exec(stdout);
  if (!start) return undefined;
  let json: { suites?: JsonSuite[]; errors?: { message?: string }[] };
  try {
    json = JSON.parse(stdout.slice(start.index)) as typeof json;
  } catch {
    return undefined;
  }
  if (!Array.isArray(json.suites)) return undefined;
  const tests: TestCaseResult[] = [];
  // The top-level suites are the files themselves, so their titles are not part of a test's title.
  for (const suite of json.suites) collect(suite, [], suite.file ?? suite.title ?? "", tests);
  const errors = (json.errors ?? []).map((e) => (e.message ?? "unknown error").split("\n")[0] ?? "");
  return { tests, errors: errors.map((e) => e.slice(0, 200)) };
}

/** Report paths are relative to Playwright's `testDir`; map them back to the requested repo paths. */
function repoFile(reported: string, files: readonly string[]): string | undefined {
  if (files.includes(reported)) return reported;
  return files
    .filter((f) => f.endsWith(`/${reported}`) || reported.endsWith(`/${f}`))
    .sort((a, b) => a.length - b.length)[0];
}

const label = (t: { file: string; title: string }): string => `${t.file} › ${t.title}`;

/** The failure line of the first of these tests that has one. */
const assertionOf = (run: PlaywrightReport, keys: readonly string[]): string | undefined =>
  run.tests.find((t) => t.error !== undefined && keys.includes(label(t)))?.error;

/** label -> did every instance (project, repeat) of that test pass? */
function passedByLabel(tests: readonly TestCaseResult[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const t of tests) out.set(label(t), (out.get(label(t)) ?? true) && t.status === "passed");
  return out;
}

interface Execution extends PlaywrightReport {
  code: number;
  stderr: string;
  readable: boolean;
}

function playwrightArgs(files: readonly string[]): string[] {
  return ["test", "-c", PLAYWRIGHT_CONFIG, ...files, "--reporter=json"];
}

/**
 * Makes `<worktree>/node_modules` available, linking the checkout's when the worktree has none.
 * Returns the undo step, or `undefined` when there are no dependencies to link.
 */
function linkDeps(repoDir: string, worktree: string): (() => void) | undefined {
  const link = join(worktree, "node_modules");
  if (existsSync(link)) return () => {};
  const target = resolve(repoDir, "node_modules");
  if (!existsSync(target)) return undefined;
  if (lstatSync(link, { throwIfNoEntry: false })) rmSync(link, { force: true }); // dangling link
  symlinkSync(target, link, "dir");
  return () => rmSync(link, { force: true });
}

export interface PlaywrightTestRunnerOptions {
  exec: Exec;
  /** Target of the tests (the local Umami). */
  baseUrl: string;
  state: State;
  ledger?: Ledger;
  hostEnv?: Record<string, string | undefined>;
  now?: () => Date;
  timeoutMs?: number;
  /** Consecutive passing branch runs a unit needs (integer >= 1, default 1). */
  soak?: number;
}

/**
 * Runs the touched spec files on the branch and on its base commit. The test code is untrusted, so it
 * gets only the sandbox allowlist (without the model key) plus the target URL.
 */
export function createPlaywrightTestRunner(options: PlaywrightTestRunnerOptions): TestRunner {
  const { exec, state, ledger } = options;
  const now = options.now ?? (() => new Date());
  const required = options.soak ?? 1;
  if (!Number.isInteger(required) || required < 1) throw new Error("soak must be an integer >= 1");

  const env = (): Record<string, string> => {
    const out = buildSandboxEnv({}, options.hostEnv ?? process.env);
    delete out[SECRET_ENV];
    return { ...out, PLAYWRIGHT_BASE_URL: options.baseUrl, CI: "1" };
  };

  const playwright = async (worktree: string, files: readonly string[]): Promise<Execution> => {
    const res = await exec(join(worktree, PLAYWRIGHT_BIN), playwrightArgs(files), {
      cwd: worktree,
      env: env(),
      timeoutMs: options.timeoutMs ?? TEST_TIMEOUT_MS,
    });
    const report = parsePlaywrightReport(res.stdout);
    const tests = (report?.tests ?? []).flatMap((t) => {
      const file = repoFile(t.file, files);
      return file === undefined ? [] : [{ ...t, file }];
    });
    return { tests, errors: report?.errors ?? [], code: res.code, stderr: res.stderr, readable: report !== undefined };
  };

  const git = async (cwd: string, args: string[]): Promise<string> => {
    const res = await exec("git", ["-C", cwd, ...args], { cwd });
    if (res.code !== 0) throw new Error(`git ${args[0]} failed (exit ${res.code}): ${res.stderr.trim()}`);
    return res.stdout;
  };

  const touchedSpecs = async (worktree: string, baseSha: string): Promise<string[]> => {
    const changed = await git(worktree, ["diff", "--name-only", "--no-renames", "-z", baseSha]);
    const untracked = await git(worktree, ["ls-files", "--others", "--exclude-standard", "-z"]);
    return [...new Set(`${changed}${untracked}`.split("\0").filter(isSpecFile))].sort(compareCodePoints);
  };

  const cacheKey = (baseSha: string, file: string): string => `testbase:${baseSha}:${file}`;

  /** Results of `files` on the base commit, from the cache or a temporary detached worktree. */
  const baseResults = async (input: TestRunInput, files: readonly string[]): Promise<TestCaseResult[] | string> => {
    const results: TestCaseResult[] = [];
    const missing: string[] = [];
    for (const file of files) {
      const cached = await state.get<TestCaseResult[]>(cacheKey(input.baseSha, file));
      if (cached) results.push(...cached);
      else missing.push(file);
    }
    if (missing.length === 0) return results;

    const path = join(input.repoDir, ".crosscheck", "worktrees", `base-${safeUnitId(input.unitId)}`);
    const remove = (): Promise<unknown> =>
      exec("git", ["worktree", "remove", "--force", path], { cwd: input.repoDir });
    if (existsSync(path)) await remove();
    await git(input.repoDir, ["worktree", "add", "--detach", path, input.baseSha]);
    try {
      const present = missing.filter((f) => existsSync(join(path, f)));
      let fresh: TestCaseResult[] = [];
      if (present.length > 0) {
        const unlink = linkDeps(input.repoDir, path);
        if (!unlink) return "deps_missing";
        try {
          const run = await playwright(path, present);
          if (!run.readable) return `base_test_run_failed: no JSON report (exit ${run.code})`;
          fresh = run.tests;
        } finally {
          unlink();
        }
      }
      for (const file of missing) {
        await state.set(cacheKey(input.baseSha, file), fresh.filter((t) => t.file === file));
      }
      return [...results, ...fresh];
    } finally {
      await remove();
    }
  };

  /** Why a repeated run does not count, naming the first failed or flaky test. */
  const soakFailure = (run: Execution, first: Execution): string | undefined => {
    if (!run.readable) return `no JSON report (exit ${run.code})`;
    const before = passedByLabel(first.tests);
    const results = passedByLabel(run.tests);
    // A test that already failed the first time was judged against the base; it may keep failing.
    const failed = [...results].find(([key, ok]) => !ok && before.get(key) !== false)?.[0];
    const gone = [...before].find(([key, ok]) => ok && !results.has(key))?.[0];
    const flaky = run.tests.find((t) => t.status === "flaky");
    const why = failed ?? gone ?? (flaky ? label(flaky) : run.errors[0]);
    if (why !== undefined) return why;
    const anyFailed = [...results.values()].includes(false);
    return run.code !== 0 && !anyFailed ? `playwright exited ${run.code} without a failed test` : undefined;
  };

  /** Repeats the branch run until `required` runs in a row passed (the first one already did). */
  const soakRuns = async (
    worktree: string,
    files: readonly string[],
    first: Execution,
  ): Promise<{ runs: number; reason?: string; assertion?: string | undefined }> => {
    if (required === 1) return { runs: 1 };
    const failedAt = (k: number, why: string, run: Execution) => ({
      runs: k - 1,
      reason: `soak_failed: run ${k}/${required}: ${why}`,
      assertion: assertionOf(run, [why]),
    });
    const flaky = first.tests.find((t) => t.status === "flaky");
    if (flaky) return failedAt(1, label(flaky), first);
    for (let k = 2; k <= required; k++) {
      const run = await playwright(worktree, files);
      const why = soakFailure(run, first);
      if (why !== undefined) return failedAt(k, why, run);
    }
    return { runs: required };
  };

  /** Runs the branch and the base, then the soak. The caller keeps the dependency link in place. */
  const judge = async (input: TestRunInput, files: string[], present: string[]): Promise<TestRunResult> => {
    const { unitId, kind, worktree } = input;
    let branch: Execution = { tests: [], errors: [], code: 0, stderr: "", readable: true };
    // With no file argument Playwright would run the whole suite, so skip when all were deleted.
    if (present.length > 0) branch = await playwright(worktree, present);
    const base = await baseResults(input, files);
    if (typeof base === "string") return { kind: "failed", reason: base };

    const onBase = passedByLabel(base);
    const onBranch = passedByLabel(branch.tests);
    const newTests = [...onBranch.keys()].filter((key) => !onBase.has(key));
    const passed = [...onBranch].filter(([, ok]) => ok).map(([key]) => key);
    const failed = [...onBranch].filter(([, ok]) => !ok).map(([key]) => key);
    const broken = [
      ...newTests.filter((key) => onBranch.get(key) !== true),
      // A test that passed on the base must still run and pass: deleting or skipping it counts.
      ...[...onBase].filter(([key, ok]) => ok && onBranch.get(key) !== true).map(([key]) => key),
    ];

    let reason: string | undefined;
    if (!branch.readable) {
      const detail = (branch.stderr.trim().split("\n")[0] ?? "").slice(0, 200);
      reason = `generated_test_failed: no JSON report (exit ${branch.code}) ${detail}`.trim();
    } else if (broken.length > 0 || branch.errors.length > 0) {
      reason = `generated_test_failed: ${[...broken, ...branch.errors].join(", ")}`;
    } else if (branch.code !== 0 && failed.length === 0) {
      reason = `generated_test_failed: playwright exited ${branch.code} without a failed test`;
    } else if (kind === "test" && newTests.length === 0) {
      reason = "no_test_added";
    }

    let soak: { runs: number; required: number } | undefined;
    let assertion = reason === undefined ? undefined : assertionOf(branch, broken);
    if (present.length > 0) {
      // A first run that already failed counts no passing run and is not repeated.
      const soaked: { runs: number; reason?: string; assertion?: string | undefined } =
        reason === undefined ? await soakRuns(worktree, present, branch) : { runs: 0 };
      reason ??= soaked.reason;
      assertion ??= soaked.assertion;
      soak = { runs: soaked.runs, required };
    }

    const verdict = reason === undefined ? "pass" : "fail";
    const command = [PLAYWRIGHT_BIN, ...playwrightArgs(present)].join(" ");
    ledger?.append({
      type: "TEST_RUN",
      at: now().toISOString(),
      unitId,
      command,
      files,
      newTests,
      passed,
      failed,
      verdict,
      ...(soak ? { soak } : {}),
      ...(assertion ? { assertion } : {}),
    });
    if (reason !== undefined) return { kind: "failed", reason };
    return { kind: "pass", testRun: { command, newTests, verdict, ...(soak ? { soak } : {}) } };
  };

  const runExisting = async ({ unitId, repoDir, worktree, spec, title }: ExistingTestInput): Promise<boolean> => {
    const unlink = linkDeps(repoDir, worktree);
    if (!unlink) return false;
    try {
      const run = await playwright(worktree, [spec]);
      const named = run.tests.filter((t) => t.title === title || t.title.endsWith(` › ${title}`));
      const clean = run.readable && run.code === 0 && run.errors.length === 0;
      const ok = clean && named.length > 0 && named.every((t) => t.status === "passed");
      const results = [...passedByLabel(run.tests)];
      ledger?.append({
        type: "TEST_RUN",
        at: now().toISOString(),
        unitId,
        command: [PLAYWRIGHT_BIN, ...playwrightArgs([spec])].join(" "),
        files: [spec],
        newTests: [],
        passed: results.filter(([, passed]) => passed).map(([key]) => key),
        failed: results.filter(([, passed]) => !passed).map(([key]) => key),
        verdict: ok ? "pass" : "fail",
      });
      return ok;
    } finally {
      unlink();
    }
  };

  return {
    runExisting,
    async run(input) {
      const { unitId, kind, worktree } = input;
      const files = await touchedSpecs(worktree, input.baseSha);
      if (files.length === 0) {
        return kind === "test" ? { kind: "failed", reason: "no_test_added" } : { kind: "pass" };
      }
      const present = files.filter((f) => existsSync(join(worktree, f)));
      if (kind === "test" && present.length === 0) return { kind: "failed", reason: "no_test_added" };

      const unlink = linkDeps(input.repoDir, worktree);
      if (!unlink) return { kind: "failed", reason: "deps_missing" };
      try {
        return await judge(input, files, present);
      } finally {
        unlink();
      }
    },
  };
}
