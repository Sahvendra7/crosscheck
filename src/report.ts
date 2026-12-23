import { openLedger, type LedgerEvent } from "./ledger.js";

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>;

const code = (text: string | number): string => `\`${String(text).replace(/`/g, "'")}\``;

function bullets(lines: string[], empty: string): string[] {
  return lines.length > 0 ? lines.map((l) => `- ${l}`) : [empty];
}

function describeCertificate(event: Of<"CERTIFICATE"> | undefined): string {
  if (!event) return "no certificate recorded";
  const { ok, testRun } = event.certificate;
  return `certificate ok: ${ok}, test run: ${testRun?.verdict ?? "none"}, new tests: ${testRun?.newTests.length ?? 0}`;
}

/** Units started by a run whose RUN_STARTED says `stub`; runs without a mode (old events) are live. */
export function findStubs(events: readonly LedgerEvent[]): { runs: Set<string>; units: Set<string> } {
  const runs = new Set<string>();
  const units = new Set<string>();
  for (const e of events) {
    if (e.type === "RUN_STARTED" && e.mode === "stub") runs.add(e.runId);
  }
  for (const e of events) {
    if (e.type === "UNIT_STARTED" && e.runId !== undefined && runs.has(e.runId)) units.add(e.unitId);
  }
  return { runs, units };
}

/** What `run --tiers` and `run --no-escalate` changed, one line per run that used either. */
export function ladderOverrides(events: readonly LedgerEvent[]): { runId: string; tiers: string; escalate: boolean }[] {
  return events.flatMap((e) => {
    if (e.type !== "RUN_STARTED" || (e.tiers === undefined && e.escalate !== false)) return [];
    const tiers = e.tiers?.map((t) => `${t.profile}:${t.model}`).join(" -> ") ?? "default";
    return [{ runId: e.runId, tiers, escalate: e.escalate !== false }];
  });
}

/** One line per distinct breach; a repeated probe with the same result is counted once. */
export function distinctBreaches(events: readonly LedgerEvent[], stubUnits: ReadonlySet<string>): string[] {
  const lines = new Set<string>();
  // A probe is ledgered under `test:<rule>` whichever aspect's unit sent it, so stubs are matched by rule.
  const ruleOf = (unitId: string): string => unitId.slice(unitId.indexOf(":") + 1);
  const stubRules = new Set([...stubUnits].map(ruleOf));
  for (const probe of events) {
    if (probe.type !== "PROBE_RESULT" || probe.verdict !== "breach") continue;
    const d = probe.detail ?? {};
    const base = `${code(String(d["ruleId"] ?? probe.unitId))} as ${String(d["identity"] ?? "?")}: status ${String(d["status"] ?? "?")}${
      d["reason"] ? ` (${String(d["reason"])})` : ""
    }`;
    lines.add(`${base}${stubRules.has(ruleOf(probe.unitId)) ? " (stub)" : ""}`);
  }
  return [...lines];
}

/** How a unit seeded by `run --seed-sonar-red` is labelled, so its red gate is not read as Tirion's. */
export const SEEDED_LABEL = "seeded red (demo)";
export const NO_FIXUPS = "No Sonar fix-ups this run.";

export const seededUnits = (events: readonly LedgerEvent[]): Set<string> =>
  new Set(events.flatMap((e) => (e.type === "SONAR_RED_SEEDED" ? [e.unitId] : [])));

export interface FixupRow {
  unitId: string;
  pr: number;
  fromSha: string;
  /** Absent when the round failed before anything was pushed. */
  headSha?: string;
  rules: string[];
  outcome: string;
  passed: boolean;
  seeded: boolean;
}

/** One row per unit that started a Sonar fix-up round. */
export function collectFixups(events: readonly LedgerEvent[]): FixupRow[] {
  const seeded = seededUnits(events);
  const rows = new Map<string, FixupRow>();
  for (const e of events) {
    if (e.type === "SONAR_FIXUP_STARTED") {
      rows.set(e.unitId, {
        unitId: e.unitId,
        pr: e.pr,
        fromSha: e.fromSha,
        rules: [...new Set(e.issues.map((i) => i.rule))],
        outcome: "not finished",
        passed: false,
        seeded: seeded.has(e.unitId),
      });
    } else if (
      e.type === "SONAR_FIXUP_PUSHED" ||
      e.type === "SONAR_FIXUP_PASSED" ||
      e.type === "SONAR_FIXUP_FAILED"
    ) {
      const row = rows.get(e.unitId);
      if (!row) continue;
      if (e.type === "SONAR_FIXUP_FAILED") row.outcome = `failed: ${e.reason.replace(/\s+/g, " ")}`;
      else {
        row.headSha = e.headSha;
        if (e.type === "SONAR_FIXUP_PASSED") {
          row.outcome = "passed";
          row.passed = true;
        }
      }
    }
  }
  return [...rows.values()];
}

