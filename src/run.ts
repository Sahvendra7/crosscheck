import { setTimeout as delay } from "node:timers/promises";
import type { WorkQueue, LeasedWork } from "@future-agi/omega-core";
import type { SonarReceipt } from "./gatekeeper.js";
import {
  makeCertificate,
  type DifferentialAuthCertificate,
  type MergeOutcome,
  type PrRef,
  type TestRunSummary,
} from "./integrator.js";
import type { Ladder } from "./ladder.js";
import type { Ledger, LedgerEvent } from "./ledger.js";
import {
  failureOutcome,
  lessonFromOutcome,
  type LessonOutcome,
  type Lessons,
  type PatchChanges,
} from "./lessons.js";
import type { PatchOutcome, PatchUnit } from "./patcher.js";
import type { ProbeVerdict, RuleOutcome, RuleVerdict } from "./prober.js";
import { openState, type State } from "./state.js";
import { fixGroupFor, loadPolicy, type PolicyRule } from "./surveyor.js";

type JsonObject = NonNullable<NonNullable<Parameters<WorkQueue["complete"]>[1]>["result"]>;

export type UnitKind = "test" | "fix";

/** Probes one policy rule with the three identities. `after` runs once a patch exists. */
export interface CrewProber {
  probe(rule: PolicyRule, phase: "before" | "after", ctx: { branch?: string; headSha?: string }): Promise<RuleOutcome>;
}

/** Runs Tirion (through the ladder) in an isolated worktree and commits the result. */
export interface CrewPatcher {
  patch(input: { unit: PatchUnit; rule: PolicyRule; prompt: string; ladder: Ladder }): Promise<PatchOutcome>;
  /** Removes worktrees left by an earlier process and returns their names. */
  prune?(): Promise<string[]>;
  /** Deletes a unit's local branch once the unit is merged or failed. */
  dropBranch?(unitId: string): Promise<void>;
}

/** Waits for the SonarQube verdict on the exact pushed commit. */
export interface CrewGate {
  wait(input: { unitId: string; pr: number; headSha: string }): Promise<SonarReceipt>;
}

/** Idempotent PR open and proof-gated merge. */
export interface CrewIntegrator {
  openPr(input: { unitId: string; branch: string; title: string; body: string }): Promise<PrRef>;
  merge(input: {
    unitId: string;
    pr: number;
    certificate: DifferentialAuthCertificate;
    receipt: SonarReceipt;
    kind: UnitKind;
  }): Promise<MergeOutcome>;
}

export interface RunCrewOptions {
  dbPath: string;
  policyPath: string;
  policySha: string;
  queue: WorkQueue;
  ledger: Ledger;
  ladder: Ladder;
  prober: CrewProber;
  patcher: CrewPatcher;
  gate: CrewGate;
  integrator: CrewIntegrator;
  /** Epoch milliseconds. */
  now: () => number;
  maxUnits?: number;
  /** Epoch milliseconds; no new unit is leased at or after this instant. */
  stopAt?: number;
  /** Waits out provider cooldowns when `stopAt` is set; defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
  runId?: string;
  /** `stub` marks a simulated run in the ledger; defaults to `live`. */
  mode?: "live" | "stub";
  /** Test seam: defaults to the durable state in `dbPath`. */
  state?: State;
  /** Cross-unit lessons memory; without it nothing is recorded or recalled. */
  lessons?: Lessons;
}

export type RunFinishReason =
  | "queue_empty"
  | "units_deferred"
  | "max_units"
  | "stop_at"
  | "providers_cooling_down";

export interface CrewResult {
  runId: string;
  reason: RunFinishReason;
  counts: Record<string, number>;
}

/** What a unit has already achieved; lets a resumed run skip finished phases. */
interface UnitProgress {
  before?: RuleVerdict;
  note?: string;
  evidence?: ProbeEvidence[];
  patch?: { branch: string; headSha: string; committed: boolean; testRun?: TestRunSummary; changes?: PatchChanges };
  after?: RuleVerdict;
  pr?: PrRef;
  receipt?: SonarReceipt;
}

