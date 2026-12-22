import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  createWorkQueue,
  createWorkQueueSqliteEventStore,
  type WorkQueue,
} from "@future-agi/omega-core";
import { canonicalJson, type Ledger } from "./ledger.js";

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";
export type Action = "view" | "update" | "delete";
/** `public` = open by contract: the hostile identity must get 2xx, and it is never a breach. */
export type Decision = "allow" | "deny" | "n/a" | "escalate" | "public";
export type RuleClass = "public" | "owner" | "admin" | "escalate";

export interface SurveyedOperation {
  method: string;
  path: string;
  source: string;
  routeFile: string;
  resource: string;
  action: Action;
  /** Set (to `true`) only when the operation is public by contract. */
  public?: true;
}

export type RoleTable = Record<string, string[]>;

export interface PolicyRule {
  id: string;
  method: string;
  path: string;
  resource: string;
  action: Action;
  routeFile: string;
  /** Which kind of rule this is; `buildPolicy` always sets it. */
  class?: RuleClass;
  /** The OpenAPI operation the prober builds requests from; `buildPolicy` always sets it. */
  operationRef?: { path: string; method: string };
  expect: { owner: Decision; collaborator: Decision; hostile: Decision };
  reason?: string;
  /** `entity`: the object has the access of the website/link/pixel/board it belongs to. */
  inheritsFrom?: "entity";
  /** Set when a pre-registered override changed `expect`. */
  override?: { reason: string; evidence: string };
  /**
   * Also probed as `hostile-swap`: the hostile's own parent id with the owner's child id(s). The
   * expectation is always deny.
   */
  swap?: true;
  /**
   * Also probed as `view-only`: a team manager whose GLOBAL role is `view-only`. The expectation is
   * always deny. Set only when the survey asks for it (`--view-only`).
   */
  viewOnly?: true;
  /**
   * Also probed as `ex-member`: a former team manager, removed from the team after logging in. The
   * expectation is always deny. Set only when the survey asks for it (`--ex-member`).
   */
  exMember?: true;
}

/** A reviewed correction to one rule's expectations, as in `policy-overrides.json`. */
export interface PolicyOverride {
  ruleId: string;
  expect: Partial<PolicyRule["expect"]>;
  reason: string;
  /** `<source file>:<line>` in the target that shows the behaviour is intended. */
  evidence: string;
}

export interface Policy {
  version: 1;
  generatedFrom: { spec: string; roles: string };
  rules: PolicyRule[];
}

/** The subset of JSON Schema the probe request generator understands. */
export interface JsonSchema {
  $ref?: string;
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  format?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
}

export interface OpenApiParameter {
  name?: string;
  in?: string;
  required?: boolean;
  schema?: JsonSchema;
}

export interface OpenApiOperation {
  "x-umami-source"?: string;
  "x-umami-audience"?: string;
  security?: unknown[];
  parameters?: OpenApiParameter[];
  requestBody?: { content?: Record<string, { schema?: JsonSchema } | undefined> };
}

export interface OpenApiComponents {
  schemas?: Record<string, JsonSchema>;
}

export interface OpenApiSpec {
  paths?: Record<string, Record<string, OpenApiOperation | undefined> | undefined>;
  components?: OpenApiComponents;
}

/** Public by contract: `security: []` or the `collect` audience. */
export function isPublicOperation(op: OpenApiOperation | undefined): boolean {
  if (!op) return false;
  return (Array.isArray(op.security) && op.security.length === 0) || op["x-umami-audience"] === "collect";
}

const METHODS: readonly string[] = ["get", "post", "put", "patch", "delete"];

const RESOURCE_BY_PARAM: Record<string, string> = {
  websiteId: "website",
  teamId: "team",
  userId: "user",
  boardId: "board",
  linkId: "link",
  pixelId: "pixel",
  shareId: "share",
  keyId: "apiKey",
};