/** What the Omega workflows added: the Reviewer's verdicts, the handoffs and the resumed runs. */
export function collectCrew(events: readonly LedgerEvent[]): {
  reviews: Of<"REVIEW_VERDICT">[];
  approved: number;
  handoffs: number;
  resumed: Of<"WORKFLOW_RESUMED">[];
} {
  const reviews = events.filter((e): e is Of<"REVIEW_VERDICT"> => e.type === "REVIEW_VERDICT");
  return {
    reviews,
    approved: reviews.filter((r) => r.verdict === "approve").length,
    handoffs: events.filter((e) => e.type === "HANDOFF").length,
    resumed: events.filter((e): e is Of<"WORKFLOW_RESUMED"> => e.type === "WORKFLOW_RESUMED"),
  };
}

export interface LessonRow {
  event: Of<"LESSON_RECORDED">;
  recalls: number;
}

/** A recall counts for the latest lesson its named unit had recorded by then. */
export function collectLessons(events: readonly LedgerEvent[]): {
  lessons: LessonRow[];
  injections: number;
  /** Prompts that got at least one lesson of a unit that had not merged. */
  failureInjections: number;
} {
  const lessons: LessonRow[] = [];
  const byUnit = new Map<string, LessonRow>();
  let injections = 0;
  let failureInjections = 0;
  for (const e of events) {
    if (e.type === "LESSON_RECORDED") {
      const row = { event: e, recalls: 0 };
      lessons.push(row);
      byUnit.set(e.unitId, row);
    } else if (e.type === "LESSONS_RECALLED") {
      injections++;
      if (e.results?.includes("failure")) failureInjections++;
      for (const id of new Set(e.lessonUnitIds)) {
        const row = byUnit.get(id);
        if (row) row.recalls++;
      }
    }
  }
  return { lessons, injections, failureInjections };
}

/** Units that added nothing because an existing test already pins their denial. */
export function collectCovered(events: readonly LedgerEvent[]): { unitId: string; spec: string; title: string }[] {
  return events.flatMap((e) => {
    if (e.type !== "UNIT_DONE" || e.detail?.["alreadyCovered"] !== true) return [];
    return [{ unitId: e.unitId, spec: String(e.detail["spec"]), title: String(e.detail["title"]) }];
  });
}

const plural = (n: number, one: string, many: string): string => String(n) + " " + (n === 1 ? one : many);

const MACHINE_PATH_START = /^(?:~|\/(?:Users|home|root|private|tmp|var|opt))\//;

/** Words for a machine path (API routes stay), including folder names with spaces that more segments follow. */
function stripLocalPaths(text: string): string {
  const parts = text.split(/\s+/);
  // more[i]: word i is a later segment of a path (or a space-split folder name before one)
  const more: boolean[] = new Array<boolean>(parts.length + 1).fill(false);
  for (let i = parts.length - 1; i >= 0; i--) {
    const word = parts[i];
    const startsToken = word.startsWith("/") || word.startsWith("~");
    more[i] = !startsToken && (word.includes("/") || more[i + 1]);
  }
  const words: string[] = [];
  let inPath = false;
  parts.forEach((word, i) => {
    inPath = MACHINE_PATH_START.test(word) || (inPath && more[i]);
    if (!inPath) words.push(word);
    else if (words[words.length - 1] !== "<path>") words.push("<path>");
  });
  return words.join(" ");
}

/** One line of at most `max` characters, without local paths; the full text stays in the ledger. */
export function cleanLine(text: string, max: number): string {
  const line = stripLocalPaths(text.trim());
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
}

