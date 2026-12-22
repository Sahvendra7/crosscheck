import type { Ledger } from "./ledger.js";
import { trimTrailing } from "./trim.js";

/** Read-only SonarQube Cloud client: takes an API path (with query) and returns the parsed JSON. */
export type SonarClient = (path: string) => Promise<unknown>;

export const SONAR_BASE_URL = "https://sonarcloud.io";

/**
 * Real client over global `fetch`. A public project needs no token; a non-empty one is sent as a bearer
 * token and is scrubbed from any error, because errors can end up in the ledger.
 */
export function createSonarClient(
  baseUrl: string = SONAR_BASE_URL,
  fetchImpl: typeof fetch = fetch,
  token?: string,
): SonarClient {
  const base = trimTrailing(baseUrl, "/");
  const secret = token?.trim() ?? "";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (secret !== "") headers["Authorization"] = `Bearer ${secret}`;
  return async (path) => {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, { headers });
    } catch (err) {
      if (secret === "") throw err;
      // Not chained as `cause`: the original message may quote the header.
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`sonar request ${path} failed: ${message.split(secret).join("***")}`);
    }
    if (!res.ok) throw new Error(`sonar request ${path} failed with status ${res.status}`);
    return (await res.json()) as unknown;
  };
}

export type GateStatus = "OK" | "ERROR" | "WARN" | "NONE" | "TIMEOUT" | "CONFLICT";

export interface SonarCondition {
  status: string;
  metricKey: string;
  comparator?: string;
  errorThreshold?: string;
  actualValue?: string;
}

export interface SonarIssue {
  rule: string;
  severity: string;
  type: string;
  message: string;
  component: string;
  line: number | null;
}

