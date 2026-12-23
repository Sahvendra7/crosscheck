/*
 * `crosscheck eval`: a deterministic, offline check of the oracle's accuracy. Each case runs the real
 * seeding and `probeRule` against an in-memory fake Umami (no sockets, no Docker, no credentials) and
 * compares the verdict with the one registered here.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger } from "./ledger.js";
import type { ProbeOverrides } from "./probe-request.js";
import {
  probeRule,
  seedIdentities,
  type HttpClient,
  type HttpResponse,
  type ProbeVerdict,
  type RuleOutcome,
  type RuleVerdict,
  type SeedResult,
} from "./prober.js";
import { loadOverrides, seedChildren } from "./seed-children.js";
import { surveyFiles, type OpenApiSpec, type Policy, type PolicyRule } from "./surveyor.js";

export interface EvalCase {
  id: string;
  title: string;
  /** A rule id of the real policy, e.g. `GET /api/websites/{websiteId}`. */
  ruleId: string;
  expected: RuleVerdict;
  /** A fresh fake server, with its own empty state. */
  server: () => HttpClient;
  /** Probe the rule as `survey --view-only` marks it. */
  viewOnly?: true;
  /** Probe the rule as `survey --ex-member` marks it. */
  exMember?: true;
}

/** How a fake server departs from a correct one. With none set it enforces every permission. */
export interface FakeQuirks {
  /**
   * What a child route does when the child belongs to another website than the one in the URL:
   * `404` (correct, the default), `by-id` (the a6c909f3 bug: loaded by its id alone) or `empty`
   * (queried by both ids, so a 200 with nothing in it).
   */
  foreignChild?: "404" | "by-id" | "empty";
  /** `GET /api/websites/{websiteId}` checks no permission. */
  openWebsiteRead?: boolean;
  /** A website update answers 401 to an outsider and is applied anyway. */
  appliesRefusedWrite?: boolean;
  /** Writes check team roles and ownership but never the user's GLOBAL `view-only` role. */
  ignoresViewOnly?: boolean;
  /** Removing a user from a team changes nothing the routes see: a stale cached permission. */
  remembersRemovedMembers?: boolean;
}

interface Site {
  id: string;
  ownerId: string;
  teamId?: string;
  name: string;
}

/** A segment, share, session and so on: anything that lives under a website. */
interface Child {
  id: string;
  kind: string;
  websiteId: string;
  name: string;
}

const reply = (status: number, body: unknown = null): HttpResponse => ({ status, body });

const WEBSITE_PATH = /^\/api\/websites\/([^/]+)(?:\/([a-z-]+))?(?:\/([^/]+))?(?:\/([a-z]+))?$/;

