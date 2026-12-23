/*
 * The executive Morning Report as one self-contained HTML file. Everything shown comes from the
 * ledger and from `verifyRun` on that ledger; anything the ledger does not record shows as "—".
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { openLedger, spendOf, type LedgerEntry, type LedgerEvent } from "./ledger.js";
import { DASH, escapeHtml, list, plural, section, table, text } from "./html-kit.js";
import { renderHourChart } from "./report-chart.js";
import { STYLE } from "./report-style.js";
import { renderTrustPanel } from "./report-trust.js";
import {
  cleanLine,
  collectCovered,
  collectCrew,
  collectFixups,
  collectLessons,
  distinctBreaches,
  findStubs,
  ladderOverrides,
  morningFacts,
  NO_FIXUPS,
  openPullRequests,
  SEEDED_LABEL,
  seededUnits,
  type FixupRow,
  type MorningFacts,
} from "./report.js";
import { bundledTarget, type Target } from "./target.js";
import { traceFilePath } from "./unit-workflow.js";
import { verifyRun, type VerifyResult } from "./verify.js";

export { escapeHtml } from "./html-kit.js";

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>;

const MAX_LESSONS = 20;
const SHORT_SHA = 8;
const SHORT_HASH = 12;

const ofType = <T extends LedgerEvent["type"]>(events: readonly LedgerEvent[], type: T): Of<T>[] =>
  events.filter((e): e is Of<T> => e.type === type);

const isPrNumber = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const isSha = (sha: unknown): sha is string => typeof sha === "string" && /^[0-9a-f]{4,64}$/i.test(sha);

/** `href` is only ever built from the validated target plus a validated PR number or SHA. */
const link = (href: string, label: string): string => `<a href="${href}">${label}</a>`;

/** Links the commit when given the URL of its repository. */
function shaCell(sha: unknown, repoUrl?: string): string {
  if (typeof sha !== "string" || sha === "") return DASH;
  const short = `<code title="${escapeHtml(sha)}">${escapeHtml(sha.slice(0, SHORT_SHA))}</code>`;
  return repoUrl !== undefined && isSha(sha) ? link(`${repoUrl}/commit/${sha}`, short) : short;
}