export const WORKER_PREFIX = "crosscheck";

/** What the before-probe saw for one identity. Older records may lack `expect`; the rule fills it in. */
export type ProbeEvidence = Pick<RuleOutcome["results"][number], "identity" | "status" | "verdict" | "reason"> & {
  expect?: RuleOutcome["results"][number]["expect"];
};

function describeEvidence(rule: PolicyRule, evidence: readonly ProbeEvidence[] | string): string {
  if (typeof evidence === "string") return evidence || "no per-identity statuses were recorded";
  if (evidence.length === 0) return "no per-identity statuses were recorded";
  return evidence
    .map(({ identity, expect, status, verdict, reason }) => {
      // The policy has no `hostile-swap` entry: a swapped child must always be denied.
      const expected = identity === "hostile-swap" ? "deny" : (expect ?? rule.expect[identity]);
      const why = identity === "hostile-swap" && reason ? `: ${reason}` : "";
      return `${identity}: HTTP ${status} (expected ${expected}, ${verdict}${why})`;
    })
    .join("; ");
}

function testTask(rule: PolicyRule): string[] {
  const target = `\`${rule.method.toUpperCase()} ${rule.path}\``;
  const open = rule.expect.hostile === "public";
  const assertion = open
    ? `asserting that ${target} is public by contract: the hostile identity gets 2xx`
    : `asserting the hostile identity is denied on ${target} using an ID owned by another identity, and the allowed identities in the policy get 2xx`;
  return [
    `Task: add a regression test that pins the authorization behavior of ${rule.id}.`,
    `Add ONE focused test to the spec file that matches the route's area (for example \`admin.spec.ts\` or \`teams.spec.ts\`), ${assertion}.`,
    ...(rule.path.startsWith("/api/admin/") ? ["This is an admin route: the `admin` identity is the allowed one."] : []),
    `The route lives in ${rule.routeFile}. Edit files under \`tests/\` only.`,
  ];
}

const SWAP_HINT =
  "`hostile-swap` is the hostile user sending its OWN websiteId or teamId in the path with the owner's child ID: the route must also check that the child belongs to the parent in the path.";

/** Umami's Sonar gate wants coverage on new `src/` code, and only its Vitest unit tests produce it. */
const ROUTE_TEST_RULE =
  "If your change adds 20 or more lines under src/, also add or update the Vitest unit test next to the route file (`route.test.ts` in the same folder), written like the existing `src/app/api/**/route.test.ts` files (same mocking of `@/queries/prisma`, `@/permissions` and `parseRequest`), so the new lines are covered. Do not run it.";

function fixTask(rule: PolicyRule): string[] {
  const routeTest = rule.routeFile.replace(/route\.ts$/, "route.test.ts");
  return [
    `Task: a cross-user authorization gap was proven for ${rule.id}. Fix it with a minimal change.`,
    `Edit only the route file ${rule.routeFile}, its sibling unit test ${routeTest} and, if needed, the permission file ${fixGroupFor(rule)}.`,
    ROUTE_TEST_RULE,
    "Do not edit any other test, policy.json or any locked file.",
  ];
}

