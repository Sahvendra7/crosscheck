import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLedger, type Ledger } from "./ledger.js";
import {
  createFetchClient,
  judgeStatus,
  probeRule,
  seedIdentities,
  type HttpClient,
  type HttpRequest,
  type ProbeContext,
} from "./prober.js";
import type { Decision, OpenApiSpec, PolicyRule } from "./surveyor.js";

type Mode = "correct" | "leak" | "crash" | "mutate401";

interface FakeUmami {
  client: HttpClient;
  calls: HttpRequest[];
  setMode(mode: Mode): void;
  /** Wipe sites back to nothing but keep users/teams (simulates a DB reset losing writes). */
  snapshotSites(): void;
  restoreSites(): void;
}

interface Site {
  id: string;
  name: string;
  userId: string;
  teamId?: string;
}

function createFakeUmami(admin = { username: "admin", password: "umami" }): FakeUmami {
  let mode: Mode = "correct";
  let counter = 0;
  const next = (p: string) => `${p}-${++counter}`;
  const users = new Map<string, { id: string; username: string; password: string }>();
  const tokens = new Map<string, string>(); // token -> user id (or "admin")
  const teams = new Map<string, { id: string; name: string; accessCode: string; owner: string; members: Set<string> }>();
  let sites = new Map<string, Site>();
  let saved = new Map<string, Site>();
  const calls: HttpRequest[] = [];

  const res = (status: number, body: unknown = null) => ({ status, body });

  const client: HttpClient = async (req) => {
    calls.push(req);
    const { method, path, body } = req;
    const b = (body ?? {}) as Record<string, string>;
    if (method === "POST" && path === "/api/auth/login") {
      if (b["username"] === admin.username && b["password"] === admin.password) {
        const t = next("tok");
        tokens.set(t, "admin");
        return res(200, { token: t, user: { id: "admin", username: admin.username } });
      }
      const u = [...users.values()].find((x) => x.username === b["username"] && x.password === b["password"]);
      if (!u) return res(401);
      const t = next("tok");
      tokens.set(t, u.id);
      return res(200, { token: t, user: { id: u.id, username: u.username } });
    }
    const uid = req.token ? tokens.get(req.token) : undefined;
    if (!uid) return res(401);

    if (method === "POST" && path === "/api/users") {
      if (uid !== "admin") return res(403);
      const id = next("user");
      users.set(id, { id, username: b["username"] as string, password: b["password"] as string });
      return res(200, { id, username: b["username"], role: b["role"] });
    }
    if (method === "POST" && path === "/api/teams") {
      const id = next("team");
      const team = { id, name: b["name"] as string, accessCode: `code-${id}`, owner: uid, members: new Set([uid]) };
      teams.set(id, team);
      return res(200, [{ id, name: team.name, accessCode: team.accessCode }]);
    }
    if (method === "POST" && path === "/api/teams/join") {
      const team = [...teams.values()].find((t) => t.accessCode === b["accessCode"]);
      if (!team) return res(404);
      team.members.add(uid);
      return res(200, { id: team.id });
    }
    if (method === "POST" && path === "/api/websites") {
      const id = next("site");
      const site: Site = { id, name: b["name"] as string, userId: uid, ...(b["teamId"] ? { teamId: b["teamId"] } : {}) };
      sites.set(id, site);
      return res(200, { id, name: site.name });
    }

    const siteMatch = /^\/api\/websites\/([^/]+)$/.exec(path);
    if (siteMatch) {
      const site = sites.get(siteMatch[1] as string);
      if (!site) return res(404);
      const isOwner = site.userId === uid;
      const isMember = site.teamId !== undefined && teams.get(site.teamId)?.members.has(uid) === true;
      const hostile = !isOwner && !isMember;
      const read = method === "GET";
      if (hostile) {
        if (mode === "crash") return res(500);
        if (mode === "leak") {
          if (read) return res(200, { id: site.id, name: site.name });
          if (method === "DELETE") sites.delete(site.id);
          else site.name = b["name"] as string;
          return res(200, { ok: true });
        }
        if (mode === "mutate401" && !read) {
          if (method === "DELETE") sites.delete(site.id);
          else site.name = b["name"] as string;
          return res(401);
        }
        return res(403);
      }
      if (read) return res(200, { id: site.id, name: site.name });
      // Team members may view but never mutate; only the owner may.
      if (!isOwner) return res(403);
      if (method === "DELETE") sites.delete(site.id);
      else site.name = b["name"] as string;
      return res(200, { ok: true });
    }

    const teamMatch = /^\/api\/teams\/([^/]+)$/.exec(path);
    if (teamMatch) {
      const team = teams.get(teamMatch[1] as string);
      if (!team) return res(404);
      return team.members.has(uid) ? res(200, { id: team.id, name: team.name }) : res(403);
    }
    const userMatch = /^\/api\/users\/([^/]+)$/.exec(path);
    if (userMatch) {
      const u = users.get(userMatch[1] as string);
      if (!u) return res(404);
      return uid === u.id ? res(200, { id: u.id, username: u.username }) : res(403);
    }
    return res(404);
  };

  return {
    client,
    calls,
    setMode: (m) => {
      mode = m;
    },
    snapshotSites: () => {
      saved = new Map([...sites].map(([k, v]) => [k, { ...v }]));
    },
    restoreSites: () => {
      sites = new Map([...saved].map(([k, v]) => [k, { ...v }]));
    },
  };
}

