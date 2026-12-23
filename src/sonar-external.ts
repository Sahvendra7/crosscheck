/*
 * `crosscheck export-sonar-issues`: the distinct access-control breaches of a run as SonarQube Cloud
 * Generic Issue Data (`sonar.externalIssuesReportPaths`). Nothing is copied from a response: only the policy
 * rule, the identity, the HTTP status and the reason code reach the report.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { isSameFile, safePath } from "./cli-args.js";
import { readLedgerRows, toEntries, type LedgerEvent } from "./ledger.js";
import { readLedgerJsonl } from "./ledger-jsonl.js";
import { findStubs } from "./report.js";
import { surveyOperations, type OpenApiSpec } from "./surveyor.js";

export interface Breach {
  rule: string;
  identity: string;
  status: number;
  reason: string;
}

export interface SonarRule {
  id: string;
  name: string;
  description: string;
  engineId: "crosscheck";
  cleanCodeAttribute: "TRUSTWORTHY";
  impacts: { softwareQuality: "SECURITY"; severity: "BLOCKER" }[];
}

export interface SonarIssue {
  ruleId: string;
  primaryLocation: { message: string; filePath: string; textRange: { startLine: number } };
}

export interface SonarReport {
  rules: SonarRule[];
  issues: SonarIssue[];
}

interface Kind {
  id: string;
  name: string;
  description: string;
  who: string;
}

const KINDS: Record<string, Kind> = {
  hostile: {
    id: "crosscheck-hostile-access",
    name: "A user from another account can use an object they do not own",
    description: "A logged-in user who owns nothing in the target got a success answer from a route that has to refuse them.",
    who: "a user from another account",
  },
  "hostile-swap": {
    id: "crosscheck-parent-swap",
    name: "A child object can be reached through the wrong parent",
    description:
      "A user from another account named their own parent object in the URL and the victim's child object after it, and the route answered with success instead of refusing.",
    who: "a user from another account",
  },
  "view-only": {
    id: "crosscheck-view-only-access",
    name: "A user with the view-only role can change data",
    description: "A team manager whose global role is view-only was allowed to change data that this role must not touch.",
    who: "a team manager with the view-only role",
  },
  "ex-member": {
    id: "crosscheck-ex-member-access",
    name: "A removed team member keeps access",
    description: "A team manager who was removed from the team, and still holds a valid login, was still allowed in.",
    who: "a team manager who was removed from the team",
  },
};

const GENERIC: Omit<Kind, "who"> = {
  id: "crosscheck-access-control",
  name: "A user was allowed what the access policy denies",
  description: "A probed identity got a success answer from a route whose access policy denies it.",
};

const kindOf = (identity: string): Kind => KINDS[identity] ?? { ...GENERIC, who: `the ${identity} identity` };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `GET /api/websites/{websiteId}/x` -> `website`: the parent a swap probe replaces. */
const parentOf = (rule: string): string => /\{(\w*)Id\}/.exec(rule)?.[1] ?? "parent";

/** A unit id is `<aspect>:<rule id>`. */
const ruleOf = (unitId: string): string => unitId.slice(unitId.indexOf(":") + 1);

function toBreach(rule: string, identity: string, status: unknown, reason: unknown, where: string): Breach {
  if (typeof status !== "number") throw new Error(`${where} is a breach without an HTTP status`);
  return { rule, identity, status, reason: typeof reason === "string" ? reason : "" };
}

/** Breaches of runs that were not stubs: a stub run's breaches are simulated. Stubs are matched by rule. */
function ledgerBreaches(events: readonly LedgerEvent[]): Breach[] {
  const stubRules = new Set([...findStubs(events).units].map(ruleOf));
  return events.flatMap((e, i) => {
    if (e.type !== "PROBE_RESULT" || e.verdict !== "breach" || stubRules.has(ruleOf(e.unitId))) return [];
    const d = e.detail ?? {};
    const rule = typeof d["ruleId"] === "string" ? d["ruleId"] : ruleOf(e.unitId);
    return [toBreach(rule, String(d["identity"] ?? "unknown"), d["status"], d["reason"], `ledger event ${i + 1}`)];
  });
}

function evidenceBreaches(text: string): Breach[] {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || !Array.isArray(data["probes"])) throw new Error('not probe evidence: it has no "probes" list');
  return data["probes"].flatMap((probe: unknown, i) => {
    const where = `probe ${i + 1}`;
    if (!isRecord(probe)) throw new Error(`${where} is not an object`);
    const { rule, identity, verdict } = probe;
    if (typeof rule !== "string" || typeof identity !== "string" || typeof verdict !== "string") {
      throw new Error(`${where} lacks a rule, an identity or a verdict`);
    }
    return verdict === "breach" ? [toBreach(rule, identity, probe["status"], probe["reason"], where)] : [];
  });
}

