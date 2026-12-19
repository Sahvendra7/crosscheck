import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { LocalSandbox, SubagentSupervisor, createShellSubagentProfile } from "@future-agi/omega-core";
import { buildSandboxEnv, SECRET_ENV } from "./child-env.js";
import type { Ladder, SpawnResult, SpawnTirion } from "./ladder.js";
import type { Ledger } from "./ledger.js";
import { safeUnitId } from "./unit-id.js";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type Exec = (cmd: string, args: string[], opts: { cwd: string }) => Promise<ExecResult>;

/** Real `exec` based on `execFile`. Never rejects on a non-zero exit; reports it in `code`. */
export const execReal: Exec = (cmd, args, opts) =>
  new Promise((resolve) => {
    execFile(cmd, args, { cwd: opts.cwd, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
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
  baseRef?: string;
  exec: Exec;
}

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
  const res = await exec("git", ["worktree", "add", "-B", branch, path, baseRef], { cwd: repoDir });
  if (res.code !== 0) {
    throw new Error(`git worktree add failed (exit ${res.code}): ${res.stderr.trim()}`);
  }
  return { path, branch, reused: false };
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
    const sandbox = new LocalSandbox({
      mode: "local",
      root: options.worktree,
      inheritEnv: false,
      env: sandboxEnv,
      secretEnv: [SECRET_ENV],
      network: "full",
    });
    const resultFile = argValue(args, "--result-file") ?? "";
    const timeoutSec = Number(argValue(args, "--timeout"));
    const timeoutMs = Number.isFinite(timeoutSec) && timeoutSec > 0 ? (timeoutSec + 60) * 1000 : undefined;
    const profile = createShellSubagentProfile({
      id: "crosscheck-tirion",
      name: "crosscheck-tirion",
      command,
      args,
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

export interface PatchUnit {
  id: string;
  kind?: "test" | "fix";
  summary?: string;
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
}

export type PatchOutcome =
  | { kind: "ok"; branch: string; headSha: string; committed: boolean }
  | { kind: "failed"; reason: string }
  | { kind: "paused"; resumeAt: number };

export async function runPatchUnit(options: RunPatchUnitOptions): Promise<PatchOutcome> {
  const { unit, repoDir, ladder, exec, prompt, lockedPaths, timeoutSec } = options;
  const now = options.now ?? (() => new Date());
  const fail = (reason: string): PatchOutcome => {
    options.ledger?.append({ type: "UNIT_FAILED", at: now().toISOString(), unitId: unit.id, reason });
    return { kind: "failed", reason };
  };

  const base = options.baseRef !== undefined ? { baseRef: options.baseRef } : {};
  let wt: WorktreeInfo;
  try {
    wt = await createWorktree({ repoDir, unitId: unit.id, exec, ...base });
  } catch (err) {
    return fail(`worktree_failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  const resultDir = options.resultDir ?? join(repoDir, ".crosscheck", "results");
  mkdirSync(resultDir, { recursive: true });
  const locks = lockFiles(wt.path, lockedPaths);

  const outcome = await ladder.run({ unitId: unit.id, prompt, cwd: wt.path, timeoutSec, resultDir });

  // Locks are checked whatever Tirion claimed, including on a failed or paused run.
  const broken = checkLocks(wt.path, locks);
  if (broken.length > 0) return fail(`locked_file_changed: ${broken.join(", ")}`);

  if (outcome.kind === "paused") return { kind: "paused", resumeAt: outcome.resumeAt };
  if (outcome.kind === "unit_failed") return fail(outcome.reason);

  const status = await exec("git", ["-C", wt.path, "status", "--porcelain"], { cwd: wt.path });
  if (status.code !== 0) return fail(`git_status_failed: ${status.stderr.trim()}`);

  let committed = false;
  if (status.stdout.trim() !== "") {
    const add = await exec("git", ["-C", wt.path, "add", "-A"], { cwd: wt.path });
    if (add.code !== 0) return fail(`git_add_failed: ${add.stderr.trim()}`);
    const summary = (unit.summary ?? `patch ${unit.kind ?? "unit"}`).replace(/\s+/g, " ").trim();
    const commit = await exec(
      "git",
      ["-C", wt.path, "commit", "-m", `crosscheck(${unit.id}): ${summary}`],
      { cwd: wt.path },
    );
    if (commit.code !== 0) return fail(`git_commit_failed: ${(commit.stderr || commit.stdout).trim()}`);
    committed = true;
  }

  const head = await exec("git", ["-C", wt.path, "rev-parse", "HEAD"], { cwd: wt.path });
  if (head.code !== 0) return fail(`git_rev_parse_failed: ${head.stderr.trim()}`);
  return { kind: "ok", branch: wt.branch, headSha: head.stdout.trim(), committed };
}
