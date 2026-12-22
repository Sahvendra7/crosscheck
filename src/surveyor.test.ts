import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLedger, type Ledger } from "./ledger.js";
import {
  actionFor,
  buildPolicy,
  fixGroupFor,
  isPublicOperation,
  loadPolicy,
  openUnitQueue,
  parseRoleTable,
  queueUnits,
  routeFileFor,
  sha256,
  surveyFiles,
  surveyOperations,
  surveyTarget,
  writePolicy,
  type OpenApiSpec,
  type PolicyRule,
  type SurveyedOperation,
} from "./surveyor.js";

// Parses the full fixture spec and writes to disk: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const SPEC = "fixtures/umami/openapi.json";
const CONSTANTS = "fixtures/umami/constants.ts";

const specText = readFileSync(SPEC, "utf8");
const spec = JSON.parse(specText) as OpenApiSpec;
const constantsText = readFileSync(CONSTANTS, "utf8");
const roles = parseRoleTable(constantsText);

describe("surveyOperations", () => {
  it("finds exactly 147 id-bearing operations on the fixture", () => {
    expect(surveyOperations(spec)).toHaveLength(147);
  });

  it("maps resource, action and route file", () => {
    const ops = surveyOperations(spec);
    const find = (m: string, p: string) => ops.find((o) => o.method === m && o.path === p);
    const get = find("GET", "/api/websites/{websiteId}");
    expect(get).toMatchObject({
      resource: "website",
      action: "view",
      source: "src/app/api/websites/[websiteId]/contract.ts",
      routeFile: "src/app/api/websites/[websiteId]/route.ts",
    });
    expect(find("POST", "/api/websites/{websiteId}")?.action).toBe("update");
    expect(find("DELETE", "/api/websites/{websiteId}")?.action).toBe("delete");
    expect(find("DELETE", "/api/me/api-keys/{keyId}")).toMatchObject({
      resource: "apiKey",
      routeFile: "src/app/api/me/api-keys/[keyId]/route.ts",
    });
    expect(find("GET", "/api/share/id/{shareId}")?.resource).toBe("share");
    expect(find("GET", "/api/teams/{teamId}/users/{userId}")?.resource).toBe("team");
  });

  it("covers every known resource kind and never yields unknown ones on the fixture", () => {
    const kinds = new Set(surveyOperations(spec).map((o) => o.resource));
    expect([...kinds].sort()).toEqual(
      ["apiKey", "board", "link", "pixel", "share", "team", "user", "website"].sort(),
    );
  });

  it("uses the first id param, skips non-id paths and unsupported methods", () => {
    const ops = surveyOperations({
      paths: {
        "/a": { get: {} },
        "/b/{userId}/{teamId}": { put: { "x-umami-source": "src/b/contract.ts" }, options: {}, parameters: undefined },
        "/c/{pixelId}": undefined,
      },
    });
    expect(ops).toEqual([
      {
        method: "PUT",
        path: "/b/{userId}/{teamId}",
        source: "src/b/contract.ts",
        routeFile: "src/b/route.ts",
        resource: "user",
        action: "update",
      },
    ]);
    expect(surveyOperations({})).toEqual([]);
  });

  it("helpers", () => {
    expect(actionFor("PATCH")).toBe("update");
    expect(actionFor("GET")).toBe("view");
    expect(routeFileFor("contract.ts")).toBe("route.ts");
  });
});

