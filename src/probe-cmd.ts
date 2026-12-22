import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Ledger } from "./ledger.js";
import type { ProbeOverrides } from "./probe-request.js";
import {
  isAlwaysDenied,
  probeRule,
  seedIdentities,
  type HttpClient,
  type RuleOutcome,
  type RuleVerdict,
} from "./prober.js";
import { formatSeedReport, seedChildren } from "./seed-children.js";
import { loadPolicy, type Action, type OpenApiSpec } from "./surveyor.js";

const ACTION_RANK: Record<Action, number> = { view: 0, update: 1, delete: 2 };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Throws unless `url` is an http(s) URL whose host is localhost, 127.0.0.1 or [::1]. */
export function assertLocalUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`--umami-url is not a valid URL: ${url}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`--umami-url must be http or https, got ${parsed.protocol}`);
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`refusing to probe non-local host "${parsed.hostname}": only localhost, 127.0.0.1 and [::1] are allowed`);
  }
}

export interface ProbeCommandOptions {
  policyPath: string;
  policySha: string;
  /** The target's OpenAPI spec: probe requests are built from each rule's operation. */
  spec: OpenApiSpec;
  /** Per-operation query/body values the spec does not declare. */
  overrides?: ProbeOverrides;
  umamiUrl: string;
  adminUser: string;
  adminPassword: string;
  /** Probe at most this many rules (after `--rule` selection). */
  limit?: number;
  /** Probe only these rule ids. */
  rules?: readonly string[];
  /** Evidence file for every probe outcome. The caller validates the path (see `safePath`). */
  jsonPath?: string;
  client: HttpClient;
  ledger: Ledger;
  /** Optional hook called before every write (update/delete) rule, ahead of the reseed. */
  resetDb?: () => Promise<void>;
  log: (line: string) => void;
}

export interface ProbeSummary {
  total: number;
  counts: Record<RuleVerdict, number>;
  outcomes: RuleOutcome[];
}

/** One record per request sent; rules that sent none are listed under `unprobed`. */
function writeEvidence(path: string, summary: ProbeSummary): void {
  const probes = summary.outcomes.flatMap((o) =>
    o.results.map((r) => ({
      rule: o.ruleId,
      identity: r.identity,
      expect: r.expect,
      method: r.method,
      path: r.path,
      status: r.status,
      verdict: r.verdict,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.shape ? { shape: r.shape } : {}),
      ...(r.body === undefined ? {} : { body: r.body }),
      ...(r.ownerBody === undefined ? {} : { ownerBody: r.ownerBody }),
    })),
  );
  const unprobed = summary.outcomes
    .filter((o) => o.results.length === 0)
    .map((o) => ({ rule: o.ruleId, verdict: o.verdict, reason: o.reason ?? "" }));
  const evidence = { total: summary.total, counts: summary.counts, probes, unprobed };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(evidence, null, 2)}\n`);
}

/** `identity=status`; a swap, view-only or ex-member probe also says why, since its status alone does not. */
function describeResult({ identity, status, reason }: RuleOutcome["results"][number]): string {
  const why = isAlwaysDenied(identity) && reason ? `(${reason})` : "";
  return `${identity}=${status}${why}`;
}

/**
 * Local-only live probe: seeds three identities (and `view-only` or `ex-member` if a selected rule asks for it),
 * probes the selected rules, prints one line per rule.
 */
export async function runProbeCommand(opts: ProbeCommandOptions): Promise<ProbeSummary> {
  assertLocalUrl(opts.umamiUrl);
  const policy = loadPolicy(opts.policyPath, opts.policySha);

  let rules = policy.rules;
  if (opts.rules !== undefined && opts.rules.length > 0) {
    const wanted = new Set(opts.rules);
    const known = new Set(rules.map((r) => r.id));
    const unknown = [...wanted].filter((id) => !known.has(id));
    if (unknown.length > 0) throw new Error(`unknown rule id: ${unknown.join(", ")}`);
    rules = rules.filter((r) => wanted.has(r.id));
  }
  // Reads first, then updates, then deletes (stable within each group).
  rules = rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => ACTION_RANK[a.rule.action] - ACTION_RANK[b.rule.action] || a.index - b.index)
    .map((entry) => entry.rule);
  if (opts.limit !== undefined) rules = rules.slice(0, opts.limit);

  const overrides = opts.overrides ? { overrides: opts.overrides } : {};
  const viewOnly = rules.some((rule) => rule.viewOnly);
  const exMember = rules.some((rule) => rule.exMember);
  const seed = async () => {
    const { adminUser, adminPassword } = opts;
    const seeded = await seedIdentities(opts.client, { adminUser, adminPassword, viewOnly, exMember });
    return seedChildren(opts.client, seeded, opts.spec, overrides);
  };
  let { identities, resources } = await seed();
  for (const line of formatSeedReport(resources.seedReport ?? [])) opts.log(line);

  const counts: Record<RuleVerdict, number> = { pass: 0, breach: 0, broken: 0, skipped: 0 };
  const outcomes: RuleOutcome[] = [];
  for (const rule of rules) {
    let outcome: RuleOutcome;
    let reseedError: string | undefined;
    if (rule.action !== "view") {
      // Isolate every write rule: fresh randomized identities and resources.
      try {
        if (opts.resetDb) await opts.resetDb();
        ({ identities, resources } = await seed());
      } catch (err) {
        reseedError = err instanceof Error ? err.message : String(err);
      }
    }
    if (reseedError !== undefined) {
      outcome = { ruleId: rule.id, results: [], verdict: "broken", reason: `reseed_failed: ${reseedError}` };
    } else {
      outcome = await probeRule(rule, {
        client: opts.client,
        ledger: opts.ledger,
        identities,
        resources,
        spec: opts.spec,
        ...overrides,
        reseed: async () => {
          const fresh = await seed();
          ({ identities, resources } = fresh);
          return fresh;
        },
      });
    }
    outcomes.push(outcome);
    counts[outcome.verdict]++;
    const detail =
      outcome.results.length > 0
        ? outcome.results.map(describeResult).join(" ")
        : (outcome.reason ?? "");
    opts.log(`${outcome.verdict} ${rule.id} ${detail}`.trimEnd());
  }
  opts.log(
    `summary: ${outcomes.length} rules, ${counts.pass} pass, ${counts.breach} breach, ${counts.broken} broken, ${counts.skipped} skipped`,
  );
  const summary = { total: outcomes.length, counts, outcomes };
  if (opts.jsonPath !== undefined) writeEvidence(opts.jsonPath, summary);
  return summary;
}
