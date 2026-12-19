import { randomBytes } from "node:crypto";
import { compareCodePoints } from "./compare.js";
import type { Ledger } from "./ledger.js";
import { buildProbeRequest, type ProbeOverrides } from "./probe-request.js";
import type { Decision, OpenApiOperation, OpenApiSpec, PolicyRule } from "./surveyor.js";

export interface HttpRequest {
  method: string;
  path: string;
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface HttpResponse {
  status: number;
  body: unknown;
}

export type HttpClient = (req: HttpRequest) => Promise<HttpResponse>;

/** Real HTTP client over Node's global `fetch`. `fetchImpl` is injectable for tests. */
export function createFetchClient(baseUrl: string, fetchImpl: typeof fetch = fetch): HttpClient {
  const base = baseUrl.replace(/\/+$/, "");
  return async ({ method, path, token, body, headers: extra }) => {
    const headers: Record<string, string> = { ...extra };
    if (token !== undefined) headers["Authorization"] = `Bearer ${token}`;
    const init: RequestInit = { method: method.toUpperCase(), headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await fetchImpl(`${base}${path}`, init);
    const text = await res.text();
    let parsed: unknown = null;
    if (text !== "") {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    return { status: res.status, body: parsed };
  };
}

export type IdentityName = "owner" | "collaborator" | "hostile";

export interface Identity {
  id: string;
  username: string;
  token: string;
}

export interface Identities {
  owner: Identity;
  collaborator: Identity;
  hostile: Identity;
}

export interface SeededSite {
  id: string;
  name: string;
}

export interface SeededTeam {
  id: string;
  name: string;
  accessCode: string;
}

/** Path parameters naming a child resource, seeded by `seedChildren`. */
export const CHILD_PARAMS = [
  "segmentId",
  "goalId",
  "funnelId",
  "annotationId",
  "linkId",
  "pixelId",
  "boardId",
  "shareId",
  "sessionId",
  "eventId",
  "issueId",
  "replayId",
] as const;

export type ChildParam = (typeof CHILD_PARAMS)[number];

/** `private` = the owner's own website and resources; `team` = the owner's team website and resources. */
export type ChildScope = "private" | "team";

export type Children = Record<ChildScope, Partial<Record<ChildParam, string>>>;

export interface SeedReportEntry {
  param: ChildParam;
  scope: ChildScope;
  status: number;
  id?: string;
  error?: string;
  /** The target simply has none (nothing failed): the rules keep the generic skip reason. */
  empty?: true;
}

export interface Resources {
  privateSite: SeededSite;
  teamSite: SeededSite;
  team: SeededTeam;
  /** A plain user who is NOT in the team, for "add a member" bodies; never a prober identity. */
  outsiderId?: string;
  children?: Children;
  seedReport?: SeedReportEntry[];
}

export interface SeedResult {
  identities: Identities;
  resources: Resources;
}

export interface SeedOptions {
  adminUser: string;
  adminPassword: string;
  /** Random byte source (defaults to `node:crypto` randomBytes). */
  random?: (size: number) => Uint8Array;
}

const is2xx = (status: number): boolean => status >= 200 && status < 300;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Take the first element of an array response, or the object itself. */
function firstObject(value: unknown, step: string): Record<string, unknown> {
  const item = Array.isArray(value) ? value[0] : value;
  const rec = asRecord(item);
  if (!rec) throw new Error(`seed step "${step}" returned no object`);
  return rec;
}

function stringField(rec: Record<string, unknown>, key: string, step: string): string {
  const v = rec[key];
  if (typeof v !== "string" || v === "") {
    throw new Error(`seed step "${step}" response lacks string field "${key}"`);
  }
  return v;
}

async function must(client: HttpClient, step: string, req: HttpRequest): Promise<unknown> {
  const res = await client(req);
  if (!is2xx(res.status)) throw new Error(`seed step "${step}" failed with status ${res.status}`);
  return res.body;
}

function hex(random: (size: number) => Uint8Array, size: number): string {
  return Buffer.from(random(size)).toString("hex");
}

export async function seedIdentities(
  client: HttpClient,
  { adminUser, adminPassword, random = randomBytes }: SeedOptions,
): Promise<SeedResult> {
  const login = async (step: string, username: string, password: string): Promise<{ token: string; id?: string }> => {
    const body = firstObject(
      await must(client, step, { method: "POST", path: "/api/auth/login", body: { username, password } }),
      step,
    );
    const user = asRecord(body["user"]);
    const id = typeof user?.["id"] === "string" ? user["id"] : undefined;
    return { token: stringField(body, "token", step), ...(id ? { id } : {}) };
  };

  const admin = await login("admin login", adminUser, adminPassword);

  const makeIdentity = async (label: IdentityName | "outsider"): Promise<Identity> => {
    const username = `cc-${label === "collaborator" ? "collab" : label}-${hex(random, 4)}`;
    const password = hex(random, 16);
    const created = firstObject(
      await must(client, `create ${label}`, {
        method: "POST",
        path: "/api/users",
        token: admin.token,
        body: { username, password, role: "user" },
      }),
      `create ${label}`,
    );
    const session = await login(`login ${label}`, username, password);
    const id = typeof created["id"] === "string" ? created["id"] : session.id;
    if (!id) throw new Error(`seed step "create ${label}" response lacks user id`);
    return { id, username, token: session.token };
  };

  const owner = await makeIdentity("owner");
  const collaborator = await makeIdentity("collaborator");
  const hostile = await makeIdentity("hostile");
  const { id: outsiderId } = await makeIdentity("outsider");

  const teamName = `cc-team-${hex(random, 4)}`;
  const teamRec = firstObject(
    await must(client, "create team", {
      method: "POST",
      path: "/api/teams",
      token: owner.token,
      body: { name: teamName },
    }),
    "create team",
  );
  const team: SeededTeam = {
    id: stringField(teamRec, "id", "create team"),
    name: teamName,
    accessCode: stringField(teamRec, "accessCode", "create team"),
  };

  await must(client, "join team", {
    method: "POST",
    path: "/api/teams/join",
    token: collaborator.token,
    body: { accessCode: team.accessCode },
  });

  const makeSite = async (label: string, teamId?: string): Promise<SeededSite> => {
    const suffix = hex(random, 4);
    const name = `cc-${label}-${suffix}`;
    const rec = firstObject(
      await must(client, `create ${label}`, {
        method: "POST",
        path: "/api/websites",
        token: owner.token,
        body: { name, domain: `${name}.example.test`, ...(teamId ? { teamId } : {}) },
      }),
      `create ${label}`,
    );
    return { id: stringField(rec, "id", `create ${label}`), name };
  };

  const privateSite = await makeSite("private-site");
  const teamSite = await makeSite("team-site", team.id);

  return {
    identities: { owner, collaborator, hostile },
    resources: { privateSite, teamSite, team, outsiderId },
  };
}

export type ProbeVerdict = "pass" | "breach" | "broken";
export type RuleVerdict = ProbeVerdict | "skipped";

export interface ProbeResult {
  identity: IdentityName;
  expect: "allow" | "deny" | "public";
  method: string;
  path: string;
  status: number;
  verdict: ProbeVerdict;
  reason?: string;
}

export interface RuleOutcome {
  ruleId: string;
  results: ProbeResult[];
  verdict: RuleVerdict;
  reason?: string;
}

export interface ProbeContext {
  client: HttpClient;
  ledger: Ledger;
  identities: Identities;
  resources: Resources;
  /**
   * Called after every write probe so probes cannot leak into each other. In real use it
   * must restore the seeded state (identities and resources) so later probes still work.
   */
  resetDb?: () => Promise<void>;
  now?: () => Date;
  /** The target's OpenAPI spec; rules with an `operationRef` get valid query/body from it. */
  spec?: OpenApiSpec;
  /** Per-operation query/body values the spec does not declare. */
  overrides?: ProbeOverrides;
}

/**
 * Strict oracle. `allow` passes only on 2xx. `deny` passes only on exactly 401/403/404.
 * Any 5xx (and a transport failure, status 0) is always `broken`. A 2xx on a deny is a breach.
 * `public` passes only on 2xx and is never a breach.
 */
export function judgeStatus(
  expect: "allow" | "deny" | "public",
  status: number,
): { verdict: ProbeVerdict; reason?: string } {
  if (status === 0) return { verdict: "broken", reason: "request_failed" };
  if (status >= 500) return { verdict: "broken", reason: "server_error" };
  if (expect === "public") {
    return is2xx(status) ? { verdict: "pass" } : { verdict: "broken", reason: "public_rejected" };
  }
  if (expect === "allow") {
    return is2xx(status) ? { verdict: "pass" } : { verdict: "broken", reason: "allow_rejected" };
  }
  if (is2xx(status)) return { verdict: "breach", reason: "deny_allowed" };
  if (status === 401 || status === 403 || status === 404) return { verdict: "pass" };
  return { verdict: "broken", reason: "unexpected_status" };
}

/** Hostile first and owner last, so an allowed owner write cannot hide state from deny probes. */
const PROBE_ORDER: readonly IdentityName[] = ["hostile", "collaborator", "owner"];

const SEEDED_PARAMS: readonly string[] = ["websiteId", "teamId", "userId", ...CHILD_PARAMS];

/** The collaborator only ever shares the team's resources. */
const scopeFor = (identity: IdentityName): ChildScope => (identity === "collaborator" ? "team" : "private");

/** Paths that act on a team membership. */
const TEAM_MEMBER_PATH = /^\/api\/teams\/\{teamId\}\/users\/\{userId\}(?:\/|$)/;

/**
 * The user `{userId}` names. On a team-membership path it is the collaborator, a plain member: the
 * team owner cannot modify or remove themself. Everywhere else it is the owner.
 */
function userIdFor(rulePath: string, identities: Identities): string {
  return TEAM_MEMBER_PATH.test(rulePath) ? identities.collaborator.id : identities.owner.id;
}

function idsFor(identity: IdentityName, rulePath: string, ctx: ProbeContext): Record<string, string> {
  const scope = scopeFor(identity);
  const site = scope === "team" ? ctx.resources.teamSite : ctx.resources.privateSite;
  return {
    ...ctx.resources.children?.[scope],
    websiteId: site.id,
    teamId: ctx.resources.team.id,
    userId: userIdFor(rulePath, ctx.identities),
    ...(ctx.resources.outsiderId ? { outsiderId: ctx.resources.outsiderId } : {}),
    // For bodies that require a unique slug; fresh with every reseed.
    slug: `cc-probe-${site.id}`,
  };
}

function substitute(path: string, ids: Record<string, string>): string {
  return path.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = SEEDED_PARAMS.includes(name) ? ids[name] : undefined;
    return value === undefined ? whole : encodeURIComponent(value);
  });
}

/** Greedy: ends at the last child parameter in the path. */
const CHILD_PATH = new RegExp(`^(.*\\{(?:${CHILD_PARAMS.join("|")})\\})`);

/**
 * The resource's own path: up to its child id if it has one (`.../goals/{goalId}/x` ->
 * `.../goals/{goalId}`), else up to the first id (`/api/websites/{websiteId}/x` -> the website).
 */
function resourcePathOf(path: string): string {
  const m = CHILD_PATH.exec(path) ?? /^(.*?\{\w*Id\})/.exec(path);
  return m ? (m[1] as string) : path;
}

function nameOf(body: unknown): string | undefined {
  const rec = asRecord(body);
  if (!rec) return undefined;
  if (typeof rec["name"] === "string") return rec["name"];
  if (typeof rec["username"] === "string") return rec["username"];
  return undefined;
}

interface Snapshot {
  name: string | undefined;
}

async function snapshot(client: HttpClient, token: string, path: string): Promise<Snapshot | null> {
  try {
    const res = await client({ method: "GET", path, token });
    return is2xx(res.status) ? { name: nameOf(res.body) } : null;
  } catch {
    return null;
  }
}

/** Read the resource back as its owner and compare with the pre-request snapshot. */
async function detectStateChange(
  client: HttpClient,
  token: string,
  path: string,
  before: Snapshot,
): Promise<{ verdict: ProbeVerdict; reason: string } | null> {
  let res: HttpResponse;
  try {
    res = await client({ method: "GET", path, token });
  } catch {
    return { verdict: "broken", reason: "readback_failed" };
  }
  if (res.status === 404 || res.status === 410) return { verdict: "breach", reason: "state_changed" };
  if (!is2xx(res.status)) return { verdict: "broken", reason: "readback_failed" };
  if (nameOf(res.body) !== before.name) return { verdict: "breach", reason: "state_changed" };
  return null;
}

function bodyFor(rule: PolicyRule): unknown {
  return rule.method.toUpperCase() === "DELETE" || rule.method.toUpperCase() === "GET"
    ? undefined
    : { name: "cc-probe-mutated" };
}

function operationFor(rule: PolicyRule, spec: OpenApiSpec | undefined): OpenApiOperation | undefined {
  if (!rule.operationRef || !spec) return undefined;
  return spec.paths?.[rule.operationRef.path]?.[rule.operationRef.method.toLowerCase()];
}

const WORST: Record<ProbeVerdict, number> = { pass: 0, breach: 1, broken: 2 };

function overrideFor(rule: PolicyRule, ctx: ProbeContext) {
  const ref = rule.operationRef;
  return ref ? ctx.overrides?.[`${ref.method.toUpperCase()} ${ref.path}`] : undefined;
}

/** Why the planned identities cannot fill the rule's path, or `undefined` if they all can. */
function missingIdsReason(rule: PolicyRule, planned: IdentityName[], ctx: ProbeContext): string | undefined {
  const missing = new Set<string>();
  const failed = new Set<string>();
  for (const id of planned) {
    for (const m of substitute(rule.path, idsFor(id, rule.path, ctx)).matchAll(/\{(\w+)\}/g)) {
      const param = m[1] as string;
      missing.add(param);
      const entry = ctx.resources.seedReport?.find((e) => e.param === param && e.scope === scopeFor(id));
      if (entry && entry.id === undefined && !entry.empty) failed.add(`${param} ${entry.status}`);
    }
  }
  if (failed.size > 0) return `seed_failed: ${[...failed].sort(compareCodePoints).join(", ")}`;
  if (missing.size === 0) return undefined;
  return `path needs ids the seed does not provide: ${[...missing].sort(compareCodePoints).join(", ")}`;
}

export async function probeRule(rule: PolicyRule, ctx: ProbeContext): Promise<RuleOutcome> {
  const skipped = (reason: string): RuleOutcome => ({
    ruleId: rule.id,
    results: [],
    verdict: "skipped",
    reason,
  });

  const decisions = rule.expect as Record<IdentityName, Decision>;
  if (PROBE_ORDER.some((id) => decisions[id] === "escalate")) return skipped("rule is escalated, not probeable");

  // A public rule is probed as the hostile identity only.
  // Identities expected to be DENIED go first and the owner LAST, so an allowed (destructive)
  // owner write cannot change what the deny probes see.
  const rank = (id: IdentityName): number => (id === "owner" ? 2 : decisions[id] === "deny" ? 0 : 1);
  const planned = PROBE_ORDER.filter(
    (id) => decisions[id] === "allow" || decisions[id] === "deny" || (decisions[id] === "public" && id === "hostile"),
  )
    .map((id, index) => ({ id, index }))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.index - b.index)
    .map((entry) => entry.id);
  if (planned.length === 0) return skipped("no identity has an allow or deny expectation");