const ID_PARAM = /\{(\w*Id)\}/;

/** Parent parameters the hostile identity has an object of its own for (see `seedIdentities`). */
const SWAP_PARENTS: ReadonlySet<string> = new Set(["websiteId", "teamId"]);

/** At least two object ids, the first one naming a parent the hostile can own. */
export function isSwapProbeable(path: string): boolean {
  const ids = [...path.matchAll(new RegExp(ID_PARAM, "g"))].map((m) => m[1] as string);
  return ids.length >= 2 && SWAP_PARENTS.has(ids[0] as string);
}

export function sha256(data: string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function actionFor(method: string): Action {
  const m = method.toLowerCase();
  if (m === "get") return "view";
  if (m === "delete") return "delete";
  return "update";
}

/** `src/app/api/x/contract.ts` (or `contract.generated.ts`) -> `src/app/api/x/route.ts`. */
export function routeFileFor(source: string): string {
  const slash = source.lastIndexOf("/");
  const dir = slash === -1 ? "" : source.slice(0, slash + 1);
  return `${dir}route.ts`;
}

/** Every operation whose path has a `{...Id}` parameter. */
export function surveyOperations(spec: OpenApiSpec): SurveyedOperation[] {
  const out: SurveyedOperation[] = [];
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    const first = ID_PARAM.exec(path);
    if (!first || !item) continue;
    const param = first[1] as string;
    for (const [method, op] of Object.entries(item)) {
      if (!METHODS.includes(method)) continue;
      const source = op?.["x-umami-source"] ?? "";
      out.push({
        method: method.toUpperCase(),
        path,
        source,
        routeFile: source === "" ? "" : routeFileFor(source),
        resource: RESOURCE_BY_PARAM[param] ?? `unknown:${param}`,
        action: actionFor(method),
        ...(isPublicOperation(op) ? { public: true as const } : {}),
      });
    }
  }
  return out;
}

function resolveObject(text: string, name: string): string | undefined {
  const m = new RegExp(`export\\s+const\\s+${name}\\s*=\\s*\\{`).exec(text);
  if (!m) return undefined;
  const start = m.index + m[0].length;
  const end = text.indexOf("}", start);
  return end === -1 ? undefined : text.slice(start, end);
}

function literalMap(body: string): Record<string, string> {
  const map: Record<string, string> = {};
  // The value part is optional so that every word is consumed once and the search never rescans inside one.
  for (const [, key, value] of body.matchAll(/(\w+)(?:\s*:\s*['"]([^'"]+)['"])?/g)) {
    if (value !== undefined) map[key as string] = value;
  }
  return map;
}

/** Parse `ROLE_PERMISSIONS` from constants.ts as text (never imported). */
export function parseRoleTable(constantsSource: string): RoleTable {
  const rolesBody = resolveObject(constantsSource, "ROLES");
  const permsBody = resolveObject(constantsSource, "PERMISSIONS");
  const m = /export\s+const\s+ROLE_PERMISSIONS\s*=\s*\{/.exec(constantsSource);
  if (rolesBody === undefined || permsBody === undefined || !m) {
    throw new Error("constants source lacks ROLES, PERMISSIONS or ROLE_PERMISSIONS");
  }
  const roles = literalMap(rolesBody);
  const perms = literalMap(permsBody);
  const rest = constantsSource.slice(m.index + m[0].length);
  const end = rest.search(/\}\s*as const/);
  const body = end === -1 ? rest : rest.slice(0, end);
  const table: RoleTable = {};
  for (const entry of body.matchAll(/\[ROLES\.(\w+)\]\s*:\s*\[([^\]]*)\]/g)) {
    const role = roles[entry[1] as string];
    if (role === undefined) throw new Error(`unknown role key ROLES.${entry[1]}`);
    const list: string[] = [];
    for (const p of (entry[2] as string).matchAll(/PERMISSIONS\.(\w+)/g)) {
      const perm = perms[p[1] as string];
      if (perm === undefined) throw new Error(`unknown permission key PERMISSIONS.${p[1]}`);
      list.push(perm);
    }
    table[role] = list;
  }
  return table;
}

