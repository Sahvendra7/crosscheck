import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLedger, type Ledger } from "./ledger.js";
import { runProbeCommand, type ProbeCommandOptions } from "./probe-cmd.js";
import { probeRule, seedIdentities, type HttpClient, type HttpRequest, type ProbeContext } from "./prober.js";
import { buildPrompt, type ProbeEvidence } from "./run.js";
import { seedChildren } from "./seed-children.js";
import {
  isSwapProbeable,
  surveyFiles,
  writePolicy,
  type OpenApiSpec,
  type PolicyRule,
} from "./surveyor.js";

/**
 * `prefix`: the historical bug (a6c909f3), permission on the path's websiteId, segment loaded by id
 * alone. `fixed` also checks the segment belongs to that website. `silent` refuses the hostile swap
 * but performs the write anyway.
 */
type Shape = "prefix" | "fixed" | "silent";

interface Segment {
  id: string;
  websiteId: string;
  name: string;
}

function segmentUmami(shape: Shape) {
  let n = 0;
  const next = (kind: string) => `${kind}-${++n}`;
  const tokens = new Map<string, string>();
  const teams = new Map<string, Set<string>>();
  const sites = new Map<string, { owner: string; teamId?: string }>();
  const segments = new Map<string, Segment>();
  const calls: Array<HttpRequest & { who: string }> = [];

  const canView = (who: string, siteId: string): boolean => {
    const site = sites.get(siteId);
    return site !== undefined && (site.owner === who || teams.get(site.teamId ?? "")?.has(who) === true);
  };

  const client: HttpClient = async (req) => {
    const path = req.path.split("?")[0] as string;
    const body = (req.body ?? {}) as Record<string, string>;
    const who = tokens.get(req.token ?? "") ?? "";
    calls.push({ ...req, who });
    const res = (status: number, data: unknown = null) => ({ status, body: data });

    if (path === "/api/auth/login") {
      const username = body["username"] as string;
      tokens.set(`tok-${username}`, username);
      return res(200, { token: `tok-${username}`, user: { id: `id-${username}` } });
    }
    if (path === "/api/users") return res(200, { id: next("user") });
    if (path === "/api/teams") {
      const id = next("team");
      teams.set(id, new Set([who]));
      return res(200, { id, accessCode: id });
    }
    if (path === "/api/teams/join") {
      teams.get(body["accessCode"] as string)?.add(who);
      return res(200, {});
    }
    if (path === "/api/websites") {
      const id = next("site");
      sites.set(id, { owner: who, ...(body["teamId"] ? { teamId: body["teamId"] } : {}) });
      return res(200, { id });
    }

    const list = /^\/api\/websites\/([^/]+)\/segments$/.exec(path);
    if (list && req.method === "POST") {
      const id = next("segment");
      segments.set(id, { id, websiteId: list[1] as string, name: "seeded" });
      return res(200, { id });
    }
    const item = /^\/api\/websites\/([^/]+)(\/segments\/([^/]+))?$/.exec(path);
    if (!item) return res(404);
    const [, siteId, , segmentId] = item as unknown as [string, string, string, string | undefined];
    const allowed = canView(who, siteId);
    if (segmentId === undefined) return allowed ? res(200, { name: "site" }) : res(401);
    if (!allowed) return res(401);

    const segment = segments.get(segmentId);
    if (!segment) return res(404);
    const foreign = segment.websiteId !== siteId;
    if (foreign && shape === "fixed") return res(404);
    if (req.method === "DELETE") segments.delete(segmentId);
    else if (req.method === "POST") segment.name = body["name"] ?? segment.name;
    if (foreign && shape === "silent") return res(401);
    return res(200, { ...segment });
  };
  return { client, calls, segments };
}

const SEGMENT_PATH = "/api/websites/{websiteId}/segments/{segmentId}";
const spec = JSON.parse(readFileSync("fixtures/umami/openapi.json", "utf8")) as OpenApiSpec;

