import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLedger, type Ledger } from "./ledger.js";
import { assertLocalUrl, runProbeCommand, type ProbeCommandOptions } from "./probe-cmd.js";
import type { HttpClient, HttpRequest } from "./prober.js";
import { writePolicy, type Policy, type PolicyRule } from "./surveyor.js";

function rule(path: string, over: Partial<PolicyRule> = {}): PolicyRule {
  return {
    id: `GET ${path}`,
    method: "GET",
    path,
    resource: "website",
    action: "view",
    routeFile: "src/app/api/x/route.ts",
    expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
    ...over,
  };
}

const OK_RULE = rule("/api/websites/{websiteId}");
const LEAKY_RULE = rule("/api/leaky/{websiteId}");
const SKIPPED_RULE = rule("/api/things/{thingId}");

/** A fake Umami: seeding works, `/api/leaky` answers 200 to everyone, other routes deny the hostile user. */
function fakeUmami(requests: HttpRequest[]): HttpClient {
  let users = 0;
  const tokens = new Map<string, string>();
  return async (req) => {
    requests.push(req);
    if (req.path === "/api/auth/login") {
      const body = req.body as { username: string };
      const token = `tok-${body.username}`;
      tokens.set(token, body.username);
      return { status: 200, body: { token, user: { id: `id-${body.username}` } } };
    }
    if (req.path === "/api/users") return { status: 200, body: { id: `u${++users}` } };
    if (req.path === "/api/teams") return { status: 200, body: { id: "team1", accessCode: "code1" } };
    if (req.path === "/api/teams/join") return { status: 200, body: {} };
    if (req.path === "/api/websites") {
      const body = req.body as { name: string };
      return { status: 200, body: { id: `site-${body.name}` } };
    }
    const who = tokens.get(req.token ?? "") ?? "";
    if (req.path.startsWith("/api/leaky/")) return { status: 200, body: {} };
    return { status: who.startsWith("cc-hostile") ? 403 : 200, body: { name: "x" } };
  };
}

describe("assertLocalUrl", () => {
  it.each(["http://localhost:3100", "http://127.0.0.1:3100/", "http://[::1]:3100", "https://localhost"])(
    "accepts %s",
    (url) => {
      expect(() => assertLocalUrl(url)).not.toThrow();
    },
  );

  it.each([
    "https://cloud.umami.is",
    "http://192.168.1.5:3100",
    "http://localhost.evil.com",
    "http://127.0.0.1.evil.com",
    "http://localhost@evil.com",
    "http://0.0.0.0:3100",
  ])("refuses %s", (url) => {
    expect(() => assertLocalUrl(url)).toThrow();
  });

  it("rejects garbage and non-http schemes", () => {
    expect(() => assertLocalUrl("not a url")).toThrow(/not a valid URL/);
    expect(() => assertLocalUrl("ftp://localhost")).toThrow(/http or https/);
  });
});

describe("runProbeCommand", () => {
  let dir: string;
  let policyPath: string;
  let policySha: string;
  let ledger: Ledger;
  let requests: HttpRequest[];
  let lines: string[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-probe-"));
    policyPath = join(dir, "policy.json");
    const policy: Policy = {
      version: 1,
      generatedFrom: { spec: "s", roles: "r" },
      rules: [OK_RULE, LEAKY_RULE, SKIPPED_RULE],
    };
    policySha = writePolicy(policy, policyPath);
    ledger = openLedger(":memory:");
    requests = [];
    lines = [];
  });
  afterEach(() => {
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function opts(over: Partial<ProbeCommandOptions> = {}): ProbeCommandOptions {
    return {
      policyPath,
      policySha,
      spec: {},
      umamiUrl: "http://localhost:3100",
      adminUser: "admin",
      adminPassword: "umami",
      client: fakeUmami(requests),
      ledger,
      log: (l) => lines.push(l),
      ...over,
    };
  }

  it("refuses a non-local host before any request is made", async () => {
    await expect(runProbeCommand(opts({ umamiUrl: "https://umami.example.com" }))).rejects.toThrow(/non-local host/);
    expect(requests).toHaveLength(0);
    expect(lines).toHaveLength(0);
  });

  it("refuses a policy whose hash differs", async () => {
    await expect(runProbeCommand(opts({ policySha: "0".repeat(64) }))).rejects.toThrow(/policy hash mismatch/);
    expect(requests).toHaveLength(0);
  });

  it("prints one line per rule and a summary", async () => {
    const summary = await runProbeCommand(opts());
    expect(summary.total).toBe(3);
    expect(summary.counts).toEqual({ pass: 1, breach: 1, broken: 0, skipped: 1 });
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("pass GET /api/websites/{websiteId} hostile=403 collaborator=200 owner=200");
    expect(lines[1]).toBe("breach GET /api/leaky/{websiteId} hostile=200 collaborator=200 owner=200");
    expect(lines[2]).toMatch(/^skipped GET \/api\/things\/\{thingId\} path needs ids/);
    expect(lines[3]).toBe("summary: 3 rules, 1 pass, 1 breach, 0 broken, 1 skipped");
    expect(summary.outcomes.map((o) => o.verdict)).toEqual(["pass", "breach", "skipped"]);
  });

  it("logs in as the admin user given and seeds three random identities", async () => {
    await runProbeCommand(opts({ adminUser: "root", adminPassword: "pw", limit: 1 }));
    const firstLogin = requests.find((r) => r.path === "/api/auth/login");
    expect(firstLogin?.body).toEqual({ username: "root", password: "pw" });
    expect(requests.filter((r) => r.path === "/api/users")).toHaveLength(3);
  });

  it("honours --limit and --rule", async () => {
    const limited = await runProbeCommand(opts({ limit: 2 }));
    expect(limited.total).toBe(2);

    lines = [];
    const picked = await runProbeCommand(opts({ rules: [LEAKY_RULE.id] }));
    expect(picked.total).toBe(1);
    expect(picked.counts.breach).toBe(1);
    expect(lines[lines.length - 1]).toBe("summary: 1 rules, 0 pass, 1 breach, 0 broken, 0 skipped");
  });

  it("rejects an unknown --rule id", async () => {
    await expect(runProbeCommand(opts({ rules: ["GET /nope"] }))).rejects.toThrow(/unknown rule id: GET \/nope/);
  });
});