describe("parseRoleTable", () => {
  it("resolves ROLES and PERMISSIONS keys to their values", () => {
    expect(roles["admin"]).toEqual(["all"]);
    expect(roles["team-member"]).toContain("website:update");
    expect(roles["team-member"]).toContain("website:delete");
    expect(roles["team-view-only"]).toEqual([]);
    expect(roles["view-only"]).toEqual([]);
    expect(Object.keys(roles).sort()).toEqual(
      ["admin", "team-manager", "team-member", "team-owner", "team-view-only", "user", "view-only"].sort(),
    );
  });

  it("reads `key: 'value'` pairs in either quote style, keeping spaces and skipping other entries", () => {
    const source = [
      "export const ROLES = { count: 3, empty: '', user\n    :\n    \"plain user\" , admin:'admin' } as const;",
      'export const PERMISSIONS = { bare, a: "a:b", b : \' b c \' } as const;',
      "export const ROLE_PERMISSIONS = { [ROLES.user]: [PERMISSIONS.a, PERMISSIONS.b], [ROLES.admin]: [] } as const;",
    ].join("\n");
    expect(parseRoleTable(source)).toEqual({ "plain user": ["a:b", " b c "], admin: [] });
    for (const key of ["count", "empty"]) {
      expect(() => parseRoleTable(source.replace("[ROLES.admin]", `[ROLES.${key}]`))).toThrow(/unknown role/);
    }
  });

  it("throws on missing tables or unknown keys", () => {
    expect(() => parseRoleTable("export const X = {}")).toThrow(/lacks/);
    const head = "export const ROLES = { user: 'user' } as const;\nexport const PERMISSIONS = { a: 'a:b' } as const;\n";
    expect(() => parseRoleTable(`${head}export const ROLE_PERMISSIONS = { [ROLES.nope]: [] } as const;`)).toThrow(
      /unknown role/,
    );
    expect(() =>
      parseRoleTable(`${head}export const ROLE_PERMISSIONS = { [ROLES.user]: [PERMISSIONS.zz] } as const;`),
    ).toThrow(/unknown permission/);
    expect(parseRoleTable(`${head}export const ROLE_PERMISSIONS = { [ROLES.user]: [PERMISSIONS.a] }`)).toEqual({
      user: ["a:b"],
    });
  });
});

const op = (over: Partial<SurveyedOperation>): SurveyedOperation => ({
  method: "GET",
  path: "/api/websites/{websiteId}",
  source: "src/app/api/websites/[websiteId]/contract.ts",
  routeFile: "src/app/api/websites/[websiteId]/route.ts",
  resource: "website",
  action: "view",
  ...over,
});

