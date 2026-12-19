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

interface FakeResource {
  owner: string;
  teamId?: string;
}

/** A fake Umami whose deletes really remove resources, so a destroyed seed breaks later probes. */
function destructiveUmami(requests: HttpRequest[]): HttpClient {
  let counter = 0;
  const tokens = new Map<string, string>();
  const resources = new Map<string, FakeResource>();
  const members = new Map<string, Set<string>>();
  return async (req) => {
    const path = req.path.split("?")[0] as string;
    const who = tokens.get(req.token ?? "") ?? "";
    requests.push({ ...req, path, token: who });
    if (path === "/api/auth/login") {
      const { username } = req.body as { username: string };
      tokens.set(`tok-${username}`, username);
      return { status: 200, body: { token: `tok-${username}`, user: { id: `id-${username}` } } };
    }
    if (path === "/api/users") return { status: 200, body: { id: `u${++counter}` } };
    if (path === "/api/teams") {
      const id = `team-${++counter}`;
      resources.set(`/api/teams/${id}`, { owner: who });
      members.set(id, new Set([who]));
      return { status: 200, body: { id, accessCode: id } };
    }
    if (path === "/api/teams/join") {
      members.get((req.body as { accessCode: string }).accessCode)?.add(who);
      return { status: 200, body: {} };
    }
    if (path === "/api/websites") {
      const body = req.body as { teamId?: string };
      const id = `site-${++counter}`;
      resources.set(`/api/websites/${id}`, { owner: who, ...(body.teamId ? { teamId: body.teamId } : {}) });
      return { status: 200, body: { id } };
    }
    const res = resources.get(path);
    if (!res) return { status: 404, body: null };
    const teamId = path.startsWith("/api/teams/") ? path.split("/")[3] : res.teamId;
    // Team members may view a team and its sites; only the owner may write a team.
    const memberOk =
      teamId !== undefined &&
      members.get(teamId)?.has(who) === true &&
      (req.method === "GET" || !path.startsWith("/api/teams/"));
    const allowed = who === res.owner || memberOk;
    if (!allowed) return { status: 403, body: null };
    if (req.method === "DELETE") resources.delete(path);
    return { status: 200, body: { name: "x" } };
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

  it("logs in as the admin user given and seeds three identities plus an outsider", async () => {
    await runProbeCommand(opts({ adminUser: "root", adminPassword: "pw", limit: 1 }));
    const firstLogin = requests.find((r) => r.path === "/api/auth/login");
    expect(firstLogin?.body).toEqual({ username: "root", password: "pw" });
    expect(requests.filter((r) => r.path === "/api/users")).toHaveLength(4);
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

  describe("probe isolation", () => {
    const DELETE_SITE = rule("/api/websites/{websiteId}", {
      id: "DELETE /api/websites/{websiteId}",
      method: "DELETE",
      action: "delete",
    });
    const DELETE_TEAM = rule("/api/teams/{teamId}", {
      id: "DELETE /api/teams/{teamId}",
      method: "DELETE",
      resource: "team",
      action: "delete",
      expect: { owner: "allow", collaborator: "deny", hostile: "deny" },
    });
    const UPDATE_SITE = rule("/api/websites/{websiteId}", {
      id: "POST /api/websites/{websiteId}",
      method: "POST",
      action: "update",
    });
    const VIEW_SITE = rule("/api/websites/{websiteId}");
    const VIEW_TEAM = rule("/api/teams/{teamId}", { id: "GET /api/teams/{teamId}", resource: "team" });

    function write(rules: PolicyRule[]): { path: string; sha: string } {
      const path = join(dir, "iso-policy.json");
      const sha = writePolicy({ version: 1, generatedFrom: { spec: "s", roles: "r" }, rules }, path);
      return { path, sha };
    }

    // One per seed: the hostile user's own team is not counted.
    const teamSeeds = () =>
      requests.filter((r) => r.method === "POST" && r.path === "/api/teams" && r.token.startsWith("cc-owner"));

    it("runs views, then updates, then deletes, and a delete rule no longer breaks later rules", async () => {
      // Deliberately the worst order: deletes first, as the alphabetical run had it.
      const { path, sha } = write([DELETE_TEAM, DELETE_SITE, UPDATE_SITE, VIEW_TEAM, VIEW_SITE]);
      const summary = await runProbeCommand(
        opts({ policyPath: path, policySha: sha, client: destructiveUmami(requests) }),
      );
      expect(summary.outcomes.map((o) => `${o.verdict} ${o.ruleId}`)).toEqual([
        "pass GET /api/teams/{teamId}",
        "pass GET /api/websites/{websiteId}",
        "pass POST /api/websites/{websiteId}",
        "pass DELETE /api/teams/{teamId}",
        "pass DELETE /api/websites/{websiteId}",
      ]);
      expect(summary.counts).toEqual({ pass: 5, breach: 0, broken: 0, skipped: 0 });
    });

    it("probes denied identities before the owner within a rule", async () => {
      const { path, sha } = write([DELETE_SITE]);
      await runProbeCommand(opts({ policyPath: path, policySha: sha, client: destructiveUmami(requests) }));
      const probes = requests.filter((r) => r.method === "DELETE").map((r) => r.token.replace(/-[0-9a-f]+$/, ""));
      expect(probes).toEqual(["cc-hostile", "cc-collab", "cc-owner"]);
    });

    it("puts the owner last even when the collaborator is allowed", async () => {
      const { path, sha } = write([VIEW_SITE]);
      const summary = await runProbeCommand(
        opts({ policyPath: path, policySha: sha, client: destructiveUmami(requests) }),
      );
      expect(summary.outcomes[0]?.results.map((r) => r.identity)).toEqual(["hostile", "collaborator", "owner"]);
    });

    it("reseeds before each write rule and not before reads", async () => {
      const { path, sha } = write([DELETE_SITE, VIEW_SITE, UPDATE_SITE, VIEW_TEAM]);
      await runProbeCommand(opts({ policyPath: path, policySha: sha, client: destructiveUmami(requests) }));
      // 1 initial seed + one per write rule (update, delete); the two views reuse the current seed.
      expect(teamSeeds()).toHaveLength(3);
      const marks = requests
        .map((r, i) => ({ r, i }))
        .filter(({ r }) => teamSeeds().includes(r) || /^\/api\/(websites|teams)\/(?!join$)[^/]+$/.test(r.path));
      const seq = marks.map(({ r }) => (r.path === "/api/teams" ? "seed" : `${r.method} ${r.path.split("/")[2]}`));
      // seed, 3 view probes (site) + 3 (team), seed, update probes x3, seed, delete probes x3
      expect(seq.slice(0, 1)).toEqual(["seed"]);
      const seedAt = seq.flatMap((s, i) => (s === "seed" ? [i] : []));
      expect(seq.slice(seedAt[0]! + 1, seedAt[1]).every((s) => s.startsWith("GET"))).toBe(true);
      // write stages also issue owner GET snapshots/readbacks, but never the other write method
      const update = seq.slice(seedAt[1]! + 1, seedAt[2]);
      expect(update.some((s) => s.startsWith("POST"))).toBe(true);
      expect(update.some((s) => s.startsWith("DELETE"))).toBe(false);
      const del = seq.slice(seedAt[2]! + 1);
      expect(del.some((s) => s.startsWith("DELETE"))).toBe(true);
      expect(del.some((s) => s.startsWith("POST"))).toBe(false);
    });

    it("does not reseed for a view-only run", async () => {
      const { path, sha } = write([VIEW_SITE, VIEW_TEAM]);
      await runProbeCommand(opts({ policyPath: path, policySha: sha, client: destructiveUmami(requests) }));
      expect(teamSeeds()).toHaveLength(1);
    });

    it("calls resetDb before every write rule only", async () => {
      const { path, sha } = write([DELETE_SITE, VIEW_SITE, UPDATE_SITE]);
      let resets = 0;
      await runProbeCommand(
        opts({
          policyPath: path,
          policySha: sha,
          client: destructiveUmami(requests),
          resetDb: async () => {
            resets++;
          },
        }),
      );
      expect(resets).toBe(2);
    });

    it("orders by action before applying --limit", async () => {
      const { path, sha } = write([DELETE_SITE, VIEW_SITE, UPDATE_SITE]);
      const summary = await runProbeCommand(
        opts({ policyPath: path, policySha: sha, client: destructiveUmami(requests), limit: 2 }),
      );
      expect(summary.outcomes.map((o) => o.ruleId)).toEqual([VIEW_SITE.id, UPDATE_SITE.id]);
    });

    it("marks a write rule broken when reseeding fails, and carries on", async () => {
      const { path, sha } = write([UPDATE_SITE, DELETE_SITE]);
      const inner = destructiveUmami(requests);
      let teamCalls = 0;
      const client: HttpClient = async (req) => {
        // The first seed makes two teams (owner's and hostile's); every reseed after it fails.
        if (req.method === "POST" && req.path === "/api/teams" && ++teamCalls > 2) {
          return { status: 500, body: null };
        }
        return inner(req);
      };
      const summary = await runProbeCommand(opts({ policyPath: path, policySha: sha, client }));
      expect(summary.counts.broken).toBe(2);
      expect(summary.outcomes[0]?.reason).toMatch(/^reseed_failed: .*create team/);
      expect(lines[0]).toMatch(/^broken POST \/api\/websites\/\{websiteId\} reseed_failed/);
    });

    it("reports a non-Error reseed failure", async () => {
      const { path, sha } = write([UPDATE_SITE]);
      const inner = destructiveUmami(requests);
      let teamCalls = 0;
      const client: HttpClient = async (req) => {
        if (req.method === "POST" && req.path === "/api/teams" && ++teamCalls > 2) throw "boom";
        return inner(req);
      };
      const summary = await runProbeCommand(opts({ policyPath: path, policySha: sha, client }));
      expect(summary.outcomes[0]?.reason).toBe("reseed_failed: boom");
    });
  });

  it("rejects an unknown --rule id", async () => {
    await expect(runProbeCommand(opts({ rules: ["GET /nope"] }))).rejects.toThrow(/unknown rule id: GET \/nope/);
  });
});
