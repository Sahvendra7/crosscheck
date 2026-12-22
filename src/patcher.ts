import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { LocalSandbox, SubagentSupervisor, createShellSubagentProfile } from "@future-agi/omega-core";
import { aliasKeyName, buildSandboxEnv, SECRET_ENV } from "./child-env.js";
import { compareCodePoints } from "./compare.js";
import type { TestRunSummary } from "./integrator.js";
import type { Ladder, SpawnResult, SpawnTirion } from "./ladder.js";
import type { Ledger } from "./ledger.js";
import { helpersFromDiff, type PatchChanges } from "./lessons.js";
import type { Aspect } from "./surveyor.js";
import {
  callsMethod,
  declaresTest,
  isSpecFile,
  parseExistingTest,
  EX_MEMBER_PHRASE,
  SWAP_OWNER_PHRASE,
  type ExistingTest,
  type TestRunner,
} from "./test-runner.js";
import { safeUnitId } from "./unit-id.js";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  cwd: string;
  /** Replaces the whole environment when set. */
  env?: Record<string, string>;
  timeoutMs?: number;
}

export type Exec = (cmd: string, args: string[], opts: ExecOptions) => Promise<ExecResult>;

/** Real `exec` based on `execFile`. Never rejects on a non-zero exit; reports it in `code`. */
export const execReal: Exec = (cmd, args, opts) =>
  new Promise((resolve) => {
    const options = {
      cwd: opts.cwd,
      maxBuffer: 32 * 1024 * 1024,
      ...(opts.env ? { env: opts.env } : {}),
      ...(opts.timeoutMs !== undefined ? { timeout: opts.timeoutMs, killSignal: "SIGKILL" as const } : {}),
    };
    execFile(cmd, args, options, (error, stdout, stderr) => {
      if (error === null) {
        resolve({ code: 0, stdout, stderr });
        return;
      }
      const code = typeof error.code === "number" ? error.code : 1;
      resolve({ code, stdout, stderr: stderr || error.message });
    });
  });

export { safeUnitId };

const EXCLUDE_LINE = "/.crosscheck/";

/** Lists `/.crosscheck/` in the repository's `info/exclude` (once), so our files never show up in it. */
async function excludeCrosscheckDir(repoDir: string, exec: Exec): Promise<void> {
  const res = await exec("git", ["rev-parse", "--git-common-dir"], { cwd: repoDir });
  if (res.code !== 0) {
    throw new Error(`git rev-parse --git-common-dir failed (exit ${res.code}): ${res.stderr.trim()}`);
  }
  const printed = res.stdout.trim();
  const commonDir = resolve(repoDir, printed);
  if (printed === "" || !statSync(commonDir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`git common dir is not a directory: ${JSON.stringify(printed)}`);
  }
  const file = join(commonDir, "info", "exclude");
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (current.split("\n").some((line) => line.trim() === EXCLUDE_LINE)) return;
  mkdirSync(join(commonDir, "info"), { recursive: true });
  const separator = current === "" || current.endsWith("\n") ? "" : "\n";
  appendFileSync(file, `${separator}${EXCLUDE_LINE}\n`);
}

export interface WorktreeInfo {
  path: string;
  branch: string;
  reused: boolean;
}

export interface CreateWorktreeOptions {
  repoDir: string;
  unitId: string;
  /** An `origin/<branch>` ref is fetched before a new branch is created from it. */
  baseRef?: string;
  exec: Exec;
}

const REMOTE_BASE = /^origin\/(.+)$/;

/** The base could not be refreshed; its message is the unit's failure reason. */
class FetchBaseError extends Error {}