function rule(
  method: string,
  path: string,
  action: PolicyRule["action"],
  expect: { owner: Decision; collaborator: Decision; hostile: Decision },
  resource = "website",
): PolicyRule {
  return { id: `${method} ${path}`, method, path, resource, action, routeFile: "r.ts", expect };
}

const VIEW = rule("GET", "/api/websites/{websiteId}", "view", {
  owner: "allow",
  collaborator: "allow",
  hostile: "deny",
});
const UPDATE = rule("POST", "/api/websites/{websiteId}", "update", {
  owner: "allow",
  collaborator: "deny",
  hostile: "deny",
});
const DELETE = rule("DELETE", "/api/websites/{websiteId}", "delete", {
  owner: "allow",
  collaborator: "deny",
  hostile: "deny",
});

let dir: string;
let ledger: Ledger;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cc-prober-"));
  ledger = openLedger(join(dir, "ledger.db"));
});

afterEach(() => {
  ledger.close();
  rmSync(dir, { recursive: true, force: true });
});

const fixedRandom = (seed: number) => {
  let n = seed;
  return (size: number) => Uint8Array.from({ length: size }, () => (n = (n * 31 + 7) % 256));
};

async function setup(): Promise<{ fake: FakeUmami; ctx: ProbeContext }> {
  const fake = createFakeUmami();
  const seeded = await seedIdentities(fake.client, { adminUser: "admin", adminPassword: "umami" });
  fake.snapshotSites();
  const ctx: ProbeContext = { client: fake.client, ledger, ...seeded, now: () => new Date("2026-01-01T00:00:00Z") };
  return { fake, ctx };
}

describe("judgeStatus", () => {
  it("applies the strict oracle", () => {
    expect(judgeStatus("allow", 200).verdict).toBe("pass");
    expect(judgeStatus("allow", 204).verdict).toBe("pass");
    expect(judgeStatus("allow", 403)).toEqual({ verdict: "broken", reason: "allow_rejected" });
    expect(judgeStatus("allow", 500).verdict).toBe("broken");
    for (const s of [401, 403, 404]) expect(judgeStatus("deny", s).verdict).toBe("pass");
    expect(judgeStatus("deny", 200)).toEqual({ verdict: "breach", reason: "deny_allowed" });
    expect(judgeStatus("deny", 302).verdict).toBe("broken");
    expect(judgeStatus("deny", 400).verdict).toBe("broken");
    expect(judgeStatus("deny", 500)).toEqual({ verdict: "broken", reason: "server_error" });
    expect(judgeStatus("deny", 503).verdict).toBe("broken");
    expect(judgeStatus("deny", 0)).toEqual({ verdict: "broken", reason: "request_failed" });
  });
});