/** An in-memory Umami: enough for the prober's seed, plus the routes the cases probe. */
export function fakeUmami(quirks: FakeQuirks = {}): HttpClient {
  const { foreignChild = "404" } = quirks;
  let serial = 0;
  const newId = (): string => `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`;
  const users = new Map<string, string>();
  const tokens = new Map<string, string>();
  const teams = new Map<string, Set<string>>();
  const sites = new Map<string, Site>();
  const children = new Map<string, Child>();
  const viewOnlyUsers = new Set<string>();

  /** An admin adding a team member, or changing a user's global role. */
  const administer = (path: string, body: Record<string, unknown>): HttpResponse | undefined => {
    const teamId = /^\/api\/teams\/([^/]+)\/users$/.exec(path)?.[1];
    if (teamId !== undefined) {
      teams.get(teamId)?.add(String(body["userId"]));
      return reply(200, {});
    }
    const userId = /^\/api\/users\/([^/]+)$/.exec(path)?.[1];
    if (userId === undefined) return undefined;
    if (body["role"] === "view-only") viewOnlyUsers.add(userId);
    return reply(200, { id: userId });
  };

  /** A member reading the team, and an admin removing a member from it. */
  const team = (who: string, method: string, path: string): HttpResponse | undefined => {
    const leaving = /^\/api\/teams\/([^/]+)\/users\/([^/]+)$/.exec(path);
    if (leaving && method === "DELETE") {
      if (!quirks.remembersRemovedMembers) teams.get(leaving[1] as string)?.delete(leaving[2] as string);
      return reply(200, {});
    }
    const teamId = /^\/api\/teams\/([^/]+)$/.exec(path)?.[1];
    if (teamId === undefined || method !== "GET") return undefined;
    return teams.get(teamId)?.has(who) ? reply(200, { id: teamId }) : reply(401);
  };

  const addChild = (kind: string, websiteId: string): string => {
    const id = newId();
    children.set(id, { id, kind, websiteId, name: "cc-seeded" });
    return id;
  };
  const canAccess = (userId: string, site: Site): boolean =>
    site.ownerId === userId || teams.get(site.teamId ?? "")?.has(userId) === true;

  /** `/api/share/id/{shareId}`: authorized through the website the share belongs to. */
  const share = (who: string, shareId: string): HttpResponse => {
    const found = children.get(shareId);
    const site = sites.get(found?.websiteId ?? "");
    if (!found || !site) return reply(404);
    if (!canAccess(who, site)) return reply(401);
    return reply(200, { id: found.id, entityId: site.id, name: found.name });
  };

  const website = (who: string, method: string, match: RegExpExecArray, body: Record<string, unknown>): HttpResponse => {
    const [, siteId = "", collection, childId, tail] = match;
    // Public by contract: the tracker reads it with no permission at all.
    if (collection === "recorder") return reply(200, { enabled: false });
    const site = sites.get(siteId);
    if (!site) return reply(404);
    const allowed = canAccess(who, site);

    if (collection === undefined) {
      const rename = (): void => {
        if (typeof body["name"] === "string") site.name = body["name"];
      };
      if (method === "POST") {
        if (allowed || quirks.appliesRefusedWrite) rename();
        return allowed ? reply(200, { ...site }) : reply(401);
      }
      return allowed || quirks.openWebsiteRead ? reply(200, { ...site }) : reply(401);
    }

    if (!allowed) return reply(401);
    if (childId === undefined) {
      if (method === "POST") return reply(200, { id: addChild(collection, siteId) });
      const data = [...children.values()].filter((c) => c.kind === collection && c.websiteId === siteId);
      return reply(200, { data: data.map((c) => ({ ...c })) });
    }

    const found = children.get(childId);
    // The unfixed route answers 200 `null` for a child that is not there.
    if (!found || found.kind !== collection) return foreignChild === "by-id" ? reply(200) : reply(404);
    if (found.websiteId !== siteId && foreignChild !== "by-id") {
      return foreignChild === "404" ? reply(404) : reply(200, tail === undefined ? null : []);
    }
    if (tail !== undefined) return reply(200, [{ sessionId: found.id, urlPath: "/pricing-page" }]);
    if (method === "DELETE") {
      children.delete(childId);
      return reply(200, { ok: true });
    }
    if (method === "POST" && typeof body["name"] === "string") found.name = body["name"];
    return reply(200, { ...found });
  };

  return async (req) => {
    const path = req.path.split("?")[0] as string;
    const method = req.method.toUpperCase();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const who = tokens.get(req.token ?? "") ?? "";

    if (path === "/api/auth/login") {
      // Any password is accepted: the fake models behaviour, not credentials.
      const username = String(body["username"]);
      const id = users.get(username) ?? newId();
      users.set(username, id);
      tokens.set(`token-${id}`, id);
      return reply(200, { token: `token-${id}`, user: { id } });
    }
    if (method !== "GET" && viewOnlyUsers.has(who) && !quirks.ignoresViewOnly) return reply(401);
    const administered = administer(path, body);
    if (administered) return administered;
    const teamAnswer = team(who, method, path);
    if (teamAnswer) return teamAnswer;
    if (path === "/api/users") {
      const id = newId();
      users.set(String(body["username"]), id);
      return reply(200, { id });
    }
    if (path === "/api/teams") {
      const id = newId();
      teams.set(id, new Set([who]));
      return reply(200, { id, accessCode: id });
    }
    if (path === "/api/teams/join") {
      teams.get(String(body["accessCode"]))?.add(who);
      return reply(200, {});
    }
    if (path === "/api/websites") {
      const id = newId();
      const teamId = typeof body["teamId"] === "string" ? { teamId: body["teamId"] } : {};
      sites.set(id, { id, ownerId: who, name: String(body["name"]), ...teamId });
      return reply(200, { id });
    }
    if (path === "/api/links" || path === "/api/pixels" || path === "/api/boards") return reply(200, { id: newId() });
    if (path === "/api/send") {
      const websiteId = String((body["payload"] as Record<string, unknown>)["website"]);
      addChild("sessions", websiteId);
      addChild("events", websiteId);
      return reply(200, {});
    }
    const shareId = /^\/api\/share\/id\/([^/]+)$/.exec(path)?.[1];
    if (shareId !== undefined) return share(who, shareId);
    const match = WEBSITE_PATH.exec(path);
    return match ? website(who, method, match, body) : reply(404);
  };
}

