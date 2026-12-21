/*
 * Cross-unit lessons: what one unit learned, kept in an omega-memory file store so later units (and
 * later processes) can read it. Lessons are built deterministically; no model is called.
 */
import { dirname, join } from "node:path/posix";
import { FileMemoryStore } from "@future-agi/omega-memory";
import { compareCodePoints } from "./compare.js";
import type { PolicyRule } from "./surveyor.js";
import { trimTrailing } from "./trim.js";

export const MAX_LESSON_TEXT = 300;
const MAX_REASON = 200;
/** With an assertion line to show, the test names get less room, so both fit in the text. */
const MAX_NAMES = 110;
const MAX_ASSERTION = 90;
const MAX_FILES = 10;
const LESSON_TAG = "crosscheck-lesson";

export type LessonOutcome = "merged" | "test_run_failed" | "sonar_failed" | "failed";

/** The names a spec imports from one of the tests/api helper modules. */
export interface HelperImport {
  from: string;
  names: string[];
}

/** What a unit's patch touched, read from its diff before the worktree is removed. */
export interface PatchChanges {
  files: string[];
  helpers: HelperImport[];
}

export interface Lesson {
  at: string;
  unitId: string;
  ruleId: string;
  kind: "test" | "fix";
  resource: string;
  outcome: LessonOutcome;
  reason?: string;
  /** Touched spec and route paths. */
  files: string[];
  /** The rule's route file, so failures that touched nothing still rank by route folder. */
  routeFile?: string;
  sonarFailures?: string[];
  testHelpers?: string[];
  text: string;
}

export interface LessonInput {
  at: string;
  unitId: string;
  ruleId: string;
  kind: "test" | "fix";
  resource: string;
  outcome: LessonOutcome;
  reason?: string;
  routeFile?: string;
  files?: readonly string[];
  helpers?: readonly HelperImport[];
  sonarFailures?: readonly string[];
  /** The failed conditions with their values, and the rule keys of the findings. */
  sonarConditions?: readonly string[];
  sonarRules?: readonly string[];
  /** The first assertion line of a failed test run. */
  assertion?: string;
  /** The Reviewer's reasons, when its hold kept the unit from merging. */
  holdReasons?: readonly string[];
  /** For a merge: an earlier failure of the same resource or route folder. */
  after?: Lesson;
}

/** The part of the memory the crew loop uses. */
export interface Lessons {
  record(lesson: Lesson): Promise<Lesson>;
  recall(rule: PolicyRule, k?: number, kind?: "test" | "fix"): Promise<Lesson[]>;
}

const oneLine = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
};

const unique = (items: readonly string[]): string[] => [...new Set(items)].sort(compareCodePoints);

/** Test-run failures are the reasons the test runner gives; everything else is a plain failure. */
export function failureOutcome(reason: string): LessonOutcome {
  return /^(generated_test_failed|soak_failed|no_test_added|deps_missing|base_test_run_failed)\b/.test(reason)
    ? "test_run_failed"
    : "failed";
}

const HELPER_IMPORT =
  /\bimport\s+(?:type\s+)?(\{[^}]*\}|\*\s+as\s+[\w$]+)\s*from\s*["']\.\/(fixtures|client|paths|helpers)(?:\.[jt]s)?["']/g;

/**
 * Reads the helper imports of the new version of each spec in a full-context unified diff: added and
 * unchanged lines count, removed lines do not.
 */
export function helpersFromDiff(diff: string): HelperImport[] {
  const newSide: string[] = [];
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@")) inHunk = true;
    else if (inHunk && (line.startsWith("+") || line.startsWith(" "))) newSide.push(line.slice(1));
  }
  const byModule = new Map<string, string[]>();
  for (const [, clause = "", module = ""] of newSide.join("\n").matchAll(HELPER_IMPORT)) {
    const names = clause
      .replace(/[{}]/g, "")
      .split(",")
      .map((part) => part.trim().replace(/^\*\s+as\s+/, "").replace(/^type\s+/, "").split(/\s+/)[0] ?? "")
      .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
    const from = `./${module}`;
    byModule.set(from, [...(byModule.get(from) ?? []), ...names]);
  }
  return [...byModule]
    .sort(([a], [b]) => compareCodePoints(a, b))
    .map(([from, names]) => ({ from, names: unique(names) }))
    .filter((h) => h.names.length > 0);
}

const helperNames = (helpers: readonly HelperImport[] = []): string[] => unique(helpers.flatMap((h) => h.names));

/** What a merge did that the earlier failure had not: a helper or identity first, else a file. */
function difference(after: Lesson, input: LessonInput, files: readonly string[]): string {
  const helpers = helperNames(input.helpers).filter((name) => !after.testHelpers?.includes(name));
  if (helpers.length > 0) return `used ${helpers.join(", ")}`;
  const touched = files.filter((f) => !after.files.includes(f));
  return touched.length > 0 ? `changed ${touched.join(", ")}` : "used the same helpers and files with other code";
}

function describeMerge(input: LessonInput, files: readonly string[]): string {
  const specs = files.filter((f) => f.endsWith(".spec.ts"));
  const others = files.filter((f) => !f.endsWith(".spec.ts"));
  const using = (input.helpers ?? []).map((h) => `${h.names.join(", ")} from ${h.from}`).join("; ");
  const { after } = input;
  const parts = [
    // First, so a long list of files cannot push it past the text limit.
    ...(after ? [`unlike the failed ${after.unitId} it ${difference(after, input, files)}`] : []),
    ...(specs.length > 0 ? [`new test in ${specs.join(", ")}${using ? ` using ${using}` : ""}`] : []),
    ...(others.length > 0 ? [`changed ${others.join(", ")}`] : []),
  ];
  return parts.length > 0 ? `merged: ${parts.join("; ")}` : "merged";
}

