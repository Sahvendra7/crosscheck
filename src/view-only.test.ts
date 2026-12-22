import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderAttackReplayCard } from "./integrator.js";
import { openLedger, type Ledger } from "./ledger.js";
import { runProbeCommand } from "./probe-cmd.js";
import { probeRule, seedIdentities, type HttpClient, type HttpRequest, type ProbeContext } from "./prober.js";
import { distinctBreaches } from "./report.js";
import { buildPrompt, type ProbeEvidence } from "./run.js";
import { SWAP_SETUP, writePolicy, type PolicyRule } from "./surveyor.js";
import { createCrewProber } from "./wiring.js";

/**
 * How the fake treats a team write by a user whose GLOBAL role is `view-only`: `enforced` refuses it,
 * `ignored` applies it, `noop` answers an empty 200 and `claims` answers `{ ok: true }`, both without
 * changing anything, and `sneaky` refuses it but applies it anyway.
 */
type Shape = "enforced" | "ignored" | "noop" | "claims" | "sneaky";

interface Team {
  name: string;
  owner: string;
  members: Map<string, string>;
}

function teamUmami(shape: Shape) {
  let n = 0;
  const next = (kind: string) => `${kind}-${++n}`;
  const tokens = new Map<string, string>();
  const globalRoles = new Map<string, string>();
  const teams = new Map<string, Team>();
  const calls: HttpRequest[] = [];
  const res = (status: number, body: unknown = null) => ({ status, body });

  const teamRoute = (who: string, req: HttpRequest, teamId: string) => {
    const team = teams.get(teamId);
    if (!team) return res(404);
    if (!team.members.has(who)) return res(401);
    const view = () => res(200, { id: teamId, name: team.name });
    if (req.method === "GET") return view();
    // A plain member may not write the team.
    if (team.members.get(who) === "team-member") return res(401);
    const readOnly = globalRoles.get(who) === "view-only";
    if (readOnly && shape === "noop") return res(200, "");
    if (readOnly && shape === "claims") return res(200, { ok: true });
    const refused = readOnly && (shape === "enforced" || shape === "sneaky");
    if (!refused || shape === "sneaky") {
      if (req.method === "DELETE") teams.delete(teamId);
      else team.name = (req.body as { name: string }).name;
    }
    if (refused) return res(401);
    return res(200, { ok: true });
  };

  const client: HttpClient = async (req) => {
    calls.push(req);
    const path = req.path.split("?")[0] as string;
    const body = (req.body ?? {}) as Record<string, string>;
    const who = tokens.get(req.token ?? "") ?? "";
    if (path === "/api/auth/login") {
      const id = body["username"] === "admin" ? "admin" : `id-${body["username"]}`;
      tokens.set(`tok-${id}`, id);
      return res(200, { token: `tok-${id}`, user: { id } });
    }
    if (path === "/api/users") return res(200, { id: `id-${body["username"]}` });
    const userId = /^\/api\/users\/([^/]+)$/.exec(path)?.[1];
    if (userId !== undefined) {
      globalRoles.set(userId, body["role"] as string);
      return res(200, {});
    }
    if (path === "/api/teams") {
      const id = next("team");
      teams.set(id, { name: "seeded", owner: who, members: new Map([[who, "team-owner"]]) });
      return res(200, { id, accessCode: id });
    }
    if (path === "/api/teams/join") {
      teams.get(body["accessCode"] as string)?.members.set(who, "team-member");
      return res(200, {});
    }
    const added = /^\/api\/teams\/([^/]+)\/users$/.exec(path)?.[1];
    if (added !== undefined) {
      teams.get(added)?.members.set(body["userId"] as string, body["role"] as string);
      return res(200, {});
    }
    if (path === "/api/websites") return res(200, { id: next("site") });
    const teamId = /^\/api\/teams\/([^/]+)$/.exec(path)?.[1];
    return teamId === undefined ? res(404) : teamRoute(who, req, teamId);
  };
  return { client, calls, teams, globalRoles };
}

const TEAM_PATH = "/api/teams/{teamId}";

function teamRule(method: "POST" | "DELETE", over: Partial<PolicyRule> = {}): PolicyRule {
  return {
    id: `${method} ${TEAM_PATH}`,
    method,
    path: TEAM_PATH,
    resource: "team",
    action: method === "POST" ? "update" : "delete",
    routeFile: "src/app/api/teams/[teamId]/route.ts",
    expect: { owner: "allow", collaborator: "deny", hostile: "deny" },
    viewOnly: true,
    ...over,
  };
}