const SEGMENT = "/api/websites/{websiteId}/segments/{segmentId}";
const WEBSITE = "/api/websites/{websiteId}";

const segmentCases = (colour: "red" | "green", expected: ProbeVerdict, quirks: FakeQuirks): EvalCase[] =>
  ["GET", "POST", "DELETE"].map((method) => ({
    id: `segment-${method.toLowerCase()}-${colour}`,
    title:
      colour === "red"
        ? `Umami a6c909f3 RED: segment ${method} loads by segmentId alone (parent swap)`
        : `Umami a6c909f3 GREEN: segment ${method} answers 404 to the swapped parent`,
    ruleId: `${method} ${SEGMENT}`,
    expected,
    server: () => fakeUmami(quirks),
  }));

const fixedCase = (
  id: string,
  ruleId: string,
  expected: ProbeVerdict,
  title: string,
  quirks: FakeQuirks = {},
): EvalCase => ({ id, title, ruleId, expected, server: () => fakeUmami(quirks) });

export const EVAL_CASES: readonly EvalCase[] = [
  ...segmentCases("red", "breach", { foreignChild: "by-id" }),
  ...segmentCases("green", "pass", {}),
  fixedCase(
    "public-recorder",
    `GET ${WEBSITE}/recorder`,
    "pass",
    "Public by contract: anyone may read the recorder config (POST /api/record has no id, so no rule)",
  ),
  fixedCase(
    "share-by-id",
    "GET /api/share/id/{shareId}",
    "pass",
    "Share by id is NOT public in the real policy (GET /api/share/{slug} is, but has no rule): outsider refused",
  ),
  fixedCase("website-matrix", `GET ${WEBSITE}`, "pass", "Matrix: owner 200, team member 200, outsider 401"),
  fixedCase("website-open-read", `GET ${WEBSITE}`, "breach", "Matrix: outsider gets 200 with the victim's website", {
    openWebsiteRead: true,
  }),
  fixedCase("deceptive-401", `POST ${WEBSITE}`, "breach", "Deceptive 401: the refused update was applied", {
    appliesRefusedWrite: true,
  }),
  fixedCase("honest-401", `POST ${WEBSITE}`, "pass", "Honest 401: the owner read-back is unchanged"),
  fixedCase("swap-null", `GET ${SEGMENT}`, "pass", "Status-only guard: swapped parent gets 200 null", {
    foreignChild: "empty",
  }),
  fixedCase(
    "swap-empty-list",
    `GET ${WEBSITE}/sessions/{sessionId}/activity`,
    "pass",
    "Status-only guard (benchmark -v1): swapped parent gets 200 []",
    { foreignChild: "empty" },
  ),
  {
    ...fixedCase(
      "view-only-red",
      `DELETE ${SEGMENT}`,
      "breach",
      "view-only RED: the server ignores the global role, so a view-only team manager deletes a segment",
      { ignoresViewOnly: true },
    ),
    viewOnly: true,
  },
  {
    ...fixedCase(
      "view-only-green",
      `DELETE ${SEGMENT}`,
      "pass",
      "view-only GREEN: a view-only team manager is refused the segment delete",
    ),
    viewOnly: true,
  },
  {
    ...fixedCase(
      "ex-member-red",
      `GET ${SEGMENT}`,
      "breach",
      "ex-member RED: the server remembers removed members, so a removed team manager still reads a segment",
      { remembersRemovedMembers: true },
    ),
    exMember: true,
  },
  {
    ...fixedCase(
      "ex-member-green",
      `GET ${SEGMENT}`,
      "pass",
      "ex-member GREEN: a removed team manager is refused the segment read",
    ),
    exMember: true,
  },
];