/** Plain causes for the failure reasons the crew writes; the first match wins. */
const FAILURE_CAUSES: readonly { match: RegExp; cause: string }[] = [
  {
    match: /untrusted_node_modules/,
    cause: "Tirion created a node_modules folder, which could hide a fake test runner, so the crew refused to run the tests",
  },
  { match: /^no_test_added/, cause: "Tirion added no new test" },
  { match: /^no_changes/, cause: "Tirion changed nothing" },
  { match: /^generated_test_failed/, cause: "the test Tirion wrote failed its own run" },
  { match: /^locked_file_changed/, cause: "Tirion changed a locked file" },
  { match: /did not produce a usable result/, cause: "the model gave no usable result" },
  { match: /reviewer held|^held_for_review/, cause: "the reviewer held the pull request" },
  { match: /^fix_already_proposed/, cause: "another job already proposed a fix for the same rule" },
  { match: /^sonar fix-up failed|^gate_|Sonar quality gate/, cause: "the Sonar quality check failed or timed out" },
  { match: /timeout|timed out/, cause: "the job ran out of time" },
];

type EndKind = "merged" | "covered" | "skipped" | "held" | "done" | "failed" | "unfinished";
interface Ending {
  kind: EndKind;
  reason: string;
}

function doneEnding(detail: Record<string, unknown> | undefined): Ending {
  if (detail?.["alreadyCovered"] === true) return { kind: "covered", reason: "" };
  if (detail?.["skipped"] === true) return { kind: "skipped", reason: String(detail["reason"] ?? "") };
  const reasons = detail?.["reasons"];
  if (detail?.["held"] === true) return { kind: "held", reason: Array.isArray(reasons) ? reasons.join("; ") : "" };
  return { kind: "done", reason: "" };
}

/** How each unit the ledger knows ended; a unit with no end yet is `unfinished`. */
export function unitEndings(events: readonly LedgerEvent[]): Map<string, Ending> {
  const endings = new Map<string, Ending>();
  const merged = new Set<string>();
  for (const e of events) {
    if (e.type === "UNIT_QUEUED" || e.type === "UNIT_STARTED" || e.type === "PR_OPENED") {
      if (!endings.has(e.unitId)) endings.set(e.unitId, { kind: "unfinished", reason: "" });
    } else if (e.type === "UNIT_DONE") endings.set(e.unitId, doneEnding(e.detail));
    else if (e.type === "UNIT_FAILED") endings.set(e.unitId, { kind: "failed", reason: e.reason });
    else if (e.type === "MERGED") merged.add(e.unitId);
  }
  // A merge outranks whatever the unit ledgered after it.
  for (const unitId of merged) endings.set(unitId, { kind: "merged", reason: "" });
  return endings;
}

function countEndings(endings: ReadonlyMap<string, Ending>): Record<EndKind, number> {
  const counts: Record<EndKind, number> = { merged: 0, covered: 0, skipped: 0, held: 0, done: 0, failed: 0, unfinished: 0 };
  for (const { kind } of endings.values()) counts[kind]++;
  return counts;
}

/** The ledger's numbers in one sentence; its parts add up to the units it knows. */
function countsSentence(counts: Record<EndKind, number>, total: number): string {
  if (total === 0) return "No jobs were queued.";
  const rest: [number, string][] = [
    [counts.covered, "were already covered by an existing test"],
    // A skipped job was never tested, so it is not the same as covered.
    [counts.skipped, "could not be checked"],
    [counts.held, "held for review"],
    [counts.done, "ended another way"],
    [counts.failed, "failed"],
    [counts.unfinished, "not finished"],
  ];
  const parts = [
    String(counts.merged) + " of " + plural(total, "job", "jobs") + " ended in a merged pull request",
    ...rest.filter(([n]) => n > 0).map(([n, text]) => String(n) + " " + text),
  ];
  const last = parts[parts.length - 1] as string;
  if (parts.length === 1) return last + ".";
  const head = parts.slice(0, -1).join(", ");
  return head + (parts.length > 2 ? ", and " : " and ") + last + ".";
}

function ranSentence(starts: readonly Of<"RUN_STARTED">[], finishes: readonly Of<"RUN_FINISHED">[]): string {
  const first = starts[0];
  if (!first) return "No run has started.";
  const last = finishes[finishes.length - 1];
  if (!last || last.at < (starts[starts.length - 1] as Of<"RUN_STARTED">).at) return "The last run did not finish.";
  const minutes = Math.max(0, Math.floor((Date.parse(last.at) - Date.parse(first.at)) / 60_000));
  const hours = Math.floor(minutes / 60);
  const parts: string[] = [];
  if (hours > 0) parts.push(plural(hours, "hour", "hours"));
  if (hours === 0 || minutes % 60 > 0) parts.push(plural(minutes % 60, "minute", "minutes"));
  const how = last.reason === "queue_empty" ? "finished because the queue was empty" : "finished";
  return "The crew ran for " + parts.join(" ") + " and " + how + ".";
}