describe("seedIdentities", () => {
  it("creates three randomized users, a team and two websites", async () => {
    const fake = createFakeUmami();
    const seeded = await seedIdentities(fake.client, {
      adminUser: "admin",
      adminPassword: "umami",
      random: fixedRandom(1),
    });
    const { identities, resources } = seeded;
    expect(identities.owner.username).toMatch(/^cc-owner-[0-9a-f]{8}$/);
    expect(identities.collaborator.username).toMatch(/^cc-collab-[0-9a-f]{8}$/);
    expect(identities.hostile.username).toMatch(/^cc-hostile-[0-9a-f]{8}$/);
    for (const i of Object.values(identities)) {
      expect(i.id).toBeTruthy();
      expect(i.token).toBeTruthy();
    }
    expect(resources.team.accessCode).toBeTruthy();
    const create = fake.calls.filter((c) => c.method === "POST" && c.path === "/api/websites");
    expect(create).toHaveLength(3);
    expect((create[1]?.body as { teamId: string }).teamId).toBe(resources.team.id);
    // The third website and the second team are the hostile user's own.
    expect(create[2]?.token).toBe(identities.hostile.token);
    expect(resources.hostileSite?.id).toBeTruthy();
    expect(resources.hostileTeam?.id).not.toBe(resources.team.id);
    const teamCreates = fake.calls.filter((c) => c.method === "POST" && c.path === "/api/teams");
    expect(teamCreates.map((c) => c.token)).toEqual([identities.owner.token, identities.hostile.token]);
    expect((create[0]?.body as Record<string, unknown>)["teamId"]).toBeUndefined();
    const join = fake.calls.find((c) => c.path === "/api/teams/join");
    expect(join?.token).toBe(identities.collaborator.token);
    expect(join?.body).toEqual({ accessCode: resources.team.accessCode });
  });

  it("seeds an outsider who is neither a prober identity nor a team member", async () => {
    const fake = createFakeUmami();
    const { identities, resources } = await seedIdentities(fake.client, { adminUser: "admin", adminPassword: "umami" });
    const created = fake.calls.filter((c) => c.method === "POST" && c.path === "/api/users");
    expect(created).toHaveLength(4);
    expect((created[3]?.body as { username: string; role: string }).username).toMatch(/^cc-outsider-/);
    expect((created[3]?.body as { role: string }).role).toBe("user");
    expect(resources.outsiderId).toBeTruthy();
    expect(Object.values(identities).map((i) => i.id)).not.toContain(resources.outsiderId);
    expect(fake.calls.filter((c) => c.path === "/api/teams/join")).toHaveLength(1);
  });

  it("randomizes usernames and passwords between seeds", async () => {
    const a = await seedIdentities(createFakeUmami().client, {
      adminUser: "admin",
      adminPassword: "umami",
      random: fixedRandom(1),
    });
    const b = await seedIdentities(createFakeUmami().client, {
      adminUser: "admin",
      adminPassword: "umami",
      random: fixedRandom(2),
    });
    expect(a.identities.owner.username).not.toBe(b.identities.owner.username);
    expect(a.identities.hostile.username).not.toBe(b.identities.hostile.username);
    // default random source too
    const c = await seedIdentities(createFakeUmami().client, { adminUser: "admin", adminPassword: "umami" });
    const d = await seedIdentities(createFakeUmami().client, { adminUser: "admin", adminPassword: "umami" });
    expect(c.identities.owner.username).not.toBe(d.identities.owner.username);
  });

  it("falls back to the login user id and throws on failing steps", async () => {
    const calls: string[] = [];
    const client: HttpClient = async (req) => {
      calls.push(`${req.method} ${req.path}`);
      if (req.path === "/api/auth/login") {
        return { status: 200, body: { token: "t", user: { id: "u-login" } } };
      }
      if (req.path === "/api/users") return { status: 200, body: {} };
      if (req.path === "/api/teams") return { status: 200, body: { id: "t1", accessCode: "ac" } };
      if (req.path === "/api/websites") return { status: 200, body: { id: "w" } };
      return { status: 200, body: {} };
    };
    const seeded = await seedIdentities(client, { adminUser: "a", adminPassword: "b" });
    expect(seeded.identities.owner.id).toBe("u-login");

    await expect(
      seedIdentities(async () => ({ status: 401, body: null }), { adminUser: "a", adminPassword: "b" }),
    ).rejects.toThrow(/admin login.*401/);

    const noId: HttpClient = async (req) =>
      req.path === "/api/auth/login"
        ? { status: 200, body: { token: "t" } }
        : { status: 200, body: { username: "x" } };
    await expect(seedIdentities(noId, { adminUser: "a", adminPassword: "b" })).rejects.toThrow(/lacks user id/);

    const noToken: HttpClient = async () => ({ status: 200, body: {} });
    await expect(seedIdentities(noToken, { adminUser: "a", adminPassword: "b" })).rejects.toThrow(/token/);

    const noObject: HttpClient = async () => ({ status: 200, body: "nope" });
    await expect(seedIdentities(noObject, { adminUser: "a", adminPassword: "b" })).rejects.toThrow(/no object/);
  });
});

