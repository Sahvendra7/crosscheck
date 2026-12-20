import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubagentSupervisor, type LocalSandbox } from "@future-agi/omega-core";
import { createLadder, type Ladder, type LadderOutcome, type LadderTask, type SpawnTirion } from "./ladder.js";
import { openLedger, type Ledger } from "./ledger.js";
import { openState, type State } from "./state.js";
import type { TestRunner } from "./test-runner.js";
import {
  buildSandboxEnv,
  checkLocks,
  createSandboxedSpawn,
  createWorktree,
  deleteUnitBranch,
  execReal,
  SONAR_DRILL_FILE,
  seedUnitCommit,
  lockFiles,
  pruneWorktrees,
  removeWorktree,
  runPatchUnit,
  safeUnitId,
  type Exec,
} from "./patcher.js";

// Real git and process I/O: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const R1 = safeUnitId("test:r1");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cc-patcher-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await execReal("git", args, { cwd });
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

async function initRepo(): Promise<string> {
  const repo = join(dir, "repo");
  mkdirSync(repo);
  await git(repo, "init", "-q", "-b", "master");
  await git(repo, "config", "user.email", "cc@example.test");
  await git(repo, "config", "user.name", "CrossCheck Test");
  await git(repo, "config", "commit.gpgsign", "false");
  writeFileSync(join(repo, "policy.json"), '{"v":1}\n');
  writeFileSync(join(repo, "app.ts"), "export const a = 1;\n");
  await git(repo, "add", "-A");
  await git(repo, "commit", "-q", "-m", "init");
  return repo;
}

function fakeLadder(
  outcome: LadderOutcome,
  onRun?: (task: LadderTask) => void | Promise<void>,
): Ladder & { tasks: LadderTask[] } {
  const tasks: LadderTask[] = [];
  return {
    tasks,
    async run(task) {
      tasks.push(task);
      await onRun?.(task);
      return outcome;
    },
    async status() {
      return { activeTierIndex: 0, cooldownUntil: {} };
    },
    async available() {
      return false;
    },
  };
}

describe("execReal", () => {
  it("execReal reports exit codes without rejecting", async () => {
    const ok = await execReal("node", ["-e", "console.log('hi')"], { cwd: dir });
    expect(ok).toMatchObject({ code: 0, stdout: "hi\n" });
    const bad = await execReal("node", ["-e", "process.stderr.write('no');process.exit(3)"], { cwd: dir });
    expect(bad).toMatchObject({ code: 3, stderr: "no" });
    const missing = await execReal("definitely-not-a-command-xyz", [], { cwd: dir });
    expect(missing.code).toBe(1);
    expect(missing.stderr).not.toBe("");
  });
});