export interface SonarReceipt {
  pr: number;
  headSha: string;
  /** The commit SHA Sonar says it analyzed; empty on TIMEOUT and CONFLICT (no verdict was read for headSha). */
  analyzedSha: string;
  status: GateStatus;
  conditions: SonarCondition[];
  issues?: SonarIssue[];
  /** Sonar's measures for the PR; only on OK, and only when they were read in time. */
  measures?: Record<string, string>;
  at: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** The SHA Sonar last analyzed for PR `pr`, or undefined when the PR is not listed yet. */
async function analyzedShaOf(sonar: SonarClient, projectKey: string, pr: number): Promise<string | undefined> {
  const body = asRecord(await sonar(`/api/project_pull_requests/list?project=${encodeURIComponent(projectKey)}`));
  const list = Array.isArray(body?.["pullRequests"]) ? (body["pullRequests"] as unknown[]) : [];
  for (const item of list) {
    const rec = asRecord(item);
    if (rec && str(rec["key"]) === String(pr)) return str(asRecord(rec["commit"])?.["sha"]);
  }
  return undefined;
}

function parseConditions(raw: unknown): SonarCondition[] {
  if (!Array.isArray(raw)) return [];
  const out: SonarCondition[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const cond: SonarCondition = { status: str(rec["status"]) ?? "NONE", metricKey: str(rec["metricKey"]) ?? "" };
    for (const key of ["comparator", "errorThreshold", "actualValue"] as const) {
      const v = str(rec[key]);
      if (v !== undefined) cond[key] = v;
    }
    out.push(cond);
  }
  return out;
}

function parseGateStatus(raw: unknown): Exclude<GateStatus, "TIMEOUT" | "CONFLICT"> {
  return raw === "OK" || raw === "ERROR" || raw === "WARN" ? raw : "NONE";
}

/** The records of the array `field` in `body`; anything else is dropped. */
function recordsOf(body: unknown, field: string): Record<string, unknown>[] {
  const list = asRecord(body)?.[field];
  if (!Array.isArray(list)) return [];
  return list.map(asRecord).filter((rec) => rec !== undefined);
}

/**
 * The PR's open issues and unreviewed security hotspots, with repo-relative paths. One endpoint failing
 * keeps the other's results; only both failing throws.
 */
export async function fetchSonarPrIssues(sonar: SonarClient, projectKey: string, pr: number): Promise<SonarIssue[]> {
  const key = encodeURIComponent(projectKey);
  const prParam = encodeURIComponent(String(pr));
  const prefix = `${projectKey}:`;
  const toIssue = (rec: Record<string, unknown>, rule: string, severity: string, type: string): SonarIssue => {
    const component = str(rec["component"]) ?? "";
    return {
      rule,
      severity,
      type,
      message: str(rec["message"]) ?? "",
      component: component.startsWith(prefix) ? component.slice(prefix.length) : component,
      line: typeof rec["line"] === "number" ? rec["line"] : null,
    };
  };

  const [issues, hotspots] = await Promise.allSettled([
    (async () =>
      recordsOf(
        await sonar(`/api/issues/search?componentKeys=${key}&pullRequest=${prParam}&resolved=false&ps=100`),
        "issues",
      ).map((r) => toIssue(r, str(r["rule"]) ?? "", str(r["severity"]) ?? "", str(r["type"]) ?? "")))(),
    (async () =>
      recordsOf(
        await sonar(`/api/hotspots/search?projectKey=${key}&pullRequest=${prParam}&status=TO_REVIEW&ps=100`),
        "hotspots",
      ).map((r) =>
        toIssue(r, str(r["ruleKey"]) ?? "", str(r["vulnerabilityProbability"]) ?? "", "SECURITY_HOTSPOT"),
      ))(),
  ]);
  if (issues.status === "rejected" && hotspots.status === "rejected") throw issues.reason;
  return [issues, hotspots].flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

const MEASURE_METRICS = [
  "new_coverage",
  "new_security_rating",
  "new_reliability_rating",
  "new_maintainability_rating",
  "new_security_hotspots",
];

/** A PR's new-code measures, by metric key. A metric Sonar did not report (a PR with only tests has no coverage) is left out. */
export async function fetchSonarPrMeasures(
  sonar: SonarClient,
  projectKey: string,
  pr: number,
): Promise<Record<string, string>> {
  const body = await sonar(
    `/api/measures/component?component=${encodeURIComponent(projectKey)}&pullRequest=${encodeURIComponent(String(pr))}&metricKeys=${MEASURE_METRICS.join(",")}`,
  );
  const measures: Record<string, string> = {};
  for (const rec of recordsOf(asRecord(body)?.["component"], "measures")) {
    const metric = str(rec["metric"]);
    if (metric === undefined || !MEASURE_METRICS.includes(metric)) continue;
    const periods = Array.isArray(rec["periods"]) ? rec["periods"][0] : undefined;
    const value = str(asRecord(periods)?.["value"]) ?? str(asRecord(rec["period"])?.["value"]) ?? str(rec["value"]);
    if (value !== undefined) measures[metric] = value;
  }
  return measures;
}

const MEASURES_TIMEOUT_MS = 10_000;

/** Telemetry must not hold a merge: undefined when the fetch failed, took over 10 s in total, or found nothing. */
async function boundedMeasures(
  sonar: SonarClient,
  projectKey: string,
  pr: number,
): Promise<Record<string, string> | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      // The global timer, so fake timers cover it; it must not keep the process alive.
      timer = setTimeout(resolve, MEASURES_TIMEOUT_MS) as unknown as NodeJS.Timeout;
      timer.unref?.();
    });
    const found = await Promise.race([fetchSonarPrMeasures(sonar, projectKey, pr), timeout]);
    return found && Object.keys(found).length > 0 ? found : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** @deprecated Use `fetchSonarPrIssues`. */
export const fetchNewIssues = fetchSonarPrIssues;