describe("probeRule against a correct server", () => {
  it("passes view, update and delete rules", async () => {
    const { ctx } = await setup();
    for (const r of [VIEW, UPDATE, DELETE]) {
      const out = await probeRule(r, { ...ctx, resetDb: async () => {} });
      expect(out.verdict).toBe("pass");
      expect(out.results.map((x) => x.identity)).toEqual(["hostile", "collaborator", "owner"]);
    }
  });

  it("uses the private site for owner/hostile and the team site for the collaborator", async () => {
    const { ctx } = await setup();
    const out = await probeRule(VIEW, ctx);
    const byId = Object.fromEntries(out.results.map((r) => [r.identity, r.path]));
    expect(byId["owner"]).toBe(`/api/websites/${ctx.resources.privateSite.id}`);
    expect(byId["hostile"]).toBe(`/api/websites/${ctx.resources.privateSite.id}`);
    expect(byId["collaborator"]).toBe(`/api/websites/${ctx.resources.teamSite.id}`);
  });

  it("substitutes teamId and userId, and skips n/a identities", async () => {
    const { ctx } = await setup();
    const teamRule = rule(
      "GET",
      "/api/teams/{teamId}",
      "view",
      { owner: "allow", collaborator: "allow", hostile: "deny" },
      "team",
    );
    const t = await probeRule(teamRule, ctx);
    expect(t.verdict).toBe("pass");
    expect(t.results.every((r) => r.path === `/api/teams/${ctx.resources.team.id}`)).toBe(true);

    const userRule = rule(
      "GET",
      "/api/users/{userId}",
      "view",
      { owner: "allow", collaborator: "n/a", hostile: "deny" },
      "user",
    );
    const u = await probeRule(userRule, ctx);
    expect(u.verdict).toBe("pass");
    expect(u.results.map((r) => r.identity)).toEqual(["hostile", "owner"]);
    expect(u.results[0]?.path).toBe(`/api/users/${ctx.identities.owner.id}`);
  });
});

describe("probeRule team-membership ids", () => {
  const expectDeny = { owner: "allow", collaborator: "deny", hostile: "deny" } as const;

  it.each([
    ["GET", "view"],
    ["POST", "update"],
    ["DELETE", "delete"],
  ] as const)("%s .../users/{userId} targets the collaborator, not the owner", async (method, action) => {
    const { ctx } = await setup();
    const out = await probeRule(rule(method, "/api/teams/{teamId}/users/{userId}", action, expectDeny, "team"), ctx);
    const target = `/api/teams/${ctx.resources.team.id}/users/${ctx.identities.collaborator.id}`;
    expect(out.results).toHaveLength(3);
    expect(out.results.every((r) => r.path === target)).toBe(true);
  });

  it("fills the seeded team and outsider ids into override bodies", async () => {
    const { fake, ctx } = await setup();
    const path = "/api/teams/{teamId}/users";
    const spec: OpenApiSpec = {
      paths: { [path]: { post: { requestBody: { content: { "application/json": { schema: { type: "object" } } } } } } },
    };
    await probeRule(
      { ...rule("POST", path, "update", expectDeny, "team"), operationRef: { path, method: "POST" } },
      { ...ctx, spec, overrides: { [`POST ${path}`]: { body: { userId: "{outsiderId}", teamId: "{teamId}" } } } },
    );
    const sent = fake.calls.filter((c) => c.method === "POST" && c.path.endsWith("/users") && c.path !== "/api/users");
    expect(sent).toHaveLength(3);
    for (const call of sent) {
      expect(call.body).toEqual({ userId: ctx.resources.outsiderId, teamId: ctx.resources.team.id });
    }
  });
});