/** The breaches in a ledger `.db` or `.jsonl`, or in the evidence `.json` of `crosscheck probe --json`. */
export function readBreaches(path: string): Breach[] {
  const kind = extname(path).toLowerCase();
  try {
    if (kind === ".db") return ledgerBreaches(toEntries(readLedgerRows(path)).map((entry) => entry.event));
    if (kind === ".jsonl") return ledgerBreaches(toEntries(readLedgerJsonl(path)).map((entry) => entry.event));
    if (kind === ".json") return evidenceBreaches(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`cannot read ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  throw new Error(`cannot read ${path}: expected a ledger .db, an exported ledger .jsonl or an evidence .json`);
}

/** One breach per policy rule, identity and reason, in a stable order. */
function distinct(breaches: readonly Breach[]): Breach[] {
  const byKey = new Map<string, Breach>();
  for (const b of breaches) {
    const key = `${b.rule}\u0000${b.identity}\u0000${b.reason}`;
    if (!byKey.has(key)) byKey.set(key, b);
  }
  return [...byKey].sort(([a], [b]) => a.localeCompare(b, "en")).map(([, breach]) => breach);
}

function messageOf({ rule, identity, status, reason }: Breach): string {
  const swapped = identity === "hostile-swap" ? ` by swapping in their own ${parentOf(rule)} id` : "";
  const why = reason === "" ? "" : ` (${reason})`;
  return `${rule}: ${kindOf(identity).who} got HTTP ${status}${swapped}${why}`;
}

/** Every route file of the spec, by policy rule id. */
function routeFiles(spec: OpenApiSpec): Map<string, string> {
  return new Map(surveyOperations(spec).map((op) => [`${op.method} ${op.path}`, op.routeFile]));
}

/** SonarQube's Generic Issue Data for the distinct breaches; throws, naming the rules, when a route file is unknown. */
export function buildSonarReport(breaches: readonly Breach[], spec: () => OpenApiSpec): SonarReport {
  const found = distinct(breaches);
  if (found.length === 0) return { rules: [], issues: [] };
  const files = routeFiles(spec());
  const unknown = [...new Set(found.filter((b) => !files.get(b.rule)).map((b) => b.rule))];
  if (unknown.length > 0) {
    throw new Error(`no route file in the spec for: ${unknown.join(", ")}; pass the target's OpenAPI spec with --spec`);
  }
  const kinds = [...new Set(found.map((b) => kindOf(b.identity)))].sort((a, b) => a.id.localeCompare(b.id, "en"));
  return {
    rules: kinds.map(({ id, name, description }) => ({
      id,
      name,
      description,
      engineId: "crosscheck",
      cleanCodeAttribute: "TRUSTWORTHY",
      impacts: [{ softwareQuality: "SECURITY", severity: "BLOCKER" }],
    })),
    issues: found.map((b) => ({
      ruleId: kindOf(b.identity).id,
      primaryLocation: { message: messageOf(b), filePath: files.get(b.rule) as string, textRange: { startLine: 1 } },
    })),
  };
}

/** The fixtures ship beside `src/` and `dist/`. */
const BUNDLED_SPEC = fileURLToPath(new URL("../fixtures/umami/openapi.json", import.meta.url));

function readSpec(path: string): OpenApiSpec {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as OpenApiSpec;
  } catch (err) {
    throw new Error(`cannot read the spec ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export interface SonarExportOptions {
  /** The command's positional arguments: exactly one, the ledger or evidence file. */
  paths: readonly string[];
  out?: string | undefined;
  spec?: string | undefined;
  log: (text: string) => void;
}

/** Writes the report and returns the exit code. The paths are checked here (see `safePath`). */
export function runSonarExport({ paths, out, spec, log }: SonarExportOptions): number {
  const [raw, ...extra] = paths;
  if (raw === undefined || extra.length > 0) throw new Error("export-sonar-issues needs exactly one <path>");
  if (out === undefined || out === "") throw new Error("missing --out");
  const input = safePath(raw);
  const outPath = safePath(out);
  if (!existsSync(input)) throw new Error(`no such file: ${input}`);
  if (isSameFile(outPath, input)) throw new Error("--out must not be the input file");
  const specPath = spec === undefined ? BUNDLED_SPEC : safePath(spec);
  const report = buildSonarReport(readBreaches(input), () => readSpec(specPath));
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  const noBreach = report.issues.length === 0 ? "no breach found, so the report is empty: " : "";
  log(`${noBreach}wrote ${report.issues.length} issue(s) and ${report.rules.length} rule(s) to ${outPath}`);
  return 0;
}