function duration(from: string | undefined, to: string | undefined): string {
  const ms = Date.parse(to ?? "") - Date.parse(from ?? "");
  if (!Number.isFinite(ms) || ms < 0) return DASH;
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

/** A line of the markdown report as HTML: escaped first, then its backticks and bold become tags. */
function markdownLine(line: string): string {
  return escapeHtml(line.replace(/^- /, ""))
    .replace(/`([^`]*)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function verifyFailures(v: VerifyResult): string[] {
  const out: string[] = [];
  if (!v.chain.ok) {
    out.push(`chain broken at seq ${v.chain.brokenAt} (${v.chain.reason}) after ${v.chain.checked} valid events`);
  }
  if (v.duplicatePrs.length > 0) out.push(`duplicate PRs: ${v.duplicatePrs.join(", ")}`);
  if (v.duplicateMerges.length > 0) out.push(`duplicate merges: ${v.duplicateMerges.join(", ")}`);
  if (v.uncertifiedMerges.length > 0) out.push(`uncertified merges: ${v.uncertifiedMerges.join(", ")}`);
  if (v.unreviewedMerges.length > 0) out.push(`unreviewed merges: ${v.unreviewedMerges.join(", ")}`);
  return out;
}

function badge(v: VerifyResult): string {
  if (v.ok) {
    return `<p class="badge ok">chain verified: ${v.chain.checked} events, 0 duplicate PRs, 0 duplicate merges, 0 uncertified merges</p>`;
  }
  return `<p class="badge bad">verification FAILED: ${verifyFailures(v).map(escapeHtml).join("; ")}</p>`;
}

interface PrRow {
  opened?: Of<"PR_OPENED">;
  gate?: Of<"GATE_VERDICT">;
  cert?: Of<"CERTIFICATE">;
  merged?: Of<"MERGED">;
}

/** One row per PR. A merged row keeps the gate verdict and certificate recorded before its merge. */
function collectPrs(events: readonly LedgerEvent[]): Map<number, PrRow> {
  const rows = new Map<number, PrRow>();
  const row = (pr: number): PrRow => {
    const found = rows.get(pr) ?? {};
    rows.set(pr, found);
    return found;
  };
  for (const e of events) {
    if (e.type === "PR_OPENED") row(e.number).opened = e;
    else if (e.type === "GATE_VERDICT") {
      const r = row(e.pr);
      if (!r.merged) r.gate = e;
    } else if (e.type === "CERTIFICATE") {
      const r = row(e.pr);
      if (!r.merged) r.cert = e;
    } else if (e.type === "MERGED") {
      row(e.pr).merged ??= e;
    }
  }
  return rows;
}

interface RunWindow {
  first: Of<"RUN_STARTED"> | undefined;
  end: string | undefined;
  /** HTML. */
  text: string;
}

/** The last run is finished only if a RUN_FINISHED follows its RUN_STARTED in the ledger. */
function runWindow(events: readonly LedgerEvent[]): RunWindow {
  const first = ofType(events, "RUN_STARTED")[0];
  if (!first) return { first, end: undefined, text: DASH };
  const types = events.map((e) => e.type);
  const finished = types.lastIndexOf("RUN_FINISHED") > types.lastIndexOf("RUN_STARTED");
  const end = finished ? ofType(events, "RUN_FINISHED").at(-1)?.at : events.at(-1)?.at;
  const note = finished ? "" : " (last event; the last run did not finish)";
  return { first, end, text: `${text(first.at)} → ${text(end)}${note}` };
}

/** Everything the sections draw on, read from the ledger once. */
interface Ctx {
  dbPath: string;
  target: Target;
  events: LedgerEvent[];
  entries: LedgerEntry[];
  verify: VerifyResult;
  github: string;
  sonarSummary: string;
  stubUnits: ReadonlySet<string>;
  stubRuns: ReadonlySet<string>;
  seeded: ReadonlySet<string>;
  win: RunWindow;
  doneDetail: Map<string, Record<string, unknown>>;
  prs: Map<number, PrRow>;
  fixups: FixupRow[];
}

function readEntries(dbPath: string): LedgerEntry[] {
  const ledger = openLedger(dbPath);
  try {
    return ledger.list();
  } finally {
    ledger.close();
  }
}

function makeCtx(dbPath: string, target: Target): Ctx {
  const verify = verifyRun(dbPath);
  const entries = readEntries(dbPath);
  const events = entries.map((e) => e.event);
  const stubs = findStubs(events);
  return {
    dbPath,
    target,
    events,
    entries,
    verify,
    github: `https://github.com/${target.fork}`,
    sonarSummary: `https://sonarcloud.io/summary/new_code?id=${encodeURIComponent(target.sonarProject)}`,
    stubUnits: stubs.units,
    stubRuns: stubs.runs,
    seeded: seededUnits(events),
    win: runWindow(events),
    doneDetail: new Map(ofType(events, "UNIT_DONE").map((e) => [e.unitId, e.detail ?? {}])),
    prs: collectPrs(events),
    fixups: collectFixups(events),
  };
}

const isStub = (ctx: Ctx, unitId: string | undefined): boolean => unitId !== undefined && ctx.stubUnits.has(unitId);

function unitCell(ctx: Ctx, unitId: string | undefined): string {
  const stub = isStub(ctx, unitId) ? " (stub)" : "";
  const seeded = unitId !== undefined && ctx.seeded.has(unitId) ? ` (${SEEDED_LABEL})` : "";
  return `${text(unitId)}${stub}${seeded}`;
}

/** A PR is linked only when it is real: a stub PR does not exist. */
function prCell(ctx: Ctx, pr: number, unitId: string | undefined): string {
  return !isStub(ctx, unitId) && isPrNumber(pr) ? link(`${ctx.github}/pull/${pr}`, `#${pr}`) : `#${text(pr)}`;
}

const heldUnits = (ctx: Ctx): [string, Record<string, unknown>][] =>
  [...ctx.doneDetail].filter(([, detail]) => detail["held"] === true);

// ---------------------------------------------------------------- header

/** Label and value pairs as a definition list; both are HTML already. */
function definitions(className: string, pairs: [string, string][]): string {
  const items = pairs.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`);
  return `<dl class="${className}">\n${items.join("\n")}\n</dl>`;
}

function spendFacts(entries: readonly LedgerEntry[]): { spend: string; tokens: string } {
  if (!entries.some((e) => e.event.type === "SPEND_RECORDED")) return { spend: DASH, tokens: DASH };
  const spent = spendOf(entries);
  const count = (n: number): string => n.toLocaleString("en-US");
  return {
    spend: `$${spent.usd.toFixed(2)}, estimated by Tirion`,
    tokens: `${count(spent.inputTokens)} in / ${count(spent.outputTokens)} out`,
  };
}

/** The Omega trace file's event count and base name; the file may be missing, unreadable or malformed. */
function traceFact(dbPath: string): string {
  const path = traceFilePath(dbPath);
  if (path === undefined) return DASH;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(parsed)) return DASH;
    return `${plural(parsed.length, "event", "events")} in <code>${escapeHtml(basename(path))}</code>`;
  } catch {
    return DASH;
  }
}

function headFact(entries: readonly LedgerEntry[]): string {
  const hash = entries.at(-1)?.hash;
  if (hash === undefined) return DASH;
  return `<code title="${escapeHtml(hash)}">${escapeHtml(hash.slice(0, SHORT_HASH))}</code>`;
}

function factsList(ctx: Ctx): string {
  const { spend, tokens } = spendFacts(ctx.entries);
  const facts: [string, string][] = [
    ["Tirion spend", spend],
    ["Tokens (input / output)", tokens],
    ["Omega trace events", traceFact(ctx.dbPath)],
  ];
  return definitions("facts", facts);
}

function chainBlock(ctx: Ctx): string {
  const head = `<p class="muted">SHA-256 chain head: ${headFact(ctx.entries)}</p>`;
  return `<div class="chain">\n${badge(ctx.verify)}\n${head}\n</div>`;
}

function headerBlock(ctx: Ctx, facts: MorningFacts): string {
  const banner =
    ctx.stubRuns.size > 0
      ? '<p class="banner">STUB DRILL: Tirion, the prober, GitHub and Sonar were simulated in runs marked stub. Their breaches, PR numbers and SHAs are not real.</p>\n'
      : "";
  return [
    "<header>",
    `${banner}<p class="eyebrow">CrossCheck Morning Report</p>`,
    `<h1>${escapeHtml(facts.headline)}</h1>`,
    `<p class="muted">Run window: ${ctx.win.text}</p>`,
    factsList(ctx),
    chainBlock(ctx),
    "</header>",
  ].join("\n");
}

function kpiStrip(ctx: Ctx): string {
  const { events, verify } = ctx;
  const hasUnits = events.some((e) => e.type.startsWith("UNIT_"));
  const hasPrData = hasUnits || ctx.prs.size > 0;
  const count = (known: boolean, n: number): string => (known ? String(n) : DASH);
  const kpis: [string, string][] = [
    ["Total duration", duration(ctx.win.first?.at, ctx.win.end)],
    ["Units done", count(hasUnits, verify.unitsDone)],
    ["Units failed", count(hasUnits, verify.unitsFailed)],
    ["Units held (of done)", count(hasUnits, heldUnits(ctx).length)],
    ["Breaches found", count(events.some((e) => e.type === "PROBE_RESULT"), distinctBreaches(events, ctx.stubUnits).length)],
    ["PRs opened", count(hasPrData, new Set(ofType(events, "PR_OPENED").map((e) => e.number)).size)],
    ["PRs merged", count(hasPrData, new Set(ofType(events, "MERGED").map((e) => e.pr)).size)],
    ["Sonar fix-ups", count(hasPrData, ctx.fixups.length)],
    ["Sonar fix-ups passed", count(hasPrData, ctx.fixups.filter((f) => f.passed).length)],
  ];
  return definitions("kpis", kpis);
}

// ---------------------------------------------------------------- needs you, what went wrong, next shift

type Need = (type: string, subject: string, detail: string) => void;

/** Rows for the Needs you table; the same row twice is shown once. */
function needCollector(): { rows: string[][]; add: Need } {
  const rows: string[][] = [];
  const seen = new Set<string>();
  const add: Need = (type, subject, detail) => {
    const key = JSON.stringify([type, subject, detail]);
    if (seen.has(key)) return;
    seen.add(key);
    rows.push([type, subject, detail]);
  };
  return { rows, add };
}

/** The last reason each unit gave when it asked for a person. */
function lastNeedsYou(events: readonly LedgerEvent[]): Map<string, string> {
  const reasons = new Map<string, string>();
  for (const e of ofType(events, "NEEDS_YOU")) reasons.set(e.unitId, e.reason);
  return reasons;
}

function addUnitNeeds(ctx: Ctx, facts: MorningFacts, add: Need): void {
  for (const line of facts.breaches) add("Breach found", DASH, markdownLine(line));
  for (const [unitId, detail] of heldUnits(ctx)) {
    const reasons = detail["reasons"];
    add("Held unit", unitCell(ctx, unitId), text(Array.isArray(reasons) ? reasons.join("; ") : reasons));
  }
  for (const [unitId, reason] of lastNeedsYou(ctx.events)) add("Escalation", unitCell(ctx, unitId), text(cleanLine(reason, 200)));
  for (const pr of openPullRequests(ctx.events, facts.endings)) {
    add("Open pull request", prCell(ctx, pr.number, pr.unitId), `${unitCell(ctx, pr.unitId)} at ${shaCell(pr.headSha)} is open and not merged`);
  }
  for (const e of ofType(ctx.events, "ESCALATED_PROVIDER_EXHAUSTED")) {
    add("Escalation", unitCell(ctx, e.unitId), `all providers exhausted at ${text(e.at)}`);
  }
}

function addVerifyNeeds(verify: VerifyResult, add: Need): void {
  for (const pr of verify.uncertifiedMerges) add("Uncertified merge", escapeHtml(pr), "no ok certificate for the gated head");
  for (const pr of verify.unreviewedMerges) add("Unreviewed merge", escapeHtml(pr), "no approving review of the gated head");
  for (const failure of verifyFailures(verify)) add("Verify failure", "ledger", escapeHtml(failure));
}

/** A red verdict that a fix-up turned green no longer needs anyone. */
function addSonarNeeds(events: readonly LedgerEvent[], add: Need): void {
  const fixed = new Set(ofType(events, "SONAR_FIXUP_PASSED").map((e) => JSON.stringify([e.pr, e.fromSha])));
  for (const g of ofType(events, "GATE_VERDICT")) {
    if (g.status === "OK" || fixed.has(JSON.stringify([g.pr, g.headSha]))) continue;
    add("Sonar not OK", `PR #${text(g.pr)}`, `${text(g.status)} at ${shaCell(g.headSha)}`);
  }
}