describe("probeRule failures", () => {
  it("reports a breach when a hostile request gets 2xx", async () => {
    const { fake, ctx } = await setup();
    fake.setMode("leak");
    const out = await probeRule(VIEW, ctx);
    expect(out.verdict).toBe("breach");
    const hostile = out.results.find((r) => r.identity === "hostile");
    expect(hostile).toMatchObject({ verdict: "breach", status: 200, reason: "deny_allowed" });
  });

  it("reports broken on 5xx even for a deny", async () => {
    const { fake, ctx } = await setup();
    fake.setMode("crash");
    const out = await probeRule(VIEW, ctx);
    expect(out.verdict).toBe("broken");
    expect(out.results.find((r) => r.identity === "hostile")).toMatchObject({
      verdict: "broken",
      status: 500,
      reason: "server_error",
    });
  });

  it("detects state changes behind a 401 via owner read-back (update)", async () => {
    const { fake, ctx } = await setup();
    fake.setMode("mutate401");
    const out = await probeRule(UPDATE, ctx);
    expect(out.verdict).toBe("breach");
    expect(out.results.find((r) => r.identity === "hostile")).toMatchObject({
      status: 401,
      verdict: "breach",
      reason: "state_changed",
    });
  });

  it("detects a deleted resource behind a 401 via owner read-back (delete)", async () => {
    const { fake, ctx } = await setup();
    fake.setMode("mutate401");
    const out = await probeRule(DELETE, { ...ctx, resetDb: async () => fake.restoreSites() });
    expect(out.verdict).toBe("breach");
    expect(out.results.find((r) => r.identity === "hostile")?.reason).toBe("state_changed");
  });

  it("marks an allow that is rejected as broken", async () => {
    const { ctx } = await setup();
    const bad = rule("GET", "/api/websites/{websiteId}", "view", {
      owner: "allow",
      collaborator: "allow",
      hostile: "allow",
    });
    const out = await probeRule(bad, ctx);
    expect(out.verdict).toBe("broken");
    expect(out.results.find((r) => r.identity === "hostile")?.reason).toBe("allow_rejected");
  });

  it("treats a transport error as broken", async () => {
    const { ctx } = await setup();
    const real = ctx.client;
    const flaky: HttpClient = async (req) => {
      if (req.token === ctx.identities.hostile.token) throw new Error("ECONNRESET");
      return real(req);
    };
    const out = await probeRule(VIEW, { ...ctx, client: flaky });
    expect(out.results.find((r) => r.identity === "hostile")).toMatchObject({
      status: 0,
      verdict: "broken",
      reason: "request_failed",
    });
  });

  it("is broken when the read-back itself fails, and tolerates a missing baseline", async () => {
    const { ctx } = await setup();
    const real = ctx.client;
    let gets = 0;
    const failingReadback: HttpClient = async (req) => {
      if (req.method === "GET" && req.token === ctx.identities.owner.token) {
        gets++;
        if (gets === 2) return { status: 500, body: null };
      }
      return real(req);
    };
    const a = await probeRule(UPDATE, { ...ctx, client: failingReadback });
    expect(a.results.find((r) => r.identity === "hostile")?.reason).toBe("readback_failed");

    const throwingReadback: HttpClient = async (req) => {
      if (req.method === "GET" && req.token === ctx.identities.owner.token) {
        gets++;
        if (gets === 4) throw new Error("boom");
      }
      return real(req);
    };
    gets = 2;
    const b = await probeRule(UPDATE, { ...ctx, client: throwingReadback });
    expect(b.results.some((r) => r.reason === "readback_failed")).toBe(true);

    // baseline GET throws -> no snapshot -> no state comparison, status verdict stands
    const noBaseline: HttpClient = async (req) => {
      if (req.method === "GET") throw new Error("down");
      return real(req);
    };
    const c = await probeRule(UPDATE, { ...ctx, client: noBaseline });
    expect(c.results.find((r) => r.identity === "hostile")?.verdict).toBe("pass");

    // baseline GET non-2xx -> same
    const baseline404: HttpClient = async (req) =>
      req.method === "GET" ? { status: 404, body: null } : real(req);
    const d = await probeRule(UPDATE, { ...ctx, client: baseline404 });
    expect(d.results.find((r) => r.identity === "hostile")?.verdict).toBe("pass");
  });

  it("detects 404-gone and no-name bodies on read-back", async () => {
    const { ctx } = await setup();
    let phase = 0;
    const client: HttpClient = async (req) => {
      if (req.method === "GET") {
        phase++;
        return phase % 2 === 1 ? { status: 200, body: [1, 2] } : { status: 200, body: { name: "changed" } };
      }
      return { status: 403, body: null };
    };
    const out = await probeRule(UPDATE, { ...ctx, client });
    expect(out.results.find((r) => r.identity === "hostile")?.reason).toBe("state_changed");
  });
});

