import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLedger, type Ledger } from "./ledger.js";
import { runProbeCommand } from "./probe-cmd.js";
import {
  CHILD_PARAMS,
  createFetchClient,
  probeRule,
  type HttpClient,
  type HttpRequest,
  type HttpResponse,
  type SeedResult,
} from "./prober.js";
import { formatSeedReport, loadOverrides, seedChildren } from "./seed-children.js";
import { writePolicy, type OpenApiSpec, type PolicyRule } from "./surveyor.js";

const spec = JSON.parse(readFileSync("fixtures/umami/openapi.json", "utf8")) as OpenApiSpec;
const overrides = loadOverrides("fixtures/umami/openapi.json");
const NOW = new Date("2026-01-01T00:00:00Z");

const SEEDED: SeedResult = {
  identities: {
    owner: { id: "owner-id", username: "o", token: "owner-token" },
    collaborator: { id: "collab-id", username: "c", token: "collab-token" },
    hostile: { id: "hostile-id", username: "h", token: "hostile-token" },
  },
  resources: {
    privateSite: { id: "site-p", name: "p" },
    teamSite: { id: "site-t", name: "t" },
    team: { id: "team-1", name: "team", accessCode: "code" },
  },
};

/**
 * A fake Umami for child endpoints. Creates answer `{ id }` except goals and funnels, which answer
 * `{ ok: true }` as the spec says, and are then found by listing. `fail` overrides any request.
 */
function fakeChildren(fail: (req: HttpRequest) => HttpResponse | undefined = () => undefined) {
  const calls: HttpRequest[] = [];
  const lists = new Map<string, string[]>();
  let n = 0;
  const add = (path: string, id: string) => lists.set(path, [...(lists.get(path) ?? []), id]);
  const client: HttpClient = async (req) => {
    calls.push(req);
    const failed = fail(req);
    if (failed) return failed;
    const path = req.path.split("?")[0] as string;
    if (path === "/api/send") {
      const site = (req.body as { payload: { website: string } }).payload.website;
      add(`/api/websites/${site}/sessions`, `session-${site}`);
      add(`/api/websites/${site}/events`, `event-${site}`);
      return { status: 200, body: {} };
    }
    if (req.method === "GET") {
      return { status: 200, body: { data: (lists.get(path) ?? []).map((id) => ({ id })) } };
    }
    const kind = path.split("/").pop() as string;
    const id = `${kind}-${++n}`;
    add(path, id);
    if (kind === "goals" || kind === "funnels") return { status: 200, body: { ok: true } };
    return { status: 200, body: { id, websiteId: "site-p" } };
  };
  return { client, calls };
}

const seed = (client: HttpClient, s: OpenApiSpec = spec) =>
  seedChildren(client, SEEDED, s, { overrides, now: () => NOW });

const posts = (calls: HttpRequest[], path: string) => calls.filter((c) => c.method === "POST" && c.path === path);