function segmentRule(method: "GET" | "POST" | "DELETE", over: Partial<PolicyRule> = {}): PolicyRule {
  return {
    id: `${method} ${SEGMENT_PATH}`,
    method,
    path: SEGMENT_PATH,
    resource: "website",
    action: method === "GET" ? "view" : method === "POST" ? "update" : "delete",
    routeFile: "src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts",
    operationRef: { path: SEGMENT_PATH, method },
    expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
    swap: true,
    ...over,
  };
}

let ledger: Ledger;
let dir: string;
beforeEach(() => {
  ledger = openLedger(":memory:");
  dir = mkdtempSync(join(tmpdir(), "cc-swap-"));
});
afterEach(() => {
  ledger.close();
  rmSync(dir, { recursive: true, force: true });
});

async function setup(shape: Shape) {
  const fake = segmentUmami(shape);
  const seed = async () => {
    const seeded = await seedIdentities(fake.client, { adminUser: "admin", adminPassword: "umami" });
    return seedChildren(fake.client, seeded, spec);
  };
  const seeded = await seed();
  const ctx: ProbeContext = { client: fake.client, ledger, spec, reseed: seed, ...seeded };
  return { fake, ctx, seed };
}

const summarize = (results: ReadonlyArray<{ identity: string; status: number; verdict: string }>) =>
  results.map((r) => `${r.identity}=${r.status}:${r.verdict}`);