function needsSection(ctx: Ctx, facts: MorningFacts): string {
  const { rows, add } = needCollector();
  addUnitNeeds(ctx, facts, add);
  addVerifyNeeds(ctx.verify, add);
  addSonarNeeds(ctx.events, add);
  return section("Needs you", table(["What", "Subject", "Detail"], rows, "Nothing needs you."));
}

const UNIT_LINE = /^ {2}- (`[^`]*`)/;

/** The went-wrong lines as HTML; a reason the crew has no plain words for is dropped, its unit names stay. */
function wentWrongItems(lines: readonly string[]): string[] {
  const items: { head: string; units: string[] }[] = [];
  for (const line of lines) {
    const unit = UNIT_LINE.exec(line)?.[1];
    const last = items.at(-1);
    if (unit !== undefined && last) last.units.push(unit);
    else items.push({ head: line, units: [] });
  }
  return items.map(({ head, units }) => {
    const names = units.length === 0 ? "" : ` ${units.map(markdownLine).join(", ")}.`;
    return `${markdownLine(head)}${names}`;
  });
}

function wentWrongSection(facts: MorningFacts): string {
  const body = [list(wentWrongItems(facts.wentWrong), "Nothing went wrong.")];
  if (facts.notChecked.length > 0) {
    body.push("<h3>Not checked</h3>", list(facts.notChecked.map(markdownLine), "None."));
  }
  return section("What went wrong", ...body);
}

/** One sentence on the unfinished jobs; empty when there are none. */
function nextShiftSentence(ctx: Ctx, facts: MorningFacts): string {
  const unfinished = [...facts.endings].filter(([, ending]) => ending.kind === "unfinished").map(([unitId]) => unitId);
  if (unfinished.length === 0) return "";
  const started = new Set(ofType(ctx.events, "UNIT_STARTED").map((e) => e.unitId));
  const state = unfinished.some((unitId) => started.has(unitId)) ? "not finished" : "still queued";
  const stopAt = ofType(ctx.events, "RUN_FINISHED").at(-1)?.reason === "stop_at";
  const why = stopAt ? ": the run reached its stop time." : ".";
  const how = stopAt ? "The same run command with a new --stop-at" : "The same run command";
  const them = unfinished.length === 1 ? "it" : "them";
  return `${plural(unfinished.length, "job is", "jobs are")} ${state}${why} ${how} continues ${them}.`;
}

function nextShiftSection(ctx: Ctx, facts: MorningFacts): string {
  const sentence = nextShiftSentence(ctx, facts);
  return sentence === "" ? "" : section("Next shift", `<p>${escapeHtml(sentence)}</p>`);
}

// ---------------------------------------------------------------- pull requests

const RATING_LABELS: [string, string][] = [
  ["new_security_rating", "Security"],
  ["new_reliability_rating", "Reliability"],
  ["new_maintainability_rating", "Maintainability"],
];

/** A measure as the string Sonar gave; anything else counts as not recorded. */
function measureOf(measures: Record<string, string>, key: string): string {
  const value: unknown = measures[key];
  return typeof value === "string" ? value.trim() : "";
}

/** Sonar rates 1.0 to 5.0 for A to E; any other value is not shown. */
function ratingPart(label: string, value: string): string | undefined {
  const grade = /^([1-5])(?:\.0+)?$/.exec(value)?.[1];
  return grade === undefined ? undefined : `${label} ${"ABCDE"[Number(grade) - 1]}`;
}

function hotspotPart(value: string): string | undefined {
  return /^\d{1,9}$/.test(value) ? `Hotspots ${value}` : undefined;
}

function coveragePart(value: string): string | undefined {
  const readable = /^\d{1,3}(?:\.\d{1,4})?$/.test(value) && Number(value) <= 100;
  return readable ? `Coverage ${value}%` : undefined;
}

/** The Sonar ratings a PR's gate recorded, only those readable; a dash when there are none. */
function sonarRatings(measures: Record<string, string> | undefined): string {
  if (!measures) return DASH;
  const grades = RATING_LABELS.map(([key, label]) => ratingPart(label, measureOf(measures, key)));
  const lines = [
    [...grades, hotspotPart(measureOf(measures, "new_security_hotspots"))],
    [coveragePart(measureOf(measures, "new_coverage"))],
  ]
    .map((parts) => parts.filter((p) => p !== undefined).join(" · "))
    .filter((line) => line !== "");
  return lines.length === 0 ? DASH : lines.join("<br>");
}

function sonarCell(ctx: Ctx, pr: number, row: PrRow, head: string | undefined, unitId: string | undefined): string {
  if (!row.gate) return DASH;
  const { status, analyzedSha, headSha } = row.gate;
  const match = analyzedSha !== "" && analyzedSha === head && headSha === head;
  const label = text(status);
  const shown = !isStub(ctx, unitId) && isPrNumber(pr) ? link(`${ctx.sonarSummary}&amp;pullRequest=${pr}`, label) : label;
  const verdict = match ? "✓ SHA match" : "✗ SHA mismatch";
  return `${shown} · <span title="analyzed ${text(analyzedSha)}">${verdict}</span>`;
}

function testCell(test: Of<"TEST_RUN"> | undefined): string {
  if (!test) return DASH;
  const added = Array.isArray(test.newTests) ? test.newTests.length : DASH;
  return `${text(test.verdict)}, ${added} new`;
}

function certCell(cert: Of<"CERTIFICATE"> | undefined): string {
  if (!cert) return "missing";
  return cert.certificate?.ok === true ? "ok" : "not ok";
}

function prRow(ctx: Ctx, pr: number, row: PrRow, testRuns: ReadonlyMap<string, Of<"TEST_RUN">>): string[] {
  const unitId = row.merged?.unitId ?? row.cert?.unitId ?? row.opened?.unitId;
  const head = row.cert?.headSha ?? row.gate?.headSha ?? row.opened?.headSha;
  const test = unitId === undefined ? undefined : testRuns.get(unitId);
  const doneKind = unitId === undefined ? undefined : ctx.doneDetail.get(unitId)?.["kind"];
  return [
    prCell(ctx, pr, unitId),
    unitCell(ctx, unitId),
    text(row.cert?.certificate?.kind ?? doneKind),
    shaCell(head),
    testCell(test),
    certCell(row.cert),
    sonarCell(ctx, pr, row, head, unitId),
    sonarRatings(row.gate?.measures),
    shaCell(row.merged?.mergeSha, isStub(ctx, unitId) ? undefined : ctx.github),
  ];
}

function prSection(ctx: Ctx): string {
  const testRuns = new Map(ofType(ctx.events, "TEST_RUN").map((e) => [e.unitId, e]));
  const rows = [...ctx.prs].map(([pr, row]) => prRow(ctx, pr, row, testRuns));
  const headers = ["PR", "Unit", "Kind", "Head SHA", "Test run", "Certificate", "Sonar receipt", "Sonar ratings", "Merge commit"];
  return section("Pull requests", table(headers, rows, DASH));
}

// ---------------------------------------------------------------- the other sections

function coveredSection(ctx: Ctx): string {
  const rows = collectCovered(ctx.events).map((c) => [unitCell(ctx, c.unitId), text(c.spec), text(c.title)]);
  return section("Already covered", table(["Unit", "Spec", "Test"], rows, "None recorded."));
}

function fixupSection(ctx: Ctx): string {
  const rows = ctx.fixups.map((f) => [
    prCell(ctx, f.pr, f.unitId),
    unitCell(ctx, f.unitId),
    `${shaCell(f.fromSha)} → ${shaCell(f.headSha)}`,
    text(f.rules.join(", ")),
    text(f.outcome),
  ]);
  return section("Sonar fix-ups (red → green)", table(["PR", "Unit", "From → head", "Issue rules", "Outcome"], rows, NO_FIXUPS));
}

function reviewSection(ctx: Ctx): string {
  const rows = collectCrew(ctx.events).reviews.map((r) => [
    `#${text(r.pr)}`,
    unitCell(ctx, r.unitId),
    shaCell(r.headSha, isStub(ctx, r.unitId) ? undefined : ctx.github),
    text(r.verdict),
    text(r.reasons.join("; ")),
  ]);
  return section("Reviews", table(["PR", "Unit", "Head SHA", "Verdict", "Reasons"], rows, "None recorded."));
}

