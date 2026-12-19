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

    // A run is a stub run only when its RUN_STARTED says so; old events default to live.
    const stubRuns = new Set(starts.filter((s) => s.mode === "stub").map((s) => s.runId));
    const stubUnits = new Set(
      of("UNIT_STARTED")
        .filter((e) => e.runId !== undefined && stubRuns.has(e.runId))
        .map((e) => e.unitId),
    );
    const tag = (unitId: string): string => (stubUnits.has(unitId) ? " (stub)" : "");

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

    const seenBreach = new Set<string>();
    const breaches: string[] = [];
    for (const probe of of("PROBE_RESULT")) {
      if (probe.verdict !== "breach") continue;
      const d = probe.detail ?? {};
      const base = `${code(String(d["ruleId"] ?? probe.unitId))} as ${String(d["identity"] ?? "?")}: status ${String(d["status"] ?? "?")}${
        d["reason"] ? ` (${String(d["reason"])})` : ""
      }`;
      const line = `${base}${tag(probe.unitId)}`;
      if (seenBreach.has(line)) continue;
      seenBreach.add(line);
      breaches.push(line);
    }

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
    const needsYou = of("NEEDS_YOU").map((e) => `${code(e.unitId)}: ${e.reason}`);

    // A recall counts for the latest lesson its named unit had recorded by then.
    const lessons: { event: Of<"LESSON_RECORDED">; recalls: number }[] = [];
    const lessonByUnit = new Map<string, { recalls: number }>();
    let injections = 0;
    for (const e of events) {
      if (e.type === "LESSON_RECORDED") {
        const row = { event: e, recalls: 0 };
        lessons.push(row);
        lessonByUnit.set(e.unitId, row);
      } else if (e.type === "LESSONS_RECALLED") {
        injections++;
        for (const id of new Set(e.lessonUnitIds)) {
          const row = lessonByUnit.get(id);
          if (row) row.recalls++;
        }
      }
    }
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
    section(`Breaches found (${breaches.length})`, bullets(breaches, "None."));
    section(`PRs opened (${opened.length})`, bullets(opened, "None."));
    section(`PRs merged (${merged.length})`, bullets(merged, "None."));
    section(`Provider fallbacks (${fallbacks.length})`, bullets(fallbacks, "None."));
    section(`Escalations: providers exhausted (${escalations.length})`, bullets(escalations, "None."));
    section(`Lessons learned (${lessons.length})`, [
      ...bullets(learned, "None."),
      "",
      `Prompts that received lessons: ${injections}`,
      ...(lessonErrors > 0 ? [`Lessons memory errors: ${lessonErrors}`] : []),
    ]);
    section("Needs you", bullets(needsYou, "Nothing needs you."));
    section("Chain verification", [chainLine]);
    return `${out.join("\n").trimEnd()}\n`;
  } finally {
    ledger.close();
  }
}