/** `evidence` is the before-probe: per-identity results, or a short note when only that survived. */
export function buildPrompt(
  rule: PolicyRule,
  kind: UnitKind,
  evidence: readonly ProbeEvidence[] | string,
  lessons: readonly string[] = [],
): string {
  const e = rule.expect;
  const swapped = Array.isArray(evidence) && evidence.some((r) => r.identity === "hostile-swap" && r.verdict === "breach");
  return [
    "The repository is Umami (Next.js + Prisma). API tests live in `tests/api/*.spec.ts`.",
    "Use `tests/api/fixtures.ts`, `tests/api/client.ts` and `tests/api/paths.ts` and the existing identities the way the neighbouring spec files do: `admin`; `user`, who owns a website and is a team member; `viewer`, who owns nothing.",
    "Umami answers a denied signed-in user with 401.",
    "",
    `Policy for ${rule.id} (resource ${rule.resource}, action ${rule.action}): owner ${e.owner}, collaborator ${e.collaborator}, hostile ${e.hostile}.`,
    "Policy roles: owner owns the resource, collaborator is a team member, hostile is an unrelated signed-in user (`viewer` in the tests).",
    `Before-probe evidence: ${describeEvidence(rule, evidence)}.`,
    ...(swapped ? [SWAP_HINT] : []),
    "",
    ...(lessons.length > 0 ? ["Lessons from earlier units:", ...lessons.map((l) => `- ${l}`), ""] : []),
    ...(kind === "fix" ? fixTask(rule) : testTask(rule)),
    "",
    "Never install packages, never use the network, and never run the Umami test suite (the worktree has no dependencies).",
    "Do not run commands whose effect cannot be bounded statically: no `node -e`, no `$(...)`, no `eval`.",
    "Finish with a one-paragraph summary.",
  ].join("\n");
}

/** The `Test run:` line of a PR body. Test names are collapsed to one line each. */
function describeTestRun(testRun: TestRunSummary | undefined): string {
  if (!testRun) return "Test run: none";
  const { verdict, newTests, command } = testRun;
  const names = newTests.map((n) => n.replace(/\s+/g, " ").trim()).join(", ") || "none";
  return `Test run: ${verdict} (${newTests.length} new test(s): ${names}) — ${command}`;
}

function lastOf<T extends LedgerEvent["type"]>(
  ledger: Ledger,
  type: T,
  unitId: string,
): Extract<LedgerEvent, { type: T }> | undefined {
  let found: Extract<LedgerEvent, { type: T }> | undefined;
  for (const entry of ledger.list({ type })) {
    const ev = entry.event as Extract<LedgerEvent, { type: T }>;
    if ((ev as { unitId?: string }).unitId === unitId) found = ev;
  }
  return found;
}

function terminalOf(ledger: Ledger, unitId: string): LedgerEvent | undefined {
  return lastOf(ledger, "UNIT_DONE", unitId) ?? lastOf(ledger, "UNIT_FAILED", unitId);
}

function describeProbe(outcome: RuleOutcome): string {
  const bad = outcome.results.filter((r) => r.verdict !== "pass");
  const detail = bad.map((r) => `${r.identity}:${r.reason ?? r.verdict}`).join(",");
  return detail || outcome.reason || "";
}

function asProbeVerdict(v: RuleVerdict): ProbeVerdict {
  return v === "skipped" ? "broken" : v;
}

