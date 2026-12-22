/*
 * The log a person reads: one short line per ledger event, and a heartbeat while a unit waits. Nothing
 * here writes to the ledger.
 */
import type { LedgerEvent } from "./ledger.js";

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>;

/** Free text from outside is cut to this many characters. */
export const MAX_TEXT = 160;
export const HEARTBEAT_MS = 5 * 60_000;

/** One line, with control and format characters removed: the text may come from anywhere. */
function clean(text: unknown): string {
  const flat = String(text)
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .trim();
  return flat.length <= MAX_TEXT ? flat : `${flat.slice(0, MAX_TEXT - 1)}…`;
}

const short = (sha: unknown): string => clean(sha).slice(0, 8);

const seconds = (at: string): string => {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? clean(at) : new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
};

/** `swap:GET /x` -> `GET /x [swap]`; a hostile unit is just its rule. */
function ruleOf(unitId: string): string {
  const [, prefix, rule] = /^(test|swap|view-only|ex-member):(.*)$/s.exec(unitId) ?? [];
  if (rule === undefined) return clean(unitId);
  return prefix === "test" ? clean(rule) : `${clean(rule)} [${prefix}]`;
}

function doneFact({ detail = {} }: Of<"UNIT_DONE">): string {
  if (detail["alreadyCovered"] === true) {
    return `done: already covered by ${clean(`${String(detail["spec"])} :: ${String(detail["title"])}`)}`;
  }
  if (detail["skipped"] === true) return `done: skipped, ${clean(detail["reason"] ?? "")}`;
  if (detail["held"] === true) {
    const reasons = Array.isArray(detail["reasons"]) ? detail["reasons"].join("; ") : "";
    return `done: held (PR #${clean(detail["pr"])}): ${clean(reasons)}`;
  }
  return detail["merged"] === true ? `done: merged PR #${clean(detail["pr"])}` : "done";
}

function probeFact({ verdict, detail = {} }: Of<"PROBE_RESULT">): string {
  const who = clean(detail["identity"] ?? "?");
  const why = detail["reason"] ? ` (${clean(detail["reason"])})` : "";
  return `probe ${who}: HTTP ${clean(detail["status"] ?? "?")}, ${clean(verdict)}${why}`;
}

function testRunFact({ verdict, newTests, failed }: Of<"TEST_RUN">): string {
  const names = failed.length > 0 ? `, failed: ${clean(failed.join(", "))}` : "";
  return `test run ${verdict}, ${newTests.length} new test(s)${names}`;
}

/** Every event type has an entry, so a new one does not compile until it is worded here. */
const FACTS: { [T in LedgerEvent["type"]]: (event: Of<T>) => string | undefined } = {
  RUN_STARTED: (e) => `run ${clean(e.runId)} started (${e.mode ?? "live"})`,
  RUN_FINISHED: (e) => `run finished: ${clean(e.reason ?? "no reason recorded")}`,
  RUN_SLEPT: (e) => `sleeping until ${seconds(e.until)}: ${clean(e.reason)}`,
  WORKTREES_PRUNED: (e) => `pruned ${e.removed.length} leftover worktree(s)`,
  WORKFLOW_RESUMED: (e) => `resumed after ${e.completedSteps.length} completed step(s)`,
  HANDOFF: (e) => `${clean(e.from)} -> ${clean(e.to)}: ${clean(e.summary)}`,
  // Counted by `renderTimeline` instead: one line per queued unit is noise.
  UNIT_QUEUED: () => undefined,
  UNIT_STARTED: (e) => `started, attempt ${e.attempt ?? 1}`,
  UNIT_DONE: doneFact,
  UNIT_FAILED: (e) => `failed: ${clean(e.reason)}`,
  PROBE_RESULT: probeFact,
  PROVIDER_SESSION: (e) => `Tirion session on ${clean(e.profile)} (${clean(e.model)})`,
  SPEND_RECORDED: ({ usage, profile, model }) =>
    `Tirion used ${usage.inputTokens} in / ${usage.outputTokens} out tokens on ${clean(profile)} (${clean(model)})${
      usage.usd === undefined ? "" : `, about $${usage.usd.toFixed(2)}`
    }`,
  PROVIDER_FALLBACK: (e) => `provider fallback ${clean(e.from)} -> ${clean(e.to ?? "none")}: ${clean(e.reason)}`,
  ESCALATED_TO_CLAUDE: (e) => `escalated to Claude from ${clean(e.fromProfile)}: ${clean(e.reason)}`,
  ESCALATED_PROVIDER_EXHAUSTED: () => "all providers are exhausted",
  TEST_RUN: testRunFact,
  PR_OPENED: (e) => `opened PR #${e.number} at ${short(e.headSha)}`,
  GATE_VERDICT: (e) => `gate ${clean(e.status)} on ${short(e.headSha)} (PR #${e.pr})`,
  REVIEW_VERDICT: (e) =>
    `review ${e.verdict} on ${short(e.headSha)} (PR #${e.pr})${e.reasons.length > 0 ? `: ${clean(e.reasons.join("; "))}` : ""}`,
  CERTIFICATE: (e) => `certificate ${e.certificate.ok ? "ok" : "not ok"} (PR #${e.pr})`,
  MERGED: (e) => `merged PR #${e.pr} as ${short(e.mergeSha)}`,
  SONAR_RED_SEEDED: (e) => `seeded a Sonar bug (demo) at ${short(e.headSha)}`,
  SONAR_FIXUP_STARTED: (e) => `Sonar fix-up started on ${short(e.fromSha)} (PR #${e.pr})`,
  SONAR_FIXUP_PUSHED: (e) => `Sonar fix-up pushed ${short(e.headSha)} (PR #${e.pr})`,
  SONAR_FIXUP_PASSED: (e) => `Sonar fix-up passed at ${short(e.headSha)} (PR #${e.pr})`,
  SONAR_FIXUP_FAILED: (e) => `Sonar fix-up failed (PR #${e.pr}): ${clean(e.reason)}`,
  LESSON_RECORDED: (e) => `lesson: ${clean(e.lesson.text)}`,
  LESSONS_RECALLED: (e) => {
    const failures = e.results?.filter((r) => r === "failure").length ?? 0;
    return `recalled ${e.lessonUnitIds.length} lesson(s), ${failures} from failures`;
  },
  LESSON_ERROR: (e) => `lessons memory error: ${clean(e.error)}`,
  NEEDS_YOU: (e) => `needs you: ${clean(e.reason)}`,
};

