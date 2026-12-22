import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ladder } from "./ladder.js";
import { openLedger, type Ledger, type LedgerEvent } from "./ledger.js";
import { execReal, runPatchUnit, type Exec, type ExecOptions, type PatchOutcome } from "./patcher.js";
import { openState, type State } from "./state.js";
import {
  createPlaywrightTestRunner,
  declaresTest,
  isSpecFile,
  parseExistingTest,
  parsePlaywrightReport,
  type TestRunner,
} from "./test-runner.js";
import { safeUnitId } from "./unit-id.js";

// Real git and process I/O: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const FIXTURE = readFileSync(fileURLToPath(new URL("../fixtures/playwright/report.json", import.meta.url)), "utf8");
const SPEC = "tests/api/websites.spec.ts";
const OLD = `${SPEC} › websites › owner reads a website`;
const NEW = `${SPEC} › websites › viewer is denied another user's website`;

interface Report {
  suites: { suites: { specs: { title: string; tests: { status: string; expectedStatus: string }[] }[] }[] }[];
  errors: { message: string }[];
}

/** The recorded report with the old test's status, and the new test's (`null` leaves it out). */
function report(old = "expected", added: string | null = "expected", edit?: (r: Report) => void): string {
  const json = JSON.parse(FIXTURE) as Report;
  const specs = json.suites[0]?.suites[0]?.specs ?? [];
  const [first, second] = specs;
  if (first?.tests[0]) first.tests[0].status = old;
  if (added === null) specs.splice(1, 1);
  else if (second?.tests[0]) second.tests[0].status = added;
  edit?.(json);
  return JSON.stringify(json, null, 2);
}

interface PlayCall {
  cmd: string;
  args: string[];
  opts: ExecOptions;
  onBase: boolean;
}