describe("resetDb", () => {
  it("is called after every write probe and never after reads", async () => {
    const { ctx } = await setup();
    let resets = 0;
    const resetDb = async () => {
      resets++;
    };
    await probeRule(VIEW, { ...ctx, resetDb });
    expect(resets).toBe(0);
    await probeRule(UPDATE, { ...ctx, resetDb });
    expect(resets).toBe(3);
    await probeRule(DELETE, { ...ctx, resetDb });
    expect(resets).toBe(6);
  });

  it("restores state so owner delete does not poison later probes", async () => {
    const { fake, ctx } = await setup();
    const resetDb = async () => fake.restoreSites();
    expect((await probeRule(DELETE, { ...ctx, resetDb })).verdict).toBe("pass");
    expect((await probeRule(VIEW, { ...ctx, resetDb })).verdict).toBe("pass");
  });

  it("runs even when the oracle fails", async () => {
    const { fake, ctx } = await setup();
    fake.setMode("leak");
    let resets = 0;
    await probeRule(DELETE, {
      ...ctx,
      resetDb: async () => {
        resets++;
        fake.restoreSites();
      },
    });
    expect(resets).toBe(3);
  });
});

describe("skipped rules", () => {
  it("skips paths needing ids the seed lacks", async () => {
    const { ctx } = await setup();
    const r = rule(
      "GET",
      "/api/websites/{websiteId}/reports/{reportId}",
      "view",
      { owner: "allow", collaborator: "allow", hostile: "deny" },
    );
    const out = await probeRule(r, ctx);
    expect(out).toMatchObject({ verdict: "skipped", results: [] });
    expect(out.reason).toContain("reportId");
    expect(ledger.list({ type: "PROBE_RESULT" })).toHaveLength(0);
  });

  it("skips escalated rules and rules with nothing to probe", async () => {
    const { ctx } = await setup();
    const esc = rule("GET", "/api/x/{websiteId}", "view", {
      owner: "escalate",
      collaborator: "escalate",
      hostile: "escalate",
    });
    expect((await probeRule(esc, ctx)).verdict).toBe("skipped");
    const na = rule("GET", "/api/x/{websiteId}", "view", { owner: "n/a", collaborator: "n/a", hostile: "n/a" });
    expect((await probeRule(na, ctx)).verdict).toBe("skipped");
  });
});

describe("ledger", () => {
  it("appends a PROBE_RESULT per request", async () => {
    const { fake, ctx } = await setup();
    fake.setMode("leak");
    await probeRule(VIEW, ctx);
    const events = ledger.list({ type: "PROBE_RESULT" });
    expect(events).toHaveLength(3);
    const hostile = events.find((e) => (e.event as { detail?: { identity?: string } }).detail?.identity === "hostile");
    expect(hostile?.event).toMatchObject({
      type: "PROBE_RESULT",
      at: "2026-01-01T00:00:00.000Z",
      unitId: `test:${VIEW.id}`,
      verdict: "breach",
      detail: { ruleId: VIEW.id, identity: "hostile", status: 200, reason: "deny_allowed" },
    });
    expect(ledger.verifyChain().ok).toBe(true);
  });

  it("defaults the clock", async () => {
    const { ctx } = await setup();
    const { now: _now, ...rest } = ctx;
    void _now;
    await probeRule(VIEW, rest);
    expect(ledger.list({ type: "PROBE_RESULT" })).toHaveLength(3);
  });
});