function describeTestFailure(input: LessonInput, reason: string): string {
  const assertion = oneLine(input.assertion ?? "", MAX_ASSERTION);
  return assertion
    ? `failed TEST_RUN: ${oneLine(reason, MAX_NAMES)}; assertion: ${assertion}`
    : `failed TEST_RUN: ${reason}`;
}

function describeGateFailure(input: LessonInput, reason: string): string {
  const conditions = unique(input.sonarConditions ?? input.sonarFailures ?? []);
  const causes = [...unique(input.sonarRules ?? []), ...conditions].join(", ");
  return `failed the Sonar gate: ${causes || reason}`;
}

function describeOutcome(input: LessonInput, files: readonly string[], reason: string): string {
  if (input.outcome === "merged") return describeMerge(input, files);
  if (input.outcome === "test_run_failed") return describeTestFailure(input, reason);
  if (input.outcome === "sonar_failed") return describeGateFailure(input, reason);
  const holds = input.holdReasons ?? [];
  if (holds.length > 0) return `was not merged, reviewer held: ${oneLine(holds.join("; "), MAX_REASON)}`;
  return reason.startsWith("held_for_review") ? `was not merged, ${reason}` : `failed: ${reason}`;
}

export function lessonFromOutcome(input: LessonInput): Lesson {
  const reason = oneLine(input.reason ?? "", MAX_REASON);
  const files = unique((input.files ?? []).filter((f) => f.startsWith("tests/") || f.startsWith("src/"))).slice(
    0,
    MAX_FILES,
  );
  const sonarFailures = unique(input.sonarFailures ?? []);
  const testHelpers = helperNames(input.helpers);
  const subject = input.unitId.startsWith(`${input.kind}:`) ? input.unitId : `${input.unitId} (${input.kind})`;
  const described = trimTrailing(describeOutcome(input, files, reason), ".");
  return {
    at: input.at,
    unitId: input.unitId,
    ruleId: input.ruleId,
    kind: input.kind,
    resource: input.resource,
    outcome: input.outcome,
    files,
    ...(reason ? { reason } : {}),
    ...(input.routeFile ? { routeFile: input.routeFile } : {}),
    ...(sonarFailures.length > 0 ? { sonarFailures } : {}),
    ...(testHelpers.length > 0 ? { testHelpers } : {}),
    text: `${oneLine(`${subject} ${described}`, MAX_LESSON_TEXT - 1)}.`,
  };
}

/** The rule's route folder, and the spec file its area (first segment after `/api/`) is tested in. */
function sharesPlace(lesson: Lesson, rule: PolicyRule): boolean {
  const folder = dirname(rule.routeFile);
  const paths = [...lesson.files, ...(lesson.routeFile ? [lesson.routeFile] : [])];
  const area = /^\/api\/([^/{]+)/.exec(rule.path)?.[1];
  const spec = area === undefined ? undefined : `tests/api/${area}.spec.ts`;
  return paths.some((p) => dirname(p) === folder || p === spec);
}

/** A lesson of a unit that did not merge, on the rule's resource or in its route folder. */
export function isRelatedFailure(lesson: Lesson, rule: PolicyRule): boolean {
  return lesson.outcome !== "merged" && (lesson.resource === rule.resource || sharesPlace(lesson, rule));
}

function isLesson(value: unknown): value is Lesson {
  if (value === null || typeof value !== "object") return false;
  const l = value as Partial<Lesson>;
  return typeof l.unitId === "string" && typeof l.at === "string" && Array.isArray(l.files);
}

/** Lessons kept in `<dir>/lessons.json`. They hold no secrets, so the file is plain JSON (no keyfile). */
export class LessonsMemory implements Lessons {
  private readonly store: FileMemoryStore;

  constructor(dir: string) {
    this.store = new FileMemoryStore(join(dir, "lessons.json"), { encryption: false, readLog: false, embedder: null });
  }

  /** Stores the lesson and returns it as stored: the store's write gate may mask parts of the text. */
  async record(lesson: Lesson): Promise<Lesson> {
    const saved = await this.store.put({
      kind: "episodic",
      scope: "global",
      content: lesson.text,
      tags: [LESSON_TAG, `resource:${lesson.resource}`],
      importance: 0.5,
      metadata: { lesson: JSON.parse(JSON.stringify(lesson)) as never },
    });
    return { ...lesson, text: saved.content };
  }

  /**
   * The `k` most relevant lessons: same resource first, then same spec file or route folder, then
   * same kind; newest first among equals. A unit's own earlier lessons count, so a retry sees why it failed.
   * A related failure, when there is one, takes the last place rather than being crowded out by merges.
   */
  async recall(rule: PolicyRule, k = 3, kind?: "test" | "fix"): Promise<Lesson[]> {
    const records = await this.store.list();
    const found = records.flatMap((record, order) => {
      const lesson = record.metadata?.["lesson"] as unknown;
      if (!record.tags.includes(LESSON_TAG) || !isLesson(lesson)) return [];
      const score =
        (lesson.resource === rule.resource ? 4 : 0) +
        (sharesPlace(lesson, rule) ? 2 : 0) +
        (lesson.kind === kind ? 1 : 0);
      return [{ lesson: { ...lesson, text: record.content }, score, order }];
    });
    found.sort((a, b) => b.score - a.score || compareCodePoints(b.lesson.at, a.lesson.at) || b.order - a.order);
    const top = found.slice(0, Math.max(0, k));
    // The best-ranked one: when it is not in `top`, no related failure is.
    const failure = found.find((f) => isRelatedFailure(f.lesson, rule));
    if (top.length > 0 && failure && !top.includes(failure)) top[top.length - 1] = failure;
    return top.map((f) => f.lesson);
  }
}