describe("seedChildren", () => {
  it("creates every child as the owner under both sites and reads the ids", async () => {
    const fake = fakeChildren();
    const { resources } = await seed(fake.client);
    expect(fake.calls.filter((c) => c.path !== "/api/send").every((c) => c.token === "owner-token")).toBe(true);
    for (const kind of ["segments", "goals", "funnels", "annotations", "shares"]) {
      expect(posts(fake.calls, `/api/websites/site-p/${kind}`)).toHaveLength(1);
      expect(posts(fake.calls, `/api/websites/site-t/${kind}`)).toHaveLength(1);
    }
    expect(resources.children?.private).toMatchObject({
      segmentId: expect.stringMatching(/^segments-/),
      goalId: expect.stringMatching(/^goals-/),
      funnelId: expect.stringMatching(/^funnels-/),
      annotationId: expect.stringMatching(/^annotations-/),
      shareId: expect.stringMatching(/^shares-/),
      linkId: expect.stringMatching(/^links-/),
      pixelId: expect.stringMatching(/^pixels-/),
      boardId: expect.stringMatching(/^boards-/),
      sessionId: "session-site-p",
      eventId: "event-site-p",
    });
    expect(resources.children?.team).toMatchObject({ sessionId: "session-site-t", eventId: "event-site-t" });
    expect(resources.children?.private.issueId).toBeUndefined();
    expect(resources.seedReport).toHaveLength(CHILD_PARAMS.length * 2);
  });

  it("sends valid create bodies, team-owning the team scope's link, pixel and board", async () => {
    const fake = fakeChildren();
    await seed(fake.client);
    const body = (path: string, i = 0) => posts(fake.calls, path)[i]?.body as Record<string, unknown>;
    expect(body("/api/websites/site-p/segments")).toEqual({ type: "segment", name: "cc-probe", parameters: {} });
    expect(body("/api/websites/site-p/funnels")["parameters"]).toEqual({
      window: 60,
      steps: [
        { type: "path", value: "/" },
        { type: "path", value: "/" },
      ],
    });
    expect(body("/api/websites/site-p/annotations")).toEqual({ date: NOW.toISOString(), note: "cc-probe" });
    expect(body("/api/boards")).toMatchObject({ type: "open" });
    for (const path of ["/api/links", "/api/pixels", "/api/boards"]) {
      expect(body(path)["teamId"]).toBeUndefined();
      expect(body(path, 1)["teamId"]).toBe("team-1");
    }
    expect(body("/api/links")["slug"]).not.toBe(body("/api/links", 1)["slug"]);
  });

  it("sends a browser pageview without auth, then lists with a date window", async () => {
    const fake = fakeChildren();
    await seed(fake.client);
    const send = posts(fake.calls, "/api/send")[0];
    expect(send?.token).toBeUndefined();
    expect(send?.headers?.["User-Agent"]).toMatch(/^Mozilla\/5\.0/);
    expect(send?.body).toMatchObject({ type: "event", payload: { website: "site-p", url: "/" } });
    const list = fake.calls.find((c) => c.path.startsWith("/api/websites/site-p/sessions"));
    expect(list?.path).toBe(`/api/websites/site-p/sessions?startAt=0&endAt=${NOW.getTime() + 60_000}`);
    expect(fake.calls.indexOf(send as HttpRequest)).toBeLessThan(fake.calls.indexOf(list as HttpRequest));
  });

  it("records a failing create and carries on", async () => {
    const fake = fakeChildren((req) => {
      if (req.path === "/api/websites/site-p/segments") return { status: 400, body: { error: { message: "bad" } } };
      if (req.path === "/api/links") throw new Error("socket hang up");
      if (req.path === "/api/pixels") throw "boom";
      return undefined;
    });
    const { resources } = await seed(fake.client);
    expect(resources.children?.private.segmentId).toBeUndefined();
    expect(resources.children?.private.goalId).toBeDefined();
    const lines = formatSeedReport(resources.seedReport ?? []);
    expect(lines).toContain("seed private segmentId error 400 create failed: bad");
    expect(lines).toContain("seed private linkId error 0 create failed: socket hang up");
    expect(lines).toContain("seed private pixelId error 0 create failed: boom");
    expect(lines).toContain("seed private issueId error 200 nothing listed");
    expect(lines).toContain("seed private sessionId ok session-site-p");
  });

  it("reports an id-less create, a failed list, a rejected pageview and an empty activity list", async () => {
    const idless = await seed(
      fakeChildren((req) => {
        if (req.method === "POST" && req.path.endsWith("/shares")) return { status: 200, body: { websiteId: "site-p" } };
        if (req.method === "GET" && req.path.endsWith("/goals")) return { status: 500, body: null };
        if (req.method === "GET" && req.path.includes("/sessions?")) return { status: 200, body: [] };
        return undefined;
      }).client,
    );
    const lines = formatSeedReport(idless.resources.seedReport ?? []);
    expect(lines).toContain("seed private shareId error 200 created, but no id in the response or the list");
    expect(lines).toContain("seed private goalId error 200 created, but no id in the response or the list");
    expect(lines).toContain("seed private sessionId error 200 nothing listed after /api/send");

    for (const [reply, expected] of [
      [{ status: 403, body: null }, "seed private eventId error 403 /api/send failed"],
      [{ status: 200, body: { beep: "boop" } }, "seed private eventId error 200 /api/send dropped"],
    ] as const) {
      const out = await seed(fakeChildren((req) => (req.path === "/api/send" ? reply : undefined)).client);
      expect(formatSeedReport(out.resources.seedReport ?? []).join("\n")).toContain(expected);
    }
  });

  it("reads a ...Id field when there is no id, ignoring parent ids", async () => {
    const fake = fakeChildren((req) =>
      req.method === "POST" && req.path.endsWith("/segments")
        ? { status: 200, body: [{ websiteId: "site-p", userId: "owner-id", newSegmentId: "seg-x" }] }
        : undefined,
    );
    const { resources } = await seed(fake.client);
    expect(resources.children?.private.segmentId).toBe("seg-x");
  });

  it("does nothing without spec paths, and reports a create endpoint the spec lacks", async () => {
    const fake = fakeChildren();
    expect(await seedChildren(fake.client, SEEDED, {})).toBe(SEEDED);
    expect(fake.calls).toHaveLength(0);
    const { resources } = await seedChildren(fake.client, SEEDED, { paths: {} });
    expect(formatSeedReport(resources.seedReport ?? [])).toContain(
      "seed private goalId error 0 create operation not in the spec",
    );
  });
});