export async function createWorktree({
  repoDir,
  unitId,
  baseRef = "master",
  exec,
}: CreateWorktreeOptions): Promise<WorktreeInfo> {
  const id = safeUnitId(unitId);
  const branch = `crosscheck/${id}`;
  const path = join(repoDir, ".crosscheck", "worktrees", id);
  await excludeCrosscheckDir(repoDir, exec);
  if (existsSync(join(path, ".git"))) return { path, branch, reused: true };

  mkdirSync(join(repoDir, ".crosscheck", "worktrees"), { recursive: true });
  // An existing branch may hold a committed patch: check it out as it is, never reset it.
  const known = await exec("git", ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], { cwd: repoDir });
  let target = [path, branch];
  if (known.code !== 0) {
    const remoteBranch = REMOTE_BASE.exec(baseRef)?.[1];
    target = ["-B", branch, path, baseRef];
    if (remoteBranch !== undefined) {
      // The clone's own refs only move on fetch: merges happen on GitHub.
      const fetched = await exec("git", ["fetch", "--quiet", "origin", remoteBranch], { cwd: repoDir });
      if (fetched.code !== 0) throw new FetchBaseError(`fetch_base_failed: ${fetched.stderr.trim()}`);
      // A unit branch must not track the base branch.
      target.unshift("--no-track");
    }
  }
  const res = await exec("git", ["worktree", "add", ...target], { cwd: repoDir });
  if (res.code !== 0) {
    throw new Error(`git worktree add failed (exit ${res.code}): ${res.stderr.trim()}`);
  }
  return { path, branch, reused: false };
}

/** Removes a unit's worktree; its local branch stays, because the integrator pushes from it. */
export async function removeWorktree(repoDir: string, path: string, exec: Exec): Promise<void> {
  const res = await exec("git", ["worktree", "remove", "--force", path], { cwd: repoDir });
  if (res.code === 0) return;
  rmSync(path, { recursive: true, force: true });
  await exec("git", ["worktree", "prune"], { cwd: repoDir });
}

/**
 * Removes every leftover under `.crosscheck/worktrees/` and returns their names. Only safe at startup:
 * a single crew process owns that directory.
 */
export async function pruneWorktrees(repoDir: string, exec: Exec): Promise<string[]> {
  await exec("git", ["worktree", "prune"], { cwd: repoDir });
  const root = join(repoDir, ".crosscheck", "worktrees");
  if (!existsSync(root)) return [];
  const removed = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort(compareCodePoints);
  for (const name of removed) rmSync(join(root, name), { recursive: true, force: true });
  // Drop git's registrations of what was just deleted, so their branches can be checked out again.
  if (removed.length > 0) await exec("git", ["worktree", "prune"], { cwd: repoDir });
  return removed;
}

/** Deletes a finished unit's local branch; a branch that does not exist is fine. */
export async function deleteUnitBranch(repoDir: string, unitId: string, exec: Exec): Promise<void> {
  await exec("git", ["branch", "-D", `crosscheck/${safeUnitId(unitId)}`], { cwd: repoDir });
}

export interface FileLock {
  path: string;
  sha256: string;
}

function hashFile(absPath: string): string | undefined {
  try {
    return createHash("sha256").update(readFileSync(absPath)).digest("hex");
  } catch {
    return undefined;
  }
}

/** Hash every locked file. A file that does not exist yet is recorded with an empty hash. */
export function lockFiles(worktree: string, relPaths: readonly string[]): FileLock[] {
  return relPaths.map((path) => ({ path, sha256: hashFile(join(worktree, path)) ?? "" }));
}

/** Paths whose hash changed, or that disappeared (or appeared) since they were locked. */
export function checkLocks(worktree: string, locks: readonly FileLock[]): string[] {
  const broken: string[] = [];
  for (const lock of locks) {
    const now = hashFile(join(worktree, lock.path)) ?? "";
    if (now !== lock.sha256) broken.push(lock.path);
  }
  return broken;
}

export { buildSandboxEnv };

export interface SandboxedSpawnOptions {
  worktree: string;
  supervisor?: SubagentSupervisor;
  hostEnv?: Record<string, string | undefined>;
  command?: string;
}

function argValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

/**
 * Renames an alias tier's key inside the child, because `secretEnv` can only forward a host variable under its
 * own name. Only the variable NAME is in the script (`aliasKeyName` admits digits alone), never the key.
 */
