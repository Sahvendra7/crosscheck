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
import { denialOf, EX_MEMBER_SETUP, writePolicy, type PolicyRule } from "./surveyor.js";
import { createCrewProber } from "./wiring.js";

/**
 * How the fake treats a team call by a user who was removed from the team, token still valid:
 * `enforced` refuses it, `stale` still honours the old membership, `noop` answers an empty 200 to a
 * write and `claims` answers `{ ok: true }`, both without changing anything, `sneaky` refuses a write
 * but applies it anyway, and `blind` never lets a manager read the team (so the seed cannot prove it).
 */
type Shape = "enforced" | "stale" | "noop" | "claims" | "sneaky" | "blind";

interface Team {
  name: string;
  members: Map<string, string>;
  removed: Set<string>;
}

function teamUmami(shape: Shape) {
  let n = 0;
  const next = (kind: string) => `${kind}-${++n}`;
  const tokens = new Map<string, string>();
  const teams = new Map<string, Team>();
  const calls: Array<HttpRequest & { who: string }> = [];
  const res = (status: number, body: unknown = null) => ({ status, body });

  const applyWrite = (req: HttpRequest, teamId: string, team: Team) => {
    if (req.method === "DELETE") teams.delete(teamId);
    else team.name = (req.body as { name: string }).name;
  };

  // A removed user's write, by shape.
  const formerWrite = (req: HttpRequest, teamId: string, team: Team) => {
    if (shape === "noop") return res(200, "");
    if (shape === "claims") return res(200, { ok: true });
    if (shape === "sneaky") applyWrite(req, teamId, team);
    return res(401);
  };

  const teamRoute = (who: string, req: HttpRequest, teamId: string) => {
    const team = teams.get(teamId);
    if (!team) return res(404);
    const role = team.members.get(who);
    const remembered = shape === "stale" && team.removed.has(who);
    if (role === undefined && !remembered) {
      if (!team.removed.has(who) || req.method === "GET") return res(401);
      return formerWrite(req, teamId, team);
    }
    if (shape === "blind" && role === "team-manager") return res(401);
    if (req.method === "GET") return res(200, { id: teamId, name: team.name });
    // A plain member may not write the team.
    if (role === "team-member") return res(401);
    applyWrite(req, teamId, team);
    return res(200, { ok: true });
  };

  const client: HttpClient = async (req) => {
    const path = req.path.split("?")[0] as string;
    const body = (req.body ?? {}) as Record<string, string>;
    const who = tokens.get(req.token ?? "") ?? "";
    calls.push({ ...req, who });
    if (path === "/api/auth/login") {
      const id = body["username"] === "admin" ? "admin" : `id-${body["username"]}`;
      tokens.set(`tok-${id}`, id);
      return res(200, { token: `tok-${id}`, user: { id } });
    }
    if (path === "/api/users") return res(200, { id: `id-${body["username"]}` });
    if (path === "/api/teams") {
      const id = next("team");
      teams.set(id, { name: "seeded", members: new Map([[who, "team-owner"]]), removed: new Set() });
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
    const leaving = /^\/api\/teams\/([^/]+)\/users\/([^/]+)$/.exec(path);
    if (leaving && req.method === "DELETE") {
      const team = teams.get(leaving[1] as string);
      team?.members.delete(leaving[2] as string);
      team?.removed.add(leaving[2] as string);
      return res(200, {});
    }
    if (path === "/api/websites") return res(200, { id: next("site") });
    const teamId = /^\/api\/teams\/([^/]+)$/.exec(path)?.[1];
    return teamId === undefined ? res(404) : teamRoute(who, req, teamId);
  };
  return { client, calls, teams };
}

const TEAM_PATH = "/api/teams/{teamId}";

function teamRule(method: "GET" | "POST" | "DELETE", over: Partial<PolicyRule> = {}): PolicyRule {
  const actions = { GET: "view", POST: "update", DELETE: "delete" } as const;
  return {
    id: `${method} ${TEAM_PATH}`,
    method,
    path: TEAM_PATH,
    resource: "team",
    action: actions[method],
    routeFile: "src/app/api/teams/[teamId]/route.ts",
    expect: { owner: "allow", collaborator: method === "GET" ? "allow" : "deny", hostile: "deny" },
    exMember: true,
    ...over,
  };
}

const CREDENTIALS = { adminUser: "admin", adminPassword: "umami" };

let ledger: Ledger;
let dir: string;
beforeEach(() => {
  ledger = openLedger(":memory:");
  dir = mkdtempSync(join(tmpdir(), "cc-ex-member-"));
});
afterEach(() => {
  ledger.close();
  rmSync(dir, { recursive: true, force: true });
});

async function setup(shape: Shape) {
  const fake = teamUmami(shape);
  const seed = () => seedIdentities(fake.client, { ...CREDENTIALS, exMember: true });
  const ctx: ProbeContext = { client: fake.client, ledger, reseed: seed, ...(await seed()) };
  return { fake, ctx };
}

const exMemberResult = async (shape: Shape, method: "GET" | "POST" | "DELETE" = "POST") => {
  const { ctx } = await setup(shape);
  const outcome = await probeRule(teamRule(method), ctx);
  return outcome.results.find((r) => r.identity === "ex-member");
};

describe("seeding the ex-member identity", () => {
  it("makes a manager, logs in, reads the team with that token, and only then removes it", async () => {
    const { fake, ctx } = await setup("enforced");
    const user = ctx.identities["ex-member"]!;
    const teamId = ctx.resources.team.id;
    const about = fake.calls.filter((c) => JSON.stringify([c.path, c.body]).includes(user.username) || c.token === user.token || c.path.endsWith(user.id));
    expect(about.map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /api/users",
      `POST /api/teams/${teamId}/users`,
      "POST /api/auth/login",
      `GET /api/teams/${teamId}`,
      `DELETE /api/teams/${teamId}/users/${user.id}`,
    ]);
    expect(about[0]?.body).toMatchObject({ role: "user" });
    expect(about[1]?.body).toEqual({ userId: user.id, role: "team-manager" });
    expect(about[3]?.who).toBe(user.id);
    expect(about[4]?.who).toBe("admin");
    expect(user.token).toBe(`tok-${user.id}`);
    expect(fake.teams.get(teamId)?.members.has(user.id)).toBe(false);
  });

  it("seeds nothing extra unless asked", async () => {
    const fake = teamUmami("enforced");
    const { identities } = await seedIdentities(fake.client, CREDENTIALS);
    expect(identities).not.toHaveProperty("ex-member");
    expect(fake.calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("fails loudly when the membership was never real", async () => {
    const fake = teamUmami("blind");
    await expect(seedIdentities(fake.client, { ...CREDENTIALS, exMember: true })).rejects.toThrow(
      'seed step "read team as ex-member" failed with status 401',
    );
  });
});

describe("ex-member probe", () => {
  it.each(["GET", "POST", "DELETE"] as const)("passes a refused %s and runs before the owner", async (method) => {
    const { ctx } = await setup("enforced");
    const outcome = await probeRule(teamRule(method), ctx);
    expect(outcome.verdict).toBe("pass");
    expect(outcome.results.map((r) => `${r.identity}=${r.status}`)).toEqual([
      "hostile=401",
      "ex-member=401",
      `collaborator=${method === "GET" ? 200 : 401}`,
      "owner=200",
    ]);
  });

  it("breaches a read that still answers 2xx", async () => {
    const outcome = await probeRule(teamRule("GET"), (await setup("stale")).ctx);
    expect(outcome.verdict).toBe("breach");
    expect(outcome.results.find((r) => r.identity === "ex-member")).toMatchObject({
      status: 200,
      verdict: "breach",
      reason: "ex_member_allowed",
    });
  });

  it.each(["POST", "DELETE"] as const)("breaches an applied %s and reseeds for the owner", async (method) => {
    const { ctx } = await setup("stale");
    const outcome = await probeRule(teamRule(method), ctx);
    expect(outcome.verdict).toBe("breach");
    expect(outcome.results.map((r) => `${r.identity}=${r.status}:${r.verdict}`)).toEqual([
      "hostile=401:pass",
      "ex-member=200:breach",
      "collaborator=401:pass",
      "owner=200:pass",
    ]);
    expect(outcome.results[1]?.reason).toBe("ex_member_allowed");
  });

  it("does not call an empty no-op answer a breach", async () => {
    expect(await exMemberResult("noop")).toMatchObject({ status: 200, verdict: "pass", reason: "scoped_noop" });
  });

  it("breaches a 2xx that says something was done, even if the name is unchanged", async () => {
    expect(await exMemberResult("claims", "DELETE")).toMatchObject({ verdict: "breach", reason: "ex_member_allowed" });
  });

  it("breaches a refusal that changed the team object anyway", async () => {
    expect(await exMemberResult("sneaky")).toMatchObject({ status: 401, verdict: "breach", reason: "state_changed" });
  });

  it("skips rather than send the probe without a token when the identity was not seeded", async () => {
    const fake = teamUmami("stale");
    const seeded = await seedIdentities(fake.client, CREDENTIALS);
    const outcome = await probeRule(teamRule("POST"), { client: fake.client, ledger, ...seeded });
    expect(outcome).toMatchObject({ verdict: "skipped", results: [], reason: "no ex-member identity was seeded" });
  });

  it("is seeded by the crew prober for a marked rule, also after an unmarked one cached a seed", async () => {
    const fake = teamUmami("stale");
    const asked: boolean[] = [];
    const prober = createCrewProber({
      client: fake.client,
      ledger,
      seed: ({ viewOnly, exMember }) => {
        asked.push(exMember);
        return seedIdentities(fake.client, { ...CREDENTIALS, viewOnly, exMember });
      },
    });
    const { exMember: _exMember, ...unmarked } = teamRule("GET", { id: "GET x" });
    await prober.probe(unmarked, "before", {});
    const outcome = await prober.probe(teamRule("DELETE"), "before", {});
    expect(outcome.verdict).toBe("breach");
    // The first seed, the marked rule's own seed and the reseed after its breach.
    expect(asked).toEqual([false, true, true]);
  });
});

describe("ex-member in the evidence", () => {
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
      client: teamUmami("stale").client,
      ledger,
      jsonPath,
      log: (line) => lines.push(line),
    });

    expect(lines).toContain(
      `breach POST ${TEAM_PATH} hostile=401 ex-member=200(ex_member_allowed) collaborator=401 owner=200`,
    );
    const { probes } = JSON.parse(readFileSync(jsonPath, "utf8")) as { probes: ProbeEvidence[] };
    expect(probes[1]).toMatchObject({ identity: "ex-member", expect: "deny", reason: "ex_member_allowed" });

    const events = ledger.list().map((e) => e.event);
    expect(distinctBreaches(events, new Set()).join("\n")).toContain("as ex-member: status 200 (ex_member_allowed)");
    expect(distinctBreaches(events, new Set([`ex-member:${rule.id}`]))[0]).toMatch(/\(stub\)$/);

    const results = summary.outcomes[0]!.results;
    const prompt = buildPrompt(rule, "fix", results);
    expect(prompt).toContain("ex-member: HTTP 200 (expected deny, breach: ex_member_allowed)");
    expect(prompt).toContain("removed from it");
    expect(prompt).toContain("never a cached permission");
    expect(renderAttackReplayCard({ method: "post", path: TEAM_PATH, evidence: results })).toContain(
      "| Ex-member / Removed Manager | team object | deny | HTTP 200 | breach |",
    );
  });

  it("explains ex-member only when it was the breach", () => {
    const rule = teamRule("POST");
    const evidence = (identity: "hostile" | "ex-member") => [
      { identity, expect: "deny" as const, status: 200, verdict: "breach" as const },
    ];
    expect(buildPrompt(rule, "fix", evidence("hostile"))).not.toContain("never a cached permission");
    expect(buildPrompt(rule, "fix", evidence("ex-member"))).toContain("never a cached permission");
  });
});