const CREDENTIALS = { adminUser: "admin", adminPassword: "umami" };

let ledger: Ledger;
let dir: string;
beforeEach(() => {
  ledger = openLedger(":memory:");
  dir = mkdtempSync(join(tmpdir(), "cc-view-only-"));
});
afterEach(() => {
  ledger.close();
  rmSync(dir, { recursive: true, force: true });
});

async function setup(shape: Shape) {
  const fake = teamUmami(shape);
  const seed = () => seedIdentities(fake.client, { ...CREDENTIALS, viewOnly: true });
  const ctx: ProbeContext = { client: fake.client, ledger, reseed: seed, ...(await seed()) };
  return { fake, ctx };
}

const viewOnlyResult = async (shape: Shape, method: "POST" | "DELETE" = "POST") => {
  const { ctx } = await setup(shape);
  const outcome = await probeRule(teamRule(method), ctx);
  return outcome.results.find((r) => r.identity === "view-only");
};

describe("seeding the view-only identity", () => {
  it("joins the team as manager, then drops the global role, and only then logs in", async () => {
    const { fake, ctx } = await setup("enforced");
    const user = ctx.identities["view-only"]!;
    const about = fake.calls.filter((c) => JSON.stringify([c.path, c.body]).includes(user.username));
    expect(about.map((c) => c.path)).toEqual([
      "/api/users",
      `/api/teams/${ctx.resources.team.id}/users`,
      `/api/users/${user.id}`,
      "/api/auth/login",
    ]);
    expect(about[0]?.body).toMatchObject({ role: "user" });
    expect(about[1]?.body).toEqual({ userId: user.id, role: "team-manager" });
    expect(about[2]?.body).toEqual({ role: "view-only" });
    expect(user.token).toBe(`tok-${user.id}`);
  });

  it("seeds nothing extra unless asked", async () => {
    const fake = teamUmami("enforced");
    const { identities } = await seedIdentities(fake.client, CREDENTIALS);
    expect(identities).not.toHaveProperty("view-only");
    expect(fake.globalRoles.size).toBe(0);
  });
});

describe("view-only probe", () => {
  it.each(["POST", "DELETE"] as const)("passes a refused %s and runs before the owner", async (method) => {
    const { ctx } = await setup("enforced");
    const outcome = await probeRule(teamRule(method), ctx);
    expect(outcome.verdict).toBe("pass");
    expect(outcome.results.map((r) => `${r.identity}=${r.status}`)).toEqual([
      "hostile=401",
      "view-only=401",
      "collaborator=401",
      "owner=200",
    ]);
  });

  it.each(["POST", "DELETE"] as const)("breaches an applied %s and reseeds for the owner", async (method) => {
    const { ctx } = await setup("ignored");
    const outcome = await probeRule(teamRule(method), ctx);
    expect(outcome.verdict).toBe("breach");
    expect(outcome.results.map((r) => `${r.identity}=${r.status}:${r.verdict}`)).toEqual([
      "hostile=401:pass",
      "view-only=200:breach",
      "collaborator=401:pass",
      "owner=200:pass",
    ]);
    expect(outcome.results[1]?.reason).toBe("view_only_allowed");
  });

  it("does not call an empty no-op answer a breach", async () => {
    expect(await viewOnlyResult("noop")).toMatchObject({ status: 200, verdict: "pass", reason: "scoped_noop" });
  });

  it("breaches a 2xx that says something was done, even if the name is unchanged", async () => {
    expect(await viewOnlyResult("claims", "DELETE")).toMatchObject({ verdict: "breach", reason: "view_only_allowed" });
  });

  it("breaches a refusal that changed the team object anyway", async () => {
    expect(await viewOnlyResult("sneaky")).toMatchObject({ status: 401, verdict: "breach", reason: "state_changed" });
  });

  it("skips rather than send the probe without a token when the identity was not seeded", async () => {
    const fake = teamUmami("ignored");
    const seeded = await seedIdentities(fake.client, CREDENTIALS);
    const outcome = await probeRule(teamRule("POST"), { client: fake.client, ledger, ...seeded });
    expect(outcome).toMatchObject({ verdict: "skipped", results: [], reason: "no view-only identity was seeded" });
  });

  it("is seeded by the crew prober for a marked rule, also after an unmarked one cached a seed", async () => {
    const fake = teamUmami("ignored");
    const asked: boolean[] = [];
    const prober = createCrewProber({
      client: fake.client,
      ledger,
      seed: ({ viewOnly }) => {
        asked.push(viewOnly);
        return seedIdentities(fake.client, { ...CREDENTIALS, viewOnly });
      },
    });
    const { viewOnly: _viewOnly, ...unmarked } = teamRule("POST", { id: "GET x", method: "GET", action: "view" });
    await prober.probe(unmarked, "before", {});
    const outcome = await prober.probe(teamRule("DELETE"), "before", {});
    expect(outcome.verdict).toBe("breach");
    // The first seed, the marked rule's own seed and the reseed after its breach.
    expect(asked).toEqual([false, true, true]);
  });
});