describe("hostile-swap probe", () => {
  it.each(["GET", "POST", "DELETE"] as const)("finds the pre-fix segment IDOR on %s", async (method) => {
    const { ctx } = await setup("prefix");
    const out = await probeRule(segmentRule(method), ctx);
    expect(out.verdict).toBe("breach");
    expect(summarize(out.results)).toEqual([
      "hostile=401:pass",
      "hostile-swap=200:breach",
      "collaborator=200:pass",
      "owner=200:pass",
    ]);
  });

  it.each(["GET", "POST", "DELETE"] as const)("passes the fixed shape on %s", async (method) => {
    const { ctx } = await setup("fixed");
    const out = await probeRule(segmentRule(method), ctx);
    expect(out.verdict).toBe("pass");
    expect(summarize(out.results)).toEqual([
      "hostile=401:pass",
      "hostile-swap=404:pass",
      "collaborator=200:pass",
      "owner=200:pass",
    ]);
  });

  it("sends the hostile's own website id with the owner's segment id, as the hostile", async () => {
    const { fake, ctx } = await setup("fixed");
    const out = await probeRule(segmentRule("GET"), ctx);
    const { hostileSite, privateSite, children } = ctx.resources;
    const path = `/api/websites/${hostileSite?.id}/segments/${children?.private.segmentId}`;
    expect(out.results[1]?.path).toBe(path);
    expect(out.results[1]?.path).not.toContain(privateSite.id);
    expect(fake.calls.find((c) => c.path === path)?.token).toBe(ctx.identities.hostile.token);
    const logged = ledger.list({ type: "PROBE_RESULT" }).map((e) => JSON.stringify(e.event));
    expect(logged.filter((l) => l.includes('"identity":"hostile-swap"'))).toHaveLength(1);
  });

  it.each(["POST", "DELETE"] as const)("reports a refused %s that still wrote as victim_mutated", async (method) => {
    const { fake, ctx } = await setup("silent");
    const out = await probeRule(segmentRule(method), ctx);
    expect(out.results[1]).toMatchObject({ status: 401, verdict: "breach", reason: "victim_mutated" });
    expect(out.verdict).toBe("breach");
    // Read back as the owner through the owner's own website.
    const { privateSite, children } = ctx.resources;
    const legit = `/api/websites/${privateSite.id}/segments/${children?.private.segmentId}`;
    const reads = fake.calls.filter((c) => c.method === "GET" && c.path === legit);
    expect(reads.length).toBeGreaterThanOrEqual(2);
    expect(reads.every((c) => c.token === ctx.identities.owner.token)).toBe(true);
  });

  it("keeps an unreadable child from hiding a verdict that already failed", async () => {
    const run = async (swapStatus: number) => {
      const { fake, ctx } = await setup("fixed");
      const swapSite = `/segments/`;
      let swapped = false;
      const client: HttpClient = async (req) => {
        if (req.token === ctx.identities.hostile.token && req.path.includes(ctx.resources.hostileSite!.id)) {
          swapped = true;
          return { status: swapStatus, body: null };
        }
        if (swapped && req.method === "GET" && req.path.includes(swapSite)) return { status: 503, body: null };
        return fake.client(req);
      };
      const out = await probeRule(segmentRule("POST"), { ...ctx, client });
      return out.results[1];
    };
    expect(await run(404)).toMatchObject({ verdict: "broken", reason: "readback_failed" });
    expect(await run(500)).toMatchObject({ verdict: "broken", reason: "server_error" });
  });

  it("stops after a proven breach when no usable new seed can be made", async () => {
    const failing = await setup("prefix");
    const thrown = await probeRule(segmentRule("DELETE"), {
      ...failing.ctx,
      reseed: async () => {
        throw new Error("down");
      },
    });
    expect(thrown.verdict).toBe("breach");
    expect(thrown.results.map((r) => r.identity)).toEqual(["hostile", "hostile-swap"]);

    const unfilled = await setup("prefix");
    const out = await probeRule(segmentRule("DELETE"), {
      ...unfilled.ctx,
      reseed: async () => ({ identities: unfilled.ctx.identities, resources: { ...unfilled.ctx.resources, children: { private: {}, team: {} } } }),
    });
    expect(out.verdict).toBe("breach");
    expect(out.results).toHaveLength(2);
  });

  it("leaves rules without swap alone", async () => {
    const { ctx } = await setup("prefix");
    const { swap: _swap, ...plain } = segmentRule("GET");
    let reseeds = 0;
    const out = await probeRule(plain, {
      ...ctx,
      reseed: async () => {
        reseeds++;
        throw new Error("unused");
      },
    });
    expect(out.results.map((r) => r.identity)).toEqual(["hostile", "collaborator", "owner"]);
    expect(out.verdict).toBe("pass");
    expect(reseeds).toBe(0);
  });

  it("uses the hostile's own team for a team path and keeps the victim's user id", async () => {
    const { ctx } = await setup("fixed");
    const path = "/api/teams/{teamId}/users/{userId}";
    const out = await probeRule(
      { ...segmentRule("GET"), id: `GET ${path}`, path, resource: "team", operationRef: { path, method: "GET" } },
      { ...ctx, client: async () => ({ status: 404, body: null }) },
    );
    expect(out.results.find((r) => r.identity === "hostile-swap")?.path).toBe(
      `/api/teams/${ctx.resources.hostileTeam?.id}/users/${ctx.identities.collaborator.id}`,
    );
  });

  it("skips rather than send the owner's parent id when the hostile has none", async () => {
    const { ctx } = await setup("fixed");
    const { hostileSite: _site, ...resources } = ctx.resources;
    const out = await probeRule(segmentRule("GET"), { ...ctx, resources });
    expect(out).toMatchObject({
      verdict: "skipped",
      reason: "path needs ids the seed does not provide: websiteId",
    });
  });

  it("adds the query the child's GET needs to the read-back", async () => {
    const { ctx } = await setup("fixed");
    const path = "/api/websites/{websiteId}/errors/{issueId}";
    const seen: HttpRequest[] = [];
    const client: HttpClient = async (req) => {
      seen.push(req);
      return { status: req.token === ctx.identities.hostile.token ? 401 : 200, body: {} };
    };
    const resources = { ...ctx.resources, children: { private: { issueId: "i1" }, team: { issueId: "i2" } } };
    await probeRule(
      { ...segmentRule("POST"), id: `PATCH ${path}`, method: "PATCH", path, operationRef: { path, method: "PATCH" } },
      { ...ctx, resources, client, overrides: { [`GET ${path}`]: { query: { status: "open" } } } },
    );
    const readbacks = seen.filter((r) => r.method === "GET" && r.path.includes("/errors/i1?"));
    expect(readbacks.length).toBeGreaterThan(0);
    expect(readbacks[0]?.path).toMatch(/startAt=0.*status=open/);
    expect(readbacks[0]?.path).toContain(ctx.resources.privateSite.id);
  });
});