/** Pull requests nobody merged whose unit is not otherwise over: they wait for a person. */
export function openPullRequests(events: readonly LedgerEvent[], endings: ReadonlyMap<string, Ending>): Of<"PR_OPENED">[] {
  const merged = new Set(events.flatMap((e) => (e.type === "MERGED" ? [e.pr] : [])));
  const latest = new Map<number, Of<"PR_OPENED">>();
  for (const e of events) if (e.type === "PR_OPENED") latest.set(e.number, e);
  return [...latest.values()].filter((p) => {
    const kind = endings.get(p.unitId)?.kind;
    return !merged.has(p.number) && (kind === "held" || kind === "unfinished");
  });
}

/** One entry per unit that asked for a person: its last reason, with its open pull request when it has one. */
function needsYouLines(
  events: readonly LedgerEvent[],
  endings: ReadonlyMap<string, Ending>,
  tag: (unitId: string) => string,
): string[] {
  const lastReason = new Map<string, string>();
  for (const e of events) if (e.type === "NEEDS_YOU") lastReason.set(e.unitId, e.reason);
  const open = new Map(openPullRequests(events, endings).map((p) => [p.unitId, p]));
  const lines: string[] = [];
  for (const [unitId, reason] of lastReason) {
    const pr = open.get(unitId);
    open.delete(unitId);
    lines.push(code(unitId) + ": " + cleanLine(reason, 200) + (pr ? " (pull request #" + String(pr.number) + ")" + tag(unitId) : ""));
  }
  for (const p of open.values()) {
    lines.push(`Pull request #${p.number} for ${code(p.unitId)} at ${code(p.headSha)} is open and not merged${tag(p.unitId)}`);
  }
  return lines;
}

function addTo(map: Map<string, string[]>, key: string, unitId: string): void {
  const list = map.get(key);
  if (list) list.push(unitId);
  else map.set(key, [unitId]);
}

/** Failed and held units, one line per known cause with its unit names. */
function failureLines(endings: ReadonlyMap<string, Ending>): string[] {
  const byCause = new Map<string, string[]>();
  const other: string[] = [];
  for (const [unitId, { kind, reason }] of endings) {
    if (kind !== "failed" && kind !== "held") continue;
    const known = FAILURE_CAUSES.find((c) => c.match.test(reason));
    if (known) addTo(byCause, known.cause, unitId);
    else other.push("  - " + code(unitId) + ": " + (cleanLine(reason, 120) || "no reason recorded"));
  }
  const lines = FAILURE_CAUSES.flatMap(({ cause }) => {
    const units = byCause.get(cause);
    if (!units) return [];
    return ["- " + plural(units.length, "job", "jobs") + " stopped because " + cause + ": " + units.map(code).join(", ") + "."];
  });
  if (other.length > 0) lines.push("- " + plural(other.length, "job", "jobs") + " stopped for another reason:", ...other);
  return lines;
}

/** The prober's reasons for skipping a rule, in plain words; any other reason is shown cleaned. */
function notCheckedCause(reason: string): string {
  const ids = /^path needs ids the seed does not provide: (.+)$/.exec(reason)?.[1];
  if (ids) return "the crew has no " + ids + " to test with";
  const identity = /^no (\S+) identity was seeded$/.exec(reason)?.[1];
  if (identity) return "the crew has no " + identity + " user to test with";
  const seedFailed = /^seed_failed: (.+)$/.exec(reason)?.[1];
  if (seedFailed) return "the crew could not create the ids it needs (" + seedFailed + ")";
  if (reason.startsWith("rule is escalated")) return "the rule is escalated to a person, so the crew does not probe it";
  return cleanLine(reason, 120) || "no reason was recorded";
}

/** Skipped jobs, one line per cause with its unit names: nobody could check them. */
function notCheckedLines(endings: ReadonlyMap<string, Ending>): string[] {
  const byCause = new Map<string, string[]>();
  for (const [unitId, { kind, reason }] of endings) {
    if (kind === "skipped") addTo(byCause, notCheckedCause(reason), unitId);
  }
  return [...byCause].map(
    ([cause, units]) => "- " + plural(units.length, "job", "jobs") + " could not be checked because " + cause + ": " + units.map(code).join(", ") + ".",
  );
}