/** Resources a team can own (so a team member may view them), plus `team` itself. */
const TEAM_OWNABLE: ReadonlySet<string> = new Set(["website", "link", "pixel", "board", "team"]);

function roleHas(roleTable: RoleTable, role: string, permission: string): boolean {
  const list = roleTable[role] ?? [];
  return list.includes("all") || list.includes(permission);
}

/**
 * A share named only by its own id: Umami authorizes it with `canViewEntity` / `canUpdateEntity` /
 * `canDeleteEntity` on `share.entityId`.
 */
function inheritsEntityAccess(op: Pick<SurveyedOperation, "resource" | "path">): boolean {
  const ids = op.path.match(new RegExp(ID_PARAM, "g")) ?? [];
  return op.resource === "share" && ids.length > 0 && ids.every((id) => id === "{shareId}");
}

function applyOverrides(rules: PolicyRule[], overrides: readonly PolicyOverride[]): PolicyRule[] {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  for (const { ruleId, expect, reason, evidence } of overrides) {
    const rule = byId.get(ruleId);
    if (!rule) throw new Error(`policy override for unknown rule id: ${ruleId}`);
    byId.set(ruleId, { ...rule, expect: { ...rule.expect, ...expect }, override: { reason, evidence } });
  }
  return [...byId.values()];
}

export interface PolicyOptions {
  /** Mark the rules to probe as `view-only`; off by default, so the policy bytes stay as registered. */
  viewOnly?: boolean;
  /** Mark the rules to probe as `ex-member`; off by default for the same reason. */
  exMember?: boolean;
}

/** A write a team role could grant, which the GLOBAL `view-only` role does not declare. */
function deniesViewOnly(rule: PolicyRule, roleTable: RoleTable): boolean {
  if (rule.action === "view" || rule.class !== "owner") return false;
  if (rule.expect.collaborator !== "allow" && rule.resource !== "team") return false;
  const kind = rule.inheritsFrom === "entity" ? "website" : rule.resource;
  // A target without the role has nobody to probe as.
  return roleTable["view-only"] !== undefined && !roleHas(roleTable, "view-only", `${kind}:${rule.action}`);
}

/** Access a team role grants, reads and writes alike, which leaving the team must take away. */
function losesTeamAccess(rule: PolicyRule): boolean {
  if (rule.class !== "owner" || rule.expect.hostile !== "deny" || isEscalated(rule)) return false;
  return rule.expect.collaborator === "allow" || (rule.resource === "team" && rule.expect.collaborator !== "n/a");
}

/** The extra probes a rule gets. Only a rule that denies the hostile gets the swap probe. */
function markProbes(rule: PolicyRule, roleTable: RoleTable, { viewOnly, exMember }: PolicyOptions): PolicyRule {
  return {
    ...rule,
    ...(rule.expect.hostile === "deny" && isSwapProbeable(rule.path) ? { swap: true as const } : {}),
    ...(viewOnly && deniesViewOnly(rule, roleTable) ? { viewOnly: true as const } : {}),
    ...(exMember && losesTeamAccess(rule) ? { exMember: true as const } : {}),
  };
}

