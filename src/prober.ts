import { randomBytes, randomUUID } from "node:crypto";
import { compareCodePoints } from "./compare.js";
import { canonicalJson, type Ledger } from "./ledger.js";
import { buildProbeRequest, type ProbeOverrides } from "./probe-request.js";
import type { Decision, OpenApiOperation, OpenApiSpec, PolicyRule } from "./surveyor.js";
import { excerpt, isEmptyBody, judgeSwapRead, type SwapJudgement } from "./swap-oracle.js";
import { trimTrailing } from "./trim.js";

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
  const base = trimTrailing(baseUrl, "/");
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

/**
 * `view-only` is a team manager of the owner's team whose GLOBAL role is `view-only`; `ex-member` was
 * a manager of it and has been removed, while its token is still valid.
 */
export type IdentityName = "owner" | "collaborator" | "hostile" | "view-only" | "ex-member";

/** `hostile-swap` is the hostile user sending its own parent id with the owner's child id(s). */
export type ProbeIdentity = IdentityName | "hostile-swap";

/** The probe identities a rule has no `expect` entry for: they must always be denied. */
export const isAlwaysDenied = (
  identity: ProbeIdentity,
): identity is "hostile-swap" | "view-only" | "ex-member" =>
  identity === "hostile-swap" || identity === "view-only" || identity === "ex-member";

export interface Identity {
  id: string;
  username: string;
  token: string;
}

export interface Identities {
  owner: Identity;
  collaborator: Identity;
  hostile: Identity;
  /** Seeded only when asked for (`SeedOptions.viewOnly`). */
  "view-only"?: Identity;
  /** Seeded only when asked for (`SeedOptions.exMember`). */
  "ex-member"?: Identity;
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
  /** The hostile user's own website and team: the parents of the `hostile-swap` probe. */
  hostileSite?: SeededSite;
  hostileTeam?: SeededTeam;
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
  /** Also seed the `view-only` identity, for rules marked `viewOnly`. */
  viewOnly?: boolean;
  /** Also seed the `ex-member` identity, for rules marked `exMember`. */
  exMember?: boolean;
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
  { adminUser, adminPassword, random = randomBytes, viewOnly = false, exMember = false }: SeedOptions,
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

  const makeIdentity = async (
    label: IdentityName | "outsider",
    beforeLogin?: (userId: string) => Promise<void>,
  ): Promise<Identity> => {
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
    await beforeLogin?.(stringField(created, "id", `create ${label}`));
    const session = await login(`login ${label}`, username, password);
    const id = typeof created["id"] === "string" ? created["id"] : session.id;
    if (!id) throw new Error(`seed step "create ${label}" response lacks user id`);
    return { id, username, token: session.token };
  };

  const owner = await makeIdentity("owner");
  const collaborator = await makeIdentity("collaborator");
  const hostile = await makeIdentity("hostile");
  const { id: outsiderId } = await makeIdentity("outsider");

  const makeTeam = async (label: string, token: string): Promise<SeededTeam> => {
    const name = `cc-${label}-${hex(random, 4)}`;
    const step = `create ${label}`;
    const rec = firstObject(
      await must(client, step, { method: "POST", path: "/api/teams", token, body: { name } }),
      step,
    );
    return { id: stringField(rec, "id", step), name, accessCode: stringField(rec, "accessCode", step) };
  };

  const team = await makeTeam("team", owner.token);

  await must(client, "join team", {
    method: "POST",
    path: "/api/teams/join",
    token: collaborator.token,
    body: { accessCode: team.accessCode },
  });

  const makeSite = async (label: string, token: string, teamId?: string): Promise<SeededSite> => {
    const suffix = hex(random, 4);
    const name = `cc-${label}-${suffix}`;
    const rec = firstObject(
      await must(client, `create ${label}`, {
        method: "POST",
        path: "/api/websites",
        token,
        body: { name, domain: `${name}.example.test`, ...(teamId ? { teamId } : {}) },
      }),
      `create ${label}`,
    );
    return { id: stringField(rec, "id", `create ${label}`), name };
  };