export interface WaitForGateOptions {
  sonar: SonarClient;
  projectKey: string;
  pr: number;
  headSha: string;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  pollMs?: number;
  timeoutMs?: number;
  ledger: Ledger;
  /** Unit that owns the PR; only used to attribute a NEEDS_YOU event. Defaults to `pr-<pr>`. */
  unitId?: string;
  /** Asked once per poll; a conflicting PR runs no CI, so Sonar would never analyze it. */
  isConflicting?: () => Promise<boolean>;
}

/**
 * Wait until Sonar has analyzed exactly `headSha` for the PR, then read the gate verdict.
 * A verdict is never trusted before the PR's analyzed commit equals `headSha`, and it is
 * re-checked afterwards so a push that lands mid-read cannot leak an older verdict.
 * On timeout the receipt has status `TIMEOUT`, and on a conflicting PR `CONFLICT`; either way
 * `NEEDS_YOU` is appended and no verdict is recorded.
 */
export async function waitForGate(opts: WaitForGateOptions): Promise<SonarReceipt> {
  const { sonar, projectKey, pr, headSha, now, sleep, ledger } = opts;
  const pollMs = opts.pollMs ?? 10_000;
  const timeoutMs = opts.timeoutMs ?? 900_000;
  const deadline = now().getTime() + timeoutMs;
  let lastSeen = "no analysis yet";

  const giveUp = (status: "TIMEOUT" | "CONFLICT", reason: string): SonarReceipt => {
    const at = now().toISOString();
    ledger.append({ type: "NEEDS_YOU", at, unitId: opts.unitId ?? `pr-${pr}`, reason });
    return { pr, headSha, analyzedSha: "", status, conditions: [], at };
  };

  for (;;) {
    let conflicting = false;
    try {
      conflicting = (await opts.isConflicting?.()) ?? false;
    } catch {
      // Unknown for this poll: keep waiting for Sonar.
    }
    if (conflicting) {
      return giveUp("CONFLICT", `PR #${pr} at ${headSha} conflicts with master; Sonar will not analyze it`);
    }

    try {
      const analyzed = await analyzedShaOf(sonar, projectKey, pr);
      if (analyzed === headSha) {
        const body = asRecord(
          await sonar(
            `/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}&pullRequest=${encodeURIComponent(String(pr))}`,
          ),
        );
        const ps = asRecord(body?.["projectStatus"]);
        // Re-check: if the analyzed commit moved while we read, this verdict may belong to another SHA.
        if ((await analyzedShaOf(sonar, projectKey, pr)) === headSha) {
          const status = parseGateStatus(ps?.["status"]);
          const receipt: SonarReceipt = {
            pr,
            headSha,
            analyzedSha: analyzed,
            status,
            conditions: parseConditions(ps?.["conditions"]),
            at: now().toISOString(),
          };
          if (status === "ERROR" || status === "WARN") {
            try {
              receipt.issues = await fetchSonarPrIssues(sonar, projectKey, pr);
            } catch {
              // Issues are a convenience for feedback; the verdict stands without them.
            }
          }
          if (status === "OK") {
            const measures = await boundedMeasures(sonar, projectKey, pr);
            if (measures) receipt.measures = measures;
          }
          ledger.append({
            type: "GATE_VERDICT",
            at: receipt.at,
            pr,
            headSha,
            analyzedSha: analyzed,
            status,
            ...(receipt.measures ? { measures: receipt.measures } : {}),
          });
          return receipt;
        }
        lastSeen = "analyzed commit changed while reading the verdict";
      } else {
        lastSeen = analyzed === undefined ? "PR not analyzed yet" : `analyzed ${analyzed}`;
      }
    } catch (err) {
      lastSeen = `sonar error: ${err instanceof Error ? err.message : String(err)}`;
    }

    if (now().getTime() >= deadline) break;
    await sleep(pollMs);
  }

  return giveUp("TIMEOUT", `SonarQube gate for PR #${pr} at ${headSha} timed out after ${timeoutMs} ms (${lastSeen})`);
}