describe("createWorktree", () => {
  it("creates a worktree on a crosscheck/<unit> branch and reuses it", async () => {
    const repo = await initRepo();
    const first = await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    expect(first.reused).toBe(false);
    expect(first.branch).toBe(`crosscheck/${R1}`);
    expect(first.path).toBe(join(repo, ".crosscheck", "worktrees", R1));
    expect(existsSync(join(first.path, "app.ts"))).toBe(true);
    expect(await git(first.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe(`crosscheck/${R1}`);

    writeFileSync(join(first.path, "note.txt"), "keep me\n");
    const again = await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    expect(again).toMatchObject({ path: first.path, branch: first.branch, reused: true });
    expect(readFileSync(join(again.path, "note.txt"), "utf8")).toBe("keep me\n");
  });

  it("keeps .crosscheck out of the repo's status, adding the exclude line once", async () => {
    const repo = await initRepo();
    const exclude = join(repo, ".git", "info", "exclude");
    writeFileSync(exclude, "*.log");
    await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    await createWorktree({ repoDir: repo, unitId: "test:r2", exec: execReal });
    expect(readFileSync(exclude, "utf8")).toBe("*.log\n/.crosscheck/\n");
    expect(await git(repo, "status", "--porcelain")).toBe("");
  });

  it("creates info/exclude when the repository has none", async () => {
    const repo = await initRepo();
    rmSync(join(repo, ".git", "info"), { recursive: true, force: true });
    await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    expect(readFileSync(join(repo, ".git", "info", "exclude"), "utf8")).toBe("/.crosscheck/\n");
  });

  it.each(["", "nowhere\n"])("rejects the git common dir %j", async (stdout) => {
    const exec: Exec = async () => ({ code: 0, stdout, stderr: "" });
    await expect(createWorktree({ repoDir: dir, unitId: "u1", exec })).rejects.toThrow(/not a directory/);
  });

  it("passes the expected git command to exec and honours baseRef", async () => {
    const calls: Array<{ cmd: string; args: string[]; cwd: string }> = [];
    mkdirSync(join(dir, ".git"));
    const exec: Exec = async (cmd, args, opts) => {
      calls.push({ cmd, args, cwd: opts.cwd });
      // show-ref exits 1: the branch does not exist yet.
      return { code: args[0] === "show-ref" ? 1 : 0, stdout: args[0] === "rev-parse" ? ".git\n" : "", stderr: "" };
    };
    const wt = await createWorktree({ repoDir: dir, unitId: "u1", baseRef: "main", exec });
    expect(calls).toEqual([
      { cmd: "git", args: ["rev-parse", "--git-common-dir"], cwd: dir },
      {
        cmd: "git",
        args: ["show-ref", "--verify", "--quiet", `refs/heads/crosscheck/${safeUnitId("u1")}`],
        cwd: dir,
      },
      {
        cmd: "git",
        args: ["worktree", "add", "-B", `crosscheck/${safeUnitId("u1")}`, wt.path, "main"],
        cwd: dir,
      },
    ]);
  });

  it("checks out an existing branch instead of resetting it", async () => {
    const calls: string[][] = [];
    mkdirSync(join(dir, ".git"));
    const exec: Exec = async (_cmd, args) => {
      calls.push(args);
      return { code: 0, stdout: args[0] === "rev-parse" ? ".git\n" : "", stderr: "" };
    };
    const wt = await createWorktree({ repoDir: dir, unitId: "u1", exec });
    expect(calls.at(-1)).toEqual(["worktree", "add", wt.path, wt.branch]);
  });

  it("throws when git fails", async () => {
    const exec: Exec = async () => ({ code: 128, stdout: "", stderr: "fatal: nope\n" });
    await expect(createWorktree({ repoDir: dir, unitId: "u1", exec })).rejects.toThrow(/\(exit 128\): fatal: nope/);

    mkdirSync(join(dir, ".git"));
    const addFails: Exec = async (_cmd, args) =>
      args[0] === "rev-parse"
        ? { code: 0, stdout: ".git\n", stderr: "" }
        : { code: 1, stdout: "", stderr: "add broke" };
    await expect(createWorktree({ repoDir: dir, unitId: "u1", exec: addFails })).rejects.toThrow(
      /git worktree add failed \(exit 1\): add broke/,
    );
  });
});

describe("fresh base from origin/master", () => {
  /** A clone whose local `master` is one commit behind its origin's. */
  async function initStaleClone() {
    const upstream = await initRepo();
    const repo = join(dir, "clone");
    await git(dir, "clone", "-q", upstream, repo);
    await git(repo, "config", "user.email", "cc@example.test");
    await git(repo, "config", "user.name", "CrossCheck Test");
    await git(repo, "config", "commit.gpgsign", "false");
    writeFileSync(join(upstream, "merged.txt"), "merged on the server\n");
    await git(upstream, "add", "-A");
    await git(upstream, "commit", "-q", "-m", "merged PR");
    const calls: string[][] = [];
    const exec: Exec = async (cmd, args, opts) => {
      calls.push(args);
      return execReal(cmd, args, opts);
    };
    const fetches = () => calls.filter((args) => args[0] === "fetch");
    return { repo, calls, exec, fetches, latest: await git(upstream, "rev-parse", "master") };
  }

  const options = (repo: string, exec: Exec) => ({
    unit: { id: "test:r1", kind: "test" as const },
    repoDir: repo,
    ladder: fakeLadder({ kind: "ok", profile: "p", resultFile: "r" }),
    exec,
    prompt: "do it",
    lockedPaths: [],
    timeoutSec: 30,
    baseRef: "origin/master",
  });

  it("fetches, then creates the unit from origin/master and measures it against that ref", async () => {
    const { repo, calls, exec, fetches, latest } = await initStaleClone();
    const baseShas: string[] = [];
    const testRunner: TestRunner = {
      run: async ({ baseSha }) => {
        baseShas.push(baseSha);
        return { kind: "pass" };
      },
    };
    const res = await runPatchUnit({ ...options(repo, exec), testRunner });
    // Against the stale local master this unit would count as one commit ahead.
    expect(res).toMatchObject({ kind: "ok", headSha: latest, committed: false });
    expect(baseShas).toEqual([latest]);
    expect(fetches()).toEqual([["fetch", "--quiet", "origin", "master"]]);
    expect(calls).toContainEqual(expect.arrayContaining(["rev-list", "origin/master..HEAD"]));
    expect(await git(repo, "config", "--get-regexp", "^branch\\.")).not.toContain("crosscheck/");
  });

  it("does not fetch when the unit branch or worktree is reused", async () => {
    const { repo, exec, fetches } = await initStaleClone();
    const create = () => createWorktree({ repoDir: repo, unitId: "test:r1", baseRef: "origin/master", exec });
    const first = await create();
    expect((await create()).reused).toBe(true);
    await removeWorktree(repo, first.path, exec);
    expect((await create()).reused).toBe(false);
    expect(fetches()).toHaveLength(1);
  });

  it("fails the unit without a worktree when the fetch fails", async () => {
    const { repo, exec } = await initStaleClone();
    await git(repo, "remote", "set-url", "origin", join(dir, "gone"));
    const ladder = fakeLadder({ kind: "ok", profile: "p", resultFile: "r" });
    const res = await runPatchUnit({ ...options(repo, exec), ladder });
    expect(res.kind === "failed" && res.reason).toMatch(/^fetch_base_failed: .*gone/s);
    expect(ladder.tasks).toEqual([]);
    expect(existsSync(join(repo, ".crosscheck", "worktrees", R1))).toBe(false);
    expect(await git(repo, "branch", "--list", "crosscheck/*")).toBe("");
  });
});

describe("worktree hygiene", () => {
  it("prunes leftover worktrees so their branches can be checked out again", async () => {
    const repo = await initRepo();
    expect(await pruneWorktrees(repo, execReal)).toEqual([]);
    const wt = await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    mkdirSync(join(repo, ".crosscheck", "worktrees", "stray"));
    expect(await pruneWorktrees(repo, execReal)).toEqual(["stray", R1].sort());
    expect(existsSync(wt.path)).toBe(false);
    expect(await git(repo, "worktree", "list")).not.toContain(".crosscheck");
    const again = await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    expect(again.reused).toBe(false);
    expect(await pruneWorktrees(repo, execReal)).toEqual([R1]);
  });

  it("removes a directory git refuses to remove", async () => {
    const repo = await initRepo();
    const stray = join(repo, ".crosscheck", "worktrees", "stray");
    mkdirSync(stray, { recursive: true });
    await removeWorktree(repo, stray, execReal);
    expect(existsSync(stray)).toBe(false);
  });

  it("deletes a unit's branch and ignores one that does not exist", async () => {
    const repo = await initRepo();
    const wt = await createWorktree({ repoDir: repo, unitId: "test:r1", exec: execReal });
    await removeWorktree(repo, wt.path, execReal);
    await deleteUnitBranch(repo, "test:r1", execReal);
    await deleteUnitBranch(repo, "test:r1", execReal);
    expect(await git(repo, "branch", "--list", "crosscheck/*")).toBe("");
  });
});

describe("seedUnitCommit", () => {
  it("adds the Sonar drill file as one extra commit on the unit branch, only once", async () => {
    const repo = await initRepo();
    const first = await seedUnitCommit({ repoDir: repo, unitId: "test:r1", exec: execReal });
    expect(first).toMatchObject({ branch: `crosscheck/${R1}`, file: SONAR_DRILL_FILE });
    expect(await git(repo, "rev-parse", first.branch)).toBe(first.headSha);
    expect(await git(repo, "show", `${first.branch}:${SONAR_DRILL_FILE}`)).toContain("n > 0 && n > 0");

    expect(await seedUnitCommit({ repoDir: repo, unitId: "test:r1", exec: execReal })).toEqual(first);
    expect(await git(repo, "rev-list", "--count", `master..${first.branch}`)).toBe("1");
    expect(await git(repo, "worktree", "list")).not.toContain(".crosscheck");
  });

  it("throws and removes the worktree when git refuses", async () => {
    const repo = await initRepo();
    const exec: Exec = (cmd, args, opts) =>
      args.includes("commit") ? Promise.resolve({ code: 1, stdout: "", stderr: "hook said no" }) : execReal(cmd, args, opts);
    await expect(seedUnitCommit({ repoDir: repo, unitId: "test:r1", exec })).rejects.toThrow("hook said no");
    expect(await git(repo, "worktree", "list")).not.toContain(".crosscheck");
  });
});

describe("locks", () => {
  it("detects unchanged, changed, deleted and newly created locked files", () => {
    writeFileSync(join(dir, "a.txt"), "a");
    writeFileSync(join(dir, "b.txt"), "b");
    const locks = lockFiles(dir, ["a.txt", "b.txt", "missing.txt"]);
    expect(locks.map((l) => l.path)).toEqual(["a.txt", "b.txt", "missing.txt"]);
    expect(locks[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(locks[2]?.sha256).toBe("");
    expect(checkLocks(dir, locks)).toEqual([]);

    writeFileSync(join(dir, "a.txt"), "changed");
    unlinkSync(join(dir, "b.txt"));
    writeFileSync(join(dir, "missing.txt"), "now exists");
    expect(checkLocks(dir, locks)).toEqual(["a.txt", "b.txt", "missing.txt"]);
  });
});

describe("buildSandboxEnv", () => {
  const host = {
    PATH: "/host/bin",
    HOME: "/host/home",
    GITHUB_TOKEN: "gh",
    GH_TOKEN: "gh2",
    SONAR_TOKEN: "sq",
    RANDOM_VAR: "x",
  };
  it("keeps only the allowed variables and drops host secrets", () => {
    const env = buildSandboxEnv(
      {
        PATH: "/call/bin",
        HOME: "/call/home",
        TIRION_BUILD_PROVIDER_PROFILE: "claude_code",
        TIRION_BUILD_BASE_MODEL: "m",
        GITHUB_TOKEN: "leak",
        SONAR_TOKEN: "leak",
        OTHER: "leak",
      },
      host,
    );
    expect(env).toEqual({
      PATH: "/call/bin",
      HOME: "/call/home",
      TIRION_BUILD_PROVIDER_PROFILE: "claude_code",
      TIRION_BUILD_BASE_MODEL: "m",
    });
  });
  it("falls back to the host PATH/HOME and omits unset values", () => {
    expect(buildSandboxEnv({ TIRION_BUILD_BASE_MODEL: "m" }, host)).toEqual({
      PATH: "/host/bin",
      HOME: "/host/home",
      TIRION_BUILD_BASE_MODEL: "m",
    });
    expect(buildSandboxEnv({}, {})).toEqual({});
  });
  it("keeps USER, LOGNAME and TMPDIR when the host sets them, and omits them when not", () => {
    const user = { USER: "u", LOGNAME: "l", TMPDIR: "/host/tmp" };
    expect(buildSandboxEnv({}, { ...host, ...user })).toEqual({ PATH: "/host/bin", HOME: "/host/home", ...user });
    const env = buildSandboxEnv({}, host);
    for (const key of Object.keys(user)) expect(env).not.toHaveProperty(key);
  });
  it("includes the Gemini key only when the host sets it", () => {
    expect(buildSandboxEnv({}, { ...host, GEMINI_API_KEY: "k" })).toHaveProperty("GEMINI_API_KEY", "k");
    expect(buildSandboxEnv({}, host)).not.toHaveProperty("GEMINI_API_KEY");
    expect(buildSandboxEnv({}, { ...host, GEMINI_API_KEY: "" })).not.toHaveProperty("GEMINI_API_KEY");
  });
  it("gives a google-<N> alias the google profile and only its own key", () => {
    const keys = { GEMINI_API_KEY: "k1", GEMINI_API_KEY_2: "k2", GEMINI_API_KEY_3: "k3" };
    expect(buildSandboxEnv({ TIRION_BUILD_PROVIDER_PROFILE: "google-2" }, { ...host, ...keys })).toEqual({
      PATH: "/host/bin",
      HOME: "/host/home",
      TIRION_BUILD_PROVIDER_PROFILE: "google",
      GEMINI_API_KEY: "k2",
    });
    for (const unset of [undefined, ""]) {
      const env = buildSandboxEnv(
        { TIRION_BUILD_PROVIDER_PROFILE: "google-2" },
        { ...host, ...keys, GEMINI_API_KEY_2: unset },
      );
      expect(env).not.toHaveProperty("GEMINI_API_KEY");
    }
    // Not aliases: the profile passes through with the first key.
    for (const profile of ["google", "google-1", "google-02", "google-2x"]) {
      const env = buildSandboxEnv({ TIRION_BUILD_PROVIDER_PROFILE: profile }, { ...host, ...keys });
      expect(env).toMatchObject({ TIRION_BUILD_PROVIDER_PROFILE: profile, GEMINI_API_KEY: "k1" });
    }
  });
});

describe("createSandboxedSpawn with a google-<N> alias", () => {
  const KEYS = {
    GEMINI_API_KEY: "sentinel-key-one",
    GEMINI_API_KEY_2: "sentinel-key-two",
    GEMINI_API_KEY_3: "sentinel-key-three",
  };
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** Runs one ladder unit on `google-2` through real Omega with a fake `tirion` that dumps its env and args. */
  async function runAlias(key2: string) {
    for (const [name, value] of Object.entries({ ...KEYS, GEMINI_API_KEY_2: key2 })) vi.stubEnv(name, value);
    const envFile = join(dir, "child-env.txt");
    const argsFile = join(dir, "child-args.txt");
    const command = join(dir, "fake-tirion");
    writeFileSync(command, `#!/bin/sh\nenv > '${envFile}'\nprintf '%s\\n' "$@" > '${argsFile}'\n`, { mode: 0o755 });
    const real = new SubagentSupervisor();
    const recorded: unknown[] = [];
    const supervisor = {
      start: (request: Parameters<SubagentSupervisor["start"]>[0]) => {
        recorded.push({ profile: request.profile, policy: (request.sandbox as LocalSandbox).policy });
        return real.start(request);
      },
      wait: (id: string) => real.wait(id),
    } as unknown as SubagentSupervisor;
    const ledger = openLedger(join(dir, "alias.db"));
    const state = openState(join(dir, "alias.db"));
    try {
      const ladder = createLadder({
        ledger,
        state,
        tiers: [{ profile: "google-2", model: "m" }],
        spawnTirion: createSandboxedSpawn({ worktree: dir, command, supervisor }),
      });
      const out = await ladder.run({ unitId: "u1", prompt: "fix it", cwd: dir, timeoutSec: 30, resultDir: dir });
      expect(out).toMatchObject({ kind: "ok", profile: "google-2" });
      const lines = readFileSync(envFile, "utf8").split("\n");
      const childArgs = readFileSync(argsFile, "utf8");
      const records = JSON.stringify([recorded, ledger.list()]) + childArgs;
      return { lines, childArgs, records };
    } finally {
      ledger.close();
      state.close();
    }
  }

  it("hands the child key N as GEMINI_API_KEY and records no key value", async () => {
    const { lines, childArgs, records } = await runAlias(KEYS.GEMINI_API_KEY_2);
    expect(lines).toContain("TIRION_BUILD_PROVIDER_PROFILE=google");
    expect(lines.filter((l) => l.startsWith("GEMINI_"))).toEqual([`GEMINI_API_KEY=${KEYS.GEMINI_API_KEY_2}`]);
    expect(childArgs.startsWith("--prompt\nfix it\n")).toBe(true);
    expect(records).toContain("GEMINI_API_KEY_2");
    expect(records).not.toContain("sentinel-key");
  });

  it("gives the child no key at all when key N is unset", async () => {
    const { lines, records } = await runAlias("");
    expect(lines).toContain("TIRION_BUILD_PROVIDER_PROFILE=google");
    expect(lines.filter((l) => l.startsWith("GEMINI_"))).toEqual([]);
    expect(records).not.toContain("sentinel-key");
  });
});

describe("createSandboxedSpawn", () => {
  it("runs a command through Omega in the worktree with a scrubbed environment", async () => {
    const script =
      "const fs=require('fs');" +
      "fs.writeFileSync(process.argv[1],JSON.stringify({cwd:process.cwd(),gh:process.env.GITHUB_TOKEN??null," +
      "sonar:process.env.SONAR_TOKEN??null,profile:process.env.TIRION_BUILD_PROVIDER_PROFILE??null," +
      "gemini:process.env.GEMINI_API_KEY??null,user:process.env.USER??null,logname:process.env.LOGNAME??null," +
      "tmp:process.env.TMPDIR??null}));process.stderr.write('bye');process.exit(7)";
    const out = join(dir, "env.json");
    const worktree = join(dir, "wt");
    mkdirSync(worktree);
    const spawnTirion = createSandboxedSpawn({
      worktree,
      command: process.execPath,
      hostEnv: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        USER: "cc-user",
        LOGNAME: "cc-logname",
        TMPDIR: dir,
        GITHUB_TOKEN: "x",
        SONAR_TOKEN: "y",
      },
    });
    const res = await spawnTirion(["-e", script, out, "--result-file", join(dir, "r.json")], {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      TIRION_BUILD_PROVIDER_PROFILE: "google",
      TIRION_BUILD_BASE_MODEL: "m",
    });
    expect(res.code).toBe(7);
    expect(res.stderr).toContain("bye");
    expect(res.resultFile).toBe(join(dir, "r.json"));
    const seen = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(seen.gh).toBeNull();
    expect(seen.sonar).toBeNull();
    expect(seen.profile).toBe("google");
    expect(seen).toMatchObject({ user: "cc-user", logname: "cc-logname", tmp: dir });
    expect(String(seen.cwd)).toMatch(/wt$/);
  });

  it("reports a failure when the supervisor yields no result", async () => {
    const supervisor = {
      start: async () => ({ id: "s1" }),
      wait: async () => ({ id: "s1", message: "refused for test" }),
    } as unknown as SubagentSupervisor;
    const spawnTirion = createSandboxedSpawn({ worktree: dir, supervisor, hostEnv: {} });
    await expect(spawnTirion(["--timeout", "5"], {})).resolves.toEqual({
      code: 1,
      stderr: "refused for test",
      resultFile: "",
    });

    const bare = {
      start: async () => ({ id: "s2" }),
      wait: async () => ({ id: "s2" }),
    } as unknown as SubagentSupervisor;
    const second = createSandboxedSpawn({ worktree: dir, supervisor: bare, hostEnv: {} });
    expect((await second(["--timeout", "0"], {})).stderr).toBe("subagent produced no result");
  });
});

describe("runPatchUnit escalation to Claude", () => {
  const NOW = Date.parse("2026-12-19T00:00:00.000Z");
  let repo: string;
  let ledger: Ledger;
  let state: State;
  /** Exit code per profile; missing means 0. */
  let exits: Record<string, number>;
  /** Test runner answers, in call order; `undefined` passes. */
  let verdicts: (string | undefined)[];
  /** Per spawn: the profile and whether an earlier attempt's file was still there. */
  let spawns: { profile: string; leftover: boolean }[];
  let commitInside: boolean;

  beforeEach(async () => {
    repo = await initRepo();
    ledger = openLedger(join(dir, "esc.db"));
    state = openState(join(dir, "esc.db"));
    exits = {};
    verdicts = [];
    spawns = [];
    commitInside = false;
  });
  afterEach(() => {
    ledger.close();
    state.close();
  });

  const spawnTirion: SpawnTirion = async (args, env) => {
    const cwd = args[args.indexOf("--cd") + 1] as string;
    const profile = env.TIRION_BUILD_PROVIDER_PROFILE as string;
    spawns.push({ profile, leftover: existsSync(join(cwd, "attempt.txt")) });
    writeFileSync(join(cwd, "attempt.txt"), `${profile}\n`);
    if (commitInside && spawns.length === 1) {
      await git(cwd, "add", "-A");
      await git(cwd, "commit", "-q", "-m", "sneaky");
    }
    return { code: exits[profile] ?? 0, stderr: "", resultFile: "" };
  };

  const testRunner: TestRunner = {
    async run() {
      const reason = verdicts.shift();
      return reason === undefined ? { kind: "pass" } : { kind: "failed", reason };
    },
  };

  const run = (kind: "test" | "fix" = "test", exec: Exec = execReal, escalate?: boolean) =>
    runPatchUnit({
      ...(escalate !== undefined ? { escalate } : {}),
      unit: { id: "test:r1", kind },
      repoDir: repo,
      ladder: createLadder({ ledger, state, spawnTirion, now: () => NOW }),
      exec,
      prompt: "p",
      lockedPaths: [],
      timeoutSec: 5,
      ledger,
      now: () => new Date(NOW),
      testRunner,
    });

  const events = (type: string) => ledger.list({ type }).map((e) => e.event);
  const profiles = () => spawns.map((s) => s.profile);

  it.each(["no_test_added", "generated_test_failed: a.spec.ts › denies"])(
    "retries once on Claude in a fresh worktree after %j from copilot",
    async (reason) => {
      verdicts = [reason];
      commitInside = true;
      const res = await run();
      expect(res).toMatchObject({ kind: "ok", committed: true });
      expect(spawns).toEqual([
        { profile: "github-copilot", leftover: false },
        { profile: "claude_code", leftover: false },
      ]);
      expect(events("ESCALATED_TO_CLAUDE")).toEqual([
        {
          type: "ESCALATED_TO_CLAUDE",
          at: new Date(NOW).toISOString(),
          unitId: "test:r1",
          fromProfile: "github-copilot",
          fromModel: "gpt-4.1",
          reason,
        },
      ]);
      const order = ledger.list().map((e) => e.event.type);
      expect(order).toEqual(["PROVIDER_SESSION", "ESCALATED_TO_CLAUDE", "PROVIDER_SESSION"]);
      // Nothing from the failed attempt is on the branch, not even what Tirion committed itself.
      expect(await git(repo, "log", "--format=%s", `master..crosscheck/${R1}`)).toBe("crosscheck(test:r1): patch test");
    },
  );

  it("never escalates to Claude when escalation is off", async () => {
    verdicts = ["no_test_added"];
    const res = await run("test", execReal, false);
    expect(res).toMatchObject({ kind: "failed", reason: "no_test_added" });
    expect(profiles()).toEqual(["github-copilot"]);
    expect(events("ESCALATED_TO_CLAUDE")).toEqual([]);
    expect(events("UNIT_FAILED")).toHaveLength(1);
  });

  it("never escalates twice: the retry's failure is the unit's failure", async () => {
    verdicts = ["no_test_added", "generated_test_failed: still"];
    const res = await run();
    expect(res).toMatchObject({ kind: "failed", reason: "generated_test_failed: still" });
    expect(profiles()).toEqual(["github-copilot", "claude_code"]);
    expect(events("ESCALATED_TO_CLAUDE")).toHaveLength(1);
    expect(events("UNIT_FAILED")).toMatchObject([{ reason: "generated_test_failed: still" }]);
  });

  it("keeps the first failure when Claude fails over during the retry", async () => {
    verdicts = ["no_test_added"];
    exits = { claude_code: 75 };
    const res = await run();
    expect(res).toMatchObject({ kind: "failed", reason: "no_test_added", changes: { files: ["attempt.txt"] } });
    expect(profiles()).toEqual(["github-copilot", "claude_code"]);
    expect(events("ESCALATED_PROVIDER_EXHAUSTED")).toEqual([]);
  });

  it("does not escalate a failure that Claude itself produced", async () => {
    verdicts = ["no_test_added"];
    exits = { "github-copilot": 75 };
    const res = await run();
    expect(res).toMatchObject({ kind: "failed", reason: "no_test_added" });
    expect(profiles()).toEqual(["github-copilot", "claude_code"]);
    expect(events("ESCALATED_TO_CLAUDE")).toEqual([]);
  });

  it("does not wait for Claude while it is cooling down", async () => {
    verdicts = ["no_test_added"];
    await state.set("provider_ladder", { activeTierIndex: 0, cooldownUntil: { claude_code: NOW + 1000 } });
    const res = await run();
    expect(res).toMatchObject({ kind: "failed", reason: "no_test_added" });
    expect(profiles()).toEqual(["github-copilot"]);
    expect(events("ESCALATED_TO_CLAUDE")).toEqual([]);
  });

  it.each([
    ["test" as const, "deps_missing", "github-copilot"],
    ["fix" as const, "generated_test_failed: x", "claude_code"],
  ])("does not escalate a %s unit that fails with %j", async (kind, reason, profile) => {
    verdicts = [reason];
    const res = await run(kind);
    expect(res).toMatchObject({ kind: "failed", reason });
    expect(profiles()).toEqual([profile]);
    expect(events("ESCALATED_TO_CLAUDE")).toEqual([]);
  });

  it("does not escalate a fix unit that a cheaper tier ran", async () => {
    verdicts = ["generated_test_failed: x"];
    exits = { claude_code: 75 };
    await run("fix");
    await state.set("provider_ladder", { activeTierIndex: 0, cooldownUntil: {} });
    expect(profiles()).toEqual(["claude_code", "github-copilot"]);
    expect(events("ESCALATED_TO_CLAUDE")).toEqual([]);
  });

  it("fails without retrying when the branch cannot be reset", async () => {
    verdicts = ["no_test_added"];
    const exec: Exec = async (cmd, args, opts) =>
      args[0] === "branch" ? { code: 1, stdout: "", stderr: "locked" } : execReal(cmd, args, opts);
    const res = await run("test", exec);
    expect(res).toMatchObject({ kind: "failed", reason: "no_test_added" });
    expect(profiles()).toEqual(["github-copilot"]);
    expect(events("ESCALATED_TO_CLAUDE")).toEqual([]);
  });
});

describe("runPatchUnit", () => {
  const baseOptions = (repo: string, ladder: Ladder, extra: object = {}) => ({
    unit: { id: "test:r1", kind: "test" as const, summary: "add test" },
    repoDir: repo,
    ladder,
    exec: execReal,
    prompt: "do it",
    lockedPaths: ["policy.json"],
    timeoutSec: 30,
    ...extra,
  });

  it("commits Tirion's changes and returns branch and head sha", async () => {
    const repo = await initRepo();
    const ladder = fakeLadder({ kind: "ok", profile: "claude_code", resultFile: "r.json" }, (task) => {
      writeFileSync(join(task.cwd, "new.test.ts"), "// generated\n");
    });
    const res = await runPatchUnit(baseOptions(repo, ladder));
    expect(res.kind).toBe("ok");
    if (res.kind !== "ok") return;
    expect(res.branch).toBe(`crosscheck/${R1}`);
    expect(res.committed).toBe(true);
    const wt = join(repo, ".crosscheck", "worktrees", R1);
    expect(existsSync(wt)).toBe(false);
    expect(await git(repo, "rev-parse", res.branch)).toBe(res.headSha);
    expect(await git(repo, "log", "-1", "--format=%s", res.branch)).toBe("crosscheck(test:r1): add test");
    expect(ladder.tasks[0]).toMatchObject({ unitId: "test:r1", prompt: "do it", cwd: wt, timeoutSec: 30 });
    expect(ladder.tasks[0]?.resultDir).toBe(join(repo, ".crosscheck", "results"));
  });

  it("does not commit when nothing changed", async () => {
    const repo = await initRepo();
    const base = await git(repo, "rev-parse", "master");
    const res = await runPatchUnit(
      baseOptions(repo, fakeLadder({ kind: "ok", profile: "p", resultFile: "r" }), {
        unit: { id: "u2" },
      }),
    );
    expect(res).toEqual({ kind: "ok", branch: `crosscheck/${safeUnitId("u2")}`, headSha: base, committed: false });
    expect(await git(repo, "rev-list", "--count", `master..crosscheck/${safeUnitId("u2")}`)).toBe("0");
  });

  it("uses a default summary and honours baseRef/resultDir/now", async () => {
    const repo = await initRepo();
    const resultDir = join(dir, "results");
    const ladder = fakeLadder({ kind: "ok", profile: "p", resultFile: "r" }, (task) => {
      writeFileSync(join(task.cwd, "x.txt"), "x");
    });
    const res = await runPatchUnit(
      baseOptions(repo, ladder, { unit: { id: "u3", kind: "fix" }, baseRef: "master", resultDir }),
    );
    expect(res.kind).toBe("ok");
    expect(ladder.tasks[0]?.resultDir).toBe(resultDir);
    expect(await git(repo, "log", "-1", "--format=%s", `crosscheck/${safeUnitId("u3")}`)).toBe(
      "crosscheck(u3): patch fix",
    );
  });

  it("fails with locked_file_changed (and ledgers it) whatever the ladder claimed", async () => {
    const repo = await initRepo();
    const ledger: Ledger = openLedger(join(dir, "ledger.db"));
    try {
      const ladder = fakeLadder({ kind: "ok", profile: "p", resultFile: "r" }, (task) => {
        writeFileSync(join(task.cwd, "policy.json"), '{"v":2}\n');
      });
      const res = await runPatchUnit(
        baseOptions(repo, ladder, { ledger, now: () => new Date("2026-01-01T00:00:00Z") }),
      );
      expect(res).toEqual({ kind: "failed", reason: "locked_file_changed: policy.json" });
      const events = ledger.list({ type: "UNIT_FAILED" });
      expect(events).toHaveLength(1);
      expect(events[0]?.event).toMatchObject({
        unitId: "test:r1",
        reason: "locked_file_changed: policy.json",
        at: "2026-01-01T00:00:00.000Z",
      });
      expect(existsSync(join(repo, ".crosscheck", "worktrees", R1))).toBe(false);
      expect(await git(repo, "rev-list", "--count", `master..crosscheck/${R1}`)).toBe("0");
    } finally {
      ledger.close();
    }
  });

  it("detects a deleted locked file even when the ladder paused", async () => {
    const repo = await initRepo();
    const ladder = fakeLadder({ kind: "paused", resumeAt: 5 }, (task) => {
      unlinkSync(join(task.cwd, "policy.json"));
    });
    const res = await runPatchUnit(baseOptions(repo, ladder));
    expect(res).toEqual({ kind: "failed", reason: "locked_file_changed: policy.json" });
  });

  it("reports the paths and spec helpers a patch touches, also when its test run fails", async () => {
    const repo = await initRepo();
    const ladder = fakeLadder({ kind: "ok", profile: "p", resultFile: "r" }, (task) => {
      mkdirSync(join(task.cwd, "tests", "api"), { recursive: true });
      writeFileSync(join(task.cwd, "tests", "api", "a.spec.ts"), "import { viewer } from './fixtures';\n");
    });
    const testRunner = { run: async () => ({ kind: "failed" as const, reason: "generated_test_failed: x" }) };
    const res = await runPatchUnit(baseOptions(repo, ladder, { testRunner }));
    expect(res).toEqual({
      kind: "failed",
      reason: "generated_test_failed: x",
      changes: { files: ["tests/api/a.spec.ts"], helpers: [{ from: "./fixtures", names: ["viewer"] }] },
    });
  });

  it("propagates a paused ladder", async () => {
    const repo = await initRepo();
    const res = await runPatchUnit(baseOptions(repo, fakeLadder({ kind: "paused", resumeAt: 12345 })));
    expect(res).toEqual({ kind: "paused", resumeAt: 12345 });
  });

  it("fails the unit when the ladder reports unit_failed", async () => {
    const repo = await initRepo();
    const ledger = openLedger(join(dir, "ledger.db"));
    try {
      const res = await runPatchUnit(
        baseOptions(repo, fakeLadder({ kind: "unit_failed", profile: "p", reason: "exit 1: boom" }), { ledger }),
      );
      expect(res).toEqual({ kind: "failed", reason: "exit 1: boom" });
      expect(ledger.list({ type: "UNIT_FAILED" })).toHaveLength(1);
    } finally {
      ledger.close();
    }
  });

  it("fails when the worktree cannot be created", async () => {
    const exec: Exec = async () => ({ code: 128, stdout: "", stderr: "fatal" });
    const ladder = fakeLadder({ kind: "ok", profile: "p", resultFile: "r" });
    const res = await runPatchUnit({ ...baseOptions(dir, ladder), exec });
    expect(res.kind).toBe("failed");
    expect(res.kind === "failed" && res.reason).toMatch(/^worktree_failed: /);
    expect(ladder.tasks).toHaveLength(0);
  });

  it("removes the worktree when the run throws", async () => {
    const repo = await initRepo();
    const ladder = fakeLadder({ kind: "paused", resumeAt: 1 }, () => {
      throw new Error("ladder blew up");
    });
    await expect(runPatchUnit(baseOptions(repo, ladder))).rejects.toThrow("ladder blew up");
    expect(existsSync(join(repo, ".crosscheck", "worktrees", R1))).toBe(false);
    expect(await git(repo, "worktree", "list")).not.toContain(".crosscheck");
    expect(await git(repo, "branch", "--list", "crosscheck/*")).toContain(R1);
  });

  it("keeps the committed patch when a unit is resumed", async () => {
    const repo = await initRepo();
    const ok: LadderOutcome = { kind: "ok", profile: "p", resultFile: "r" };
    const first = await runPatchUnit(
      baseOptions(repo, fakeLadder(ok, (task) => writeFileSync(join(task.cwd, "patch.txt"), "x"))),
    );
    let seen = "";
    const again = await runPatchUnit(
      baseOptions(repo, fakeLadder(ok, (task) => void (seen = readFileSync(join(task.cwd, "patch.txt"), "utf8")))),
    );
    expect(seen).toBe("x");
    expect(again).toEqual(first);
    expect(again).toMatchObject({ committed: true });
  });

  it("fails when the commits ahead of the base cannot be counted", async () => {
    const repo = await initRepo();
    const exec: Exec = async (cmd, args, opts) =>
      args.includes("rev-list") ? { code: 1, stdout: "", stderr: "no count" } : execReal(cmd, args, opts);
    const ladder = fakeLadder({ kind: "ok", profile: "p", resultFile: "r" });
    const res = await runPatchUnit({ ...baseOptions(repo, ladder), exec });
    expect(res).toEqual({ kind: "failed", reason: "git_rev_list_failed: no count" });
  });

  it.each(["status", "add", "commit", "rev-parse"])("fails when git %s fails", async (failing) => {
    const repo = await initRepo();
    const exec: Exec = async (cmd, args, opts) => {
      // `rev-parse --git-common-dir` (worktree setup) must still work; only the HEAD lookup fails.
      if (args.includes(failing) && !args.includes("--git-common-dir")) {
        return { code: 1, stdout: "", stderr: `${failing} broke` };
      }
      if (args.includes("status") && (failing === "add" || failing === "commit")) {
        return { code: 0, stdout: " M x\n", stderr: "" };
      }
      return execReal(cmd, args, opts);
    };
    const ladder = fakeLadder({ kind: "ok", profile: "p", resultFile: "r" });
    const res = await runPatchUnit({ ...baseOptions(repo, ladder), exec });
    expect(res.kind).toBe("failed");
    expect(res.kind === "failed" && res.reason).toContain(`${failing} broke`);
  });
});
