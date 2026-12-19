import type { WorkQueue, LeasedWork } from "@future-agi/omega-core";
import type { SonarReceipt } from "./gatekeeper.js";
import { makeCertificate, type DifferentialAuthCertificate, type MergeOutcome, type PrRef } from "./integrator.js";
import type { Ladder } from "./ladder.js";
import type { Ledger, LedgerEvent } from "./ledger.js";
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
  runId?: string;
  /** `stub` marks a simulated run in the ledger; defaults to `live`. */
  mode?: "live" | "stub";
  /** Test seam: defaults to the durable state in `dbPath`. */
  state?: State;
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
  patch?: { branch: string; headSha: string; committed: boolean };
  after?: RuleVerdict;
  pr?: PrRef;
  receipt?: SonarReceipt;
}

export const WORKER_PREFIX = "crosscheck";

export function buildPrompt(rule: PolicyRule, kind: UnitKind): string {
  const e = rule.expect;
  const policy = `Policy for ${rule.id} (resource ${rule.resource}, action ${rule.action}): owner ${e.owner}, collaborator ${e.collaborator}, hostile ${e.hostile}.`;
  if (kind === "fix") {
    return [
      `A cross-user authorization gap was proven for ${rule.id}.`,
      policy,
      `Fix it in ${rule.routeFile} and, if needed, ${fixGroupFor(rule)}.`,
      "Do not edit tests, policy.json or any locked file. Keep the change minimal.",
    ].join("\n");
  }
  return [
    `Add a regression test that pins the authorization behavior of ${rule.id}.`,
    policy,
    `The route lives in ${rule.routeFile}; add or edit test files only and do not change the route.`,
  ].join("\n");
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

  ledger.append({ type: "RUN_STARTED", at: iso(), runId, policySha: opts.policySha, mode: opts.mode ?? "live" });

  try {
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
        }
      }
    }

    const processUnit = async (work: LeasedWork): Promise<{ paused?: number }> => {
      const { item, leaseId } = work;
      const unitId = item.idempotencyKey;
      const opt = { now: now() };

      const finishDone = (detail: Record<string, unknown>, merged = false): void => {
        recordTerminal({ type: "UNIT_DONE", at: iso(), unitId, detail });
        queue.complete(leaseId, { ...opt, result: detail as JsonObject });
        counts["done"] = (counts["done"] ?? 0) + 1;
        if (merged) counts["merged"] = (counts["merged"] ?? 0) + 1;
      };
      const finishFailed = (reason: string): void => {
        recordTerminal({ type: "UNIT_FAILED", at: iso(), unitId, reason });
        queue.fail(leaseId, reason, { ...opt, retryable: false });
        counts["failed"] = (counts["failed"] ?? 0) + 1;
      };

      const prior = terminalOf(ledger, unitId);
      if (prior) {
        // The ledger already has the verdict; only the queue lease was lost in a crash.
        if (prior.type === "UNIT_FAILED") queue.fail(leaseId, prior.reason, { ...opt, retryable: false });
        else queue.complete(leaseId, opt);
        return {};
      }

      ledger.append({ type: "UNIT_STARTED", at: iso(), unitId, runId, attempt: item.attempts + 1 });

      const rule = rules.get(String(item.payload["ruleId"]));
      if (!rule) {
        finishFailed(`unknown_rule: ${String(item.payload["ruleId"])}`);
        return {};
      }

      const key = `unit:${unitId}`;
      const progress = (await state.get<UnitProgress>(key)) ?? {};
      const save = (): Promise<void> => state.set(key, progress);

      if (progress.before === undefined) {
        const outcome = await prober.probe(rule, "before", {});
        progress.before = outcome.verdict;
        progress.note = describeProbe(outcome);
        await save();
      }
      if (progress.before === "skipped") {
        finishDone({ kind: "test", ruleId: rule.id, skipped: true, reason: progress.note ?? "" });
        return {};
      }
      if (progress.before === "broken") {
        finishFailed(`probe_broken: ${progress.note ?? ""}`);
        return {};
      }
      const kind: UnitKind = progress.before === "breach" ? "fix" : "test";

      if (progress.patch === undefined) {
        const outcome = await patcher.patch({
          unit: { id: unitId, kind, summary: `${kind} for ${rule.id}` },
          rule,
          prompt: buildPrompt(rule, kind),
          ladder,
        });
        if (outcome.kind === "paused") return { paused: outcome.resumeAt };
        if (outcome.kind === "failed") {
          finishFailed(outcome.reason);
          return {};
        }
        if (!outcome.committed) {
          finishFailed("no_changes: tirion produced no edits");
          return {};
        }
        progress.patch = { branch: outcome.branch, headSha: outcome.headSha, committed: true };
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
              body: `Unit ${unitId}\nRule ${rule.id}\nBefore: ${progress.before}\nAfter: ${after}\n`,
            });
        await save();
      }
      const pr = progress.pr;

      const mergedEvent = lastOf(ledger, "MERGED", unitId);
      if (mergedEvent) {
        finishDone({ kind, ruleId: rule.id, pr: mergedEvent.pr, mergeSha: mergedEvent.mergeSha, merged: true }, true);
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
      });
      const merge = await integrator.merge({ unitId, pr: pr.number, certificate, receipt, kind });

      if (merge.kind === "merged") {
        finishDone({ kind, ruleId: rule.id, pr: pr.number, mergeSha: merge.mergeSha, merged: true }, true);
      } else if (merge.kind === "already_merged") {
        finishDone({ kind, ruleId: rule.id, pr: pr.number, merged: true, alreadyMerged: true }, true);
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
        finishDone({ kind, ruleId: rule.id, pr: pr.number, held: true, reasons: merge.reasons });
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