/**
 * One event as `<UTC time> <rule> | <fact>`, or `undefined` for noise. `unitOfPr` names the unit of
 * events that only carry a PR number.
 */
export function timelineLine(event: LedgerEvent, unitOfPr: ReadonlyMap<number, string> = new Map()): string | undefined {
  const fact = (FACTS[event.type] as (e: LedgerEvent) => string | undefined)(event);
  if (fact === undefined) return undefined;
  const unitId = "unitId" in event ? event.unitId : undefined;
  const owner = unitId ?? ("pr" in event ? unitOfPr.get(event.pr) : undefined);
  const subject = owner === undefined ? "" : ` ${ruleOf(owner)}`;
  return `${seconds(event.at)}${subject} | ${fact}`;
}

/** Follows the ledger, remembering which unit each PR belongs to. */
export function createTimelinePrinter(log: (line: string) => void): {
  remember(event: LedgerEvent): void;
  print(event: LedgerEvent): void;
} {
  const unitOfPr = new Map<number, string>();
  const remember = (event: LedgerEvent): void => {
    if (event.type === "PR_OPENED") unitOfPr.set(event.number, event.unitId);
  };
  return {
    remember,
    print(event) {
      remember(event);
      const line = timelineLine(event, unitOfPr);
      if (line !== undefined) log(line);
    },
  };
}

/** The timeline of a finished run; the queued units are one line with their count. */
export function renderTimeline(events: readonly LedgerEvent[]): string[] {
  const lines: string[] = [];
  const printer = createTimelinePrinter((line) => lines.push(line));
  const queued = events.filter((e) => e.type === "UNIT_QUEUED").length;
  let counted = false;
  for (const event of events) {
    if (event.type === "UNIT_QUEUED" && !counted) {
      counted = true;
      lines.push(`${seconds(event.at)} | ${queued} unit(s) queued`);
    }
    printer.print(event);
  }
  return lines;
}

export interface Heartbeat {
  /** The unit now waits at this step. */
  enter(unitId: string, step: string): void;
  leave(): void;
  /** Call often: it speaks only once a wait is older than the interval, and then once per interval. */
  beat(): void;
}

export function createHeartbeat(options: {
  log: (line: string) => void;
  /** Epoch milliseconds. */
  now: () => number;
  everyMs?: number;
}): Heartbeat {
  const { log, now, everyMs = HEARTBEAT_MS } = options;
  let waiting: { unitId: string; step: string; since: number; spoke: number } | undefined;
  return {
    enter(unitId, step) {
      const since = now();
      waiting = { unitId, step, since, spoke: since };
    },
    leave() {
      waiting = undefined;
    },
    beat() {
      const at = now();
      if (!waiting || at - waiting.spoke <= everyMs) return;
      waiting.spoke = at;
      const minutes = Math.floor((at - waiting.since) / 60_000);
      log(`still waiting: ${clean(waiting.unitId)} at ${waiting.step}, ${minutes}m`);
    },
  };
}