describe("loadOverrides", () => {
  it("reads the file next to the spec, or nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "cc-overrides-"));
    try {
      expect(loadOverrides(join(dir, "openapi.json"))).toEqual({});
      writeFileSync(join(dir, "probe-overrides.json"), '{"GET /x":{"query":{"a":"1"}}}');
      expect(loadOverrides(join(dir, "openapi.json"))).toEqual({ "GET /x": { query: { a: "1" } } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("probing seeded children", () => {
  const goalPath = "/api/websites/{websiteId}/goals/{goalId}";
  const goalRule = (method: "GET" | "DELETE"): PolicyRule => ({
    id: `${method} ${goalPath}`,
    method,
    path: goalPath,
    resource: "website",
    action: method === "GET" ? "view" : "delete",
    routeFile: "r.ts",
    operationRef: { path: goalPath, method },
    expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
  });
  let ledger: Ledger;
  beforeEach(() => {
    ledger = openLedger(":memory:");
  });
  afterEach(() => ledger.close());

  it("aims each identity at the child of its own scope", async () => {
    const seeded = await seed(fakeChildren().client);
    const client: HttpClient = async (req) => ({ status: req.token === "hostile-token" ? 404 : 200, body: {} });
    const out = await probeRule(goalRule("GET"), { client, ledger, ...seeded });
    expect(out.verdict).toBe("pass");
    const ids = seeded.resources.children;
    expect(Object.fromEntries(out.results.map((r) => [r.identity, r.path]))).toEqual({
      hostile: `/api/websites/site-p/goals/${ids?.private.goalId}`,
      owner: `/api/websites/site-p/goals/${ids?.private.goalId}`,
      collaborator: `/api/websites/site-t/goals/${ids?.team.goalId}`,
    });
  });

  it("detects a denied delete that removed the child anyway", async () => {
    const seeded = await seed(fakeChildren().client);
    let gone = false;
    const client: HttpClient = async (req) => {
      if (req.method === "DELETE" && req.token === "hostile-token") {
        gone = true;
        return { status: 403, body: null };
      }
      return { status: req.method === "GET" && gone && req.path.includes("/goals/") ? 404 : 200, body: {} };
    };
    const out = await probeRule(goalRule("DELETE"), { client, ledger, ...seeded });
    expect(out.results[0]).toMatchObject({ identity: "hostile", verdict: "breach", reason: "state_changed" });
  });

  it("skips with seed_failed when the create failed, and generically when none exists", async () => {
    const fake = fakeChildren((req) => (req.path.endsWith("/goals") ? { status: 500, body: null } : undefined));
    const seeded = await seed(fake.client);
    const ctx = { client: fake.client, ledger, ...seeded };
    const failed = await probeRule(goalRule("GET"), ctx);
    expect(failed).toMatchObject({ verdict: "skipped", reason: "seed_failed: goalId 500" });
    const issuePath = "/api/websites/{websiteId}/errors/{issueId}";
    const none = await probeRule({ ...goalRule("GET"), path: issuePath }, ctx);
    expect(none.reason).toBe("path needs ids the seed does not provide: issueId");
  });

  it("probe prints the seed report once at the top and reseeds children before writes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cc-seed-"));
    try {
      const policyPath = join(dir, "policy.json");
      const rules = [goalRule("GET"), goalRule("DELETE")];
      const policySha = writePolicy({ version: 1, generatedFrom: { spec: "s", roles: "r" }, rules }, policyPath);
      const children = fakeChildren((req) => {
        if (req.path === "/api/auth/login") return { status: 200, body: { token: "t", user: { id: "u" } } };
        if (req.path === "/api/users") return { status: 200, body: { id: "u1" } };
        if (req.path === "/api/teams") return { status: 200, body: { id: "team", accessCode: "c" } };
        if (req.path === "/api/websites") return { status: 200, body: { id: "site" } };
        return undefined;
      });
      const lines: string[] = [];
      await runProbeCommand({
        policyPath,
        policySha,
        spec,
        overrides,
        umamiUrl: "http://localhost:3100",
        adminUser: "admin",
        adminPassword: "umami",
        client: children.client,
        ledger,
        log: (l) => lines.push(l),
      });
      const report = lines.filter((l) => l.startsWith("seed "));
      expect(report).toHaveLength(CHILD_PARAMS.length * 2);
      expect(lines.slice(0, report.length)).toEqual(report);
      // Initial seed plus one reseed before the delete rule, each creating a goal per site.
      expect(posts(children.calls, "/api/websites/site/goals")).toHaveLength(4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("createFetchClient headers", () => {
  it("passes extra request headers through", async () => {
    let sent: RequestInit | undefined;
    const client = createFetchClient("http://localhost:3100", async (_url, init) => {
      sent = init;
      return new Response("");
    });
    await client({ method: "post", path: "/api/send", headers: { "User-Agent": "x" }, body: {} });
    expect(sent?.headers).toEqual({ "User-Agent": "x", "Content-Type": "application/json" });
  });
});