describe("ex-member test prompt", () => {
  const rule = teamRule("DELETE");

  it("asks for a member first, then the removal, and nothing like it for other aspects", () => {
    const prompt = buildPrompt(rule, "test", [], [], "ex-member");
    expect(prompt).toContain("If there is one, add nothing and say so.");
    expect(prompt).toContain("Edit files under `tests/` only.");
    expect(prompt).toContain(EX_MEMBER_SETUP);
    expect(prompt).toContain("adds it to a team as `team-manager`, logs it in, FIRST asserts a 2xx");
    expect(prompt).toContain("THEN removes it from the team");
    expect(prompt).toContain("A denial without the earlier 2xx pins nothing");
    expect(denialOf(rule, "ex-member").what).toBe("ex-member denial");
    for (const aspect of ["hostile", "swap", "view-only"] as const) {
      expect(buildPrompt(rule, "test", [], [], aspect)).not.toContain("THEN removes it from the team");
    }
  });

  it("counts an existing test only if its title says the user was removed from the team", () => {
    const prompt = buildPrompt(rule, "test", [], [], "ex-member");
    expect(prompt).toContain("An existing ex-member test counts only if its title contains the words `removed from the team`.");
    expect(prompt).toContain(
      "Any other ex-member test for this operation stays exactly as it is, and the right one is added next to it under a new title that contains the words `removed from the team`.",
    );
    for (const aspect of ["hostile", "swap", "view-only"] as const) {
      expect(buildPrompt(rule, "test", [], [], aspect)).not.toContain("`removed from the team`");
    }
  });
});