  const privateSite = await makeSite("private-site", owner.token);
  const teamSite = await makeSite("team-site", owner.token, team.id);
  // The hostile user's own objects: they give no access to anything of the owner's or the team's.
  const hostileSite = await makeSite("hostile-site", hostile.token);
  const hostileTeam = await makeTeam("hostile-team", hostile.token);

  const teamUsers = `/api/teams/${encodeURIComponent(team.id)}/users`;
  const addManager = async (step: string, userId: string): Promise<void> => {
    await must(client, step, {
      method: "POST",
      path: teamUsers,
      token: admin.token,
      body: { userId, role: "team-manager" },
    });
  };

  // Manager first, then the global role, and only then the login: the token used is a view-only one.
  const promote = async (userId: string): Promise<void> => {
    await addManager("add view-only to team", userId);
    await must(client, "set view-only role", {
      method: "POST",
      path: `/api/users/${encodeURIComponent(userId)}`,
      token: admin.token,
      body: { role: "view-only" },
    });
  };
  const readOnly = viewOnly ? { "view-only": await makeIdentity("view-only", promote) } : {};

  // A real member first (its login is proven to read the team), and removed only afterwards.
  const formerManager = async (): Promise<Identity> => {
    const former = await makeIdentity("ex-member", (userId) => addManager("add ex-member to team", userId));
    await must(client, "read team as ex-member", {
      method: "GET",
      path: `/api/teams/${encodeURIComponent(team.id)}`,
      token: former.token,
    });
    await must(client, "remove ex-member from team", {
      method: "DELETE",
      path: `${teamUsers}/${encodeURIComponent(former.id)}`,
      token: admin.token,
    });
    return former;
  };
  const removed = exMember ? { "ex-member": await formerManager() } : {};

  return {
    identities: { owner, collaborator, hostile, ...readOnly, ...removed },
    resources: { privateSite, teamSite, team, outsiderId, hostileSite, hostileTeam },
  };
}

export type ProbeVerdict = "pass" | "breach" | "broken";
export type RuleVerdict = ProbeVerdict | "skipped";

export interface ProbeResult {
  identity: ProbeIdentity;
  expect: "allow" | "deny" | "public";
  method: string;
  path: string;
  status: number;
  verdict: ProbeVerdict;
  reason?: string;
  /** `hostile-swap` only: shape of a body that leaked nothing. */
  shape?: string;
  /** `hostile-swap` only: the first characters of its response body. */
  body?: string;
  /** `hostile-swap` only: the first characters of the owner's comparison read. */
  ownerBody?: string;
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
  /**
   * Fresh identities and resources, used when a write on a swap rule got through, so the identities
   * probed after it do not meet the damaged object.
   */
  reseed?: () => Promise<SeedResult>;
  now?: () => Date;
  /** The target's OpenAPI spec; rules with an `operationRef` get valid query/body from it. */
  spec?: OpenApiSpec;
  /** Per-operation query/body values the spec does not declare. */
  overrides?: ProbeOverrides;
}

/**
 * Strict status oracle (a `hostile-swap` 2xx is judged on its effect instead). `allow` passes only
 * on 2xx. `deny` passes only on exactly 401/403/404 (`probeRule` widens this to any 4xx for
 * `hostile-swap` alone).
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
const PROBE_ORDER: readonly ProbeIdentity[] = [
  "hostile",
  "hostile-swap",
  "view-only",
  "ex-member",
  "collaborator",
  "owner",
];

const SEEDED_PARAMS: readonly string[] = ["websiteId", "teamId", "userId", ...CHILD_PARAMS];

/** The collaborator and the view-only and former managers only ever share the team's resources. */
const scopeFor = (identity: ProbeIdentity): ChildScope =>
  identity === "collaborator" || identity === "view-only" || identity === "ex-member" ? "team" : "private";