function crewSection(ctx: Ctx): string {
  const crew = collectCrew(ctx.events);
  const rows = crew.resumed.map((r) => [unitCell(ctx, r.unitId), String(r.completedSteps.length), text(r.at)]);
  return section(
    "Crew workflows",
    `<p>Handoffs: ${crew.handoffs} · Resumed workflows: ${crew.resumed.length}</p>`,
    table(["Unit", "Completed steps kept", "Time"], rows, "None resumed."),
  );
}

function tierRows(events: readonly LedgerEvent[]): string[][] {
  const tiers = new Map<string, { profile: string; model: string; units: Set<string>; starts: number }>();
  for (const e of ofType(events, "PROVIDER_SESSION")) {
    const key = JSON.stringify([e.profile, e.model]);
    const tier = tiers.get(key) ?? { profile: e.profile, model: e.model, units: new Set<string>(), starts: 0 };
    tier.units.add(e.unitId);
    tier.starts++;
    tiers.set(key, tier);
  }
  return [...tiers.values()].map((t) => [text(t.profile), text(t.model), String(t.units.size), String(t.starts)]);
}

function overrideBlock(events: readonly LedgerEvent[]): string[] {
  const rows = ladderOverrides(events).map((o) => [text(o.runId), text(o.tiers), o.escalate ? "on" : "off"]);
  return rows.length === 0 ? [] : ["<h3>Overrides</h3>", table(["Run", "Tiers", "Escalation to Claude"], rows, DASH)];
}