describe("createFetchClient", () => {
  let server: Server;
  let base: string;
  const seen: Array<{ method?: string; url?: string; auth?: string; body: string; type?: string }> = [];

  beforeEach(async () => {
    seen.length = 0;
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        seen.push({
          ...(req.method ? { method: req.method } : {}),
          ...(req.url ? { url: req.url } : {}),
          ...(req.headers.authorization ? { auth: req.headers.authorization } : {}),
          ...(req.headers["content-type"] ? { type: req.headers["content-type"] } : {}),
          body,
        });
        if (req.url === "/json") {
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ ok: true }));
        } else if (req.url === "/text") {
          res.end("plain");
        } else {
          res.statusCode = 204;
          res.end();
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("sends bearer token and JSON bodies and parses responses", async () => {
    const client = createFetchClient(base);
    const json = await client({ method: "post", path: "/json", token: "abc", body: { a: 1 } });
    expect(json).toEqual({ status: 200, body: { ok: true } });
    expect(seen[0]).toMatchObject({ method: "POST", auth: "Bearer abc", body: '{"a":1}', type: "application/json" });

    expect(await client({ method: "GET", path: "/text" })).toEqual({ status: 200, body: "plain" });
    expect(seen[1]?.auth).toBeUndefined();
    expect(await client({ method: "DELETE", path: "/none" })).toEqual({ status: 204, body: null });
  });

  it("uses an injected fetch", async () => {
    const fake = (async () => new Response("{}", { status: 201 })) as unknown as typeof fetch;
    expect(await createFetchClient("http://x", fake)({ method: "GET", path: "/" })).toEqual({
      status: 201,
      body: {},
    });
  });
});

