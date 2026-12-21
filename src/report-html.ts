/*
 * The executive Morning Report as one self-contained HTML file. Everything shown comes from the
 * ledger and from `verifyRun` on that ledger; anything the ledger does not record shows as "—".
 */
import { openLedger, type LedgerEvent } from "./ledger.js";
import {
  collectCovered,
  collectCrew,
  collectFixups,
  collectLessons,
  distinctBreaches,
  findStubs,
  ladderOverrides,
  NO_FIXUPS,
  SEEDED_LABEL,
  seededUnits,
} from "./report.js";
import { bundledTarget, type Target } from "./target.js";
import { verifyRun, type VerifyResult } from "./verify.js";

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>;

const DASH = "—";
const MAX_LESSONS = 20;
const SHORT_SHA = 8;

/** HTML-escapes a value. URL colons become entities, so ledger text never puts a literal URL in the file. */
export function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/(https?|ftp):/gi, "$1&#58;");
}

const text = (value: unknown): string =>
  value === undefined || value === null || value === "" ? DASH : escapeHtml(value);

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

/** `cells` are HTML already; every ledger string in them has been escaped. */
function table(headers: string[], rows: string[][], empty: string): string {
  if (rows.length === 0) return `<p class="empty">${empty}</p>`;
  const head = headers.map((h) => `<th scope="col">${h}</th>`).join("");
  const body = rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n");
  return `<div class="scroll"><table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${body}\n</tbody>\n</table></div>`;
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

const STYLE = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 70rem; padding: 1rem; background: #fff; color: #1a1d21;
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
h2 { font-size: 1.15rem; margin: 2rem 0 .5rem; border-bottom: 2px solid #d0d4da; padding-bottom: .25rem; }
a { color: #0b4f9c; }
code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .9em; }
.muted, .empty { color: #4a515b; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .5rem; margin: 1rem 0; padding: 0; }
.kpis div { border: 1px solid #d0d4da; border-radius: 6px; padding: .5rem .75rem; }
.kpis dt { color: #4a515b; font-size: .8rem; }
.kpis dd { margin: 0; font-size: 1.35rem; font-weight: 600; }
.badge, .banner { border: 2px solid; border-radius: 6px; padding: .5rem .75rem; font-weight: 600; overflow-wrap: anywhere; }
.badge.ok { color: #0f5323; background: #e6f4ea; }
.badge.bad { color: #8a1010; background: #fdeaea; }
.banner { color: #6b4200; background: #fff4db; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #d0d4da; padding: .35rem .6rem; text-align: left; vertical-align: top; }
th { background: #f1f3f5; white-space: nowrap; }
td { min-width: 5rem; overflow-wrap: break-word; }
@media print {
  body { max-width: none; padding: 0; font-size: 11px; }
  .scroll { overflow: visible; }
  td { min-width: 0; overflow-wrap: anywhere; }
  tr, .kpis div { break-inside: avoid; }
  h2 { break-after: avoid; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

/** Renders the HTML Morning Report for the ledger in `dbPath`. */
export function renderHtmlReport(dbPath: string, target: Target = bundledTarget()): string {
  const github = `https://github.com/${target.fork}`;
  const sonarSummary = `https://sonarcloud.io/summary/new_code?id=${encodeURIComponent(target.sonarProject)}`;
  const verify = verifyRun(dbPath);
  const ledger = openLedger(dbPath);
  let events: LedgerEvent[];
  try {
    events = ledger.list().map((e) => e.event);
  } finally {
    ledger.close();
  }
  const of = <T extends LedgerEvent["type"]>(type: T): Of<T>[] => events.filter((e): e is Of<T> => e.type === type);

  const stubs = findStubs(events);
  const isStub = (unitId: string | undefined): boolean => unitId !== undefined && stubs.units.has(unitId);
  const seeded = seededUnits(events);
  const unitCell = (unitId: string | undefined): string =>
    `${text(unitId)}${isStub(unitId) ? " (stub)" : ""}${
      unitId !== undefined && seeded.has(unitId) ? ` (${SEEDED_LABEL})` : ""
    }`;
  const fixups = collectFixups(events);
  const fixupRows = fixups.map((f) => [
    !isStub(f.unitId) && isPrNumber(f.pr) ? link(`${github}/pull/${f.pr}`, `#${f.pr}`) : `#${text(f.pr)}`,
    unitCell(f.unitId),
    `${shaCell(f.fromSha)} → ${shaCell(f.headSha)}`,
    text(f.rules.join(", ")),
    text(f.outcome),
  ]);

  // Run window: the last run is finished only if a RUN_FINISHED follows its RUN_STARTED in the ledger.
  const first = of("RUN_STARTED")[0];
  const types = events.map((e) => e.type);
  const finished = types.lastIndexOf("RUN_FINISHED") > types.lastIndexOf("RUN_STARTED");
  const end = first ? (finished ? of("RUN_FINISHED").at(-1)?.at : events.at(-1)?.at) : undefined;
  const window = first
    ? `${text(first.at)} → ${text(end)}${finished ? "" : " (last event; the last run did not finish)"}`
    : DASH;

  const doneDetail = new Map(of("UNIT_DONE").map((e) => [e.unitId, e.detail ?? {}]));
  const held = [...doneDetail].filter(([, detail]) => detail["held"] === true);
  const prs = collectPrs(events);
  const hasUnits = events.some((e) => e.type.startsWith("UNIT_"));
  const hasPrData = hasUnits || prs.size > 0;
  const count = (known: boolean, n: number): string => (known ? String(n) : DASH);
  const kpis: [string, string][] = [
    ["Total duration", duration(first?.at, end)],
    ["Units done", count(hasUnits, verify.unitsDone)],
    ["Units failed", count(hasUnits, verify.unitsFailed)],
    ["Units held (of done)", count(hasUnits, held.length)],
    ["Breaches found", count(of("PROBE_RESULT").length > 0, distinctBreaches(events, stubs.units).length)],
    ["PRs opened", count(hasPrData, new Set(of("PR_OPENED").map((e) => e.number)).size)],
    ["PRs merged", count(hasPrData, new Set(of("MERGED").map((e) => e.pr)).size)],
    ["Sonar fix-ups", count(hasPrData, fixups.length)],
    ["Sonar fix-ups passed", count(hasPrData, fixups.filter((f) => f.passed).length)],
  ];

  const testRuns = new Map(of("TEST_RUN").map((e) => [e.unitId, e]));
  const prRows = [...prs].map(([pr, row]) => {
    const unitId = row.merged?.unitId ?? row.cert?.unitId ?? row.opened?.unitId;
    // A stub PR does not exist, so nothing about it is linked.
    const real = !isStub(unitId);
    const head = row.cert?.headSha ?? row.gate?.headSha ?? row.opened?.headSha;
    const test = unitId === undefined ? undefined : testRuns.get(unitId);
    const kind = row.cert?.certificate?.kind ?? (unitId === undefined ? undefined : doneDetail.get(unitId)?.["kind"]);
    let sonar = DASH;
    if (row.gate) {
      const { status, analyzedSha, headSha } = row.gate;
      const match = analyzedSha !== "" && analyzedSha === head && headSha === head;
      const label = text(status);
      sonar = `${real && isPrNumber(pr) ? link(`${sonarSummary}&amp;pullRequest=${pr}`, label) : label} · <span title="analyzed ${text(analyzedSha)}">${match ? "✓ SHA match" : "✗ SHA mismatch"}</span>`;
    }
    return [
      real && isPrNumber(pr) ? link(`${github}/pull/${pr}`, `#${pr}`) : `#${text(pr)}`,
      unitCell(unitId),
      text(kind),
      shaCell(head),
      test ? `${text(test.verdict)}, ${Array.isArray(test.newTests) ? test.newTests.length : DASH} new` : DASH,
      row.cert ? (row.cert.certificate?.ok === true ? "ok" : "not ok") : "missing",
      sonar,
      shaCell(row.merged?.mergeSha, real ? github : undefined),
    ];
  });

  const tiers = new Map<string, { profile: string; model: string; units: Set<string>; starts: number }>();
  for (const e of of("PROVIDER_SESSION")) {
    const key = JSON.stringify([e.profile, e.model]);
    const tier = tiers.get(key) ?? { profile: e.profile, model: e.model, units: new Set<string>(), starts: 0 };
    tier.units.add(e.unitId);
    tier.starts++;
    tiers.set(key, tier);
  }
  const tierRows = [...tiers.values()].map((t) => [text(t.profile), text(t.model), String(t.units.size), String(t.starts)]);
  const overrideRows = ladderOverrides(events).map((o) => [text(o.runId), text(o.tiers), o.escalate ? "on" : "off"]);
  const overrides =
    overrideRows.length === 0 ? [] : ["<h3>Overrides</h3>", table(["Run", "Tiers", "Escalation to Claude"], overrideRows, DASH)];
  const fallbackRows = of("PROVIDER_FALLBACK").map((e) => [
    `${text(e.from)} → ${e.to === null ? "none" : text(e.to)}`,
    text(e.reason),
    unitCell(e.unitId),
    text(e.at),
  ]);

  const escalationRows = of("ESCALATED_TO_CLAUDE").map((e) => [
    unitCell(e.unitId),
    `${text(e.fromProfile)} (${text(e.fromModel)})`,
    text(e.reason),
    text(e.at),
  ]);
  const sleepRows = of("RUN_SLEPT").map((e) => [text(e.at), text(e.until), duration(e.at, e.until), text(e.reason)]);

  const { lessons, failureInjections } = collectLessons(events);
  const coveredRows = collectCovered(events).map((c) => [unitCell(c.unitId), text(c.spec), text(c.title)]);
  const lessonRows = lessons
    .slice(-MAX_LESSONS)
    .reverse()
    .map(({ event, recalls }) => [text(event.lesson?.text), unitCell(event.unitId), text(event.at), String(recalls)]);

  const crew = collectCrew(events);
  const reviewRows = crew.reviews.map((r) => [
    `#${text(r.pr)}`,
    unitCell(r.unitId),
    shaCell(r.headSha, isStub(r.unitId) ? undefined : github),
    text(r.verdict),
    text(r.reasons.join("; ")),
  ]);
  const resumedRows = crew.resumed.map((r) => [unitCell(r.unitId), String(r.completedSteps.length), text(r.at)]);

  const needs: string[][] = [];
  const seen = new Set<string>();
  const need = (type: string, subject: string, detail: string): void => {
    const key = JSON.stringify([type, subject, detail]);
    if (seen.has(key)) return;
    seen.add(key);
    needs.push([type, subject, detail]);
  };
  for (const e of of("UNIT_FAILED")) need("Failed unit", unitCell(e.unitId), text(e.reason));
  for (const [unitId, detail] of held) {
    const reasons = detail["reasons"];
    need("Held unit", unitCell(unitId), text(Array.isArray(reasons) ? reasons.join("; ") : reasons));
  }
  for (const e of of("NEEDS_YOU")) need("Escalation", unitCell(e.unitId), text(e.reason));
  for (const e of of("ESCALATED_PROVIDER_EXHAUSTED")) {
    need("Escalation", unitCell(e.unitId), `all providers exhausted at ${text(e.at)}`);
  }
  for (const pr of verify.uncertifiedMerges) need("Uncertified merge", escapeHtml(pr), "no ok certificate for the gated head");
  for (const pr of verify.unreviewedMerges) need("Unreviewed merge", escapeHtml(pr), "no approving review of the gated head");
  for (const failure of verifyFailures(verify)) need("Verify failure", "ledger", escapeHtml(failure));
  // A red verdict that a fix-up turned green no longer needs anyone.
  const fixed = new Set(of("SONAR_FIXUP_PASSED").map((e) => JSON.stringify([e.pr, e.fromSha])));
  for (const g of of("GATE_VERDICT")) {
    if (g.status !== "OK" && !fixed.has(JSON.stringify([g.pr, g.headSha]))) need("Sonar not OK", `PR #${text(g.pr)}`, `${text(g.status)} at ${shaCell(g.headSha)}`);
  }

  const banner =
    stubs.runs.size > 0
      ? '<p class="banner">STUB DRILL: Tirion, the prober, GitHub and Sonar were simulated in runs marked stub. Their breaches, PR numbers and SHAs are not real.</p>\n'
      : "";
  const section = (title: string, ...body: string[]): string =>
    `<section>\n<h2>${title}</h2>\n${body.join("\n")}\n</section>`;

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
<header>
<h1>CrossCheck Morning Report</h1>
<p class="muted">Run window: ${window}</p>
${banner}<dl class="kpis">
${kpis.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("\n")}
</dl>
${badge(verify)}
</header>
${section(
  "Pull requests",
  table(
    ["PR", "Unit", "Kind", "Head SHA", "Test run", "Certificate", "Sonar receipt", "Merge commit"],
    prRows,
    DASH,
  ),
)}
${section("Already covered", table(["Unit", "Spec", "Test"], coveredRows, "None recorded."))}
${section(
  "Sonar fix-ups (red → green)",
  table(["PR", "Unit", "From → head", "Issue rules", "Outcome"], fixupRows, NO_FIXUPS),
)}
${section(
  "Reviews",
  table(["PR", "Unit", "Head SHA", "Verdict", "Reasons"], reviewRows, "None recorded."),
)}
${section(
  "Crew workflows",
  `<p>Handoffs: ${crew.handoffs} · Resumed workflows: ${crew.resumed.length}</p>`,
  table(["Unit", "Completed steps kept", "Time"], resumedRows, "None resumed."),
)}
${section(
  "Provider ladder",
  table(["Profile", "Model", "Units", "Session starts"], tierRows, `${DASH} (no provider sessions recorded)`),
  ...overrides,
  "<h3>Fallbacks</h3>",
  table(["From → to", "Reason", "Unit", "Time"], fallbackRows, "None recorded."),
  "<h3>Escalated to Claude</h3>",
  table(["Unit", "From", "Reason", "Time"], escalationRows, "None recorded."),
  "<h3>Slept through cooldowns</h3>",
  table(["From", "Until", "Duration", "Reason"], sleepRows, "None recorded."),
)}
${section(
  "Lessons learned",
  `<p>Prompts that received a failure lesson: ${failureInjections}</p>`,
  table(["Lesson", "Unit", "Recorded", "Recalls that injected it"], lessonRows, "None recorded."),
)}
${section("Needs you", table(["What", "Subject", "Detail"], needs, "Nothing needs you."))}
</body>
</html>
`;
}
