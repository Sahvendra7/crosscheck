import type { Ledger } from "./ledger.js";
import { probeRule, seedIdentities, type HttpClient, type RuleOutcome, type RuleVerdict } from "./prober.js";
import { loadPolicy, type OpenApiSpec } from "./surveyor.js";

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
  umamiUrl: string;
  adminUser: string;
  adminPassword: string;
  /** Probe at most this many rules (after `--rule` selection). */
  limit?: number;
  /** Probe only these rule ids. */
  rules?: readonly string[];
  client: HttpClient;
  ledger: Ledger;
  log: (line: string) => void;
}

export interface ProbeSummary {
  total: number;
  counts: Record<RuleVerdict, number>;
  outcomes: RuleOutcome[];
}

/** Local-only live probe: seeds three identities, probes the selected rules, prints one line per rule. */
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
  if (opts.limit !== undefined) rules = rules.slice(0, opts.limit);

  const { identities, resources } = await seedIdentities(opts.client, {
    adminUser: opts.adminUser,
    adminPassword: opts.adminPassword,
  });

  const counts: Record<RuleVerdict, number> = { pass: 0, breach: 0, broken: 0, skipped: 0 };
  const outcomes: RuleOutcome[] = [];
  for (const rule of rules) {
    const outcome = await probeRule(rule, { client: opts.client, ledger: opts.ledger,
      identities,
      resources,
      spec: opts.spec,
    });
    outcomes.push(outcome);
    counts[outcome.verdict]++;
    const detail =
      outcome.results.length > 0
        ? outcome.results.map((r) => `${r.identity}=${r.status}`).join(" ")
        : (outcome.reason ?? "");
    opts.log(`${outcome.verdict} ${rule.id} ${detail}`.trimEnd());
  }
  opts.log(
    `summary: ${outcomes.length} rules, ${counts.pass} pass, ${counts.breach} breach, ${counts.broken} broken, ${counts.skipped} skipped`,
  );
  return { total: outcomes.length, counts, outcomes };
}