describe("parsePlaywrightReport", () => {
  it("reads titles, files and statuses, skipping output logged before the report", () => {
    const parsed = parsePlaywrightReport(`seeding {users}\n${report("flaky", "skipped")}`);
    expect(parsed?.errors).toEqual([]);
    expect(parsed?.tests).toEqual([
      { title: "websites › owner reads a website", file: "websites.spec.ts", status: "flaky" },
      { title: "websites › viewer is denied another user's website", file: "websites.spec.ts", status: "skipped" },
    ]);
  });

  it("does not count a test declared to fail as a pass", () => {
    const parsed = parsePlaywrightReport(
      report("expected", "expected", (r) => {
        const test = r.suites[0]?.suites[0]?.specs[1]?.tests[0];
        if (test) test.expectedStatus = "failed";
      }),
    );
    expect(parsed?.tests.map((t) => t.status)).toEqual(["passed", "failed"]);
  });

  it.each(["", "Error: no config", "{\n broken", '{\n "stats": {}\n}'])("returns undefined for %j", (stdout) => {
    expect(parsePlaywrightReport(stdout)).toBeUndefined();
  });

  it("recognises spec files under tests/api only", () => {
    expect([SPEC, "tests/api/a/b.spec.ts", "tests/api/client.ts", "tests/e2e/a.spec.ts"].map(isSpecFile)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("parseExistingTest", () => {
  it("reads the one EXISTING_TEST line", () => {
    expect(parseExistingTest("done\nEXISTING_TEST: tests/api/a.spec.ts :: swap is refused \nbye")).toEqual({
      spec: "tests/api/a.spec.ts",
      title: "swap is refused",
    });
  });

  const NAMED = { spec: "tests/api/a.spec.ts", title: "GET /api/x denies viewer" };

  it.each([
    ["backticks around the line", "`EXISTING_TEST: tests/api/a.spec.ts :: GET /api/x denies viewer`"],
    ["backticks around the path", "EXISTING_TEST: `tests/api/a.spec.ts` :: GET /api/x denies viewer"],
    ["backticks around the title", "EXISTING_TEST: tests/api/a.spec.ts :: `GET /api/x denies viewer`"],
    ["backticks around both", "EXISTING_TEST: `tests/api/a.spec.ts` :: `GET /api/x denies viewer`"],
    ["bold", "**EXISTING_TEST: tests/api/a.spec.ts :: GET /api/x denies viewer**"],
    ["bold label", "**EXISTING_TEST:** tests/api/a.spec.ts :: GET /api/x denies viewer"],
    ["a list dash", "- EXISTING_TEST: tests/api/a.spec.ts :: GET /api/x denies viewer"],
    ["a list star", "* `EXISTING_TEST: tests/api/a.spec.ts :: GET /api/x denies viewer`"],
    ["a quote mark", "> EXISTING_TEST: tests/api/a.spec.ts :: GET /api/x denies viewer"],
    ["a quoted list dash", "> - **EXISTING_TEST: tests/api/a.spec.ts :: GET /api/x denies viewer**"],
  ])("reads the line with %s", (_what, line) => {
    expect(parseExistingTest(`Found it.\n${line}\nNothing else.`)).toEqual(NAMED);
  });

  it("counts the same line twice, however it is written, as one answer", () => {
    const text = "EXISTING_TEST: tests/api/a.spec.ts :: t\n- `EXISTING_TEST: tests/api/a.spec.ts :: t`";
    expect(parseExistingTest(text)).toEqual({ spec: "tests/api/a.spec.ts", title: "t" });
  });

  it("keeps a backtick that belongs to the title", () => {
    expect(parseExistingTest("EXISTING_TEST: tests/api/a.spec.ts :: denies `viewer`")?.title).toBe("denies `viewer`");
  });

  it.each([
    "",
    "no line here",
    "`EXISTING_TEST: tests/api/a.spec.ts :: a`\n`EXISTING_TEST: tests/api/b.spec.ts :: b`",
    "`EXISTING_TEST: tests/api/a.spec.ts :: a`\n`EXISTING_TEST: tests/api/a.spec.ts :: b`",
    "  EXISTING_TEST: tests/api/a.spec.ts :: t",
    "see EXISTING_TEST: tests/api/a.spec.ts :: t",
    "EXISTING_TEST: tests/api/a.spec.ts ::",
    "EXISTING_TEST: tests/api/a.spec.ts :: a\nEXISTING_TEST: tests/api/b.spec.ts :: b",
  ])("names nothing in %j", (text) => {
    expect(parseExistingTest(text)).toBeUndefined();
  });
});

describe("declaresTest", () => {
  let tree: string;
  beforeEach(() => {
    tree = mkdtempSync(join(tmpdir(), "cc-declares-"));
    mkdirSync(join(tree, "tests", "api"), { recursive: true });
    writeFileSync(
      join(tree, SPEC),
      [
        'test("owner reads a website", async () => {});',
        "test.only('it\\'s denied', async () => {});",
        'test.skip("skipped one", async () => {});',
        '// test("commented out", () => {})',
        "",
        "",
        "",
        '  \t// test("indented commented out", () => {})',
        'mytest("not ours", () => {});',
      ].join("\n"),
    );
    symlinkSync(join(tree, SPEC), join(tree, "tests", "api", "link.spec.ts"));
  });
  afterEach(() => {
    rmSync(tree, { recursive: true, force: true });
  });

  it.each([
    [SPEC, "owner reads a website", true],
    [SPEC, "it's denied", true],
    [SPEC, "skipped one", false],
    [SPEC, "commented out", false],
    [SPEC, "indented commented out", false],
    [SPEC, "not ours", false],
    [SPEC, "owner reads", false],
    ["tests/api/missing.spec.ts", "owner reads a website", false],
    ["tests/api/link.spec.ts", "owner reads a website", false],
    ["tests/api/../api/websites.spec.ts", "owner reads a website", false],
    ["src/websites.spec.ts", "owner reads a website", false],
  ])("for %s :: %s answers %s", (spec, title, declared) => {
    expect(declaresTest(tree, { spec, title })).toBe(declared);
  });
});

describe("Playwright test runner", () => {
  let dir: string;
  let repo: string;
  let ledger: Ledger;
  let state: State;
  let calls: PlayCall[];
  let onBase: { code: number; stdout: string };
  let onBranch: { code: number; stdout: string };
  /** Answers for the first branch runs, in order; later runs get `onBranch`. */
  let branchRuns: { code: number; stdout: string }[];

  async function git(cwd: string, ...args: string[]): Promise<string> {
    const r = await execReal("git", args, { cwd });
    if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  }

  /** Real git; only the Playwright binary is faked. */
  const exec: Exec = async (cmd, args, opts) => {
    if (!cmd.endsWith("playwright")) return execReal(cmd, args, opts);
    const isBase = opts.cwd.includes(`${join("worktrees", "base-")}`);
    calls.push({ cmd, args, opts, onBase: isBase });
    expect(existsSync(join(opts.cwd, "node_modules", ".bin", "playwright"))).toBe(true);
    writeFileSync(join(opts.cwd, "run-artifact.txt"), "written by the test run\n");
    return { stderr: "boom\nstack", ...(isBase ? onBase : (branchRuns.shift() ?? onBranch)) };
  };

  const runner = (soak?: number): TestRunner =>
    createPlaywrightTestRunner({
      ...(soak !== undefined ? { soak } : {}),
      exec,
      state,
      ledger,
      baseUrl: "http://localhost:3100",
      hostEnv: { PATH: "/bin", HOME: "/h", GITHUB_TOKEN: "a", GH_TOKEN: "b", SONAR_TOKEN: "c", GEMINI_API_KEY: "d" },
      now: () => new Date(0),
    });

  const patch = (
    edit: (cwd: string) => void,
    kind: "test" | "fix" = "test",
    testRunner: TestRunner = runner(),
  ): Promise<PatchOutcome> => {
    const ladder: Ladder = {
      run: async (task) => {
        edit(task.cwd);
        return { kind: "ok", profile: "p", resultFile: "r" };
      },
      status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
      available: async () => false,
    };
    return runPatchUnit({
      unit: { id: "u1", kind },
      repoDir: repo,
      ladder,
      exec,
      prompt: "p",
      lockedPaths: [],
      timeoutSec: 5,
      testRunner,
    });
  };

  const addTest = (cwd: string): void => writeFileSync(join(cwd, SPEC), "// old test\n// new test\n");
  const testRuns = (): LedgerEvent[] => ledger.list({ type: "TEST_RUN" }).map((e) => e.event);
  const commits = (): Promise<string> => git(repo, "rev-list", "--count", `master..crosscheck/${safeUnitId("u1")}`);
  const reasonOf = (out: PatchOutcome): string => (out.kind === "failed" ? out.reason : `not failed: ${out.kind}`);

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "cc-runner-"));
    repo = join(dir, "repo");
    mkdirSync(join(repo, "tests", "api"), { recursive: true });
    mkdirSync(join(repo, "node_modules", ".bin"), { recursive: true });
    writeFileSync(join(repo, "node_modules", ".bin", "playwright"), "");
    writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
    writeFileSync(join(repo, SPEC), "// old test\n");
    await git(repo, "init", "-q", "-b", "master");
    await git(repo, "config", "user.email", "cc@example.test");
    await git(repo, "config", "user.name", "CrossCheck Test");
    await git(repo, "config", "commit.gpgsign", "false");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-q", "-m", "init");
    ledger = openLedger(join(dir, "l.db"));
    state = openState(join(dir, "l.db"));
    calls = [];
    branchRuns = [];
    onBase = { code: 0, stdout: report("expected", null) };
    onBranch = { code: 0, stdout: report() };
  });
  afterEach(() => {
    state.close();
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("commits when the new test passes, and records the run", async () => {
    const out = await patch(addTest);
    expect(out).toMatchObject({ kind: "ok", committed: true, testRun: { verdict: "pass", newTests: [NEW] } });
    expect(await commits()).toBe("1");
    // Neither the dependency link nor anything the run wrote is committed.
    expect(await git(repo, "show", "--name-only", "--format=", `crosscheck/${safeUnitId("u1")}`)).toBe(SPEC);

    const command = `node_modules/.bin/playwright test -c playwright.api.config.ts ${SPEC} --reporter=json`;
    expect(testRuns()).toEqual([
      {
        type: "TEST_RUN",
        at: "1970-01-01T00:00:00.000Z",
        unitId: "u1",
        command,
        files: [SPEC],
        newTests: [NEW],
        passed: [OLD, NEW],
        failed: [],
        verdict: "pass",
        soak: { runs: 1, required: 1 },
      },
    ]);
    expect(calls.map((c) => c.onBase)).toEqual([false, true]);
    expect(calls[0]?.args.join(" ")).toBe(command.replace("node_modules/.bin/playwright ", ""));
    expect(existsSync(join(repo, ".crosscheck", "worktrees", `base-${safeUnitId("u1")}`))).toBe(false);
  });

  it("gives the test code only the sandbox allowlist, the target URL and CI", async () => {
    await patch(addTest);
    for (const call of calls) {
      expect(call.opts.env).toEqual({ PATH: "/bin", HOME: "/h", PLAYWRIGHT_BASE_URL: "http://localhost:3100", CI: "1" });
      expect(call.opts.timeoutMs).toBe(600_000);
    }
  });

  it("fails without committing when the new test fails", async () => {
    onBranch = { code: 1, stdout: report("expected", "unexpected") };
    expect(reasonOf(await patch(addTest))).toBe(`generated_test_failed: ${NEW}`);
    expect(await git(repo, "branch", "--list", "crosscheck/*")).toContain(safeUnitId("u1"));
    expect(await commits()).toBe("0");
    expect(testRuns()[0]).toMatchObject({ verdict: "fail", failed: [NEW] });
  });

  it("tolerates a test that already failed on the base", async () => {
    onBase = { code: 1, stdout: report("unexpected", null) };
    onBranch = { code: 1, stdout: report("unexpected", "expected") };
    expect(await patch(addTest)).toMatchObject({ kind: "ok", committed: true });
  });

  it.each([
    ["now fails", report("unexpected")],
    ["is skipped", report("skipped")],
    ["is gone", report("expected", "expected", (r) => r.suites[0]?.suites[0]?.specs.splice(0, 1))],
  ])("rejects a test that passed on the base and %s on the branch", async (_what, stdout) => {
    onBranch = { code: 1, stdout };
    expect(reasonOf(await patch(addTest))).toBe(`generated_test_failed: ${OLD}`);
    expect(await commits()).toBe("0");
  });

  it("rejects load errors, unreadable reports and unexplained exit codes", async () => {
    onBranch = { code: 1, stdout: report("expected", "expected", (r) => r.errors.push({ message: "SyntaxError: x\nat y" })) };
    expect(reasonOf(await patch(addTest))).toBe("generated_test_failed: SyntaxError: x");
    onBranch = { code: 1, stdout: "Error: config not found" };
    expect(reasonOf(await patch(addTest))).toBe("generated_test_failed: no JSON report (exit 1) boom");
    onBranch = { code: 1, stdout: report() };
    expect(reasonOf(await patch(addTest))).toBe("generated_test_failed: playwright exited 1 without a failed test");
    expect(await commits()).toBe("0");
  });

  it("passes a soak only after N passing runs in a row, running the base once", async () => {
    const out = await patch(addTest, "test", runner(3));
    expect(out).toMatchObject({ kind: "ok", testRun: { verdict: "pass", soak: { runs: 3, required: 3 } } });
    expect(calls.map((c) => c.onBase)).toEqual([false, true, false, false]);
    expect(calls[2]?.args).toEqual(calls[0]?.args);
    expect(testRuns()).toMatchObject([{ verdict: "pass", soak: { runs: 3, required: 3 } }]);
  });

  it.each([
    ["fails", { code: 1, stdout: report("expected", "unexpected") }, NEW],
    ["is flaky", { code: 0, stdout: report("expected", "flaky") }, NEW],
    ["loses a test", { code: 0, stdout: report("expected", null) }, NEW],
    ["has no report", { code: 1, stdout: "" }, "no JSON report (exit 1)"],
    ["exits non-zero", { code: 1, stdout: report() }, "playwright exited 1 without a failed test"],
  ])("stops the soak when run 2 %s", async (_what, second, why) => {
    branchRuns = [onBranch, second];
    expect(reasonOf(await patch(addTest, "test", runner(3)))).toBe(`soak_failed: run 2/3: ${why}`);
    expect(calls.filter((c) => !c.onBase)).toHaveLength(2);
    expect(testRuns()).toMatchObject([{ verdict: "fail", soak: { runs: 1, required: 3 } }]);
    expect(await commits()).toBe("0");
  });

  it("tolerates a base failure in every soak run, but not a flaky first run", async () => {
    onBase = { code: 1, stdout: report("unexpected", null) };
    onBranch = { code: 1, stdout: report("unexpected", "expected") };
    expect(await patch(addTest, "test", runner(2))).toMatchObject({ kind: "ok" });

    onBase = { code: 1, stdout: report("unexpected", null) };
    onBranch = { code: 0, stdout: report("flaky", "expected") };
    expect(reasonOf(await patch(addTest, "test", runner(2)))).toBe(`soak_failed: run 1/2: ${OLD}`);
  });

  it("does not repeat a first run that already failed", async () => {
    onBranch = { code: 1, stdout: report("expected", "unexpected") };
    expect(reasonOf(await patch(addTest, "test", runner(2)))).toBe(`generated_test_failed: ${NEW}`);
    expect(calls.filter((c) => !c.onBase)).toHaveLength(1);
    expect(testRuns()).toMatchObject([{ soak: { runs: 0, required: 2 } }]);
  });

  it.each([0, 1.5, Number.NaN])("refuses a soak of %j", (soak) => {
    expect(() => runner(soak)).toThrow("soak must be an integer >= 1");
  });

  describe("an existing test that already pins the denial", () => {
    const TITLE = "GET as an Attacker Who Owns the parent is denied";
    const named = `All done.\nEXISTING_TEST: ${SPEC} :: ${TITLE}\n`;

    /** The recorded report, with its first test carrying this block's title. */
    const titled = (old = "expected", title = TITLE): string =>
      report(old, "expected", (r) => {
        const first = r.suites[0]?.suites[0]?.specs[0];
        if (first) first.title = title;
      });

    const patchWith = (
      finalText: string,
      aspect?: "swap" | "view-only" | "ex-member" | "hostile",
      edit?: (cwd: string) => void,
      method = "GET",
    ): Promise<PatchOutcome> => {
      const ladder: Ladder = {
        run: async (task) => {
          edit?.(task.cwd);
          return { kind: "ok", profile: "p", resultFile: "r", finalText };
        },
        status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
        available: async () => false,
      };
      return runPatchUnit({
        unit: { id: "u1", kind: "test", method, ...(aspect && aspect !== "hostile" ? { aspect } : {}) },
        repoDir: repo,
        ladder,
        exec,
        prompt: "p",
        lockedPaths: [],
        timeoutSec: 5,
        testRunner: runner(),
      });
    };

    const declare = async (source: string): Promise<void> => {
      writeFileSync(join(repo, SPEC), source);
      await git(repo, "commit", "-q", "-am", "declare the tests");
    };

    beforeEach(async () => {
      onBranch = { code: 0, stdout: titled() };
      await declare(`test("${TITLE}", async () => {\n  await viewer.get("/api/websites/1");\n});\n`);
    });

    it("finishes a swap unit as covered when the spec declares the test and it passes", async () => {
      expect(await patchWith(named, "swap")).toEqual({ kind: "covered", spec: SPEC, title: TITLE });
      expect(calls.map((c) => c.args.at(-2))).toEqual([SPEC]);
      expect(testRuns()).toMatchObject([{ verdict: "pass", files: [SPEC], newTests: [] }]);
      expect(ledger.list({ type: "UNIT_FAILED" })).toEqual([]);
    });

    it("refuses a passing swap test whose title lacks the owner phrase, but still accepts it for a view-only unit", async () => {
      const plain = "viewer reads a website";
      await declare(`test("${plain}", async () => {\n  await viewer.get("/api/websites/1");\n});\n`);
      const text = `EXISTING_TEST: ${SPEC} :: ${plain}\n`;
      onBranch = { code: 0, stdout: titled("expected", plain) };
      expect(reasonOf(await patchWith(text, "swap"))).toBe("no_test_added");
      expect(calls.filter((c) => !c.onBase)).toHaveLength(0);
      expect(await patchWith(text, "view-only")).toEqual({ kind: "covered", spec: SPEC, title: plain });
    });

    it("counts an ex-member test as covered only when its title says the user was removed from the team", async () => {
      const plain = "viewer reads a website";
      const removed = "GET is denied once the user is Removed From The Team";
      await declare(
        `test("${plain}", async () => {\n  await viewer.get("/api/websites/1");\n});\n` +
          `test("${removed}", async () => {\n  await viewer.get("/api/websites/1");\n});\n`,
      );
      const text = `EXISTING_TEST: ${SPEC} :: ${plain}\n`;
      onBranch = { code: 0, stdout: titled("expected", plain) };
      expect(reasonOf(await patchWith(text, "ex-member"))).toBe("no_test_added");
      expect(calls.filter((c) => !c.onBase)).toHaveLength(0);

      onBranch = { code: 0, stdout: titled("expected", removed) };
      expect(await patchWith(`EXISTING_TEST: ${SPEC} :: ${removed}\n`, "ex-member")).toEqual({
        kind: "covered",
        spec: SPEC,
        title: removed,
      });
    });

    it("fails as before when the named test does not run green", async () => {
      onBranch = { code: 1, stdout: titled("unexpected") };
      expect(reasonOf(await patchWith(named, "swap"))).toBe("no_test_added");
    });

    it.each([
      ["names a title the spec does not declare", `EXISTING_TEST: ${SPEC} :: made up\n`, "swap"],
      ["names a spec that does not exist", `EXISTING_TEST: tests/api/none.spec.ts :: ${TITLE}\n`, "swap"],
      ["names no test", "nothing to add", "swap"],
      ["is a hostile unit", named, "hostile"],
    ] as const)("fails as before when Tirion %s", async (_what, text, aspect) => {
      expect(reasonOf(await patchWith(text, aspect))).toBe("no_test_added");
      expect(calls.filter((c) => !c.onBase)).toHaveLength(0);
    });

    it("finishes a unit as covered when the named test calls the unit's method", async () => {
      await declare(`test("${TITLE}", async () => {\n  const res = await viewer.post("/api/websites", { data: {} });\n});\n`);
      expect(await patchWith(named, "swap", undefined, "POST")).toEqual({ kind: "covered", spec: SPEC, title: TITLE });
    });

    it.each(["del", "delete"])("finishes a DELETE unit as covered when the named test calls .%s(", async (call) => {
      await declare(`test("${TITLE}", async () => {\n  const res = await viewer.${call}("/api/websites/1");\n});\n`);
      expect(await patchWith(named, "swap", undefined, "DELETE")).toEqual({ kind: "covered", spec: SPEC, title: TITLE });
    });

    it("fails as before when the named test calls another method", async () => {
      expect(reasonOf(await patchWith(named, "swap", undefined, "POST"))).toBe("no_test_added");
      expect(calls.filter((c) => !c.onBase)).toHaveLength(0);
    });

    it("fails as before when the method only appears in the next test", async () => {
      await declare(
        `test("${TITLE}", async () => {\n  await viewer.get("/api/websites/1");\n});\n` +
          'test("another", async () => {\n  await viewer.post("/api/websites");\n});\n',
      );
      expect(reasonOf(await patchWith(named, "swap", undefined, "POST"))).toBe("no_test_added");
      expect(calls.filter((c) => !c.onBase)).toHaveLength(0);
    });

    it("fails as before when the unit has no known method", async () => {
      expect(reasonOf(await patchWith(named, "swap", undefined, "TRACE"))).toBe("no_test_added");
    });

    it("does not count an existing test when Tirion also changed files", async () => {
      const edit = (cwd: string): void => writeFileSync(join(cwd, SPEC), `test("${TITLE}", async () => {});\n// more\n`);
      expect(await patchWith(named, "swap", edit)).not.toMatchObject({ kind: "covered" });
    });
  });

  it("runs the base once per base commit and file", async () => {
    onBranch = { code: 1, stdout: report("expected", "unexpected") };
    await patch(addTest);
    await patch(addTest);
    expect(calls.filter((c) => c.onBase)).toHaveLength(1);
    expect(calls.filter((c) => !c.onBase)).toHaveLength(2);
  });

  it("fails, without caching, when the base run has no report", async () => {
    onBase = { code: 1, stdout: "" };
    expect(reasonOf(await patch(addTest))).toBe("base_test_run_failed: no JSON report (exit 1)");
    onBase = { code: 0, stdout: report("expected", null) };
    expect(await patch(addTest)).toMatchObject({ kind: "ok" });
    expect(calls.filter((c) => c.onBase)).toHaveLength(2);
  });

  it("does not run the base for a spec file the base does not have", async () => {
    onBranch = { code: 0, stdout: report().replaceAll("websites.spec.ts", "new.spec.ts") };
    const out = await patch((cwd) => writeFileSync(join(cwd, "tests", "api", "new.spec.ts"), "// new\n"));
    expect(out).toMatchObject({ kind: "ok", committed: true });
    expect(calls.map((c) => c.onBase)).toEqual([false]);
  });

  it("sees untracked spec files", async () => {
    onBranch = { code: 0, stdout: report().replaceAll("websites.spec.ts", "new.spec.ts") };
    const worktree = join(dir, "loose");
    await git(repo, "worktree", "add", "-q", "--detach", worktree, "master");
    writeFileSync(join(worktree, "tests", "api", "new.spec.ts"), "// new\n");
    const out = await runner().run({ unitId: "u1", kind: "test", repoDir: repo, worktree, baseSha: "master" });
    expect(out).toMatchObject({ kind: "pass" });
    expect(testRuns()[0]).toMatchObject({ files: ["tests/api/new.spec.ts"] });
  });

  it("lists changed and untracked spec files in code-point order, not locale order", async () => {
    const worktree = join(dir, "loose");
    await git(repo, "worktree", "add", "-q", "--detach", worktree, "master");
    addTest(worktree);
    writeFileSync(join(worktree, "tests", "api", "a.spec.ts"), "// a\n");
    writeFileSync(join(worktree, "tests", "api", "Z.spec.ts"), "// Z\n");
    await runner().run({ unitId: "u1", kind: "test", repoDir: repo, worktree, baseSha: "master" });
    const sorted = ["tests/api/Z.spec.ts", "tests/api/a.spec.ts", SPEC];
    expect(testRuns()[0]).toMatchObject({ files: sorted });
    expect(calls[0]?.args.slice(3, -1)).toEqual(sorted);
  });

  it("fails a test unit that adds no test", async () => {
    expect(reasonOf(await patch((cwd) => writeFileSync(join(cwd, "notes.txt"), "x")))).toBe("no_test_added");
    expect(reasonOf(await patch((cwd) => unlinkSync(join(cwd, SPEC))))).toBe("no_test_added");
    expect(calls).toEqual([]);
    onBranch = { code: 0, stdout: report("expected", null) };
    expect(reasonOf(await patch(addTest))).toBe("no_test_added");
    expect(await commits()).toBe("0");
  });

  it("lets a fix unit without spec changes through, with no test run", async () => {
    const out = await patch((cwd) => writeFileSync(join(cwd, "route.ts"), "x"), "fix");
    expect(out).toMatchObject({ kind: "ok", committed: true });
    expect(out).not.toHaveProperty("testRun");
    expect(testRuns()).toEqual([]);
  });

  it("rejects a fix that deletes a passing spec file, without running the whole suite", async () => {
    expect(reasonOf(await patch((cwd) => unlinkSync(join(cwd, SPEC)), "fix"))).toBe(`generated_test_failed: ${OLD}`);
    expect(calls.map((c) => c.onBase)).toEqual([true]);
  });

  it("fails with deps_missing when the checkout has no node_modules", async () => {
    rmSync(join(repo, "node_modules"), { recursive: true });
    expect(reasonOf(await patch(addTest))).toBe("deps_missing");
    expect(calls).toEqual([]);
  });

  it("rejects a node_modules that appeared during the Tirion run", async () => {
    const out = await patch((cwd) => {
      addTest(cwd);
      mkdirSync(join(cwd, "node_modules"));
    });
    expect(reasonOf(out)).toBe("untrusted_node_modules");
    expect(calls).toEqual([]);
  });

  it("replaces a dangling node_modules link", async () => {
    const out = await patch((cwd) => {
      addTest(cwd);
      symlinkSync(join(dir, "nowhere"), join(cwd, "node_modules"));
    });
    expect(out).toMatchObject({ kind: "ok" });
  });

  it("fails when the base commit cannot be found", async () => {
    const out = await runPatchUnit({
      unit: { id: "u1" },
      repoDir: repo,
      ladder: {
        run: async () => ({ kind: "ok", profile: "p", resultFile: "r" }),
        status: async () => ({ activeTierIndex: 0, cooldownUntil: {} }),
      },
      exec: async (cmd, args, opts) =>
        args.includes("merge-base") ? { code: 1, stdout: "", stderr: "no base" } : execReal(cmd, args, opts),
      prompt: "p",
      lockedPaths: [],
      timeoutSec: 5,
      testRunner: runner(),
    });
    expect(reasonOf(out)).toBe("git_merge_base_failed: no base");
  });
});
