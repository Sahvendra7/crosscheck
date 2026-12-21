/*
 * What a run writes about a unit's life: the exactly-once terminal event, NEEDS_YOU and the lessons.
 */
import type { Ledger, LedgerEvent } from "./ledger.js";
import {
  failureOutcome,
  isRelatedFailure,
  lessonFromOutcome,
  type LessonInput,
  type LessonOutcome,
  type Lessons,
  type PatchChanges,
} from "./lessons.js";
import type { CrewPatcher, UnitKind } from "./run.js";
import type { PolicyRule } from "./surveyor.js";

/** How a unit ended. Saved before the finishing step, so a resumed run still knows it. */
export type UnitEnd =
  | { status: "failed"; reason: string; changes?: PatchChanges }
  | {
      status: "done";
      detail: Record<string, unknown>;
      held?: boolean;
      changes?: PatchChanges;
      /** What a held unit teaches; a merged one needs no extra facts. */
      lesson?: {
        outcome: LessonOutcome;
        reason: string;
        sonarFailures: string[];
        sonarConditions?: string[];
        sonarRules?: string[];
      };
    };

export interface UnitSubject {
  unitId: string;
  ruleId: string;
  rule: PolicyRule | undefined;
  kind: UnitKind;
}

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>;

export function lastOf<T extends LedgerEvent["type"]>(ledger: Ledger, type: T, unitId: string): Of<T> | undefined {
  let found: Of<T> | undefined;
  for (const entry of ledger.list({ type })) {
    const ev = entry.event as Of<T>;
    if ((ev as { unitId?: string }).unitId === unitId) found = ev;
  }
  return found;
}

export function terminalOf(ledger: Ledger, unitId: string): LedgerEvent | undefined {
  return lastOf(ledger, "UNIT_DONE", unitId) ?? lastOf(ledger, "UNIT_FAILED", unitId);
}

export function createJournal(deps: { ledger: Ledger; patcher: CrewPatcher; lessons?: Lessons; iso: () => string }) {
  const { ledger, patcher, lessons, iso } = deps;

  const lessonError = (unitId: string, err: unknown): void => {
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    ledger.append({ type: "LESSON_ERROR", at: iso(), unitId, error });
  };

  /** What the ledger and the memory add to a lesson: the concrete cause, or what a merge did differently. */
  const whyOf = async (
    memory: Lessons,
    { unitId, rule, kind }: UnitSubject,
    { outcome, reason = "" }: { outcome: LessonOutcome; reason?: string },
  ): Promise<Pick<LessonInput, "after" | "assertion" | "holdReasons">> => {
    if (outcome === "merged") {
      if (!rule) return {};
      // A store that cannot be read was already logged by the recall for the prompt.
      const found = await memory.recall(rule, 3, kind).catch(() => []);
      const after = found.find((l) => isRelatedFailure(l, rule));
      return after ? { after } : {};
    }
    if (/^(generated_test_failed|soak_failed)\b/.test(reason)) {
      const assertion = lastOf(ledger, "TEST_RUN", unitId)?.assertion;
      return assertion ? { assertion } : {};
    }
    const review = reason.startsWith("held_for_review") ? lastOf(ledger, "REVIEW_VERDICT", unitId) : undefined;
    return review?.verdict === "hold" ? { holdReasons: review.reasons } : {};
  };

  /** Records what a finished unit learned. Memory trouble is logged and never fails the unit. */
  const learn = async (
    subject: UnitSubject,
    end: NonNullable<Extract<UnitEnd, { status: "done" }>["lesson"] | { outcome: LessonOutcome; reason?: string }> & {
      changes?: PatchChanges | undefined;
    },
  ): Promise<void> => {
    if (!lessons) return;
    const { unitId, ruleId, rule, kind } = subject;
    try {
      const { changes, ...rest } = end;
      // Without a diff, the test run still says which specs were touched.
      const files = changes?.files ?? lastOf(ledger, "TEST_RUN", unitId)?.files ?? [];
      const lesson = await lessons.record(
        lessonFromOutcome({
          ...rest,
          ruleId,
          kind,
          at: iso(),
          unitId,
          resource: rule?.resource ?? "unknown",
          ...(rule ? { routeFile: rule.routeFile } : {}),
          files,
          helpers: changes?.helpers ?? [],
          ...(await whyOf(lessons, subject, end)),
        }),
      );
      ledger.append({ type: "LESSON_RECORDED", at: iso(), unitId, lesson });
    } catch (err) {
      lessonError(unitId, err);
    }
  };

  const recallFor = async (unitId: string, rule: PolicyRule, kind: UnitKind): Promise<string[]> => {
    if (!lessons) return [];
    try {
      const found = await lessons.recall(rule, 3, kind);
      if (found.length === 0) return [];
      ledger.append({
        type: "LESSONS_RECALLED",
        at: iso(),
        unitId,
        lessonUnitIds: found.map((l) => l.unitId),
        results: found.map((l) => (l.outcome === "merged" ? "success" : "failure")),
      });
      return found.map((l) => l.text);
    } catch (err) {
      lessonError(unitId, err);
      return [];
    }
  };

  /** Appends `NEEDS_YOU` unless this unit already has it with the same reason. */
  const needsYou = (unitId: string, reason: string): void => {
    const known = ledger
      .list({ type: "NEEDS_YOU" })
      .some((e) => e.event.type === "NEEDS_YOU" && e.event.unitId === unitId && e.event.reason === reason);
    if (!known) ledger.append({ type: "NEEDS_YOU", at: iso(), unitId, reason });
  };

  const recordTerminal = (event: LedgerEvent & { unitId: string }): void => {
    if (!terminalOf(ledger, event.unitId)) ledger.append(event);
  };

  const closeFailed = async (subject: UnitSubject, reason: string, changes?: PatchChanges): Promise<void> => {
    const { unitId } = subject;
    recordTerminal({ type: "UNIT_FAILED", at: iso(), unitId, reason });
    await learn(subject, { outcome: failureOutcome(reason), reason, changes });
    await patcher.dropBranch?.(unitId);
  };

  /** Writes the unit's verdict, its lesson and drops its branch. A held unit keeps the branch: its PR is open. */
  const close = async (subject: UnitSubject, end: UnitEnd): Promise<void> => {
    if (end.status === "failed") return closeFailed(subject, end.reason, end.changes);
    const { unitId } = subject;
    recordTerminal({ type: "UNIT_DONE", at: iso(), unitId, detail: end.detail });
    if (end.detail["merged"] === true) {
      await learn(subject, { outcome: "merged", changes: end.changes });
      await patcher.dropBranch?.(unitId);
    } else if (end.lesson) {
      await learn(subject, { ...end.lesson, changes: end.changes });
    } else if (end.detail["alreadyCovered"] === true) {
      // No PR was opened, so nothing needs the branch.
      await patcher.dropBranch?.(unitId);
    }
  };

  return { learn, recallFor, needsYou, recordTerminal, close };
}

export type Journal = ReturnType<typeof createJournal>;