/** What went wrong, in plain words; empty when nothing did. */
function wentWrongLines(endings: ReadonlyMap<string, Ending>, fallbacks: number, unfinishedRuns: number): string[] {
  const lines = failureLines(endings);
  if (fallbacks > 0) lines.push("- The crew fell back to another provider " + plural(fallbacks, "time", "times") + ".");
  if (unfinishedRuns > 0) {
    lines.push("- " + plural(unfinishedRuns, "run", "runs") + " started but never finished, so the crew probably crashed or was stopped.");
  }
  return lines;
}

export interface MorningFacts {
  endings: Map<string, Ending>;
  counts: Record<EndKind, number>;
  breaches: string[];
  /** What waits for a person, as markdown lines: the breaches, then the escalations and open pull requests. */
  needs: string[];
  /** The one-paragraph summary both reports open with. */
  headline: string;
  wentWrong: string[];
  notChecked: string[];
}

/** What a person reads first, from the ledger alone; the markdown and the HTML report both say exactly this. */
export function morningFacts(events: readonly LedgerEvent[]): MorningFacts {
  const starts = events.filter((e): e is Of<"RUN_STARTED"> => e.type === "RUN_STARTED");
  const finishes = events.filter((e): e is Of<"RUN_FINISHED"> => e.type === "RUN_FINISHED");
  const fallbacks = events.filter((e) => e.type === "PROVIDER_FALLBACK").length;
  const { units: stubUnits } = findStubs(events);
  const seeded = seededUnits(events);
  const tag = (unitId: string): string =>
    `${stubUnits.has(unitId) ? " (stub)" : ""}${seeded.has(unitId) ? ` (${SEEDED_LABEL})` : ""}`;
  const breaches = distinctBreaches(events, stubUnits);
  const endings = unitEndings(events);
  const counts = countEndings(endings);
  const needs = [...breaches.map((b) => "**Breach found:** " + b), ...needsYouLines(events, endings, tag)];
  const headline = [
    countsSentence(counts, endings.size),
    needs.length === 0 ? "Nothing needs you." : plural(needs.length, "item needs", "items need") + " you.",
    ranSentence(starts, finishes),
  ].join(" ");
  return {
    endings,
    counts,
    breaches,
    needs,
    headline,
    wentWrong: wentWrongLines(endings, fallbacks, starts.length - finishes.length),
    notChecked: notCheckedLines(endings),
  };
}

/** Merged pull requests told apart by kind: the certificate says it, else the PR that was opened. */
function mergedKinds(events: readonly LedgerEvent[]): { test: number; fix: number } {
  const kindOfPr = new Map<number, string>();
  const seen = new Set<string>();
  const kinds = { test: 0, fix: 0 };
  for (const e of events) {
    if (e.type === "PR_OPENED" && e.kind && !kindOfPr.has(e.number)) kindOfPr.set(e.number, e.kind);
    else if (e.type === "CERTIFICATE") kindOfPr.set(e.pr, e.certificate.kind);
    else if (e.type === "MERGED" && !seen.has(e.unitId)) {
      seen.add(e.unitId);
      const kind = kindOfPr.get(e.pr);
      if (kind === "test" || kind === "fix") kinds[kind]++;
    }
  }
  return kinds;
}

function deliveredLines(events: readonly LedgerEvent[], endings: ReadonlyMap<string, Ending>, crew: ReturnType<typeof collectCrew>): string[] {
  const counts = countEndings(endings);
  const kinds = mergedKinds(events);
  const breakdown = [plural(kinds.test, "test", "tests"), plural(kinds.fix, "fix", "fixes")];
  const unknown = counts.merged - kinds.test - kinds.fix;
  if (unknown > 0) breakdown.push(String(unknown) + " of unknown kind");
  const lines = [
    "- Merged: " + plural(counts.merged, "pull request", "pull requests") + (counts.merged > 0 ? " (" + breakdown.join(", ") + ")" : ""),
    "- Already covered by an existing test: " + String(counts.covered),
  ];
  lines.push("- Reviewer: " + String(crew.approved) + " approved, " + String(crew.reviews.length - crew.approved) + " held");
  return lines;
}

