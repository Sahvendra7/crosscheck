import type { Ledger } from "./ledger.js";

/** Read-only SonarQube Cloud client: takes an API path (with query) and returns the parsed JSON. */
export type SonarClient = (path: string) => Promise<unknown>;

export const SONAR_BASE_URL = "https://sonarcloud.io";

/** Real client over global `fetch`. These read endpoints need no token for a public project. */
export function createSonarClient(
  baseUrl: string = SONAR_BASE_URL,
  fetchImpl: typeof fetch = fetch,
): SonarClient {
  const base = baseUrl.replace(/\/+$/, "");
  return async (path) => {
    const res = await fetchImpl(`${base}${path}`, { headers: { Accept: "application/json" } });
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

export async function fetchNewIssues(sonar: SonarClient, projectKey: string, pr: number): Promise<SonarIssue[]> {
  const body = asRecord(
    await sonar(
      `/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&pullRequest=${encodeURIComponent(String(pr))}&resolved=false`,
    ),
  );
  const list = Array.isArray(body?.["issues"]) ? (body["issues"] as unknown[]) : [];
  const out: SonarIssue[] = [];
  for (const item of list) {
    const rec = asRecord(item);
    if (!rec) continue;
    out.push({
      rule: str(rec["rule"]) ?? "",
      severity: str(rec["severity"]) ?? "",
      type: str(rec["type"]) ?? "",
      message: str(rec["message"]) ?? "",
      component: str(rec["component"]) ?? "",
      line: typeof rec["line"] === "number" ? rec["line"] : null,
    });
  }
  return out;
}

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
              receipt.issues = await fetchNewIssues(sonar, projectKey, pr);
            } catch {
              // Issues are a convenience for feedback; the verdict stands without them.
            }
          }
          ledger.append({
            type: "GATE_VERDICT",
            at: receipt.at,
            pr,
            headSha,
            analyzedSha: analyzed,
            status,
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