describe("buildPolicy", () => {
  const rule = (o: SurveyedOperation) => buildPolicy([o], roles).rules[0]!;

  it("allows owner and collaborator view, denies hostile", () => {
    expect(rule(op({})).expect).toEqual({ owner: "allow", collaborator: "allow", hostile: "deny" });
  });

  it("collaborator update/delete follows the team-member permission", () => {
    expect(rule(op({ method: "POST", action: "update" })).expect.collaborator).toBe("allow");
    expect(rule(op({ method: "DELETE", action: "delete" })).expect.collaborator).toBe("allow");
    const team = op({ path: "/api/teams/{teamId}", resource: "team", method: "POST", action: "update" });
    expect(rule(team).expect).toEqual({ owner: "allow", collaborator: "deny", hostile: "deny" });
    expect(rule({ ...team, method: "DELETE", action: "delete" }).expect.collaborator).toBe("deny");
  });

  it("honours the `all` permission and role overrides", () => {
    const table = { user: ["website:update"], "team-member": ["all"] };
    expect(buildPolicy([op({ action: "update", method: "POST" })], table).rules[0]!.expect.collaborator).toBe(
      "allow",
    );
    const noMember = { user: ["all"] };
    expect(buildPolicy([op({ action: "update", method: "POST" })], noMember).rules[0]!.expect.collaborator).toBe(
      "deny",
    );
    expect(buildPolicy([op({ action: "update", method: "POST" })], {}).rules[0]!.class).toBe("escalate");
  });

  it("collaborator is deny on user-scoped resources and on non-team-ownable kinds", () => {
    const user = op({ path: "/api/users/{userId}", resource: "user", routeFile: "src/app/api/users/[userId]/route.ts" });
    expect(rule(user).expect).toEqual({ owner: "allow", collaborator: "deny", hostile: "deny" });
    expect(rule({ ...user, path: "/api/users/{userId}/teams" }).expect.collaborator).toBe("deny");
    expect(rule(op({ resource: "share" })).expect.collaborator).toBe("deny");
    expect(rule(op({ resource: "apiKey" })).expect.collaborator).toBe("deny");
    for (const resource of ["website", "link", "pixel", "board", "team"]) {
      expect(rule(op({ resource })).expect.collaborator).toBe("allow");
    }
  });

  const share = (over: Partial<SurveyedOperation> = {}) =>
    op({ path: "/api/share/id/{shareId}", resource: "share", ...over });

  it("a share inherits website-level expectations from its entity", () => {
    const actions = [
      ["GET", "view"],
      ["POST", "update"],
      ["DELETE", "delete"],
    ] as const;
    for (const [method, action] of actions) {
      expect(rule(share({ method, action }))).toMatchObject({
        resource: "share",
        class: "owner",
        inheritsFrom: "entity",
        expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
      });
    }
  });

  it("a share's writes follow the website permissions of each role", () => {
    const table = { user: ["website:update", "website:delete"], "team-member": ["website:update"] };
    const build = (o: SurveyedOperation) => buildPolicy([o], table).rules[0]!;
    expect(build(share({ method: "POST", action: "update" })).expect.collaborator).toBe("allow");
    expect(build(share({ method: "DELETE", action: "delete" })).expect.collaborator).toBe("deny");
    expect(buildPolicy([share({ method: "POST", action: "update" })], {}).rules[0]).toMatchObject({
      class: "escalate",
      inheritsFrom: "entity",
      reason: "no declared permission for user to update website",
    });
  });

  it("does not inherit when the path names another object id, or for other resources", () => {
    const mixed = rule(share({ path: "/api/share/{shareId}/users/{userId}" }));
    expect(mixed.expect.collaborator).toBe("deny");
    expect(mixed.inheritsFrom).toBeUndefined();
    expect(rule(op({})).inheritsFrom).toBeUndefined();
  });

  it("changes only the three share rules on the fixture", () => {
    const rules = surveyTarget(specText, constantsText).rules;
    const inherited = rules.filter((r) => r.inheritsFrom !== undefined);
    expect(inherited.map((r) => r.id).sort()).toEqual([
      "DELETE /api/share/id/{shareId}",
      "GET /api/share/id/{shareId}",
      "POST /api/share/id/{shareId}",
    ]);
    for (const r of inherited) {
      expect(r.inheritsFrom).toBe("entity");
      expect(r.expect).toEqual({ owner: "allow", collaborator: "allow", hostile: "deny" });
    }
    // Everything else keeps the counts it had before shares inherited (127/15/4/1, 118 allows).
    const others = rules.filter((r) => r.inheritsFrom === undefined);
    const counts: Record<string, number> = {};
    for (const r of others) counts[r.class as string] = (counts[r.class as string] ?? 0) + 1;
    expect(counts).toEqual({ owner: 126, escalate: 13, admin: 4, public: 1 });
    expect(others.filter((r) => r.class === "owner" && r.expect.collaborator === "allow")).toHaveLength(118);
  });

  it("owner writes follow the role table: website and team allow, user deletion escalates", () => {
    const web = op({ method: "DELETE", action: "delete" });
    expect(rule(web).expect.owner).toBe("allow");
    expect(rule({ ...web, method: "POST", action: "update" }).expect.owner).toBe("allow");
    const team = op({ path: "/api/teams/{teamId}", resource: "team", method: "DELETE", action: "delete" });
    expect(rule(team).expect.owner).toBe("allow");
    expect(rule({ ...team, method: "POST", action: "update" }).expect.owner).toBe("allow");
    // team writes resolve through team-owner, not the plain user role
    expect(buildPolicy([team], { user: ["all"] }).rules[0]!.class).toBe("escalate");
    expect(buildPolicy([team], { "team-owner": ["team:delete"] }).rules[0]!.expect.owner).toBe("allow");

    const del = rule(op({ method: "DELETE", path: "/api/users/{userId}", resource: "user", action: "delete" }));
    expect(del).toMatchObject({
      id: "DELETE /api/users/{userId}",
      class: "escalate",
      expect: { owner: "escalate", collaborator: "escalate", hostile: "escalate" },
      reason: "no declared permission for user to delete user",
    });
    // views are never gated by the role table
    expect(buildPolicy([op({ resource: "user" })], {}).rules[0]!.expect.owner).toBe("allow");
  });

  it("fixture policy counts: 147 rules = 129 owner + 13 escalate + 4 admin + 1 public", () => {
    const policy = surveyTarget(specText, constantsText);
    const counts: Record<string, number> = {};
    for (const r of policy.rules) counts[r.class as string] = (counts[r.class as string] ?? 0) + 1;
    expect(counts).toEqual({ owner: 129, escalate: 13, admin: 4, public: 1 });
    expect(policy.rules.find((r) => r.id === "DELETE /api/users/{userId}")?.class).toBe("escalate");
    expect(policy.rules.find((r) => r.id === "DELETE /api/websites/{websiteId}")?.expect.owner).toBe("allow");
    expect(policy.rules.find((r) => r.id === "DELETE /api/teams/{teamId}")?.expect.owner).toBe("allow");
    expect(policy.rules.find((r) => r.id === "POST /api/teams/{teamId}")?.expect.owner).toBe("allow");
    const userRules = policy.rules.filter((r) => r.resource === "user" && r.class === "owner");
    expect(userRules.every((r) => r.expect.collaborator === "deny")).toBe(true);
    expect(policy.rules.filter((r) => r.class === "owner" && r.expect.collaborator === "allow")).toHaveLength(121);
  });

  it("applies an override and records its reason and evidence", () => {
    const override = { ruleId: "GET /api/websites/{websiteId}", expect: { collaborator: "deny" as const }, reason: "why", evidence: "r.ts:1" };
    const [r] = buildPolicy([op({})], roles, undefined, [override]).rules;
    expect(r!.expect).toEqual({ owner: "allow", collaborator: "deny", hostile: "deny" });
    expect(r!.override).toEqual({ reason: "why", evidence: "r.ts:1" });
  });

  it("throws on an override for a rule that does not exist", () => {
    const override = { ruleId: "GET /nope", expect: {}, reason: "why", evidence: "r.ts:1" };
    expect(() => buildPolicy([op({})], roles, undefined, [override])).toThrow(/unknown rule id: GET \/nope/);
  });

  it("loads the fixture's overrides next to the spec, and they are part of the hashed policy", () => {
    const policy = surveyFiles(SPEC, CONSTANTS);
    const find = (id: string) => policy.rules.find((r) => r.id === id);
    const view = find("GET /api/teams/{teamId}/users/{userId}");
    expect(view?.expect).toEqual({ owner: "allow", collaborator: "deny", hostile: "deny" });
    expect(view?.override?.evidence).toBe("src/app/api/teams/[teamId]/users/[userId]/route.ts:21");
    const remove = find("DELETE /api/teams/{teamId}/users/{userId}");
    expect(remove?.expect).toEqual({ owner: "allow", collaborator: "n/a", hostile: "deny" });
    expect(remove?.override?.evidence).toBe("src/permissions/team.ts:101");
    const transfer = find("POST /api/websites/{websiteId}/transfer");
    expect(transfer?.expect).toEqual({ owner: "allow", collaborator: "deny", hostile: "deny" });
    expect(transfer?.override?.evidence).toBe("src/permissions/website.ts:278");
    expect(policy.rules.filter((r) => r.override)).toHaveLength(3);
    expect(surveyTarget(specText, constantsText).rules.some((r) => r.override)).toBe(false);
  });

  it("treats admin paths as n/a, deny, deny", () => {
    const r = rule(op({ path: "/api/admin/users/{userId}/2fa", resource: "user", method: "POST", action: "update" }));
    expect(r.expect).toEqual({ owner: "n/a", collaborator: "deny", hostile: "deny" });
  });

  it("escalates unknown resources and missing sources with a reason", () => {
    const a = rule(op({ path: "/x/{issueId}", resource: "unknown:issueId" }));
    expect(a.expect).toEqual({ owner: "escalate", collaborator: "escalate", hostile: "escalate" });
    expect(a.reason).toMatch(/issueId/);
    const b = rule(op({ source: "", routeFile: "" }));
    expect(b.expect.owner).toBe("escalate");
    expect(b.reason).toMatch(/x-umami-source/);
  });

  it("never lets hostile be anything but deny on the fixture, one rule per op", () => {
    const policy = surveyTarget(specText, constantsText);
    expect(policy.rules).toHaveLength(147);
    expect(
      policy.rules.filter((r) => r.expect.hostile !== "deny" && r.class !== "escalate").map((r) => r.id),
    ).toEqual(["GET /api/websites/{websiteId}/recorder"]);
    expect(policy.rules.filter((r) => r.expect.owner === "escalate")).toHaveLength(13);
    expect(new Set(policy.rules.map((r) => r.id)).size).toBe(147);
    expect(policy.generatedFrom.spec).toBe(sha256(specText));
    expect(policy.version).toBe(1);
  });

  it("classes the recorder operation public and exactly one fixture rule public", () => {
    const policy = surveyTarget(specText, constantsText);
    const publics = policy.rules.filter((r) => r.class === "public");
    expect(publics).toHaveLength(1);
    expect(publics[0]).toMatchObject({
      id: "GET /api/websites/{websiteId}/recorder",
      expect: { owner: "public", collaborator: "public", hostile: "public" },
      operationRef: { path: "/api/websites/{websiteId}/recorder", method: "GET" },
    });
    expect(policy.rules.every((r) => r.operationRef !== undefined)).toBe(true);
    expect(policy.rules.every((r) => r.class !== undefined)).toBe(true);
    expect(new Set(policy.rules.map((r) => r.class))).toEqual(new Set(["public", "owner", "admin", "escalate"]));
  });

  it("detects public operations by empty security or the collect audience", () => {
    expect(isPublicOperation(undefined)).toBe(false);
    expect(isPublicOperation({})).toBe(false);
    expect(isPublicOperation({ security: [{ bearerAuth: [] }] })).toBe(false);
    expect(isPublicOperation({ security: [] })).toBe(true);
    expect(isPublicOperation({ "x-umami-audience": "collect" })).toBe(true);
    expect(isPublicOperation({ "x-umami-audience": "public" })).toBe(false);
    const ops = surveyOperations({
      paths: { "/a/{websiteId}": {
          get: { security: [], "x-umami-source": "src/a/contract.ts" },
          post: { security: [{ bearerAuth: [] }], "x-umami-source": "src/a/contract.ts" },
        } },
    });
    expect(ops.map((o) => o.public)).toEqual([true, undefined]);
    expect(buildPolicy(ops, roles).rules.map((r) => r.class)).toEqual(["public", "owner"]);
  });

  it("classes admin and escalated rules", () => {
    const admin = rule(op({ path: "/api/admin/users/{userId}", resource: "user" }));
    expect(admin.class).toBe("admin");
    expect(rule(op({ resource: "unknown:issueId" })).class).toBe("escalate");
    expect(rule(op({})).class).toBe("owner");
  });

  it("defaults generatedFrom when not given", () => {
    expect(buildPolicy([], roles).generatedFrom.roles).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("policy file", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-surveyor-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes sorted 2-space JSON and round-trips under the hash lock", () => {
    const policy = surveyFiles(SPEC, CONSTANTS);
    const path = join(dir, "policy.json");
    const sha = writePolicy(policy, path);
    const text = readFileSync(path, "utf8");
    expect(sha).toBe(sha256(text));
    expect(sha).toBe("08057f090755c5995500456ec68bf8718f1c16283e4471941f399d4c66961e19");
    expect(text.startsWith('{\n  "generatedFrom": {')).toBe(true);
    expect(text.indexOf('"generatedFrom"')).toBeLessThan(text.indexOf('"rules"'));
    expect(text.indexOf('"rules"')).toBeLessThan(text.indexOf('"version"'));
    expect(loadPolicy(path, sha)).toEqual(JSON.parse(JSON.stringify(policy)));
    expect(writePolicy(policy, join(dir, "again.json"))).toBe(sha);
  });

  it("refuses a tampered file", () => {
    const path = join(dir, "policy.json");
    const sha = writePolicy(surveyFiles(SPEC, CONSTANTS), path);
    writeFileSync(path, readFileSync(path, "utf8").replace('"hostile": "deny"', '"hostile": "allow"'));
    expect(() => loadPolicy(path, sha)).toThrow(/hash mismatch/);
  });
});

describe("fixGroupFor", () => {
  it("maps each resource to its permission file", () => {
    for (const r of ["website", "team", "user", "board", "link", "pixel", "share", "apiKey"]) {
      expect(fixGroupFor({ resource: r })).toBe(`src/permissions/${r}.ts`);
    }
  });
});

describe("viewOnly marks", () => {
  const marked = (rules: ReturnType<typeof surveyTarget>["rules"]) => rules.filter((r) => r.viewOnly).map((r) => r.id);
  const survey = () => surveyFiles(SPEC, CONSTANTS, { viewOnly: true });

  it("are off unless asked for", () => {
    expect(marked(surveyFiles(SPEC, CONSTANTS).rules)).toEqual([]);
  });

  it("are exactly the owner-class writes a team role could allow, and change nothing else", () => {
    const { rules } = survey();
    for (const r of rules) {
      const teamCould = r.expect.collaborator === "allow" || r.resource === "team";
      expect(r.viewOnly).toBe(r.class === "owner" && r.action !== "view" && teamCould ? true : undefined);
    }
    expect(marked(rules)).toEqual(
      expect.arrayContaining([
        "POST /api/websites/{websiteId}",
        "DELETE /api/websites/{websiteId}",
        "POST /api/teams/{teamId}",
        "DELETE /api/teams/{teamId}/users/{userId}",
        "DELETE /api/share/id/{shareId}",
      ]),
    );
    expect(rules.map(({ viewOnly: _viewOnly, ...rest }) => rest)).toEqual(surveyFiles(SPEC, CONSTANTS).rules);
  });

  it("follow ROLE_PERMISSIONS: a view-only role holding the permission is not probed", () => {
    const site = op({ method: "DELETE", action: "delete" });
    const table = { user: ["website:delete"], "team-member": ["website:delete"] };
    const build = (viewOnlyRole: Record<string, string[]>) =>
      buildPolicy([site], { ...table, ...viewOnlyRole }, undefined, [], { viewOnly: true }).rules[0]!.viewOnly;
    expect(build({ "view-only": [] })).toBe(true);
    expect(build({ "view-only": ["website:delete"] })).toBeUndefined();
    expect(build({ "view-only": ["all"] })).toBeUndefined();
    // No such role in the target: nobody to probe as.
    expect(build({})).toBeUndefined();
  });
});

describe("exMember marks", () => {
  const marked = (rules: ReturnType<typeof surveyTarget>["rules"]) => rules.filter((r) => r.exMember).map((r) => r.id);
  const survey = () => surveyFiles(SPEC, CONSTANTS, { exMember: true });

  it("are off unless asked for", () => {
    expect(marked(surveyFiles(SPEC, CONSTANTS).rules)).toEqual([]);
    expect(marked(surveyFiles(SPEC, CONSTANTS, { viewOnly: true }).rules)).toEqual([]);
  });

  it("are the owner-class rules a team role grants, reads and writes, and change nothing else", () => {
    const { rules } = survey();
    for (const r of rules) {
      const e = r.expect;
      const teamRole = e.collaborator === "allow" || (r.resource === "team" && e.collaborator !== "n/a");
      expect(r.exMember).toBe(r.class === "owner" && e.hostile === "deny" && teamRole ? true : undefined);
    }
    expect(marked(rules)).toEqual(
      expect.arrayContaining([
        "GET /api/websites/{websiteId}",
        "DELETE /api/websites/{websiteId}",
        "GET /api/teams/{teamId}",
        "POST /api/teams/{teamId}",
      ]),
    );
    expect(rules.every((r) => r.class === "owner" || r.exMember === undefined)).toBe(true);
    expect(rules.map(({ exMember: _exMember, ...rest }) => rest)).toEqual(surveyFiles(SPEC, CONSTANTS).rules);
  });

  it("never marks an escalated or public rule, nor one the collaborator has no part in", () => {
    const site = op({ method: "GET", action: "view" });
    const build = (expect: PolicyRule["expect"]) =>
      buildPolicy([site], {}, undefined, [{ ruleId: "GET /api/websites/{websiteId}", expect, reason: "r", evidence: "e" }], {
        exMember: true,
      }).rules[0]!.exMember;
    expect(build({ owner: "allow", collaborator: "allow", hostile: "deny" })).toBe(true);
    expect(build({ owner: "escalate", collaborator: "allow", hostile: "deny" })).toBeUndefined();
    expect(build({ owner: "allow", collaborator: "allow", hostile: "allow" })).toBeUndefined();
    const publicRule = buildPolicy([op({ public: true })], {}, undefined, [], { exMember: true }).rules[0]!;
    expect(publicRule.exMember).toBeUndefined();
    const team = op({ path: "/api/teams/{teamId}", resource: "team", method: "GET", action: "view" });
    const teamBuild = (collaborator: "n/a" | "deny") =>
      buildPolicy([team], {}, undefined, [{ ruleId: "GET /api/teams/{teamId}", expect: { collaborator }, reason: "r", evidence: "e" }], {
        exMember: true,
      }).rules[0]!.exMember;
    expect(teamBuild("deny")).toBe(true);
    expect(teamBuild("n/a")).toBeUndefined();
  });

  it("queues one ex-member unit per marked rule", () => {
    const policy = surveyTarget(specText, constantsText, [], { exMember: true });
    const queue = openUnitQueue(join(tmpdir(), `cc-ex-${process.pid}.db`));
    const ledger = openLedger(":memory:");
    try {
      const counts = queueUnits({ policy, ledger, queue, aspects: ["ex-member"] });
      expect(counts.queued).toBe(marked(policy.rules).length);
      expect(ledger.list({ type: "UNIT_QUEUED" })[0]?.event).toMatchObject({
        unitId: `ex-member:${marked(policy.rules)[0]}`,
        detail: { aspect: "ex-member" },
      });
    } finally {
      queue.close?.();
      ledger.close();
      rmSync(join(tmpdir(), `cc-ex-${process.pid}.db`), { force: true });
    }
  });
});

describe("queueUnits", () => {
  let dir: string;
  let ledger: Ledger;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-queue-"));
    ledger = openLedger(join(dir, "ledger.db"));
  });
  afterEach(() => {
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const fixedNow = () => new Date("2026-01-01T00:00:00.000Z");

  it("queues one unit per rule and dedups on re-run, even across queue reopen", () => {
    const policy = surveyTarget(specText, constantsText);
    const qPath = join(dir, "queue.db");
    const queue = openUnitQueue(qPath, () => 1000);
    const first = queueUnits({ policy, ledger, queue, now: fixedNow });
    expect(first).toEqual({ queued: 134, deduped: 0, escalated: 13 });
    expect(queue.size()).toBe(134);
    queue.close?.();

    const reopened = openUnitQueue(qPath);
    const second = queueUnits({ policy, ledger, queue: reopened, now: fixedNow });
    expect(second).toEqual({ queued: 0, deduped: 134, escalated: 13 });
    reopened.close?.();

    const events = ledger.list({ type: "UNIT_QUEUED" });
    expect(events).toHaveLength(134);
    const ruleIds = events.map((e) => (e.event as { detail?: { ruleId?: string } }).detail?.ruleId);
    expect(new Set(ruleIds)).toEqual(new Set(policy.rules.filter((r) => r.class !== "escalate").map((r) => r.id)));
    expect(events[0]!.event).toMatchObject({ at: "2026-01-01T00:00:00.000Z", detail: { kind: "test" } });
    expect(ledger.verifyChain().ok).toBe(true);
  });

  it("queues only the units named by `only` and counts the rest as skipped", () => {
    const policy = surveyTarget(specText, constantsText);
    const queue = openUnitQueue(join(dir, "queue.db"));
    const only = ["test:GET /api/websites/{websiteId}", "test:GET /api/teams/{teamId}"];
    expect(queueUnits({ policy, ledger, queue, only })).toEqual({ queued: 2, deduped: 0, escalated: 13, skipped: 132 });
    expect(queue.size()).toBe(2);
    const queued = ledger.list({ type: "UNIT_QUEUED" }).map((e) => (e.event as { unitId: string }).unitId);
    expect(queued.sort()).toEqual([...only].sort());
    queue.close?.();
  });

  it("queues one unit per marked rule and aspect, in the order the aspects were given", () => {
    const policy = surveyTarget(specText, constantsText, [], { viewOnly: true });
    const queue = openUnitQueue(join(dir, "queue.db"));
    const swaps = policy.rules.filter((r) => r.swap).map((r) => `swap:${r.id}`);
    const readOnly = policy.rules.filter((r) => r.viewOnly).map((r) => `view-only:${r.id}`);
    const counts = queueUnits({ policy, ledger, queue, aspects: ["view-only", "swap", "view-only"] });
    expect(counts).toEqual({ queued: readOnly.length + swaps.length, deduped: 0, escalated: 13 });
    const events = ledger.list({ type: "UNIT_QUEUED" }).map((e) => e.event);
    expect(events.map((e) => (e as { unitId: string }).unitId)).toEqual([...readOnly, ...swaps]);
    expect(events[0]).toMatchObject({ detail: { kind: "test", aspect: "view-only" } });
    const items = queue.list({ state: "queued" });
    expect(items.every((item) => item.kind === "test")).toBe(true);
    expect(new Set(items.map((item) => item.payload["aspect"]))).toEqual(new Set(["view-only", "swap"]));
    queue.close?.();
  });

  it("keeps --only working with aspect unit ids", () => {
    const policy = surveyTarget(specText, constantsText, [], { viewOnly: true });
    const queue = openUnitQueue(join(dir, "queue.db"));
    const only = ["view-only:DELETE /api/websites/{websiteId}"];
    expect(queueUnits({ policy, ledger, queue, only, aspects: ["view-only"] })).toMatchObject({ queued: 1 });
    expect(() => queueUnits({ policy, ledger, queue, only, aspects: ["swap"] })).toThrow(/matches no unit/);
    queue.close?.();
  });

  it("rejects an `only` id that matches no unit, queueing nothing", () => {
    const policy = buildPolicy(
      [op({}), op({ path: "/x/{issueId}", resource: "unknown:issueId" })],
      roles,
    );
    const [known, escalated] = policy.rules.map((r) => `test:${r.id}`) as [string, string];
    const queue = openUnitQueue(join(dir, "queue.db"));
    for (const bad of ["test:GET /nope", escalated]) {
      expect(() => queueUnits({ policy, ledger, queue, only: [known, bad] })).toThrow(`--only matches no unit: ${bad}`);
    }
    expect(queue.size()).toBe(0);
    expect(ledger.list({ type: "UNIT_QUEUED" })).toEqual([]);
    queue.close?.();
  });

  it("counts escalated rules without queueing them, and defaults the clock", () => {
    const policy = buildPolicy(
      [op({}), op({ path: "/x/{issueId}", resource: "unknown:issueId" })],
      roles,
    );
    const queue = openUnitQueue(join(dir, "queue.db"));
    expect(queueUnits({ policy, ledger, queue })).toEqual({ queued: 1, deduped: 0, escalated: 1 });
    expect(queue.size()).toBe(1);
    expect(ledger.list({ type: "UNIT_QUEUED" })).toHaveLength(1);
    queue.close?.();
  });
});