/** The Morning Report, built only from the ledger (no clock, no network, no other state). */
export function renderMorningReport(dbPath: string): string {
  const ledger = openLedger(dbPath);
  try {
    const entries = ledger.list();
    const chain = ledger.verifyChain();
    const events = entries.map((e) => e.event);
    const of = <T extends LedgerEvent["type"]>(type: T): Of<T>[] =>
      events.filter((e): e is Of<T> => e.type === type);

    const starts = of("RUN_STARTED");
    const finishes = of("RUN_FINISHED");
    const queued = new Set(of("UNIT_QUEUED").map((e) => e.unitId));
    const done = new Set(of("UNIT_DONE").map((e) => e.unitId));
    const failedEvents = of("UNIT_FAILED");
    const failed = new Set(failedEvents.map((e) => e.unitId));

    const { runs: stubRuns, units: stubUnits } = findStubs(events);
    const seeded = seededUnits(events);
    const tag = (unitId: string): string =>
      `${stubUnits.has(unitId) ? " (stub)" : ""}${seeded.has(unitId) ? ` (${SEEDED_LABEL})` : ""}`;

    const window: string[] = [];
    const first = starts[0];
    const lastFinish = finishes[finishes.length - 1];
    if (!first) {
      window.push("No run has started.");
    } else {
      window.push(`Started: ${first.at}`);
      const finished = lastFinish !== undefined && lastFinish.at >= (starts[starts.length - 1] as Of<"RUN_STARTED">).at;
      window.push(
        finished
          ? `Finished: ${lastFinish.at}${lastFinish.reason ? ` (${lastFinish.reason})` : ""}`
          : "Finished: not recorded (the last run did not finish)",
      );
      window.push(`Runs: ${starts.length} started, ${finishes.length} finished`);
      if (stubRuns.size > 0) window.push(`Stub runs: ${stubRuns.size} of ${starts.length}`);
    }

    const breaches = distinctBreaches(events, stubUnits);

    const gateByPr = new Map<number, Of<"GATE_VERDICT">>();
    for (const g of of("GATE_VERDICT")) gateByPr.set(g.pr, g);
    const opened = of("PR_OPENED").map((e) => {
      const gate = gateByPr.get(e.number);
      return `#${e.number} for ${code(e.unitId)} at ${code(e.headSha)}${gate ? `, gate ${gate.status}` : ""}${tag(e.unitId)}`;
    });
    // Each merge is reported with the last certificate recorded for its PR before it.
    const certByPr = new Map<number, Of<"CERTIFICATE">>();
    const merged: string[] = [];
    for (const e of events) {
      if (e.type === "CERTIFICATE") certByPr.set(e.pr, e);
      if (e.type !== "MERGED") continue;
      merged.push(
        `#${e.pr} for ${code(e.unitId)}, merge commit ${code(e.mergeSha)}, ${describeCertificate(certByPr.get(e.pr))}${tag(e.unitId)}`,
      );
    }

    const fallbacks = of("PROVIDER_FALLBACK").map(
      (e) => `${e.at}: ${code(e.from)} -> ${e.to === null ? "none" : code(e.to)} on ${code(e.unitId)}: ${e.reason}`,
    );
    const escalations = of("ESCALATED_PROVIDER_EXHAUSTED").map((e) => {
      const until = Object.entries(e.cooldownUntil)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([profile, ms]) => `${profile} until ${new Date(ms).toISOString()}`)
        .join(", ");
      return `${e.at}: all providers exhausted on ${code(e.unitId)} (${until})`;
    });
    const toClaude = of("ESCALATED_TO_CLAUDE").map(
      (e) => `${e.at}: ${code(e.unitId)} from ${code(e.fromProfile)} (${code(e.fromModel)}): ${e.reason}${tag(e.unitId)}`,
    );
    const slept = of("RUN_SLEPT").map((e) => `${e.at} until ${e.until}: ${e.reason}`);

    const fixups = collectFixups(events);
    const short = (sha: string | undefined): string => (sha ? code(sha.slice(0, 8)) : "—");
    const fixupLines = fixups.map(
      (f) =>
        `#${f.pr} for ${code(f.unitId)}: ${short(f.fromSha)} → ${short(f.headSha)}, rules: ${
          f.rules.map(code).join(", ") || "none listed"
        }, ${f.outcome}${tag(f.unitId)}`,
    );

    const { lessons, injections, failureInjections } = collectLessons(events);
    const lessonErrors = of("LESSON_ERROR").length;
    const learned = lessons
      .slice(-20)
      .reverse()
      .map((l) => `${l.event.lesson.text} (injected into ${l.recalls} prompt(s))${tag(l.event.unitId)}`);

    const chainLine = chain.ok
      ? `OK: ${chain.checked} events, hash chain intact`
      : `BROKEN at seq ${chain.brokenAt} (${chain.reason}) after ${chain.checked} valid events`;

    // What a person reads first: where the night ended, what waits for them, what failed, what was delivered.
    const { endings, needs, headline, wentWrong, notChecked } = morningFacts(events);
    const crew = collectCrew(events);

    const out: string[] = ["# CrossCheck Morning Report", ""];
    if (stubRuns.size > 0) {
      out.push(
        "> STUB DRILL: Tirion, the prober, GitHub and Sonar were simulated. Breaches, PR numbers and SHAs below are not real.",
        "",
      );
    }
    const section = (title: string, body: string[]): void => {
      out.push(`## ${title}`, "", ...body, "");
    };

    out.push(headline, "");
    section("Needs you", bullets(needs, "Nothing needs you."));
    section("What went wrong", wentWrong.length > 0 ? wentWrong : ["Nothing went wrong."]);
    if (notChecked.length > 0) section("Not checked", notChecked);
    section("What the crew delivered", deliveredLines(events, endings, crew));
    out.push("## Details", "");
    section("Run window", bullets(window, ""));
    section("Units", [
      `- Queued: ${queued.size}`,
      `- Done: ${done.size}`,
      `- Failed: ${failed.size}`,
      ...failedEvents.map((e) => `  - ${code(e.unitId)}: ${cleanLine(e.reason, 200)}`),
    ]);
    const covered = collectCovered(events).map(
      (c) => `${code(c.unitId)}: ${code(c.spec)} :: ${code(c.title)}${tag(c.unitId)}`,
    );
    section(`Already covered (${covered.length})`, bullets(covered, "None."));
    section(`Breaches found (${breaches.length})`, bullets(breaches, "None."));
    section(`PRs opened (${opened.length})`, bullets(opened, "None."));
    section(`PRs merged (${merged.length})`, bullets(merged, "None."));
    section(
      "Sonar fix-ups (red → green)",
      fixups.length === 0
        ? [NO_FIXUPS]
        : [
            `- sonarFixups: ${fixups.length}`,
            `- sonarFixupsPassed: ${fixups.filter((f) => f.passed).length}`,
            ...bullets(fixupLines, ""),
          ],
    );
    const verdicts = crew.reviews.map(
      (r) =>
        `#${r.pr} for ${code(r.unitId)} at ${short(r.headSha)}: ${r.verdict}${
          r.reasons.length > 0 ? ` (${r.reasons.join("; ")})` : ""
        }${tag(r.unitId)}`,
    );
    section(`Reviews (${crew.approved} approved, ${crew.reviews.length - crew.approved} held)`, bullets(verdicts, "None."));
    section("Crew workflows", [
      `- Handoffs: ${crew.handoffs}`,
      `- Resumed workflows: ${crew.resumed.length}`,
      ...crew.resumed.map(
        (r) => `  - ${code(r.unitId)}: ${r.completedSteps.length} completed step(s) kept${tag(r.unitId)}`,
      ),
    ]);
    const overrides = ladderOverrides(events).map(
      (o) => `${code(o.runId)}: tiers ${code(o.tiers)}, escalation to Claude ${o.escalate ? "on" : "off"}`,
    );
    if (overrides.length > 0) section("Provider ladder overrides", bullets(overrides, ""));
    section(`Provider fallbacks (${fallbacks.length})`, bullets(fallbacks, "None."));
    section(`Escalations: providers exhausted (${escalations.length})`, bullets(escalations, "None."));
    section(`Escalated to Claude (${toClaude.length})`, bullets(toClaude, "None."));
    section(`Slept through cooldowns (${slept.length})`, bullets(slept, "None."));
    section(`Lessons learned (${lessons.length})`, [
      ...bullets(learned, "None."),
      "",
      `Prompts that received lessons: ${injections}`,
      `Prompts that received a failure lesson: ${failureInjections}`,
      ...(lessonErrors > 0 ? [`Lessons memory errors: ${lessonErrors}`] : []),
    ]);
    section("Chain verification", [chainLine]);
    return `${out.join("\n").trimEnd()}\n`;
  } finally {
    ledger.close();
  }
}