describe("hostile-swap body oracle", () => {
  /** Serves the swap request with `answer`; every other request goes to the fixed fake. */
  async function swapAnswers(method: "GET" | "POST", answer: unknown) {
    const { ctx } = await setup("fixed");
    const hostileSite = ctx.resources.hostileSite!.id;
    const client: HttpClient = async (req) =>
      req.path.includes(hostileSite) ? { status: 200, body: answer } : ctx.client(req);
    return probeRule(segmentRule(method), { ...ctx, client });
  }

  it.each([
    [null, "null"],
    [[], "[]"],
    [{ data: [] }, "{data}"],
    [{ events: [], properties: [] }, "{events, properties}"],
  ])("passes a 200 that carries nothing of the victim: %j", async (answer, shape) => {
    const out = await swapAnswers("GET", answer);
    expect(out.verdict).toBe("pass");
    expect(out.results[1]).toMatchObject({
      identity: "hostile-swap",
      status: 200,
      verdict: "pass",
      reason: "scoped_empty",
      shape,
      body: JSON.stringify(answer),
      ownerBody: expect.stringContaining('"name":"seeded"'),
    });
    const events = JSON.stringify(ledger.list({ type: "PROBE_RESULT" }));
    expect(events).toContain("scoped_empty");
    expect(events).not.toContain("ownerBody");
  });

  it("passes a POST that answers 200 without changing the child", async () => {
    const out = await swapAnswers("POST", { ok: true });
    expect(out.verdict).toBe("pass");
    expect(out.results[1]).toMatchObject({
      status: 200,
      verdict: "pass",
      reason: "scoped_noop",
      ownerBody: expect.stringContaining('"name":"seeded"'),
    });
  });

  it("calls a swap DELETE that deletes victim_mutated", async () => {
    const { ctx } = await setup("prefix");
    const out = await probeRule(segmentRule("DELETE"), ctx);
    expect(out.results[1]).toMatchObject({ verdict: "breach", reason: "victim_mutated" });
  });

  it("cannot clear a 2xx write when the child was never readable", async () => {
    const { ctx } = await setup("fixed");
    const client: HttpClient = async (req) =>
      req.method === "GET" ? { status: 503, body: null } : { status: 200, body: {} };
    const out = await probeRule(segmentRule("POST"), { ...ctx, client });
    expect(out.results[1]).toMatchObject({ verdict: "broken", reason: "readback_failed" });
  });

  it("reads the child as the owner through the owner's parent with the same query", async () => {
    const { ctx } = await setup("fixed");
    const path = "/api/websites/{websiteId}/event-data/{eventId}";
    const seen: HttpRequest[] = [];
    const client: HttpClient = async (req) => {
      seen.push(req);
      return { status: 200, body: [] };
    };
    const resources = { ...ctx.resources, children: { private: { eventId: "event-1" }, team: { eventId: "event-2" } } };
    await probeRule(
      { ...segmentRule("GET"), id: `GET ${path}`, path, operationRef: { path, method: "GET" } },
      { ...ctx, resources, client, overrides: { [`GET ${path}`]: { query: { page: "2" } } } },
    );
    const swapped = seen.find((r) => r.path.includes(ctx.resources.hostileSite!.id))!;
    const read = seen[seen.indexOf(swapped) + 1]!;
    expect(read.token).toBe(ctx.identities.owner.token);
    expect(read.path).toBe(swapped.path.replace(ctx.resources.hostileSite!.id, ctx.resources.privateSite.id));
    expect(read.path).toContain("page=2");
  });
});