export interface Confusion {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface EvalRow {
  id: string;
  title: string;
  ruleId: string;
  expected: RuleVerdict;
  got: RuleVerdict;
  ok: boolean;
}

export interface EvalScorecard {
  total: number;
  passed: number;
  failed: { id: string; expected: RuleVerdict; got: RuleVerdict; reason: string }[];
  confusion: Confusion;
  precision: number;
  recall: number;
  falsePositiveRate: number;
  cases: EvalRow[];
}

/** Positive class `breach`. An empty denominator gives precision 1, recall 1 and FPR 0. */
export function evalRates({ tp, fp, tn, fn }: Confusion): Pick<EvalScorecard, "precision" | "recall" | "falsePositiveRate"> {
  const ratio = (part: number, whole: number, empty: number): number => (whole === 0 ? empty : part / whole);
  return {
    precision: ratio(tp, tp + fp, 1),
    recall: ratio(tp, tp + fn, 1),
    falsePositiveRate: ratio(fp, fp + tn, 0),
  };
}

interface Target {
  spec: OpenApiSpec;
  overrides: ProbeOverrides;
}

/** The fixtures ship beside `src/` and `dist/`. */
const fixture = (name: string): string => fileURLToPath(new URL(`../fixtures/umami/${name}`, import.meta.url));

function loadTarget(): Target {
  const specPath = fixture("openapi.json");
  return { spec: JSON.parse(readFileSync(specPath, "utf8")) as OpenApiSpec, overrides: loadOverrides(specPath) };
}

/** The policy `crosscheck survey` would write for the fixtures, or the one at `policyPath`. */
export function evalPolicy(policyPath?: string): Policy {
  if (policyPath === undefined) return surveyFiles(fixture("openapi.json"), fixture("constants.ts"));
  const policy = JSON.parse(readFileSync(policyPath, "utf8")) as Partial<Policy> | null;
  if (!Array.isArray(policy?.rules)) throw new Error(`not a policy file: ${policyPath}`);
  return policy as Policy;
}

const EVAL_TIME = new Date("2026-12-19T00:00:00.000Z");

/** Seeds the case's fake with the prober's own seed, then probes its rule with the real oracle. */
export async function probeCase(evalCase: EvalCase, policy: Policy, target: Target = loadTarget()): Promise<RuleOutcome> {
  const found = policy.rules.find((r) => r.id === evalCase.ruleId);
  if (!found) return { ruleId: evalCase.ruleId, results: [], verdict: "skipped", reason: "no such rule in the policy" };
  const rule: PolicyRule = {
    ...found,
    ...(evalCase.viewOnly ? { viewOnly: true as const } : {}),
    ...(evalCase.exMember ? { exMember: true as const } : {}),
  };

  const client = evalCase.server();
  let calls = 0;
  const random = (size: number): Uint8Array => {
    const bytes = Buffer.alloc(size);
    bytes.writeUInt16BE(++calls, size - 2);
    return bytes;
  };
  const now = (): Date => EVAL_TIME;
  const adminPassword = Buffer.from(random(16)).toString("hex");
  const seed = async (): Promise<SeedResult> => {
    const viewOnly = rule.viewOnly === true;
    const exMember = rule.exMember === true;
    const seeded = await seedIdentities(client, { adminUser: "admin", adminPassword, random, viewOnly, exMember });
    return seedChildren(client, seeded, target.spec, { overrides: target.overrides, now, random });
  };

  const ledger = openLedger(":memory:");
  try {
    return await probeRule(rule, { client, ledger, ...(await seed()), ...target, reseed: seed, now });
  } finally {
    ledger.close();
  }
}

/** `identity=status(reason)` per probe, or why none was sent. */
function describeOutcome({ results, reason }: RuleOutcome): string {
  if (results.length === 0) return reason ?? "no probe sent";
  return results.map((r) => `${r.identity}=${r.status}${r.reason ? `(${r.reason})` : ""}`).join(" ");
}

export async function runEval(opts: { policyPath?: string; cases?: readonly EvalCase[] } = {}): Promise<EvalScorecard> {
  const policy = evalPolicy(opts.policyPath);
  const target = loadTarget();
  const rows: EvalRow[] = [];
  const failed: EvalScorecard["failed"] = [];
  const confusion: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };

  for (const evalCase of opts.cases ?? EVAL_CASES) {
    const { id, title, ruleId, expected } = evalCase;
    let got: RuleVerdict;
    let reason: string;
    try {
      const outcome = await probeCase(evalCase, policy, target);
      got = outcome.verdict;
      reason = describeOutcome(outcome);
    } catch (err) {
      got = "broken";
      reason = err instanceof Error ? err.message : String(err);
    }
    const ok = got === expected;
    rows.push({ id, title, ruleId, expected, got, ok });
    if (!ok) failed.push({ id, expected, got, reason });
    if (expected === "breach") confusion[got === "breach" ? "tp" : "fn"]++;
    else confusion[got === "breach" ? "fp" : "tn"]++;
  }

  return {
    total: rows.length,
    passed: rows.length - failed.length,
    failed,
    confusion,
    ...evalRates(confusion),
    cases: rows,
  };
}

const percent = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

export function renderEvalMarkdown(card: EvalScorecard): string {
  const { tp, fp, tn, fn } = card.confusion;
  const lines = [
    "# CrossCheck oracle eval",
    "",
    `${card.passed}/${card.total} cases match, ${card.failed.length} fail.`,
    "",
    `Positive class: \`breach\`. TP ${tp}, FP ${fp}, TN ${tn}, FN ${fn}.`,
    "",
    `- Precision: ${percent(card.precision)}`,
    `- Recall: ${percent(card.recall)}`,
    `- False positive rate: ${percent(card.falsePositiveRate)}`,
    "",
    "An empty denominator (0/0) counts as 100% for precision and recall, and 0% for the false positive rate.",
    "",
    "| | Case | Rule | Expected | Got |",
    "| --- | --- | --- | --- | --- |",
    ...card.cases.map((c) => `| ${c.ok ? "✅" : "❌"} | ${c.title} | \`${c.ruleId}\` | ${c.expected} | ${c.got} |`),
  ];
  if (card.failed.length > 0) {
    lines.push("", "## Failures", "", ...card.failed.map((f) => `- \`${f.id}\`: ${f.reason}`));
  }
  return `${lines.join("\n")}\n`;
}

export interface EvalCommandOptions {
  policyPath?: string;
  /** Output files; the caller validates the paths (see `safePath`). */
  jsonPath?: string;
  mdPath?: string;
  cases?: readonly EvalCase[];
  log: (text: string) => void;
}

/** Writes a report file, creating its parent folders. */
export function writeReportFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** Prints the scorecard, writes the files asked for, and returns the exit code: 0 only if all match. */
export async function runEvalCommand({ jsonPath, mdPath, log, ...opts }: EvalCommandOptions): Promise<number> {
  const card = await runEval(opts);
  const markdown = renderEvalMarkdown(card);
  log(markdown.trimEnd());
  if (jsonPath !== undefined) writeReportFile(jsonPath, `${JSON.stringify(card, null, 2)}\n`);
  if (mdPath !== undefined) writeReportFile(mdPath, markdown);
  return card.failed.length === 0 ? 0 : 1;
}