function ladderSection(ctx: Ctx): string {
  const { events } = ctx;
  const fallbackRows = ofType(events, "PROVIDER_FALLBACK").map((e) => [
    `${text(e.from)} → ${e.to === null ? "none" : text(e.to)}`,
    text(e.reason),
    unitCell(ctx, e.unitId),
    text(e.at),
  ]);
  const escalationRows = ofType(events, "ESCALATED_TO_CLAUDE").map((e) => [
    unitCell(ctx, e.unitId),
    `${text(e.fromProfile)} (${text(e.fromModel)})`,
    text(e.reason),
    text(e.at),
  ]);
  const sleepRows = ofType(events, "RUN_SLEPT").map((e) => [text(e.at), text(e.until), duration(e.at, e.until), text(e.reason)]);
  return section(
    "Provider ladder",
    table(["Profile", "Model", "Units", "Session starts"], tierRows(events), `${DASH} (no provider sessions recorded)`),
    ...overrideBlock(events),
    "<h3>Fallbacks</h3>",
    table(["From → to", "Reason", "Unit", "Time"], fallbackRows, "None recorded."),
    "<h3>Escalated to Claude</h3>",
    table(["Unit", "From", "Reason", "Time"], escalationRows, "None recorded."),
    "<h3>Slept through cooldowns</h3>",
    table(["From", "Until", "Duration", "Reason"], sleepRows, "None recorded."),
  );
}