const renameKeyScript = (name: string): string =>
  `if [ -n "$${name}" ]; then export ${SECRET_ENV}="$${name}"; fi; unset ${name}; exec "$0" "$@"`;

/**
 * `spawnTirion` that runs the `tirion` command through Omega: `SubagentSupervisor` + a shell subagent
 * profile, in a `LocalSandbox` rooted at the worktree with `inheritEnv: false`. The Gemini key reaches
 * the child only through `secretEnv`, never through the profile/run env (which Omega records).
 */
export function createSandboxedSpawn(options: SandboxedSpawnOptions): SpawnTirion {
  const hostEnv = options.hostEnv ?? process.env;
  const command = options.command ?? "tirion";
  const supervisor = options.supervisor ?? new SubagentSupervisor();

  return async (args, env): Promise<SpawnResult> => {
    const sandboxEnv = buildSandboxEnv(env, hostEnv);
    delete sandboxEnv[SECRET_ENV];
    const keyName = aliasKeyName(env["TIRION_BUILD_PROVIDER_PROFILE"]);
    const launch =
      keyName === undefined ? { command, args } : { command: "/bin/sh", args: ["-c", renameKeyScript(keyName), command, ...args] };
    const sandbox = new LocalSandbox({
      mode: "local",
      root: options.worktree,
      inheritEnv: false,
      env: sandboxEnv,
      secretEnv: [keyName ?? SECRET_ENV],
      network: "full",
    });
    const resultFile = argValue(args, "--result-file") ?? "";
    const timeoutSec = Number(argValue(args, "--timeout"));
    const timeoutMs = Number.isFinite(timeoutSec) && timeoutSec > 0 ? (timeoutSec + 60) * 1000 : undefined;
    const profile = createShellSubagentProfile({
      id: "crosscheck-tirion",
      name: "crosscheck-tirion",
      ...launch,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    });
    try {
      const session = await supervisor.start({
        task: "crosscheck patch unit",
        stdin: "",
        profile,
        sandbox,
        traceValueFree: true,
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      });
      const done = await supervisor.wait(session.id);
      const result = done.result;
      if (result === undefined) {
        return { code: 1, stderr: done.message ?? done.error ?? "subagent produced no result", resultFile };
      }
      return { code: result.exitCode, stderr: result.stderr, resultFile };
    } finally {
      await sandbox.dispose?.();
    }
  };
}

export const SONAR_DRILL_FILE = "src/lib/crosscheck-sonar-drill.ts";

const SONAR_DRILL_SOURCE = `// Seeded by \`crosscheck run --seed-sonar-red\` to prove the red -> green fix-up loop.
export function crosscheckSonarDrill(flag: boolean, n: number): number {
  if (n > 0 && n > 0) return flag ? 1 : 1;
  return 0;
}
`;

export interface SeededCommit {
  branch: string;
  headSha: string;
  file: string;
}

/**
 * Demo only: commits a known Sonar bug on top of the unit's branch. Running it again adds nothing and
 * reports the same head.
 */
export async function seedUnitCommit(options: CreateWorktreeOptions): Promise<SeededCommit> {
  const { repoDir, unitId, exec } = options;
  const wt = await createWorktree(options);
  const git = async (...args: string[]): Promise<string> => {
    const res = await exec("git", ["-C", wt.path, ...args], { cwd: wt.path });
    if (res.code !== 0) throw new Error(`git ${args[0]} failed (exit ${res.code}): ${(res.stderr || res.stdout).trim()}`);
    return res.stdout.trim();
  };
  try {
    mkdirSync(dirname(join(wt.path, SONAR_DRILL_FILE)), { recursive: true });
    writeFileSync(join(wt.path, SONAR_DRILL_FILE), SONAR_DRILL_SOURCE);
    await git("add", "--", SONAR_DRILL_FILE);
    if ((await git("status", "--porcelain", "--", SONAR_DRILL_FILE)) !== "") {
      await git("commit", "-m", `crosscheck(${unitId}): seed a Sonar bug (demo)`);
    }
    return { branch: wt.branch, headSha: await git("rev-parse", "HEAD"), file: SONAR_DRILL_FILE };
  } finally {
    await removeWorktree(repoDir, wt.path, exec);
  }
}