describe("view-only in the evidence", () => {
  it("shows in the probe command's lines, JSON, report, prompt and replay card", async () => {
    const rule = teamRule("POST");
    const policyPath = join(dir, "policy.json");
    const policySha = writePolicy({ version: 1, generatedFrom: { spec: "s", roles: "r" }, rules: [rule] }, policyPath);
    const lines: string[] = [];
    const jsonPath = join(dir, "probes.json");
    const summary = await runProbeCommand({
      ...CREDENTIALS,
      policyPath,
      policySha,
      spec: {},
      umamiUrl: "http://localhost:3100",
      client: teamUmami("ignored").client,
      ledger,
      jsonPath,
      log: (line) => lines.push(line),
    });

    expect(lines).toContain(
      `breach POST ${TEAM_PATH} hostile=401 view-only=200(view_only_allowed) collaborator=401 owner=200`,
    );
    const { probes } = JSON.parse(readFileSync(jsonPath, "utf8")) as { probes: ProbeEvidence[] };
    expect(probes[1]).toMatchObject({ identity: "view-only", expect: "deny", reason: "view_only_allowed" });

    const events = ledger.list().map((e) => e.event);
    expect(distinctBreaches(events, new Set()).join("\n")).toContain("as view-only: status 200 (view_only_allowed)");
    // A stub view-only unit's probe is ledgered under `test:`, and is still tagged.
    expect(distinctBreaches(events, new Set([`view-only:${rule.id}`]))[0]).toMatch(/\(stub\)$/);

    const results = summary.outcomes[0]!.results;
    const prompt = buildPrompt(rule, "fix", results);
    expect(prompt).toContain("view-only: HTTP 200 (expected deny, breach: view_only_allowed)");
    expect(prompt).toContain("GLOBAL role is `view-only`");
    expect(renderAttackReplayCard({ method: "post", path: TEAM_PATH, evidence: results })).toContain(
      "| View-only / Team Manager | team object | deny | HTTP 200 | breach |",
    );
  });
});

describe("aspect test prompts", () => {
  const rule = teamRule("POST");

  it("asks to find an existing test first, then pin the swap or view-only denial", () => {
    for (const aspect of ["swap", "view-only"] as const) {
      const prompt = buildPrompt(rule, "test", [], [], aspect);
      expect(prompt).toContain("If there is one, add nothing and say so.");
      expect(prompt).toContain("Edit files under `tests/` only.");
    }
    expect(buildPrompt(rule, "test", [], [], "swap")).toContain("sending its OWN parent ID");
    expect(buildPrompt(rule, "test", [], [], "view-only")).toContain("create that user itself");
    expect(buildPrompt(rule, "test", [], [], "view-only")).toContain("clean it up");
  });

  it("asks a swap test for an attacker that owns the parent it sends, and no other aspect", () => {
    const swap = buildPrompt(rule, "test", [], [], "swap");
    expect(swap).toContain(SWAP_SETUP);
    expect(swap).toContain("creates an ordinary user");
    expect(swap).toContain("first asserts that this attacker gets 2xx on its own parent");
    expect(swap).toContain("An existing swap test counts only if its title says `attacker who owns` the parent.");
    expect(swap).toContain(
      "Any other swap test for this operation stays exactly as it is, and the right one is added next to it under a new title that contains the words `attacker who owns`.",
    );
    expect(swap).not.toContain("remove that test");
    for (const aspect of ["hostile", "view-only"] as const) {
      const prompt = buildPrompt(rule, "test", [], [], aspect);
      expect(prompt).not.toContain("attacker who owns");
      expect(prompt).not.toContain("ordinary user");
    }
  });

  it("keeps the hostile prompt as it was, and a fix unit's task whatever the aspect", () => {
    expect(buildPrompt(rule, "test", [], [], "hostile")).toBe(buildPrompt(rule, "test", []));
    expect(buildPrompt(rule, "fix", [], [], "swap")).toBe(buildPrompt(rule, "fix", []));
  });
});