export async function runCrew(opts: RunCrewOptions): Promise<CrewResult> {
  const { queue, ledger, ladder, prober, patcher, gate, integrator, now } = opts;
  const policy = loadPolicy(opts.policyPath, opts.policySha);
  const rules = new Map(policy.rules.map((r) => [r.id, r]));
  const iso = (): string => new Date(now()).toISOString();
  const sleep = opts.sleep ?? ((ms: number): Promise<void> => delay(ms));
  const runId = opts.runId ?? `run-${iso()}`;
  const workerId = `${WORKER_PREFIX}-${runId}`;
  const state = opts.state ?? openState(opts.dbPath);
  const counts: Record<string, number> = {
    processed: 0,
    done: 0,
    failed: 0,
    held: 0,
    merged: 0,
    recovered: 0,
  };

  const recordTerminal = (event: LedgerEvent & { unitId: string }): boolean => {
    if (terminalOf(ledger, event.unitId)) return false;
    ledger.append(event);
    return true;
  };

  const lessonError = (unitId: string, err: unknown): void => {
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    ledger.append({ type: "LESSON_ERROR", at: iso(), unitId, error });
  };

  /** Records what a finished unit learned. Memory trouble is logged and never fails the unit. */
  const learn = async (
    unitId: string,
    rule: PolicyRule | undefined,
    end: {
      ruleId: string;
      kind: UnitKind;
      outcome: LessonOutcome;
      reason?: string;
      changes?: PatchChanges | undefined;
      sonarFailures?: string[];
    },
  ): Promise<void> => {
    if (!opts.lessons) return;
    try {
      const { changes, ...rest } = end;
      // Without a diff, the test run still says which specs were touched.
      const files = changes?.files ?? lastOf(ledger, "TEST_RUN", unitId)?.files ?? [];
      const lesson = await opts.lessons.record(
        lessonFromOutcome({
          ...rest,
          at: iso(),
          unitId,
          resource: rule?.resource ?? "unknown",
          ...(rule ? { routeFile: rule.routeFile } : {}),
          files,
          helpers: changes?.helpers ?? [],
        }),
      );
      ledger.append({ type: "LESSON_RECORDED", at: iso(), unitId, lesson });
    } catch (err) {
      lessonError(unitId, err);
    }
  };

  const recallFor = async (unitId: string, rule: PolicyRule, kind: UnitKind): Promise<string[]> => {
    if (!opts.lessons) return [];
    try {
      const found = await opts.lessons.recall(rule, 3, kind);
      if (found.length === 0) return [];
      ledger.append({ type: "LESSONS_RECALLED", at: iso(), unitId, lessonUnitIds: found.map((l) => l.unitId) });
      return found.map((l) => l.text);
    } catch (err) {
      lessonError(unitId, err);
      return [];
    }
  };

  ledger.append({ type: "RUN_STARTED", at: iso(), runId, policySha: opts.policySha, mode: opts.mode ?? "live" });

  try {
    const pruned = (await patcher.prune?.()) ?? [];
    if (pruned.length > 0) ledger.append({ type: "WORKTREES_PRUNED", at: iso(), removed: pruned });

    // A killed run leaves its lease dangling: the single worker is gone, so release every lease now.
    const leased = queue.list({ state: "leased" });
    if (leased.length > 0) {
      const horizon = Math.max(now(), ...leased.map((i) => i.leaseExpiresAt ?? 0)) + 1;
      for (const item of queue.expireLeases({ now: horizon })) {
        counts["recovered"] = (counts["recovered"] ?? 0) + 1;
        if (item.state === "dead") {
          recordTerminal({
            type: "UNIT_FAILED",
            at: iso(),
            unitId: item.idempotencyKey,
            reason: `retries_exhausted: ${item.lastError ?? "lease expired"}`,
          });
          const ruleId = String(item.payload["ruleId"]);
          await learn(item.idempotencyKey, rules.get(ruleId), {
            ruleId,
            kind: item.kind === "fix" ? "fix" : "test",
            outcome: "failed",
            reason: `retries_exhausted: ${item.lastError ?? "lease expired"}`,
          });
          await patcher.dropBranch?.(item.idempotencyKey);
        }
      }
    }

    const processUnit = async (work: LeasedWork): Promise<{ paused?: number }> => {
      const { item, leaseId } = work;
      const unitId = item.idempotencyKey;
      const opt = { now: now() };

      const ruleId = String(item.payload["ruleId"]);
      // Filled in as the unit advances; its lesson reads them when it ends.
      let rule: PolicyRule | undefined;
      let kind: UnitKind = item.kind === "fix" ? "fix" : "test";
      let changes: PatchChanges | undefined;

      // A held unit keeps its branch: its PR is still open.
      const finishDone = async (detail: Record<string, unknown>, merged = false): Promise<void> => {
        recordTerminal({ type: "UNIT_DONE", at: iso(), unitId, detail });
        queue.complete(leaseId, { ...opt, result: detail as JsonObject });
        counts["done"] = (counts["done"] ?? 0) + 1;
        if (merged) {
          counts["merged"] = (counts["merged"] ?? 0) + 1;
          await learn(unitId, rule, { ruleId, kind, outcome: "merged", changes });
          await patcher.dropBranch?.(unitId);
        }
      };
      const finishFailed = async (reason: string): Promise<void> => {
        recordTerminal({ type: "UNIT_FAILED", at: iso(), unitId, reason });
        queue.fail(leaseId, reason, { ...opt, retryable: false });
        counts["failed"] = (counts["failed"] ?? 0) + 1;
        await learn(unitId, rule, { ruleId, kind, outcome: failureOutcome(reason), reason, changes });
        await patcher.dropBranch?.(unitId);
      };

      const prior = terminalOf(ledger, unitId);
      if (prior) {
        // The ledger already has the verdict; only the queue lease was lost in a crash.
        if (prior.type === "UNIT_FAILED") queue.fail(leaseId, prior.reason, { ...opt, retryable: false });
        else queue.complete(leaseId, opt);
        // The crash may also have come before the branch was deleted.
        if (prior.type === "UNIT_FAILED" || (prior.type === "UNIT_DONE" && prior.detail?.["merged"] === true)) {
          await patcher.dropBranch?.(unitId);
        }
        return {};
      }

      ledger.append({ type: "UNIT_STARTED", at: iso(), unitId, runId, attempt: item.attempts + 1 });

      rule = rules.get(ruleId);
      if (!rule) {
        await finishFailed(`unknown_rule: ${ruleId}`);
        return {};
      }

      const key = `unit:${unitId}`;
      const progress = (await state.get<UnitProgress>(key)) ?? {};
      const save = (): Promise<void> => state.set(key, progress);

      if (progress.before === undefined) {
        const outcome = await prober.probe(rule, "before", {});
        progress.before = outcome.verdict;
        progress.note = describeProbe(outcome);
        progress.evidence = outcome.results.map(({ identity, expect, status, verdict, reason }) => ({
          identity,
          expect,
          status,
          verdict,
          ...(reason ? { reason } : {}),
        }));
        await save();
      }
      if (progress.before === "skipped") {
        await finishDone({ kind: "test", ruleId: rule.id, skipped: true, reason: progress.note ?? "" });
        return {};
      }
      if (progress.before === "broken") {
        await finishFailed(`probe_broken: ${progress.note ?? ""}`);
        return {};
      }
      kind = progress.before === "breach" ? "fix" : "test";
      changes = progress.patch?.changes;

      if (progress.patch === undefined) {
        const lessons = await recallFor(unitId, rule, kind);
        const outcome = await patcher.patch({
          unit: { id: unitId, kind, summary: `${kind} for ${rule.id}` },
          rule,
          prompt: buildPrompt(rule, kind, progress.evidence ?? progress.note ?? "", lessons),
          ladder,
        });
        if (outcome.kind === "paused") return { paused: outcome.resumeAt };
        changes = outcome.changes;
        if (outcome.kind === "failed") {
          await finishFailed(outcome.reason);
          return {};
        }
        if (!outcome.committed) {
          await finishFailed("no_changes: tirion produced no edits");
          return {};
        }
        progress.patch = {
          branch: outcome.branch,
          headSha: outcome.headSha,
          committed: true,
          ...(outcome.testRun ? { testRun: outcome.testRun } : {}),
          ...(changes ? { changes } : {}),
        };
        await save();
      }
      const patch = progress.patch;

      if (kind === "fix" && progress.after === undefined) {
        const outcome = await prober.probe(rule, "after", { branch: patch.branch, headSha: patch.headSha });
        progress.after = outcome.verdict;
        await save();
      }
      const after = asProbeVerdict(kind === "fix" ? (progress.after as RuleVerdict) : "pass");

      if (progress.pr === undefined) {
        const opened = lastOf(ledger, "PR_OPENED", unitId);
        progress.pr = opened
          ? { number: opened.number, headSha: opened.headSha }
          : await integrator.openPr({
              unitId,
              branch: patch.branch,
              title: `crosscheck(${kind}): ${rule.id}`,
              body: `Unit ${unitId}\nRule ${rule.id}\nBefore: ${progress.before}\nAfter: ${after}\n${describeTestRun(patch.testRun)}\n`,
            });
        await save();
      }
      const pr = progress.pr;

      const mergedEvent = lastOf(ledger, "MERGED", unitId);
      if (mergedEvent) {
        await finishDone({ kind, ruleId: rule.id, pr: mergedEvent.pr, mergeSha: mergedEvent.mergeSha, merged: true }, true);
        return {};
      }

      if (progress.receipt === undefined) {
        progress.receipt = await gate.wait({ unitId, pr: pr.number, headSha: pr.headSha });
        await save();
      }
      const receipt = progress.receipt;

      const certificate = makeCertificate({
        unitId,
        ruleId: rule.id,
        kind,
        ...(kind === "fix" ? { before: asProbeVerdict(progress.before) } : {}),
        after,
        ...(patch.testRun ? { testRun: patch.testRun } : {}),
      });
      const merge = await integrator.merge({ unitId, pr: pr.number, certificate, receipt, kind });

      if (merge.kind === "merged") {
        await finishDone({ kind, ruleId: rule.id, pr: pr.number, mergeSha: merge.mergeSha, merged: true }, true);
      } else if (merge.kind === "already_merged") {
        await finishDone({ kind, ruleId: rule.id, pr: pr.number, merged: true, alreadyMerged: true }, true);
      } else {
        // Fix PRs get their NEEDS_YOU from the integrator; held test PRs are announced here.
        if (kind === "test") {
          const reason = `test PR #${pr.number} for ${unitId} held: ${merge.reasons.join("; ")}`;
          const known = ledger
            .list({ type: "NEEDS_YOU" })
            .some((e) => e.event.type === "NEEDS_YOU" && e.event.unitId === unitId && e.event.reason === reason);
          if (!known) ledger.append({ type: "NEEDS_YOU", at: iso(), unitId, reason });
        }
        counts["held"] = (counts["held"] ?? 0) + 1;
        await finishDone({ kind, ruleId: rule.id, pr: pr.number, held: true, reasons: merge.reasons });
        const gateFailed = receipt.status !== "OK";
        await learn(unitId, rule, {
          ruleId,
          kind,
          outcome: gateFailed ? "sonar_failed" : "failed",
          reason: gateFailed ? `gate ${receipt.status}` : `held_for_review: ${merge.reasons.join("; ")}`,
          changes,
          sonarFailures: receipt.conditions.filter((c) => c.status !== "OK").map((c) => c.metricKey),
        });
      }
      return {};
    };

    let reason: RunFinishReason;
    for (;;) {
      if (opts.stopAt !== undefined && now() >= opts.stopAt) {
        reason = "stop_at";
        break;
      }
      if (opts.maxUnits !== undefined && (counts["processed"] ?? 0) >= opts.maxUnits) {
        reason = "max_units";
        break;
      }
      const work = queue.lease(workerId, { now: now() });
      if (!work) {
        reason = queue.list({ state: "queued" }).length > 0 ? "units_deferred" : "queue_empty";
        break;
      }
      counts["processed"] = (counts["processed"] ?? 0) + 1;
      const result = await processUnit(work);
      if (result.paused !== undefined) {
        queue.defer(work.leaseId, "providers_cooling_down", {
          now: now(),
          retryInMs: Math.max(0, result.paused - now()),
        });
        if (opts.stopAt !== undefined && now() < opts.stopAt) {
          // The unit will be leased again, so it must not count twice (or use up `maxUnits`).
          counts["processed"] = (counts["processed"] ?? 1) - 1;
          const until = Math.min(result.paused, opts.stopAt);
          ledger.append({
            type: "RUN_SLEPT",
            at: iso(),
            until: new Date(until).toISOString(),
            reason: "all_tiers_cooling_down",
          });
          // A timer may fire a little early; the deferred unit is only leasable once `until` is reached.
          while (now() < until) await sleep(until - now());
          continue;
        }
        counts["deferred"] = 1;
        reason = "providers_cooling_down";
        break;
      }
    }

    ledger.append({ type: "RUN_FINISHED", at: iso(), runId, reason, counts: { ...counts } });
    return { runId, reason, counts };
  } finally {
    if (!opts.state) state.close();
  }
}
