import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLedger } from "./ledger.js";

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
    return surveyWith(out, only.flatMap((id) => ["--only", id]));
  }

  async function surveyWith(out: string, flags: string[]) {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    process.argv = [
      "node", "crosscheck", "survey", "--spec", "fixtures/umami/openapi.json",
      "--roles", "fixtures/umami/constants.ts", "--out", join(dir, out),
      ...flags,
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

  describe("export and verify --ledger", () => {
    const AT = "2026-01-01T00:00:00.000Z";
    let db: string;
    let jsonl: string;
    beforeEach(() => {
      db = join(dir, "x.db");
      jsonl = join(dir, "out", "ledger.jsonl");
      const ledger = openLedger(db);
      ledger.append({ type: "UNIT_QUEUED", at: AT, unitId: "u1" });
      ledger.append({ type: "UNIT_QUEUED", at: AT, unitId: "u2" });
      ledger.close();
    });

    it("exports, prints the count and head hash, and the file verifies", async () => {
      const res = await cli("export", "--db", db, "--out", jsonl);
      const lines = readFileSync(jsonl, "utf8").trimEnd().split("\n");
      const head = (JSON.parse(lines[1]!) as { hash: string }).hash;
      expect(res).toEqual({ code: 0, lines: [`exported 2 entries to ${jsonl}`, `head hash: ${head}`] });

      const verified = await cli("verify", "--ledger", jsonl);
      expect(verified.code).toBe(0);
      expect(JSON.parse(verified.lines[0]!)).toMatchObject({ ok: true, chain: { ok: true, checked: 2 } });
      const fromDb = await cli("verify", "--db", db);
      expect(fromDb.lines).toEqual(verified.lines);
    });

    it("prints the timeline of a finished run from --db or --ledger, then the count and head hash", async () => {
      const ledger = openLedger(db);
      ledger.append({ type: "UNIT_STARTED", at: AT, unitId: "test:GET /a", attempt: 1 });
      ledger.append({ type: "UNIT_FAILED", at: AT, unitId: "test:GET /a", reason: "no_test_added" });
      ledger.close();
      await cli("export", "--db", db, "--out", jsonl);
      const head = (JSON.parse(readFileSync(jsonl, "utf8").trimEnd().split("\n").at(-1)!) as { hash: string }).hash;
      const expected = [
        "2026-01-01T00:00:00Z | 2 unit(s) queued",
        "2026-01-01T00:00:00Z GET /a | started, attempt 1",
        "2026-01-01T00:00:00Z GET /a | failed: no_test_added",
        "4 entries",
        `head hash: ${head}`,
      ];
      expect(await cli("log", "--db", db)).toEqual({ code: 0, lines: expected });
      expect(await cli("log", "--ledger", jsonl)).toEqual({ code: 0, lines: expected });
    });

    it("refuses log without exactly one source, and a missing one", async () => {
      expect(await cli("log")).toEqual({ code: 1, lines: ["log needs exactly one of --db or --ledger"] });
      expect(await cli("log", "--db", db, "--ledger", jsonl)).toMatchObject({ code: 1 });
      expect(await cli("log", "--db", join(dir, "none.db"))).toEqual({
        code: 1,
        lines: [`no such db: ${join(dir, "none.db")}`],
      });
    });

    it("refuses a missing db, a missing --out and --out equal to the db", async () => {
      expect(await cli("export", "--db", join(dir, "none.db"), "--out", jsonl)).toEqual({
        code: 1,
        lines: [`no such db: ${join(dir, "none.db")}`],
      });
      expect(await cli("export", "--db", db)).toEqual({ code: 1, lines: ["missing --out"] });
      const same = await cli("export", "--db", db, "--out", db);
      expect(same).toEqual({ code: 1, lines: ["--out must not be the ledger database"] });
      // The same file written another way.
      const roundabout = join(dir, "sub", "..", "x.db");
      expect(await cli("export", "--db", db, "--out", roundabout)).toMatchObject({ code: 1 });
      const ledger = openLedger(db);
      expect(ledger.verifyChain()).toEqual({ ok: true, checked: 2 });
      ledger.close();
    });

    it("refuses a --out that is a link to the db", async () => {
      const link = join(dir, "link.jsonl");
      symlinkSync(db, link);
      const res = await cli("export", "--db", db, "--out", link);
      expect(res).toEqual({ code: 1, lines: ["--out must not be the ledger database"] });
    });

    it("refuses to export a ledger whose chain does not verify", async () => {
      const raw = new DatabaseSync(db);
      raw.prepare("UPDATE cc_ledger SET event = ? WHERE seq = 0").run("{}");
      raw.close();
      const res = await cli("export", "--db", db, "--out", jsonl);
      expect(res).toEqual({
        code: 1,
        lines: ["refusing to export: the hash chain is broken at seq 0 (content_hash_mismatch)"],
      });
      expect(existsSync(jsonl)).toBe(false);
    });

    it("verify needs exactly one of --db and --ledger", async () => {
      const message = ["verify needs exactly one of --db or --ledger"];
      expect(await cli("verify")).toEqual({ code: 1, lines: message });
      expect(await cli("verify", "--db", db, "--ledger", jsonl)).toEqual({ code: 1, lines: message });
      expect(await cli("verify", "--ledger", jsonl)).toEqual({
        code: 1,
        lines: [`no such ledger file: ${jsonl}`],
      });
    });

    it("fails verify --ledger with exit 1 and a reason on an empty or edited file", async () => {
      await cli("export", "--db", db, "--out", jsonl);
      const edited = readFileSync(jsonl, "utf8").replace('"u1"', '"u9"');
      writeFileSync(jsonl, edited);
      const tampered = await cli("verify", "--ledger", jsonl);
      expect(tampered.code).toBe(1);
      expect(JSON.parse(tampered.lines[0]!)).toMatchObject({
        ok: false,
        chain: { brokenAt: 0, reason: "content_hash_mismatch" },
      });

      writeFileSync(jsonl, "{oops\n");
      expect(await cli("verify", "--ledger", jsonl)).toEqual({ code: 1, lines: ["line 1: not valid JSON"] });

      writeFileSync(jsonl, "");
      const empty = await cli("verify", "--ledger", jsonl);
      expect(empty.code).toBe(1);
      expect(empty.lines[0]).toMatch(/is empty/);
    });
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

  /** Writes the bundled target with `over` applied, inside the allowed root. */
  function targetFile(over: Record<string, unknown>): string {
    const bundled = JSON.parse(readFileSync("fixtures/umami/target.json", "utf8")) as Record<string, unknown>;
    const path = join(dir, "target.json");
    writeFileSync(path, JSON.stringify({ ...bundled, ...over }));
    return path;
  }

  it("refuses an invalid --target before a run records anything", async () => {
    const target = targetFile({ fork: "umami-software/umami" });
    const file = join(dir, "x.db");
    const res = await cli("run", "--db", file, "--policy", file, "--stub-tirion", "--target", target);
    expect(res.code).toBe(1);
    expect(res.lines.join("\n")).toContain(`invalid target file ${target}`);
    expect(existsSync(file)).toBe(false);
  });

  it("starts no live run unless GitHub says the target's repository is a fork", async () => {
    const calls: string[] = [];
    vi.doMock("./patcher.js", async (original) => ({
      ...(await original<typeof import("./patcher.js")>()),
      execReal: async (cmd: string, args: string[]) => {
        calls.push([cmd, ...args].join(" "));
        return { code: 0, stdout: '{"isFork":false,"parent":null}', stderr: "" };
      },
    }));
    vi.stubEnv("UMAMI_ADMIN_USER", "admin");
    vi.stubEnv("UMAMI_ADMIN_PASSWORD", "not-a-real-one");
    try {
      const file = join(dir, "x.db");
      const target = targetFile({ fork: "acme/shop" });
      const res = await cli("run", "--db", file, "--policy", file, "--policy-sha", "0", "--target", target);
      expect(res).toEqual({ code: 1, lines: ['refusing repository "acme/shop": it is not a fork'] });
      expect(calls).toEqual(["gh repo view acme/shop --json isFork,parent"]);
    } finally {
      vi.doUnmock("./patcher.js");
    }
  });

  it("starts no live run without a reviewer key", async () => {
    vi.doMock("./patcher.js", async (original) => ({
      ...(await original<typeof import("./patcher.js")>()),
      execReal: async () => ({
        code: 0,
        stdout: '{"isFork":true,"parent":{"owner":{"login":"umami-software"},"name":"umami"}}',
        stderr: "",
      }),
    }));
    vi.stubEnv("UMAMI_ADMIN_USER", "admin");
    vi.stubEnv("UMAMI_ADMIN_PASSWORD", "not-a-real-one");
    for (const name of ["GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3"]) vi.stubEnv(name, "");
    try {
      const file = join(dir, "x.db");
      const res = await cli("run", "--db", file, "--policy", file, "--policy-sha", "0");
      expect(res).toEqual({
        code: 1,
        lines: ["a live run needs a reviewer key: set GEMINI_API_KEY or GEMINI_API_KEY_2 or GEMINI_API_KEY_3"],
      });
      const ledger = openLedger(file);
      expect(ledger.list()).toEqual([]);
      ledger.close();
    } finally {
      vi.doUnmock("./patcher.js");
    }
  });

  it("links the --target repository in the HTML report", async () => {
    const db = join(dir, "x.db");
    const html = join(dir, "report.html");
    const ledger = openLedger(db);
    ledger.append({ type: "PR_OPENED", at: "2026-01-01T00:00:00.000Z", unitId: "u1", number: 7, headSha: "abcd" });
    ledger.close();
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const target = targetFile({ fork: "acme/shop" });
    expect((await cli("report", "--db", db, "--html", html, "--target", target)).code).toBe(0);
    expect(readFileSync(html, "utf8")).toContain("https://github.com/acme/shop/pull/7");
  });

  it("runs doctor against the --target repository", async () => {
    vi.doMock("./doctor.js", () => ({
      realDoctorFs: {},
      runDoctorCommand: async (deps: { target: { fork: string } }) => {
        console.log(deps.target.fork);
        return 0;
      },
    }));
    try {
      const res = await cli("doctor", "--target", targetFile({ fork: "acme/shop" }));
      expect(res).toEqual({ code: 0, lines: ["acme/shop"] });
    } finally {
      vi.doUnmock("./doctor.js");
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

  it("marks viewOnly only for --view-only or --aspect view-only, and queues the aspect's units", async () => {
    const sha = async (out: string, ...flags: string[]) => {
      const res = await surveyWith(out, flags);
      expect(res.code).toBe(0);
      return { sha: res.lines.find((l) => l.startsWith("policy sha256: ")), lines: res.lines };
    };
    const plain = await sha("plain");
    expect(plain.sha).toBe("policy sha256: 08057f090755c5995500456ec68bf8718f1c16283e4471941f399d4c66961e19");
    expect((await sha("swap", "--aspect", "swap")).sha).toBe(plain.sha);
    const flagged = await sha("flag", "--view-only");
    expect(flagged.sha).not.toBe(plain.sha);
    expect(flagged.lines).toContain("units: 134 queued, 0 already queued, 13 escalated");
    const only = "view-only:DELETE /api/websites/{websiteId}";
    const aspect = await sha("aspect", "--aspect", "view-only", "--only", only);
    expect(aspect.sha).toBe(flagged.sha);
    expect(aspect.lines).toContain("units: 1 queued, 0 already queued, 13 escalated");
  });

  it("marks exMember only for --ex-member or --aspect ex-member, and queues the aspect's units", async () => {
    const sha = async (out: string, ...flags: string[]) => {
      const res = await surveyWith(out, flags);
      expect(res.code).toBe(0);
      return { sha: res.lines.find((l) => l.startsWith("policy sha256: ")), lines: res.lines };
    };
    const plain = await sha("plain-ex");
    const flagged = await sha("flag-ex", "--ex-member");
    expect(flagged.sha).not.toBe(plain.sha);
    const only = "ex-member:GET /api/websites/{websiteId}";
    const aspect = await sha("aspect-ex", "--aspect", "ex-member", "--only", only);
    expect(aspect.sha).toBe(flagged.sha);
    expect(aspect.lines).toContain("units: 1 queued, 0 already queued, 13 escalated");
  });

  it("refuses an unknown --aspect", async () => {
    const res = await surveyWith("bad", ["--aspect", "nope"]);
    expect(res).toEqual({ code: 1, lines: ['--aspect must be one of hostile, swap, view-only, ex-member, got "nope"'] });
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

  describe("eval --workflow", () => {
    it("runs the workflow eval, writes --json and --md, and exits 0", async () => {
      const json = join(dir, "out", "wf.json");
      const md = join(dir, "out", "wf.md");
      const res = await cli("eval", "--workflow", "--json", json, "--md", md);
      expect(res.code).toBe(0);
      expect(res.lines.join("\n")).toContain("7/7 cases as expected, 0 fail.");
      expect(JSON.parse(readFileSync(json, "utf8"))).toMatchObject({ total: 7, failed: 0 });
      expect(readFileSync(md, "utf8")).toContain("# CrossCheck unit workflow eval");
    });

    it("refuses --workflow with --policy", async () => {
      const res = await cli("eval", "--workflow", "--policy", join(dir, "p.json"));
      expect(res).toEqual({ code: 1, lines: ["--workflow cannot be combined with --policy"] });
    });
  });

  describe("export-sonar-issues", () => {
    const evidence = () => {
      const path = join(dir, "probe.json");
      const probe = {
        rule: "GET /api/websites/{websiteId}/segments/{segmentId}",
        identity: "hostile-swap",
        status: 200,
        verdict: "breach",
        reason: "victim_data_returned",
      };
      writeFileSync(path, JSON.stringify({ total: 1, counts: {}, probes: [probe], unprobed: [] }));
      return path;
    };

    it("writes the report for one positional path and prints the counts", async () => {
      const out = join(dir, "sub", "sonar.json");
      const res = await cli("export-sonar-issues", evidence(), "--out", out);
      expect(res).toEqual({ code: 0, lines: [`wrote 1 issue(s) and 1 rule(s) to ${out}`] });
      const report = JSON.parse(readFileSync(out, "utf8")) as { issues: { primaryLocation: { filePath: string } }[] };
      expect(report.issues[0]?.primaryLocation.filePath).toBe(
        "src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts",
      );
    });

    it("refuses a missing path, a missing --out and an --out that is the input", async () => {
      const input = evidence();
      expect(await cli("export-sonar-issues", "--out", join(dir, "o.json"))).toEqual({
        code: 1,
        lines: ["export-sonar-issues needs exactly one <path>"],
      });
      expect(await cli("export-sonar-issues", input)).toEqual({ code: 1, lines: ["missing --out"] });
      expect(await cli("export-sonar-issues", input, "--out", input)).toEqual({
        code: 1,
        lines: ["--out must not be the input file"],
      });
    });
  });
});
