import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Real disk and process I/O: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

describe("crosscheck survey --only", () => {
  const argv = process.argv;
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-cli-"));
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
  async function survey(out: string, ...only: string[]) {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    process.argv = [
      "node", "crosscheck", "survey", "--spec", "fixtures/umami/openapi.json",
      "--roles", "fixtures/umami/constants.ts", "--out", join(dir, out),
      ...only.flatMap((id) => ["--only", id]),
    ];
    process.exitCode = undefined;
    vi.resetModules();
    await import("./cli.js");
    await vi.waitFor(() => expect(process.exitCode).toBeDefined(), { timeout: 10_000 });
    return { code: process.exitCode, lines };
  }

  it("queues the named units and reports how many it skipped", async () => {
    const res = await survey("a", "test:GET /api/websites/{websiteId}", "test:GET /api/teams/{teamId}");
    expect(res.code).toBe(0);
    expect(res.lines).toContain("units: 2 queued, 0 already queued, 13 escalated");
    expect(res.lines).toContain("skipped by --only: 132");
  });

  it("refuses --seed-sonar-red on a stub run, whose gate never goes red", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    const file = join(dir, "x");
    process.argv = ["node", "crosscheck", "run", "--db", file, "--policy", file, "--stub-tirion", "--seed-sonar-red"];
    vi.resetModules();
    await import("./cli.js");
    await vi.waitFor(() => expect(process.exitCode).toBeDefined(), { timeout: 10_000 });
    expect(lines).toEqual(["--seed-sonar-red needs a live run: the stub gate never goes red"]);
  });

  /** Runs the CLI with `args` and returns its exit code and what it printed. */
  async function cli(...args: string[]) {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    process.argv = ["node", "crosscheck", ...args];
    process.exitCode = undefined;
    vi.resetModules();
    await import("./cli.js");
    await vi.waitFor(() => expect(process.exitCode).toBeDefined(), { timeout: 10_000 });
    return { code: process.exitCode, lines };
  }

  it.each([
    [["--soak", "0"], "--soak must be a positive integer"],
    [["--tiers", "ollama"], '--tiers entry "ollama" must be <profile:model>'],
  ])("refuses run %j", async (flags, message) => {
    const file = join(dir, "x");
    const res = await cli("run", "--db", file, "--policy", file, "--stub-tirion", ...flags);
    expect(res).toEqual({ code: 1, lines: [message] });
  });

  it("refuses to start a run without the guard script, recording nothing", async () => {
    vi.doMock("./guard.js", async (original) => {
      const actual = await original<typeof import("./guard.js")>();
      return { ...actual, writeGuardHooks: (out: string) => actual.writeGuardHooks(out, join(dir, "no-install")) };
    });
    try {
      const file = join(dir, "x.db");
      const res = await cli("run", "--db", file, "--policy", file, "--policy-sha", "0", "--stub-tirion");
      expect(res.code).toBe(1);
      expect(res.lines.join("\n")).toContain("refusing to run: the Tirion PreToolUse guard is missing");
      expect(existsSync(file)).toBe(false);
    } finally {
      vi.doUnmock("./guard.js");
    }
  });

  it("runs doctor with --json as a switch", async () => {
    vi.doMock("./doctor.js", () => ({
      realDoctorFs: {},
      runDoctorCommand: async (deps: { repo: string; umamiUrl?: string }, opts: { json: boolean }) => {
        console.log(JSON.stringify([deps.repo === process.cwd(), deps.umamiUrl, opts.json]));
        return 1;
      },
    }));
    try {
      const res = await cli("doctor", "--json", "--umami-url", "http://localhost:3100");
      expect(res).toEqual({ code: 1, lines: ['[true,"http://localhost:3100",true]'] });
    } finally {
      vi.doUnmock("./doctor.js");
    }
  });

  it("fails on an id that matches no unit, and says nothing about skips without --only", async () => {
    const bad = await survey("b", "test:GET /nope");
    expect(bad.code).toBe(1);
    expect(bad.lines).toEqual(["--only matches no unit: test:GET /nope"]);

    const all = await survey("c");
    expect(all.code).toBe(0);
    expect(all.lines).toContain("units: 134 queued, 0 already queued, 13 escalated");
    expect(all.lines.join("\n")).not.toContain("skipped");
  });
});
