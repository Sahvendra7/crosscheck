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
    const needsYou = of("NEEDS_YOU").map((e) => `${code(e.unitId)}: ${e.reason}`);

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

    section("Run window", bullets(window, ""));
    section("Units", [
      `- Queued: ${queued.size}`,
      `- Done: ${done.size}`,
      `- Failed: ${failed.size}`,
      ...failedEvents.map((e) => `  - ${code(e.unitId)}: ${e.reason}`),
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
    const crew = collectCrew(events);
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
    section("Needs you", bullets(needsYou, "Nothing needs you."));
    section("Chain verification", [chainLine]);
    return `${out.join("\n").trimEnd()}\n`;
  } finally {
    ledger.close();
  }
}