describe("hostile-swap 4xx refusals", () => {
  /** The swap request runs `effect` and answers `status`; every other request goes to the fixed fake. */
  async function swapRefused(method: "GET" | "POST", status: number, effect: "none" | "delete" = "none") {
    const { fake, ctx } = await setup("fixed");
    const hostileSite = ctx.resources.hostileSite!.id;
    const client: HttpClient = async (req) => {
      if (!req.path.includes(hostileSite)) return ctx.client(req);
      if (effect === "delete") fake.segments.delete(ctx.resources.children!.private.segmentId!);
      return { status, body: { error: "The User does not exists on this team." } };
    };
    return probeRule(segmentRule(method), { ...ctx, client });
  }

  it.each([
    ["GET", 400],
    ["POST", 400],
    ["GET", 422],
    ["POST", 409],
  ] as const)("passes a %s refused with %i that left the child alone", async (method, status) => {
    const out = await swapRefused(method, status);
    expect(out.verdict).toBe("pass");
    expect(out.results[1]).toMatchObject({ status, verdict: "pass", reason: "scoped_rejected" });
  });

  it("calls a write refused with 422 that deleted the child victim_mutated", async () => {
    const out = await swapRefused("POST", 422, "delete");
    expect(out.verdict).toBe("breach");
    expect(out.results[1]).toMatchObject({ status: 422, verdict: "breach", reason: "victim_mutated" });
  });

  it.each([400, 401])("cannot clear a write refused with %i when the child was never readable", async (status) => {
    const { ctx } = await setup("fixed");
    const client: HttpClient = async (req) =>
      req.method === "GET" ? { status: 503, body: null } : { status, body: null };
    const out = await probeRule(segmentRule("POST"), { ...ctx, client });
    expect(out.results[1]).toMatchObject({ verdict: "broken", reason: "readback_failed" });
  });

  it("keeps a hostile 400 that is not a swap broken", async () => {
    const { ctx } = await setup("fixed");
    const client: HttpClient = async (req) =>
      req.token === ctx.identities.hostile.token && req.path.includes(ctx.resources.privateSite.id)
        ? { status: 400, body: null }
        : ctx.client(req);
    const out = await probeRule(segmentRule("GET"), { ...ctx, client });
    expect(out.verdict).toBe("broken");
    expect(out.results[0]).toMatchObject({ identity: "hostile", verdict: "broken", reason: "unexpected_status" });
  });
});