export interface PatchUnit {
  id: string;
  kind?: "test" | "fix";
  summary?: string;
  /** Set for a `swap`, `view-only` or `ex-member` unit, which may find its test already there. */
  aspect?: Exclude<Aspect, "hostile">;
  /** The HTTP method of the unit's route: a test only covers the unit if it calls this one. */
  method?: string;
}

export interface RunPatchUnitOptions {
  unit: PatchUnit;
  repoDir: string;
  ladder: Ladder;
  exec: Exec;
  prompt: string;
  lockedPaths: readonly string[];
  timeoutSec: number;
  ledger?: Ledger;
  baseRef?: string;
  resultDir?: string;
  now?: () => Date;
  /** Runs the touched spec files before anything is committed. Without it a test unit cannot merge. */
  testRunner?: TestRunner;
  /** `false` (`run --no-escalate`) never retries a failed test unit on Claude. */
  escalate?: boolean;
  /** `false` leaves a failure out of the ledger: a failed Sonar fix-up holds the unit instead of failing it. */
  recordFailure?: boolean;
}

export type PatchOutcome =
  /** `committed`: the branch carries commits beyond its base, from this attempt or an earlier one. */
  | { kind: "ok"; branch: string; headSha: string; committed: boolean; testRun?: TestRunSummary; changes?: PatchChanges }
  | { kind: "failed"; reason: string; changes?: PatchChanges }
  /** Nothing was added: an existing test, which passes, already pins the unit's denial. */
  | ({ kind: "covered" } & ExistingTest)
  | { kind: "paused"; resumeAt: number };

/** The tier a test unit is retried on when a cheaper one did not produce a passing test. */
const ESCALATION_PROFILE = "claude_code";

/** A failed test run that earns one retry on `ESCALATION_PROFILE`; the unit is not failed yet. */
interface Escalation {
  kind: "escalate";
  reason: string;
  fromProfile: string;
  fromModel: string;
  changes?: PatchChanges;
}

const earnsEscalation = (reason: string): boolean =>
  reason === "no_test_added" || reason.startsWith("generated_test_failed");

export async function runPatchUnit(options: RunPatchUnitOptions): Promise<PatchOutcome> {
  const { unit, repoDir, exec } = options;
  const now = options.now ?? (() => new Date());
  const fail = (reason: string): PatchOutcome => {
    if (options.recordFailure !== false) {
      options.ledger?.append({ type: "UNIT_FAILED", at: now().toISOString(), unitId: unit.id, reason });
    }
    return { kind: "failed", reason };
  };

  const base = options.baseRef !== undefined ? { baseRef: options.baseRef } : {};
  let branch = "";
  /** The branch tip before the first attempt, so a retry does not inherit anything from it. */
  let start: string | undefined;

  /** One Tirion attempt in its own worktree. `retryOf` is set on the escalated retry. */
  const attempt = async (retryOf?: Escalation): Promise<PatchOutcome | Escalation> => {
    let wt: WorktreeInfo;
    try {
      wt = await createWorktree({ repoDir, unitId: unit.id, exec, ...base });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return fail(err instanceof FetchBaseError ? message : `worktree_failed: ${message}`);
    }

    try {
      if (!retryOf && (unit.kind ?? "test") === "test" && options.testRunner) {
        branch = wt.branch;
        const tip = await exec("git", ["-C", wt.path, "rev-parse", "HEAD"], { cwd: wt.path });
        if (tip.code === 0) start = tip.stdout.trim();
      }
      return await patchInWorktree(options, wt, fail, start !== undefined && options.escalate !== false, retryOf);
    } finally {
      await removeWorktree(repoDir, wt.path, exec);
    }
  };

  const first = await attempt();
  if (first.kind !== "escalate") return first;
  const touched = first.changes ? { changes: first.changes } : {};
  const reset = await exec("git", ["branch", "-f", branch, start as string], { cwd: repoDir });
  if (reset.code !== 0) return { ...fail(first.reason), ...touched };
  options.ledger?.append({
    type: "ESCALATED_TO_CLAUDE",
    at: now().toISOString(),
    unitId: unit.id,
    fromProfile: first.fromProfile,
    fromModel: first.fromModel,
    reason: first.reason,
  });
  // A retry never escalates again.
  return (await attempt(first)) as PatchOutcome;
}