function lessonSection(ctx: Ctx): string {
  const { lessons, failureInjections } = collectLessons(ctx.events);
  const rows = lessons
    .slice(-MAX_LESSONS)
    .reverse()
    .map(({ event, recalls }) => [text(event.lesson?.text), unitCell(ctx, event.unitId), text(event.at), String(recalls)]);
  return section(
    "Lessons learned",
    `<p>Prompts that received a failure lesson: ${failureInjections}</p>`,
    table(["Lesson", "Unit", "Recorded", "Recalls that injected it"], rows, "None recorded."),
  );
}

/** Renders the HTML Morning Report for the ledger in `dbPath`. */
export function renderHtmlReport(dbPath: string, target: Target = bundledTarget()): string {
  const ctx = makeCtx(dbPath, target);
  const facts = morningFacts(ctx.events);
  const sections = [
    needsSection(ctx, facts),
    wentWrongSection(facts),
    nextShiftSection(ctx, facts),
    section("How far to trust this", renderTrustPanel(ctx.events, ctx.verify, ctx.target)),
    section("Hour by hour", renderHourChart(ctx.events)),
    prSection(ctx),
    coveredSection(ctx),
    fixupSection(ctx),
    reviewSection(ctx),
    crewSection(ctx),
    ladderSection(ctx),
    lessonSection(ctx),
  ].filter((s) => s !== "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CrossCheck Morning Report</title>
<style>${STYLE}
</style>
</head>
<body>
${headerBlock(ctx, facts)}
${kpiStrip(ctx)}
<main>
${sections.join("\n")}
</main>
</body>
</html>
`;
}