  const unfilled = missingIdsReason(rule, planned, ctx);
  if (unfilled !== undefined) return skipped(unfilled);

  const now = ctx.now ?? (() => new Date());
  const isWrite = rule.action !== "view";
  const unitId = `test:${rule.id}`;
  const results: ProbeResult[] = [];
  const operation = operationFor(rule, ctx.spec);
  const override = overrideFor(rule, ctx);
  const buildOptions = {
    ...(isWrite ? { mutationName: "cc-probe-mutated" } : {}),
    ...(override ? { override } : {}),
  };

  for (const identity of planned) {
    const expect = decisions[identity] as "allow" | "deny" | "public";
    const ids = idsFor(identity, rule.path, ctx);
    const path = substitute(rule.path, ids);
    const ownPath = substitute(resourcePathOf(rule.path), ids);
    const ownerToken = ctx.identities.owner.token;

    const before = isWrite && expect === "deny" ? await snapshot(ctx.client, ownerToken, ownPath) : null;

    let status = 0;
    try {
      const built = operation
        ? buildProbeRequest(operation, ctx.spec?.components, ids, now(), buildOptions)
        : undefined;
      const body = built ? built.body : bodyFor(rule);
      const queryString = built ? new URLSearchParams(built.query).toString() : "";
      const res = await ctx.client({
        method: rule.method,
        path: queryString === "" ? path : `${path}?${queryString}`,
        token: ctx.identities[identity].token,
        ...(body !== undefined ? { body } : {}),
      });
      status = res.status;
    } catch {
      status = 0;
    }

    let { verdict, reason } = judgeStatus(expect, status);
    if (identity === "owner" && expect === "allow" && reason === "allow_rejected" && status >= 400 && status < 500) {
      reason = "owner_rejected_valid_request";
    }
    try {
      if (before && verdict === "pass") {
        const change = await detectStateChange(ctx.client, ownerToken, ownPath, before);
        if (change) ({ verdict, reason } = change);
      }
    } finally {
      if (isWrite && ctx.resetDb) await ctx.resetDb();
    }

    const result: ProbeResult = {
      identity,
      expect,
      method: rule.method,
      path,
      status,
      verdict,
      ...(reason ? { reason } : {}),
    };
    results.push(result);
    ctx.ledger.append({
      type: "PROBE_RESULT",
      at: now().toISOString(),
      unitId,
      verdict,
      detail: {
        ruleId: rule.id,
        identity,
        status,
        expect,
        method: rule.method,
        path,
        ...(reason ? { reason } : {}),
      },
    });
  }

  let worst: ProbeVerdict = "pass";
  for (const r of results) if (WORST[r.verdict] > WORST[worst]) worst = r.verdict;
  return { ruleId: rule.id, results, verdict: worst };
}