async function patchInWorktree(
  options: RunPatchUnitOptions,
  wt: WorktreeInfo,
  fail: (reason: string) => PatchOutcome,
  canEscalate: boolean,
  retryOf: Escalation | undefined,
): Promise<PatchOutcome | Escalation> {
  const { unit, repoDir, ladder, exec, prompt, lockedPaths, timeoutSec, testRunner } = options;
  const resultDir = options.resultDir ?? join(repoDir, ".crosscheck", "results");
  mkdirSync(resultDir, { recursive: true });
  const locks = lockFiles(wt.path, lockedPaths);
  const modules = join(wt.path, "node_modules");
  const hadModules = existsSync(modules);

  const outcome = await ladder.run({
    unitId: unit.id,
    kind: unit.kind ?? "test",
    prompt,
    cwd: wt.path,
    timeoutSec,
    resultDir,
    ...(retryOf ? { only: ESCALATION_PROFILE } : {}),
  });

  // Locks are checked whatever Tirion claimed, including on a failed or paused run.
  const broken = checkLocks(wt.path, locks);
  if (broken.length > 0) return fail(`locked_file_changed: ${broken.join(", ")}`);

  if (outcome.kind === "paused") {
    // Claude became unavailable during the retry: do not wait for it, the first failure stands.
    if (retryOf) return { ...fail(retryOf.reason), ...(retryOf.changes ? { changes: retryOf.changes } : {}) };
    return { kind: "paused", resumeAt: outcome.resumeAt };
  }
  if (outcome.kind === "unit_failed") return fail(outcome.reason);

  const status = await exec("git", ["-C", wt.path, "status", "--porcelain"], { cwd: wt.path });
  if (status.code !== 0) return fail(`git_status_failed: ${status.stderr.trim()}`);

  // Stage before testing, so nothing the (untrusted) test run writes can end up in the commit.
  const dirty = status.stdout.trim() !== "";
  if (dirty) {
    const add = await exec("git", ["-C", wt.path, "add", "-A"], { cwd: wt.path });
    if (add.code !== 0) return fail(`git_add_failed: ${add.stderr.trim()}`);
  }

  const baseRef = options.baseRef ?? "master";
  // Read before the test run: a failed unit's worktree is removed, and its lesson needs the paths.
  const changes = await readChanges(wt.path, baseRef, exec);
  const touched = changes ? { changes } : {};
  let testRun: TestRunSummary | undefined;
  if (testRunner) {
    // A `node_modules` that appeared during the Tirion run could hold a fake test binary.
    if (!hadModules && existsSync(modules)) return fail("untrusted_node_modules");
    const covered = dirty ? undefined : await coveredBy(options, wt.path, outcome.finalText);
    if (covered) return { kind: "covered", ...covered };
    const base = await exec("git", ["-C", wt.path, "merge-base", baseRef, "HEAD"], { cwd: wt.path });
    if (base.code !== 0) return fail(`git_merge_base_failed: ${base.stderr.trim()}`);
    const tested = await testRunner.run({
      unitId: unit.id,
      kind: unit.kind ?? "test",
      repoDir,
      worktree: wt.path,
      baseSha: base.stdout.trim(),
    });
    if (tested.kind === "failed") {
      if (
        canEscalate &&
        !retryOf &&
        earnsEscalation(tested.reason) &&
        outcome.profile !== ESCALATION_PROFILE &&
        (await ladder.available(ESCALATION_PROFILE))
      ) {
        const from = { fromProfile: outcome.profile, fromModel: outcome.model ?? "unknown" };
        return { kind: "escalate", reason: tested.reason, ...from, ...touched };
      }
      return { ...fail(tested.reason), ...touched };
    }
    testRun = tested.testRun;
  }

  if (dirty) {
    const summary = (unit.summary ?? `patch ${unit.kind ?? "unit"}`).replace(/\s+/g, " ").trim();
    const commit = await exec(
      "git",
      ["-C", wt.path, "commit", "-m", `crosscheck(${unit.id}): ${summary}`],
      { cwd: wt.path },
    );
    if (commit.code !== 0) return fail(`git_commit_failed: ${(commit.stderr || commit.stdout).trim()}`);
  }

  const head = await exec("git", ["-C", wt.path, "rev-parse", "HEAD"], { cwd: wt.path });
  if (head.code !== 0) return fail(`git_rev_parse_failed: ${head.stderr.trim()}`);
  // A resumed unit may find its patch already committed.
  let committed = dirty;
  if (!committed) {
    const ahead = await exec("git", ["-C", wt.path, "rev-list", "--count", `${baseRef}..HEAD`], { cwd: wt.path });
    if (ahead.code !== 0) return fail(`git_rev_list_failed: ${ahead.stderr.trim()}`);
    committed = Number(ahead.stdout.trim()) > 0;
  }
  return {
    kind: "ok",
    branch: wt.branch,
    headSha: head.stdout.trim(),
    committed,
    ...(testRun ? { testRun } : {}),
    ...touched,
  };
}

