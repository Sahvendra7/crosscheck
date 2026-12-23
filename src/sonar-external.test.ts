import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLedger } from "./ledger.js";
import { exportLedger } from "./ledger-jsonl.js";
import { buildSonarReport, readBreaches, runSonarExport, type SonarReport } from "./sonar-external.js";

const AT = "2026-01-01T00:00:00.000Z";
const SEGMENT = "/api/websites/{websiteId}/segments/{segmentId}";
const SEGMENT_FILE = "src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts";
const WEBSITE_FILE = "src/app/api/websites/[websiteId]/route.ts";
const RED = "runs/benchmarks/2026-12-19-a6c909f3/probe-red.json";

describe("crosscheck export-sonar-issues", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-sonar-"));
    vi.stubEnv("CROSSCHECK_ALLOWED_ROOT", dir);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  const probe = (rule: string, identity: string, status: number, reason?: string) => ({
    rule,
    identity,
    method: rule.split(" ")[0],
    path: "/api/websites/5b6702b3-02e3-4d20-b653-b95fd0e117b3/segments/d937d9ce-ce64-4fa4-88ce-69de3bd6f114",
    status,
    verdict: "breach",
    ...(reason ? { reason } : {}),
    body: '{"name":"victim-secret-name"}',
    ownerBody: '{"name":"victim-secret-name"}',
  });

  /** A probe outcome file as `crosscheck probe --json` writes it. */
  function evidence(probes: unknown[], name = "evidence.json"): string {
    const path = join(dir, name);
    writeFileSync(path, JSON.stringify({ total: probes.length, counts: {}, probes, unprobed: [] }));
    return path;
  }

  /** A ledger of a live run and of a stub run; each probe result is `[unit, rule, identity, verdict]`. */
  function ledgerDb(name = "run.db"): string {
    const path = join(dir, name);
    const ledger = openLedger(path);
    ledger.append({ type: "RUN_STARTED", at: AT, runId: "live", mode: "live" });
    ledger.append({ type: "RUN_STARTED", at: AT, runId: "fake", mode: "stub" });
    ledger.append({ type: "UNIT_STARTED", at: AT, unitId: `test:DELETE ${SEGMENT}`, runId: "fake", attempt: 1 });
    const probes: [string, string, string, string, string?][] = [
      ["swap", `GET ${SEGMENT}`, "hostile-swap", "breach", "victim_data_returned"],
      ["swap", `GET ${SEGMENT}`, "hostile-swap", "breach", "victim_data_returned"],
      ["test", `GET ${SEGMENT}`, "hostile", "pass"],
      ["view-only", `POST ${SEGMENT}`, "view-only", "breach", "view_only_allowed"],
      ["test", `DELETE ${SEGMENT}`, "hostile", "breach", "deny_allowed"],
    ];
    for (const [aspect, rule, identity, verdict, reason] of probes) {
      ledger.append({
        type: "PROBE_RESULT",
        at: AT,
        unitId: `${aspect}:${rule}`,
        verdict,
        detail: { ruleId: rule, identity, status: 200, ...(reason ? { reason } : {}) },
      });
    }
    ledger.close();
    return path;
  }

  const run = (input: string, extra: { out?: string; spec?: string } = {}) => {
    const lines: string[] = [];
    const out = extra.out ?? join(dir, "out", "sonar.json");
    const code = runSonarExport({ paths: [input], out, ...extra, log: (text) => lines.push(text) });
    return { code, lines, out };
  };
  const written = (out: string): SonarReport => JSON.parse(readFileSync(out, "utf8")) as SonarReport;

  it("writes the exact Generic Issue Data shape, one issue and rule per distinct breach", () => {
    const path = evidence([probe(`GET ${SEGMENT}`, "hostile-swap", 200, "victim_data_returned")]);
    const { code, lines, out } = run(path);
    expect(code).toBe(0);
    expect(lines).toEqual([`wrote 1 issue(s) and 1 rule(s) to ${out}`]);
    expect(written(out)).toEqual({
      rules: [
        {
          id: "crosscheck-parent-swap",
          name: "A child object can be reached through the wrong parent",
          description:
            "A user from another account named their own parent object in the URL and the victim's child object after it, and the route answered with success instead of refusing.",
          engineId: "crosscheck",
          cleanCodeAttribute: "TRUSTWORTHY",
          impacts: [{ softwareQuality: "SECURITY", severity: "BLOCKER" }],
        },
      ],
      issues: [
        {
          ruleId: "crosscheck-parent-swap",
          primaryLocation: {
            message: `GET ${SEGMENT}: a user from another account got HTTP 200 by swapping in their own website id (victim_data_returned)`,
            filePath: SEGMENT_FILE,
            textRange: { startLine: 1 },
          },
        },
      ],
    });
    expect(readFileSync(out, "utf8").endsWith("}\n")).toBe(true);
  });

  it("reads a ledger db and its exported jsonl alike, deduped, sorted and without stub runs", () => {
    const db = ledgerDb();
    const jsonl = join(dir, "run.jsonl");
    exportLedger(db, jsonl);
    const fromDb = run(db, { out: join(dir, "a.json") });
    const fromJsonl = run(jsonl, { out: join(dir, "b.json") });
    const report = written(fromDb.out);
    expect(written(fromJsonl.out)).toEqual(report);
    // The stub run's DELETE breach is simulated, so it is left out; the repeated swap breach counts once.
    expect(report.issues.map((i) => i.primaryLocation.message)).toEqual([
      `GET ${SEGMENT}: a user from another account got HTTP 200 by swapping in their own website id (victim_data_returned)`,
      `POST ${SEGMENT}: a team manager with the view-only role got HTTP 200 (view_only_allowed)`,
    ]);
    expect(report.rules.map((r) => r.id)).toEqual(["crosscheck-parent-swap", "crosscheck-view-only-access"]);
    expect(fromDb.lines).toEqual([`wrote 2 issue(s) and 2 rule(s) to ${fromDb.out}`]);
  });

  it("gives one issue per rule, identity and reason, and a generic rule for another identity", () => {
    const path = evidence([
      probe(`GET ${SEGMENT}`, "hostile", 200, "deny_allowed"),
      probe(`GET ${SEGMENT}`, "hostile", 204, "deny_allowed"),
      probe(`GET ${SEGMENT}`, "hostile", 200, "other_reason"),
      probe(`GET ${SEGMENT}`, "ex-member", 200, "ex_member_allowed"),
      probe(`GET ${SEGMENT}`, "collaborator", 200),
      { ...probe(`GET ${SEGMENT}`, "hostile", 401), verdict: "pass" },
    ]);
    const report = written(run(path).out);
    expect(report.issues.map((i) => i.primaryLocation.message)).toEqual([
      `GET ${SEGMENT}: the collaborator identity got HTTP 200`,
      `GET ${SEGMENT}: a team manager who was removed from the team got HTTP 200 (ex_member_allowed)`,
      `GET ${SEGMENT}: a user from another account got HTTP 200 (deny_allowed)`,
      `GET ${SEGMENT}: a user from another account got HTTP 200 (other_reason)`,
    ]);
    expect(report.rules.map((r) => r.id)).toEqual([
      "crosscheck-access-control",
      "crosscheck-ex-member-access",
      "crosscheck-hostile-access",
    ]);
  });

  it("writes an empty report, exit 0 and says so, when there is no breach", () => {
    const path = evidence([{ ...probe(`GET ${SEGMENT}`, "hostile", 401), verdict: "pass" }]);
    const { code, lines, out } = run(path);
    expect(code).toBe(0);
    expect(written(out)).toEqual({ rules: [], issues: [] });
    expect(lines).toEqual([`no breach found, so the report is empty: wrote 0 issue(s) and 0 rule(s) to ${out}`]);
    // An empty report needs no spec at all.
    expect(run(path, { spec: join(dir, "missing.json") }).code).toBe(0);
  });

  it("copies no response body, object id or concrete path", () => {
    const path = evidence([probe(`POST ${SEGMENT}`, "hostile-swap", 200, "victim_mutated")]);
    const text = readFileSync(run(path).out, "utf8");
    for (const secret of ["victim-secret-name", "5b6702b3", "d937d9ce", "/api/websites/5b"]) {
      expect(text).not.toContain(secret);
    }
  });

  describe("route files", () => {
    const specFile = (paths: Record<string, unknown>) => {
      const path = join(dir, "spec.json");
      writeFileSync(path, JSON.stringify({ paths }));
      return path;
    };

    it("fails, naming the rules and --spec, for a route the spec does not have", () => {
      const path = evidence([probe("GET /api/nope/{nopeId}", "hostile", 200, "deny_allowed")]);
      expect(() => run(path)).toThrow(/no route file in the spec for: GET \/api\/nope\/\{nopeId\}.*--spec/);
    });

    it("fails for a route without a source file, and uses --spec", () => {
      const bare = specFile({ [SEGMENT]: { get: { responses: {} } } });
      const path = evidence([probe(`GET ${SEGMENT}`, "hostile", 200, "deny_allowed")]);
      expect(() => run(path, { spec: bare })).toThrow(`no route file in the spec for: GET ${SEGMENT}`);
      const own = specFile({ [SEGMENT]: { get: { "x-umami-source": "src/x/[segmentId]/contract.ts" } } });
      expect(written(run(path, { spec: own }).out).issues[0]?.primaryLocation.filePath).toBe("src/x/[segmentId]/route.ts");
    });

    it("fails on an unreadable spec", () => {
      const path = evidence([probe(`GET ${SEGMENT}`, "hostile", 200)]);
      const broken = join(dir, "broken.json");
      writeFileSync(broken, "{oops");
      expect(() => run(path, { spec: broken })).toThrow(`cannot read the spec ${broken}`);
    });
  });

  describe("bad input", () => {
    it.each([
      ["{oops", /cannot read .*evidence\.json: /],
      ["[]", /no "probes" list/],
      ['{"probes":[1]}', /probe 1 is not an object/],
      ['{"probes":[{"rule":"GET /x"}]}', /probe 1 lacks a rule, an identity or a verdict/],
      ['{"probes":[{"rule":"GET /x","identity":"hostile","verdict":"breach"}]}', /probe 1 is a breach without an HTTP status/],
    ])("refuses the evidence file %s", (text, message) => {
      const path = join(dir, "evidence.json");
      writeFileSync(path, text);
      expect(() => readBreaches(path)).toThrow(message);
    });

    it("refuses a jsonl or db that is not a ledger", () => {
      const jsonl = join(dir, "x.jsonl");
      writeFileSync(jsonl, "{oops\n");
      expect(() => readBreaches(jsonl)).toThrow(`cannot read ${jsonl}: line 1: not valid JSON`);
      const db = join(dir, "x.db");
      writeFileSync(db, "this is not a database");
      expect(() => readBreaches(db)).toThrow(`cannot read ${db}: `);
    });

    it("refuses another extension, a missing file and a wrong number of paths", () => {
      const txt = join(dir, "x.txt");
      writeFileSync(txt, "");
      expect(() => run(txt)).toThrow("expected a ledger .db, an exported ledger .jsonl or an evidence .json");
      expect(() => run(join(dir, "none.json"))).toThrow(`no such file: ${join(dir, "none.json")}`);
      const out = join(dir, "o.json");
      const log = () => {};
      expect(() => runSonarExport({ paths: [], out, log })).toThrow("needs exactly one <path>");
      expect(() => runSonarExport({ paths: ["a", "b"], out, log })).toThrow("needs exactly one <path>");
    });

    it("refuses a missing --out, and an --out that is the input file", () => {
      const path = evidence([]);
      expect(() => runSonarExport({ paths: [path], log: () => {} })).toThrow("missing --out");
      expect(() => run(path, { out: path })).toThrow("--out must not be the input file");
      expect(() => run(path, { out: join(dir, "sub", "..", "evidence.json") })).toThrow("--out must not be the input file");
      expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ probes: [] });
    });

    it("refuses paths outside the allowed roots", () => {
      expect(() => run(evidence([]), { out: "/etc/cc-sonar.json" })).toThrow(/outside the allowed roots/);
    });
  });

  it("builds the report from breaches and a spec lookup only when there is one", () => {
    const spec = vi.fn(() => ({ paths: {} }));
    expect(buildSonarReport([], spec)).toEqual({ rules: [], issues: [] });
    expect(spec).not.toHaveBeenCalled();
    expect(
      buildSonarReport([{ rule: "GET /api/websites/{websiteId}", identity: "hostile", status: 200, reason: "" }], () => ({
        paths: { "/api/websites/{websiteId}": { get: { "x-umami-source": "src/app/api/websites/[websiteId]/contract.ts" } } },
      })).issues[0]?.primaryLocation,
    ).toEqual({
      message: "GET /api/websites/{websiteId}: a user from another account got HTTP 200",
      filePath: WEBSITE_FILE,
      textRange: { startLine: 1 },
    });
  });

  it("gives exactly 3 issues on the segment route file for the a6c909f3 red benchmark", () => {
    const { out, lines } = run(RED);
    const report = written(out);
    expect(report.issues).toHaveLength(3);
    expect(report.issues.map((i) => i.primaryLocation.filePath)).toEqual([SEGMENT_FILE, SEGMENT_FILE, SEGMENT_FILE]);
    expect(report.issues.map((i) => i.primaryLocation.message)).toEqual([
      `DELETE ${SEGMENT}: a user from another account got HTTP 200 by swapping in their own website id (victim_mutated)`,
      `GET ${SEGMENT}: a user from another account got HTTP 200 by swapping in their own website id (victim_data_returned)`,
      `POST ${SEGMENT}: a user from another account got HTTP 200 by swapping in their own website id (victim_mutated)`,
    ]);
    expect(report.rules.map((r) => r.id)).toEqual(["crosscheck-parent-swap"]);
    expect(lines).toEqual([`wrote 3 issue(s) and 1 rule(s) to ${out}`]);
  });
});