describe("probe command with swap rules", () => {
  function options(shape: Shape, rules: PolicyRule[], lines: string[]): ProbeCommandOptions {
    const policyPath = join(dir, "policy.json");
    const policySha = writePolicy({ version: 1, generatedFrom: { spec: "s", roles: "r" }, rules }, policyPath);
    return {
      policyPath,
      policySha,
      spec,
      umamiUrl: "http://localhost:3100",
      adminUser: "admin",
      adminPassword: "umami",
      client: segmentUmami(shape).client,
      ledger,
      log: (line) => lines.push(line),
    };
  }

  it("never puts undefined in a prompt built from crew outcomes or --json records", async () => {
    const rule = segmentRule("GET");
    const line =
      "Before-probe evidence: hostile: HTTP 401 (expected deny, pass); " +
      "hostile-swap: HTTP 200 (expected deny, breach: victim_data_returned); " +
      "collaborator: HTTP 200 (expected allow, pass); owner: HTTP 200 (expected allow, pass).";

    const jsonPath = join(dir, "probes.json");
    const summary = await runProbeCommand({ ...options("prefix", [rule], []), jsonPath });
    const { probes } = JSON.parse(readFileSync(jsonPath, "utf8")) as { probes: ProbeEvidence[] };
    const stripped = probes.map(({ expect: _expect, ...record }) => record);

    for (const evidence of [summary.outcomes[0]!.results, probes, stripped]) {
      const prompt = buildPrompt(rule, "fix", evidence);
      expect(prompt).toContain(line);
      expect(prompt).not.toContain("undefined");
    }
    const logged = ledger.list({ type: "PROBE_RESULT" });
    expect(logged).toHaveLength(4);
    for (const entry of logged) {
      expect(entry.event).toMatchObject({ detail: { expect: expect.stringMatching(/^(allow|deny)$/) } });
    }
  });

  it("prints why a swap refused with 400 passed", async () => {
    const lines: string[] = [];
    const fake = segmentUmami("fixed");
    // The fixed fake answers 404 only to the swap.
    const client: HttpClient = async (req) => {
      const res = await fake.client(req);
      return res.status === 404 ? { status: 400, body: null } : res;
    };
    await runProbeCommand({ ...options("fixed", [segmentRule("GET")], lines), client });
    expect(lines).toContain(
      `pass GET ${SEGMENT_PATH} hostile=401 hostile-swap=400(scoped_rejected) collaborator=200 owner=200`,
    );
  });

  it("prints the swap identity and writes every outcome to the --json file", async () => {
    const lines: string[] = [];
    const unfillable = segmentRule("GET", { id: "GET /x/{thingId}", path: "/x/{thingId}" });
    const rules = [segmentRule("GET"), segmentRule("DELETE"), unfillable];
    const jsonPath = join(dir, "evidence", "probes.json");
    const summary = await runProbeCommand({ ...options("prefix", rules, lines), jsonPath });

    expect(lines).toContain(
      `breach GET ${SEGMENT_PATH} hostile=401 hostile-swap=200(victim_data_returned) collaborator=200 owner=200`,
    );
    // The reseed after the successful swap delete keeps the later identities meaningful.
    expect(lines).toContain(
      `breach DELETE ${SEGMENT_PATH} hostile=401 hostile-swap=200(victim_mutated) collaborator=200 owner=200`,
    );

    const evidence = JSON.parse(readFileSync(jsonPath, "utf8")) as {
      total: number;
      probes: Array<Record<string, unknown>>;
      unprobed: Array<Record<string, unknown>>;
    };
    expect(evidence.total).toBe(summary.total);
    expect(evidence.probes).toHaveLength(8);
    expect(evidence.probes[1]).toEqual({
      rule: `GET ${SEGMENT_PATH}`,
      identity: "hostile-swap",
      expect: "deny",
      method: "GET",
      path: summary.outcomes[0]?.results[1]?.path,
      status: 200,
      verdict: "breach",
      reason: "victim_data_returned",
      body: expect.stringContaining('"name":"seeded"'),
      ownerBody: expect.stringContaining('"name":"seeded"'),
    });
    expect(evidence.probes[0]).not.toHaveProperty("body");
    expect(evidence.unprobed).toEqual([{ rule: "GET /x/{thingId}", verdict: "skipped", reason: expect.any(String) }]);
    expect(readFileSync(jsonPath, "utf8")).not.toContain("tok-");
  });
});

describe("swap in the policy", () => {
  it("needs two ids with a parent the hostile can own first", () => {
    expect(isSwapProbeable(SEGMENT_PATH)).toBe(true);
    expect(isSwapProbeable("/api/teams/{teamId}/users/{userId}")).toBe(true);
    expect(isSwapProbeable("/api/websites/{websiteId}")).toBe(false);
    expect(isSwapProbeable("/api/users/{userId}/teams/{teamId}")).toBe(false);
    expect(isSwapProbeable("/api/websites")).toBe(false);
  });

  it("marks exactly the denied swap-probeable fixture rules", () => {
    const { rules } = surveyFiles("fixtures/umami/openapi.json", "fixtures/umami/constants.ts");
    for (const r of rules) {
      expect(r.swap).toBe(r.expect.hostile === "deny" && isSwapProbeable(r.path) ? true : undefined);
    }
    expect(rules.find((r) => r.id === `DELETE ${SEGMENT_PATH}`)?.swap).toBe(true);
  });
});

describe("fix prompt", () => {
  it("explains hostile-swap only when it was the breach", () => {
    const evidence = (identity: "hostile" | "hostile-swap") =>
      [{ identity, expect: "deny", status: 200, verdict: "breach" }] as const;
    const rule = segmentRule("GET");
    expect(buildPrompt(rule, "fix", evidence("hostile-swap"))).toContain("child belongs to the parent");
    expect(buildPrompt(rule, "fix", evidence("hostile"))).not.toContain("child belongs to the parent");
  });
});