const userFor = (identity: ProbeIdentity): IdentityName => (identity === "hostile-swap" ? "hostile" : identity);

/** Paths that act on a team membership. */
const TEAM_MEMBER_PATH = /^\/api\/teams\/\{teamId\}\/users\/\{userId\}(?:\/|$)/;

/**
 * The user `{userId}` names. On a team-membership path it is the collaborator, a plain member: the
 * team owner cannot modify or remove themself. Everywhere else it is the owner.
 */
function userIdFor(rulePath: string, identities: Identities): string {
  return TEAM_MEMBER_PATH.test(rulePath) ? identities.collaborator.id : identities.owner.id;
}

/** The path's first id parameter: the parent the `hostile-swap` probe replaces with its own. */
const FIRST_ID = /\{(\w*Id)\}/;

function idsFor(identity: ProbeIdentity, rulePath: string, ctx: ProbeContext): Record<string, string> {
  const scope = scopeFor(identity);
  const site = scope === "team" ? ctx.resources.teamSite : ctx.resources.privateSite;
  const ids: Record<string, string> = {
    ...ctx.resources.children?.[scope],
    websiteId: site.id,
    teamId: ctx.resources.team.id,
    userId: userIdFor(rulePath, ctx.identities),
    ...(ctx.resources.outsiderId ? { outsiderId: ctx.resources.outsiderId } : {}),
    // For bodies that require a unique slug; fresh with every reseed.
    slug: `cc-probe-${site.id}`,
  };
  if (identity !== "hostile-swap") return ids;

  const parent = FIRST_ID.exec(rulePath)?.[1] ?? "";
  const own: Record<string, string | undefined> = {
    websiteId: ctx.resources.hostileSite?.id,
    teamId: ctx.resources.hostileTeam?.id,
  };
  const ownId = own[parent];
  // Without a parent of its own the placeholder stays, so the rule is skipped, never sent as the owner's.
  delete ids[parent];
  return ownId === undefined ? ids : { ...ids, [parent]: ownId };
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

/** Greedy: ends at the last id parameter, the child a swap probe aims at. */
const LAST_ID_PATH = /^(.*\{\w*Id\})/;

function nameOf(body: unknown): string | undefined {
  const rec = asRecord(body);
  if (!rec) return undefined;
  if (typeof rec["name"] === "string") return rec["name"];
  if (typeof rec["username"] === "string") return rec["username"];
  return undefined;
}

/** What a read-back compares: the name, or (swap probes) the whole child. */
type Fingerprint = (body: unknown) => string | undefined;

const wholeBody: Fingerprint = (body) => canonicalJson(body ?? null);

interface Snapshot {
  value: string | undefined;
  of: Fingerprint;
}

async function snapshot(client: HttpClient, token: string, path: string, of: Fingerprint): Promise<Snapshot | null> {
  try {
    const res = await client({ method: "GET", path, token });
    return is2xx(res.status) ? { value: of(res.body), of } : null;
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
  changed: "state_changed" | "silent_mutation" | "victim_mutated",
): Promise<{ verdict: ProbeVerdict; reason: string } | null> {
  let res: HttpResponse;
  try {
    res = await client({ method: "GET", path, token });
  } catch {
    return { verdict: "broken", reason: "readback_failed" };
  }
  if (res.status === 404 || res.status === 410) return { verdict: "breach", reason: changed };
  if (!is2xx(res.status)) return { verdict: "broken", reason: "readback_failed" };
  if (before.of(res.body) !== before.value) return { verdict: "breach", reason: changed };
  return null;
}

/** A swap write that answered 2xx is a breach only if the owner's child changed or disappeared. */
async function judgeSwapWrite(
  client: HttpClient,
  token: string,
  path: string,
  before: Snapshot | null,
): Promise<{ verdict: ProbeVerdict; reason: string }> {
  if (!before) return { verdict: "broken", reason: "readback_failed" };
  const change = await detectStateChange(client, token, path, before, "victim_mutated");
  return change ?? { verdict: "pass", reason: "scoped_noop" };
}

/** A swap read that answered 2xx is judged by comparing its body with the owner's. */
function judgeSwapBody(
  rule: PolicyRule,
  ctx: ProbeContext,
  sent: HttpRequest,
  query: string,
  swapBody: unknown,
): Promise<SwapJudgement> {
  const ids = idsFor("hostile-swap", rule.path, ctx);
  // Every id after the parent names a child of it.
  const children = [...rule.path.matchAll(/\{(\w+)\}/g)].slice(1).map((m) => m[1] as string);
  const absent = { ...ids, ...Object.fromEntries(children.map((name) => [name, randomUUID()])) };
  const at = (values: Record<string, string>) => `${substitute(rule.path, values)}${query}`;
  return judgeSwapRead({
    client: ctx.client,
    swapBody,
    childIds: children.flatMap((name) => ids[name] ?? []),
    ownerRequest: { ...sent, path: at(idsFor("owner", rule.path, ctx)), token: ctx.identities.owner.token },
    absentRequest: { ...sent, path: at(absent) },
  });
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

/**
 * The path to the child a swap, view-only or ex-member probe aims at, filled with `ids`, with the query the
 * spec's `GET` needs (some answer 400 without a date window).
 */
function childReadPath(rule: PolicyRule, ctx: ProbeContext, ids: Record<string, string>, now: Date): string {
  const template = LAST_ID_PATH.exec(rule.path)?.[1] ?? rule.path;
  const path = substitute(template, ids);
  const operation = ctx.spec?.paths?.[template]?.["get"];
  if (!operation) return path;
  const override = ctx.overrides?.[`GET ${template}`];
  const built = buildProbeRequest(operation, ctx.spec?.components, ids, now, override ? { override } : {});
  const query = new URLSearchParams(built.query).toString();
  return query === "" ? path : `${path}?${query}`;
}

/** Why the planned identities cannot fill the rule's path, or `undefined` if they all can. */
function missingIdsReason(rule: PolicyRule, planned: ProbeIdentity[], ctx: ProbeContext): string | undefined {
  // Without its token the request would be anonymous, and the refusal would read as a pass.
  for (const name of ["view-only", "ex-member"] as const) {
    if (planned.includes(name) && !ctx.identities[name]) return `no ${name} identity was seeded`;
  }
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

/** Why a view-only or ex-member probe that got through is a breach. */
const TEAM_ALLOWED = { "view-only": "view_only_allowed", "ex-member": "ex_member_allowed" } as const;

/**
 * A view-only or ex-member write that answered 2xx is cleared only if it answered nothing and the team
 * object is seen unchanged: an empty no-op is not a breach.
 */
async function judgeTeamWrite(
  client: HttpClient,
  token: string,
  path: string,
  before: Snapshot | null,
  body: unknown,
  identity: keyof typeof TEAM_ALLOWED,
): Promise<{ verdict: ProbeVerdict; reason: string }> {
  const allowed = { verdict: "breach" as const, reason: TEAM_ALLOWED[identity] };
  if (!isEmptyBody(body)) return allowed;
  const judged = await judgeSwapWrite(client, token, path, before);
  return judged.verdict === "breach" ? allowed : judged;
}

interface Answered {
  rule: PolicyRule;
  ctx: ProbeContext;
  identity: ProbeIdentity;
  expect: "allow" | "deny" | "public";
  status: number;
  body: unknown;
  /** Unset when the request could not even be built. */
  sent: HttpRequest | undefined;
  query: string;
  /** Where the owner reads the probed object back, and what it looked like before a write. */
  ownPath: string;
  before: Snapshot | null;
}

interface Judgement {
  verdict: ProbeVerdict;
  reason?: string | undefined;
  shape?: string | undefined;
  ownerBody?: string | undefined;
}

/** A swap probe names the hostile's own parent, so any 4xx is the route refusing the child. */
const isSwapRefusal = ({ identity, status }: Answered): boolean =>
  identity === "hostile-swap" && status >= 400 && status < 500;

/** What the status alone says. */
function statusJudgement(answered: Answered): Judgement {
  const { identity, expect, status } = answered;
  if (isSwapRefusal(answered)) {
    const plain = status === 401 || status === 403 || status === 404;
    return { verdict: "pass", reason: plain ? undefined : "scoped_rejected" };
  }
  const judged = judgeStatus(expect, status);
  const ownerRefused =
    identity === "owner" && expect === "allow" && judged.reason === "allow_rejected" && status >= 400 && status < 500;
  return ownerRefused ? { ...judged, reason: "owner_rejected_valid_request" } : judged;
}

/** A swap, view-only or ex-member probe answered 2xx is judged on its effect; `undefined` for every other answer. */
function judgeAccepted(answered: Answered, readBack: HttpClient): Promise<Judgement> | undefined {
  const { rule, ctx, identity, status, body, sent, query, ownPath, before } = answered;
  if (!is2xx(status) || !isAlwaysDenied(identity)) return undefined;
  const token = ctx.identities.owner.token;
  const isWrite = rule.action !== "view";
  if (identity === "view-only" || identity === "ex-member") {
    if (isWrite) return judgeTeamWrite(readBack, token, ownPath, before, body, identity);
    // A view-only read is plain `deny_allowed`; a removed member reading is the stale permission itself.
    return identity === "ex-member" ? Promise.resolve({ verdict: "breach", reason: TEAM_ALLOWED[identity] }) : undefined;
  }
  if (isWrite) return judgeSwapWrite(readBack, token, ownPath, before);
  return sent ? judgeSwapBody(rule, ctx, sent, query, body) : undefined;
}

/** Any other answer: a write still has to leave the owner's object as it was. */
async function judgeUnchanged(answered: Answered, judged: Judgement, readBack: HttpClient): Promise<Judgement> {
  const { rule, ctx, identity, ownPath, before } = answered;
  const token = ctx.identities.owner.token;
  if (isSwapRefusal(answered) && rule.action !== "view") {
    // A refusal clears a write only if the owner's child is seen unchanged.
    const readBackVerdict = await judgeSwapWrite(readBack, token, ownPath, before);
    return readBackVerdict.verdict === "pass" ? judged : readBackVerdict;
  }
  const swap = identity === "hostile-swap";
  if (!before || (!swap && judged.verdict !== "pass")) return judged;
  // A swap probe is also read back after any other failure: a change then is a silent mutation.
  const changed = swap ? "silent_mutation" : "state_changed";
  const change = await detectStateChange(readBack, token, ownPath, before, changed);
  // An unreadable child does not replace a verdict that already failed.
  return change && (judged.verdict === "pass" || change.verdict === "breach") ? change : judged;
}

/** The verdict on one answered probe: its status, then what the owner sees afterwards. */
async function judgeProbe(answered: Answered): Promise<Judgement> {
  // Keeps what the owner was answered on a swap probe's read-back.
  let ownerBody: string | undefined;
  const readBack: HttpClient = async (req) => {
    const res = await answered.ctx.client(req);
    if (answered.identity === "hostile-swap") ownerBody = excerpt(res.body);
    return res;
  };
  const judged =
    (await judgeAccepted(answered, readBack)) ??
    (await judgeUnchanged(answered, statusJudgement(answered), readBack));
  return ownerBody === undefined ? judged : { ...judged, ownerBody };
}

export async function probeRule(rule: PolicyRule, ctx: ProbeContext): Promise<RuleOutcome> {
  const skipped = (reason: string): RuleOutcome => ({
    ruleId: rule.id,
    results: [],
    verdict: "skipped",
    reason,
  });

  const decisions: Record<ProbeIdentity, Decision> = {
    ...rule.expect,
    "hostile-swap": rule.swap ? "deny" : "n/a",
    "view-only": rule.viewOnly ? "deny" : "n/a",
    "ex-member": rule.exMember ? "deny" : "n/a",
  };
  if (PROBE_ORDER.some((id) => decisions[id] === "escalate")) return skipped("rule is escalated, not probeable");

  // A public rule is probed as the hostile identity only.
  // Identities expected to be DENIED go first and the owner LAST, so an allowed (destructive)
  // owner write cannot change what the deny probes see.
  const rank = (id: ProbeIdentity): number => (id === "owner" ? 2 : decisions[id] === "deny" ? 0 : 1);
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

  let current = ctx;
  for (const [index, identity] of planned.entries()) {
    const expect = decisions[identity] as "allow" | "deny" | "public";
    const ids = idsFor(identity, rule.path, current);
    const path = substitute(rule.path, ids);
    const swap = identity === "hostile-swap";
    // Swap and view-only probes compare the whole child, not the resource's name. A swap probe reads
    // it back through the owner's parent, not the hostile's.
    const exact = isAlwaysDenied(identity);
    const ownPath = exact
      ? childReadPath(rule, current, swap ? idsFor("owner", rule.path, current) : ids, now())
      : substitute(resourcePathOf(rule.path), ids);
    const ownerToken = current.identities.owner.token;

    const before =
      isWrite && expect === "deny"
        ? await snapshot(ctx.client, ownerToken, ownPath, exact ? wholeBody : nameOf)
        : null;

    let status = 0;
    let responseBody: unknown;
    let sent: HttpRequest | undefined;
    let query = "";
    try {
      const built = operation
        ? buildProbeRequest(operation, ctx.spec?.components, ids, now(), buildOptions)
        : undefined;
      const body = built ? built.body : bodyFor(rule);
      const queryString = built ? new URLSearchParams(built.query).toString() : "";
      query = queryString === "" ? "" : `?${queryString}`;
      sent = {
        method: rule.method,
        path: `${path}${query}`,
        // `missingIdsReason` has made sure every planned identity was seeded.
        token: (current.identities[userFor(identity)] as Identity).token,
        ...(body !== undefined ? { body } : {}),
      };
      const res = await ctx.client(sent);
      status = res.status;
      responseBody = res.body;
    } catch {
      status = 0;
    }

    let judged: Judgement;
    try {
      judged = await judgeProbe({
        rule,
        ctx: current,
        identity,
        expect,
        status,
        body: responseBody,
        sent,
        query,
        ownPath,
        before,
      });
    } finally {
      if (isWrite && ctx.resetDb) await ctx.resetDb();
    }
    const { verdict, reason, shape, ownerBody } = judged;

    const result: ProbeResult = {
      identity,
      expect,
      method: rule.method,
      path,
      status,
      verdict,
      ...(reason ? { reason } : {}),
      ...(shape ? { shape } : {}),
      ...(swap && status !== 0 ? { body: excerpt(responseBody) } : {}),
      ...(ownerBody === undefined ? {} : { ownerBody }),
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
        ...(shape ? { shape } : {}),
      },
    });

    const remaining = planned.slice(index + 1);
    if ((rule.swap || rule.viewOnly || rule.exMember) && isWrite && verdict === "breach" && remaining.length > 0 && ctx.reseed) {
      // The child may be gone or altered. Without a usable new seed, stop: the breach is proven.
      try {
        current = { ...ctx, ...(await ctx.reseed()) };
      } catch {
        break;
      }
      if (missingIdsReason(rule, remaining, current) !== undefined) break;
    }
  }

  let worst: ProbeVerdict = "pass";
  for (const r of results) if (WORST[r.verdict] > WORST[worst]) worst = r.verdict;
  return { ruleId: rule.id, results, verdict: worst };
}