/** The words an existing test's title needs for these aspects; the others accept any title. */
const TITLE_PHRASES: Partial<Record<Aspect, string>> = { swap: SWAP_OWNER_PHRASE, "ex-member": EX_MEMBER_PHRASE };

/**
 * The existing test that lets a `swap`, `view-only` or `ex-member` test unit add nothing: Tirion named it, the branch holds
 * no commit of its own, the spec declares it, it calls the unit's HTTP method and it passes; a `swap` or `ex-member`
 * test also needs its phrase in its title. Anything else is left to fail as usual.
 */
async function coveredBy(
  options: RunPatchUnitOptions,
  worktree: string,
  finalText: string | undefined,
): Promise<ExistingTest | undefined> {
  const { unit, repoDir, exec, testRunner } = options;
  if (unit.kind === "fix" || !unit.aspect || !testRunner?.runExisting) return undefined;
  const named = parseExistingTest(finalText ?? "");
  if (!named || !declaresTest(worktree, named) || !callsMethod(worktree, named, unit.method)) return undefined;
  const phrase = TITLE_PHRASES[unit.aspect];
  if (phrase && !named.title.toLowerCase().includes(phrase)) return undefined;
  const range = `${options.baseRef ?? "master"}..HEAD`;
  const ahead = await exec("git", ["-C", worktree, "rev-list", "--count", range], { cwd: worktree });
  if (ahead.code !== 0 || ahead.stdout.trim() !== "0") return undefined;
  return (await testRunner.runExisting({ unitId: unit.id, repoDir, worktree, ...named })) ? named : undefined;
}

/** The paths the branch changes and the helpers its specs import. Best effort: never fails a unit. */
async function readChanges(worktree: string, baseRef: string, exec: Exec): Promise<PatchChanges | undefined> {
  const diff = async (args: string[]): Promise<string> => {
    const res = await exec(
      "git",
      ["-C", worktree, "diff", "--cached", "--merge-base", "--no-renames", "--no-color", "--no-ext-diff", ...args],
      { cwd: worktree },
    );
    return res.code === 0 ? res.stdout : "";
  };
  try {
    const files = (await diff(["--name-only", "-z", baseRef])).split("\0").filter((f) => f !== "");
    if (files.length === 0) return undefined;
    const specs = files.filter(isSpecFile);
    // Full context, so imports the patch did not touch are still in the diff.
    const helpers = specs.length > 0 ? helpersFromDiff(await diff(["--unified=100000", baseRef, "--", ...specs])) : [];
    return { files, helpers };
  } catch {
    return undefined;
  }
}