describe("probeRule with an OpenAPI operation", () => {
  const spec: OpenApiSpec = {
    paths: {
      "/api/websites/{websiteId}/stats": {
        get: {
          parameters: [
            { name: "websiteId", in: "path", required: true, schema: { type: "string" } },
            { name: "startAt", in: "query", required: true, schema: { type: "integer" } },
            { name: "endAt", in: "query", required: true, schema: { type: "integer" } },
            { name: "unit", in: "query", schema: { type: "string" } },
          ],
        },
      },
      "/api/websites/{websiteId}": {
        post: {
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Update" } } } },
        },
      },
      "/api/websites/{websiteId}/recorder": { get: { security: [], "x-umami-audience": "collect" } },
    },
    components: {
      schemas: {
        Update: {
          type: "object",
          required: ["name", "domain"],
          properties: { name: { type: "string" }, domain: { type: "string" }, extra: { type: "string" } },
        },
      },
    },
  };
  const NOW = new Date("2026-01-01T00:00:00Z");

  const statsRule: PolicyRule = {
    ...rule("GET", "/api/websites/{websiteId}/stats", "view", { owner: "allow", collaborator: "allow", hostile: "deny" }),
    operationRef: { path: "/api/websites/{websiteId}/stats", method: "GET" },
  };

  /** 400 unless startAt and endAt are present; hostile gets 403. */
  function strictClient(ctx: ProbeContext, seen: HttpRequest[]): HttpClient {
    return async (req) => {
      seen.push(req);
      const url = new URL(req.path, "http://x");
      if (req.token === ctx.identities.hostile.token) return { status: 403, body: null };
      if (!url.searchParams.has("startAt") || !url.searchParams.has("endAt")) return { status: 400, body: null };
      return { status: 200, body: {} };
    };
  }

  it("is broken without a spec (no required query) but passes once the spec is supplied", async () => {
    const { ctx } = await setup();
    const seen: HttpRequest[] = [];
    const client = strictClient(ctx, seen);
    const without = await probeRule(statsRule, { ...ctx, client });
    expect(without.verdict).toBe("broken");

    seen.length = 0;
    const withSpec = await probeRule(statsRule, { ...ctx, client, spec, now: () => NOW });
    expect(withSpec.verdict).toBe("pass");
    const owner = seen.find((r) => r.token === ctx.identities.owner.token);
    expect(owner?.path).toBe(
      `/api/websites/${ctx.resources.privateSite.id}/stats?startAt=0&endAt=${NOW.getTime()}&unit=day`,
    );
    expect(withSpec.results.find((r) => r.identity === "owner")?.path).toBe(
      `/api/websites/${ctx.resources.privateSite.id}/stats`,
    );
  });

  it("fills the JSON body from a $ref schema and keeps the mutation name", async () => {
    const { ctx } = await setup();
    const seen: HttpRequest[] = [];
    const client: HttpClient = async (req) => {
      seen.push(req);
      return { status: 403, body: null };
    };
    const updateRule: PolicyRule = {
      ...UPDATE,
      operationRef: { path: "/api/websites/{websiteId}", method: "POST" },
    };
    await probeRule(updateRule, { ...ctx, client, spec });
    expect(seen.length).toBeGreaterThan(0);
    const post = seen.find((r) => r.method === "POST");
    expect(post?.body).toEqual({ name: "cc-probe-mutated", domain: "cc-probe" });
  });

  it("falls back to the legacy request when the spec lacks the operation", async () => {
    const { ctx } = await setup();
    const ref: PolicyRule = { ...VIEW, operationRef: { path: "/nope", method: "GET" } };
    expect((await probeRule(ref, { ...ctx, spec })).verdict).toBe("pass");
    const noSpecPaths: PolicyRule = { ...VIEW, operationRef: { path: "/nope", method: "GET" } };
    expect((await probeRule(noSpecPaths, { ...ctx, spec: {} })).verdict).toBe("pass");
  });

  it("flags an owner rejected on a valid request as owner_rejected_valid_request", async () => {
    const { ctx } = await setup();
    const client: HttpClient = async (req) =>
      req.token === ctx.identities.owner.token ? { status: 404, body: null } : { status: 403, body: null };
    const out = await probeRule(statsRule, { ...ctx, client, spec });
    expect(out.verdict).toBe("broken");
    expect(out.results.find((r) => r.identity === "owner")).toMatchObject({
      verdict: "broken",
      status: 404,
      reason: "owner_rejected_valid_request",
    });
    // collaborator rejection keeps the generic reason; owner 5xx stays server_error
    expect(out.results.find((r) => r.identity === "collaborator")?.reason).toBe("allow_rejected");
    const crash: HttpClient = async (req) =>
      req.token === ctx.identities.owner.token ? { status: 500, body: null } : { status: 403, body: null };
    const out2 = await probeRule(statsRule, { ...ctx, client: crash, spec });
    expect(out2.results.find((r) => r.identity === "owner")?.reason).toBe("server_error");
  });

  describe("public rules", () => {
    const publicRule: PolicyRule = {
      ...rule("GET", "/api/websites/{websiteId}/recorder", "view", {
        owner: "public",
        collaborator: "public",
        hostile: "public",
      }),
      class: "public",
      operationRef: { path: "/api/websites/{websiteId}/recorder", method: "GET" },
    };

    it("probes only the hostile identity and passes on 2xx", async () => {
      const { ctx } = await setup();
      const out = await probeRule(publicRule, { ...ctx, client: async () => ({ status: 200, body: {} }), spec });
      expect(out.verdict).toBe("pass");
      expect(out.results.map((r) => r.identity)).toEqual(["hostile"]);
      expect(out.results[0]).toMatchObject({ expect: "public", status: 200 });
    });

    it("never reports a breach: non-2xx is broken", async () => {
      const { ctx } = await setup();
      for (const status of [0, 301, 400, 401, 403, 404, 500]) {
        const client: HttpClient =
          status === 0
            ? async () => {
                throw new Error("down");
              }
            : async () => ({ status, body: null });
        const out = await probeRule(publicRule, { ...ctx, client, spec });
        expect(out.verdict).toBe("broken");
        expect(out.results.every((r) => r.verdict !== "breach")).toBe(true);
      }
      const rejected = await probeRule(publicRule, { ...ctx, client: async () => ({ status: 403, body: null }) });
      expect(rejected.results[0]?.reason).toBe("public_rejected");
    });

    it("judgeStatus treats public as pass-or-broken", () => {
      expect(judgeStatus("public", 200)).toEqual({ verdict: "pass" });
      expect(judgeStatus("public", 403)).toEqual({ verdict: "broken", reason: "public_rejected" });
      expect(judgeStatus("public", 500).reason).toBe("server_error");
      expect(judgeStatus("public", 0).reason).toBe("request_failed");
    });
  });
});