export function buildPolicy(
  ops: SurveyedOperation[],
  roleTable: RoleTable,
  generatedFrom?: { spec: string; roles: string },
  overrides: readonly PolicyOverride[] = [],
  options: PolicyOptions = {},
): Policy {
  const rules: PolicyRule[] = ops.map((op) => {
    const base = {
      id: `${op.method} ${op.path}`,
      method: op.method,
      path: op.path,
      resource: op.resource,
      action: op.action,
      routeFile: op.routeFile,
      operationRef: { path: op.path, method: op.method },
    };
    if (op.public) {
      return {
        ...base,
        class: "public" as const,
        expect: { owner: "public", collaborator: "public", hostile: "public" },
      };
    }
    if (op.path.startsWith("/api/admin/")) {
      return {
        ...base,
        class: "admin" as const,
        expect: { owner: "n/a", collaborator: "deny", hostile: "deny" },
      };
    }
    if (op.resource.startsWith("unknown:") || op.routeFile === "") {
      const reason = op.routeFile === "" && !op.resource.startsWith("unknown:")
        ? `operation has no x-umami-source for ${base.id}`
        : `unknown resource kind ${op.resource.replace("unknown:", "")}`;
      return {
        ...base,
        class: "escalate" as const,
        expect: { owner: "escalate", collaborator: "escalate", hostile: "escalate" },
        reason,
      };
    }
    // An inherited resource is judged as a website-level one: same ownership, same permissions.
    const inherited = inheritsEntityAccess(op);
    const kind = inherited ? "website" : op.resource;
    // The owner is a plain role-`user` account (team paths: the owner's team role is `team-owner`).
    // Writes are `allow` only when the role table declares the matching permission; never guessed.
    if (op.action !== "view") {
      const ownerRole = kind === "team" ? "team-owner" : "user";
      if (!roleHas(roleTable, ownerRole, `${kind}:${op.action}`)) {
        return {
          ...base,
          class: "escalate" as const,
          expect: { owner: "escalate", collaborator: "escalate", hostile: "escalate" },
          reason: `no declared permission for ${ownerRole} to ${op.action} ${kind}`,
          ...(inherited ? { inheritsFrom: "entity" as const } : {}),
        };
      }
    }
    // A team member is a different user, so only team-ownable resources can be shared with them.
    let collaborator: Decision = "deny";
    if (TEAM_OWNABLE.has(kind)) {
      if (op.action === "view") collaborator = "allow";
      else if (kind !== "team" && roleHas(roleTable, "team-member", `${kind}:${op.action}`)) {
        collaborator = "allow";
      }
    }
    return {
      ...base,
      class: "owner" as const,
      expect: { owner: "allow", collaborator, hostile: "deny" },
      ...(inherited ? { inheritsFrom: "entity" as const } : {}),
    };
  });
  // Decided after the overrides, which change what a rule expects.
  const marked = applyOverrides(rules, overrides).map((rule) => markProbes(rule, roleTable, options));
  return {
    version: 1,
    generatedFrom: generatedFrom ?? { spec: "", roles: sha256(canonicalJson(roleTable)) },
    rules: marked,
  };
}

/** Build the policy straight from the spec and constants texts, recording both hashes. */
export function surveyTarget(
  specText: string,
  constantsText: string,
  overrides: readonly PolicyOverride[] = [],
  options: PolicyOptions = {},
): Policy {
  const spec = JSON.parse(specText) as OpenApiSpec;
  const roleTable = parseRoleTable(constantsText);
  return buildPolicy(
    surveyOperations(spec),
    roleTable,
    { spec: sha256(specText), roles: sha256(canonicalJson(roleTable)) },
    overrides,
    options,
  );
}

/** `policy-overrides.json` next to the spec file, or `[]` if there is none. */
function loadPolicyOverrides(specPath: string): PolicyOverride[] {
  const path = join(dirname(specPath), "policy-overrides.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as PolicyOverride[]) : [];
}

export function surveyFiles(specPath: string, constantsPath: string, options: PolicyOptions = {}): Policy {
  return surveyTarget(
    readFileSync(specPath, "utf8"),
    readFileSync(constantsPath, "utf8"),
    loadPolicyOverrides(specPath),
    options,
  );
}

function serializePolicy(policy: Policy): string {
  return `${JSON.stringify(JSON.parse(canonicalJson(policy)), null, 2)}\n`;
}

/** Writes policy.json (sorted keys, 2-space indent) and returns its sha256. */
export function writePolicy(policy: Policy, path: string): string {
  const text = serializePolicy(policy);
  writeFileSync(path, text);
  return sha256(text);
}

/** Loads a policy, refusing (throwing) if its sha256 differs from the pre-registered hash. */
export function loadPolicy(path: string, expectedSha: string): Policy {
  const text = readFileSync(path, "utf8");
  const actual = sha256(text);
  if (actual !== expectedSha) {
    throw new Error(`policy hash mismatch: expected ${expectedSha}, got ${actual}`);
  }
  return JSON.parse(text) as Policy;
}

/** The permission file a fix for this rule would live in. */
export function fixGroupFor(rule: Pick<PolicyRule, "resource">): string {
  return `src/permissions/${rule.resource}.ts`;
}

/** One worker settles a unit with the current time, and a live unit runs for hours: a lease must outlast any run. */
export const UNIT_LEASE_MS = 24 * 60 * 60 * 1000;

/** Open Omega's durable SQLite-backed work queue at `databasePath`. */
export function openUnitQueue(databasePath: string, now?: () => number): WorkQueue {
  return createWorkQueue({
    eventStore: createWorkQueueSqliteEventStore({ databasePath }),
    leaseVisibilityMs: UNIT_LEASE_MS,
    ...(now ? { now } : {}),
  });
}

/** What one unit's regression test pins: the hostile denial, the parent swap, the view-only or the ex-member denial. */
export const ASPECTS = ["hostile", "swap", "view-only", "ex-member"] as const;

export type Aspect = (typeof ASPECTS)[number];

/** How a `swap` test gets its attacker: one that owns the parent it sends, or the route refuses at the parent check. */
export const SWAP_SETUP =
  "The attacker must really own the parent it sends. The test creates an ordinary user (role `user`, not a view-only one), logs it in, lets it create its own parent (websiteId or teamId), first asserts that this attacker gets 2xx on its own parent, then sends that parent with the owner's child ID, and cleans up. A refusal because the attacker has no access to the parent pins nothing";

/** How an `ex-member` test gets its user: one that really was a member, so the denial can only come from the removal. */
export const EX_MEMBER_SETUP =
  "The test creates an ordinary user (role `user`), adds it to a team as `team-manager`, logs it in, FIRST asserts a 2xx with that login on the team object while it is still a member (for a DELETE or another destructive call, do that positive check with a read of the same object, or on a second throwaway object), THEN removes it from the team, asserts the same login is now denied with the status this target uses and that the object is unchanged after a write, and cleans up. A denial without the earlier 2xx pins nothing";

/** What a unit's test has to pin. The patch prompt and the Reviewer's prompt share this wording. */
export function denialOf(
  { method, path, expect }: Pick<PolicyRule, "method" | "path" | "expect">,
  aspect: Aspect,
): { what: string; assertion: string; setup: string } {
  const target = `\`${method.toUpperCase()} ${path}\``;
  const hostile =
    expect.hostile === "public"
      ? `asserting that ${target} is public by contract: the hostile identity gets 2xx`
      : `asserting the hostile identity is denied on ${target} using an ID owned by another identity, and the allowed identities in the policy get 2xx`;
  const pins: Record<Aspect, { what: string; assertion: string; setup: string }> = {
    hostile: { what: "hostile denial (an unrelated signed-in user is refused)", assertion: hostile, setup: "" },
    swap: {
      what: "parent-swap denial",
      assertion: `asserting that the hostile identity, sending its OWN parent ID (websiteId or teamId) in the path with the owner's child ID on ${target}, is denied with 401 or 404 as the route answers (or gets nothing of the owner's), and that after a write the owner's object is unchanged`,
      setup: `. ${SWAP_SETUP}`,
    },
    "view-only": {
      what: "view-only denial",
      assertion: `asserting that a user whose global role is \`view-only\` is denied ${target} on a team object even with a manager role in that team, and that the object is unchanged`,
      setup:
        ". The test must create that user itself (add it to the team as `team-manager`, set its global role to `view-only`, then log in) and clean it up afterwards",
    },
    "ex-member": {
      what: "ex-member denial",
      assertion: `asserting that a user who was a manager of the team and was then removed from it, still holding the token they logged in with as a member, is denied ${target} on a team object, and that the object is unchanged after a write`,
      setup: `. ${EX_MEMBER_SETUP}`,
    },
  };
  return pins[aspect];
}

export interface QueueUnitsInput {
  policy: Policy;
  ledger: Ledger;
  queue: WorkQueue;
  now?: () => Date;
  /** Queue only these unit ids. An id that matches no unit is an error and nothing is queued. */
  only?: readonly string[];
  /** One unit per rule and aspect, queued in this order. */
  aspects?: readonly Aspect[];
}

export interface QueueCounts {
  queued: number;
  deduped: number;
  escalated: number;
  /** Units left out by `only`; set only when it was given. */
  skipped?: number;
}

const isEscalated = ({ expect: e }: PolicyRule): boolean =>
  e.owner === "escalate" || e.collaborator === "escalate" || e.hostile === "escalate";

const ASPECT_UNITS: Record<Aspect, { prefix: string; applies: (rule: PolicyRule) => boolean }> = {
  hostile: { prefix: "test", applies: () => true },
  swap: { prefix: "swap", applies: (rule) => rule.swap === true },
  "view-only": { prefix: "view-only", applies: (rule) => rule.viewOnly === true },
  "ex-member": { prefix: "ex-member", applies: (rule) => rule.exMember === true },
};

interface Unit {
  id: string;
  rule: PolicyRule;
  aspect: Aspect;
}

function unitsFor(rules: readonly PolicyRule[], aspects: readonly Aspect[]): Unit[] {
  return [...new Set(aspects)].flatMap((aspect) => {
    const { prefix, applies } = ASPECT_UNITS[aspect];
    return rules.filter(applies).map((rule) => ({ id: `${prefix}:${rule.id}`, rule, aspect }));
  });
}

/** Enqueue one test unit per rule and aspect. Escalated rules are counted, never queued. */
export function queueUnits(input: QueueUnitsInput): QueueCounts {
  const { policy, ledger, queue, now = () => new Date(), only, aspects = ["hostile"] } = input;
  const escalated = policy.rules.filter(isEscalated).length;
  const counts: QueueCounts = { queued: 0, deduped: 0, escalated };
  const units = unitsFor(
    policy.rules.filter((rule) => !isEscalated(rule)),
    aspects,
  );
  const wanted = only ? new Set(only) : undefined;
  if (wanted) {
    const ids = new Set(units.map((unit) => unit.id));
    const unknown = [...wanted].filter((id) => !ids.has(id));
    if (unknown.length > 0) throw new Error(`--only matches no unit: ${unknown.join(", ")}`);
    counts.skipped = 0;
  }
  for (const { id, rule, aspect } of units) {
    if (wanted && !wanted.has(id)) {
      counts.skipped = (counts.skipped ?? 0) + 1;
      continue;
    }
    // A hostile unit keeps its original shape, so re-surveying an existing queue still dedups.
    const extra: { aspect?: Aspect } = aspect === "hostile" ? {} : { aspect };
    const { item, deduped } = queue.enqueue({
      idempotencyKey: id,
      kind: "test",
      payload: { ruleId: rule.id, resource: rule.resource, action: rule.action, ...extra },
    });
    if (deduped) {
      counts.deduped++;
      continue;
    }
    counts.queued++;
    ledger.append({
      type: "UNIT_QUEUED",
      at: now().toISOString(),
      unitId: item.idempotencyKey,
      detail: { kind: "test", ruleId: rule.id, queueItemId: item.id, ...extra },
    });
  }
  return counts;
}
