/*
 * The work of each step of a unit's workflow. Every step is safe to run again: `progress` and the ledger
 * say what is already done.
 */
import type { SonarReceipt } from "./gatekeeper.js";
import { makeCertificate, type PrRef, type TestRunSummary } from "./integrator.js";
import { lastOf, type Journal, type UnitEnd } from "./journal.js";
import type { Ladder } from "./ladder.js";
import type { Ledger } from "./ledger.js";
import type { PatchChanges } from "./lessons.js";
import type { ProbeVerdict, RuleOutcome, RuleVerdict } from "./prober.js";
import { buildReviewPrompt, holdReasonsOf, parseVerdict, type Verdict } from "./reviewer.js";
import type {
  buildPrompt,
  buildPrBody,
  buildSonarFixupPrompt,
  describeEvidence,
  CrewGate,
  CrewIntegrator,
  CrewPatcher,
  CrewProber,
  ProbeEvidence,
  UnitKind,
} from "./run.js";
import type { Aspect, PolicyRule } from "./surveyor.js";
import type { PromptFacts } from "./target.js";

export interface ReviewRecord extends Verdict {
  headSha: string;
}

/** What a unit has already achieved; lets a resumed run skip finished phases. */
export interface UnitProgress {
  before?: RuleVerdict;
  note?: string;
  evidence?: ProbeEvidence[];
  patch?: { branch: string; headSha: string; committed: boolean; testRun?: TestRunSummary; changes?: PatchChanges };
  after?: RuleVerdict;
  afterEvidence?: ProbeEvidence[];
  pr?: PrRef;
  receipt?: SonarReceipt;
  /** Set while this unit still has to get its seeded Sonar bug. */
  seedPending?: boolean;
  /** What the Sonar fix-up round has achieved; `SONAR_FIXUP_STARTED` in the ledger marks the round itself. */
  fixup?: {
    patch?: { headSha: string; testRun?: TestRunSummary; changes?: PatchChanges };
    after?: RuleVerdict;
    afterEvidence?: ProbeEvidence[];
    receipt?: SonarReceipt;
  };
  review?: ReviewRecord;
  /** Times the reviewer could not be reached. */
  reviewPauses?: number;
  end?: UnitEnd;
}

export interface UnitContext {
  unitId: string;
  ruleId: string;
  rule: PolicyRule;
  aspect: Aspect;
  /** The queued kind, until the before-probe decides. */
  queuedKind: UnitKind;
  progress: UnitProgress;
  save(): Promise<void>;
  ledger: Ledger;
  journal: Journal;
  prober: CrewProber;
  patcher: CrewPatcher;
  gate: CrewGate;
  integrator: CrewIntegrator;
  ladder: Ladder;
  reviewModel: string;
  /** The target's test users and roles, told to the Reviewer. */
  facts: Pick<PromptFacts, "identities" | "policyRoles" | "denied">;
  prompts: {
    patch: typeof buildPrompt;
    fixup: typeof buildSonarFixupPrompt;
    prBody: typeof buildPrBody;
    evidence: typeof describeEvidence;
  };
  iso(): string;
  /** True once per run when `seedSonarRed` is on. */
  claimSeed(): boolean;
}

export type NodeId =
  | "prober_before"
  | "patcher"
  | "prober_after"
  | "integrator_open_pr"
  | "gatekeeper"
  | "sonar_fixup"
  | "review_input"
  | "reviewer"
  | "review_check"
  | "reviewer_retry"
  | "review_retry_check"
  | "integrator_merge"
  | "finish";

/** The nodes that run a step function; the others run the Reviewer agent. */
export type ToolNodeId = Exclude<NodeId, "reviewer" | "reviewer_retry">;

export type StepResult =
  | { next: NodeId | "output"; summary: string; output?: Record<string, string> }
  | { paused: number };

export type Step = (ctx: UnitContext, input: Readonly<Record<string, unknown>>) => Promise<StepResult>;

/** At most this many findings are copied into `SONAR_FIXUP_STARTED`. */
const MAX_LEDGER_ISSUES = 50;

export const short = (sha: string): string => sha.slice(0, 8);

export const asProbeVerdict = (v: RuleVerdict): ProbeVerdict => (v === "skipped" ? "broken" : v);

export function kindOf(progress: UnitProgress, queued: UnitKind): UnitKind {
  if (progress.before === "breach") return "fix";
  return progress.before === "pass" ? "test" : queued;
}

export function describeEnd(end: UnitEnd): string {
  const oneLine = (text: string): string => text.replace(/\s+/g, " ").slice(0, 120);
  if (end.status === "failed") return oneLine(`unit failed: ${end.reason}`);
  if (end.detail["skipped"] === true) return "unit skipped";
  if (end.detail["alreadyCovered"] === true) return "already covered by an existing test";
  const pr = `PR #${String(end.detail["pr"])}`;
  return end.held === true ? `${pr} held` : `${pr} merged`;
}

const changesOf = (progress: UnitProgress): { changes?: PatchChanges } => {
  const changes = progress.fixup?.patch?.changes ?? progress.patch?.changes;
  return changes ? { changes } : {};
};

/** What a red receipt teaches: the failed conditions and the rule keys of its findings. */
function sonarFacts(receipt: SonarReceipt): { sonarFailures: string[]; sonarConditions: string[]; sonarRules: string[] } {
  const failed = receipt.conditions.filter((c) => c.status !== "OK");
  return {
    sonarFailures: failed.map((c) => c.metricKey),
    sonarConditions: failed.map(({ metricKey, actualValue, errorThreshold }) =>
      actualValue === undefined ? metricKey : `${metricKey} ${actualValue} (threshold ${errorThreshold ?? "unknown"})`,
    ),
    sonarRules: [...new Set((receipt.issues ?? []).map((i) => i.rule))],
  };
}

/** Saves how the unit ends and routes to the finishing step. */
async function endWith(ctx: UnitContext, end: UnitEnd): Promise<StepResult> {
  ctx.progress.end = end;
  await ctx.save();
  return { next: "finish", summary: describeEnd(end) };
}

function describeProbe(outcome: RuleOutcome): string {
  const bad = outcome.results.filter((r) => r.verdict !== "pass");
  const detail = bad.map((r) => `${r.identity}:${r.reason ?? r.verdict}`).join(",");
  return detail || outcome.reason || "";
}

/** The per-identity results, as they are saved. */
const evidenceOf = (outcome: RuleOutcome): ProbeEvidence[] =>
  outcome.results.map(({ identity, expect, status, verdict, reason }) => ({
    identity,
    expect,
    status,
    verdict,
    ...(reason ? { reason } : {}),
  }));

const proberBefore: Step = async (ctx) => {
  const { progress, rule } = ctx;
  if (progress.before === undefined) {
    const outcome = await ctx.prober.probe(rule, "before", {});
    progress.before = outcome.verdict;
    progress.note = describeProbe(outcome);
    progress.evidence = evidenceOf(outcome);
    await ctx.save();
  }
  if (progress.before === "skipped") {
    const detail = { kind: "test", ruleId: rule.id, skipped: true, reason: progress.note ?? "" };
    return endWith(ctx, { status: "done", detail });
  }
  if (progress.before === "broken") {
    return endWith(ctx, { status: "failed", reason: `probe_broken: ${progress.note ?? ""}` });
  }
  return { next: "patcher", summary: `probe before: ${progress.before}` };
};

/** Runs Tirion once and saves the commit. Returns a result only when the unit cannot go on. */
async function firstPatch(ctx: UnitContext, kind: UnitKind): Promise<StepResult | undefined> {
  const { unitId, rule, progress } = ctx;
  const lessons = await ctx.journal.recallFor(unitId, rule, kind);
  const evidence = progress.evidence ?? progress.note ?? "";
  const { aspect } = ctx;
  const outcome = await ctx.patcher.patch({
    unit: {
      id: unitId,
      kind,
      summary: `${kind} for ${rule.id}`,
      method: rule.method,
      ...(aspect === "hostile" ? {} : { aspect }),
    },
    rule,
    prompt: ctx.prompts.patch(rule, kind, evidence, lessons, aspect),
    ladder: ctx.ladder,
  });
  if (outcome.kind === "paused") return { paused: outcome.resumeAt };
  if (outcome.kind === "covered") {
    const { spec, title } = outcome;
    const detail = { kind, ruleId: rule.id, alreadyCovered: true, spec, title };
    return endWith(ctx, { status: "done", detail });
  }
  const changes = outcome.changes ? { changes: outcome.changes } : {};
  if (outcome.kind === "failed") return endWith(ctx, { status: "failed", reason: outcome.reason, ...changes });
  if (!outcome.committed) {
    return endWith(ctx, { status: "failed", reason: "no_changes: tirion produced no edits", ...changes });
  }
  progress.patch = {
    branch: outcome.branch,
    headSha: outcome.headSha,
    committed: true,
    ...(outcome.testRun ? { testRun: outcome.testRun } : {}),
    ...changes,
  };
  if (ctx.claimSeed()) progress.seedPending = true;
  await ctx.save();
  return undefined;
}

/** Adds the demo bug on top of the first patch, before its PR exists. Safe to repeat after a crash. */
async function seedRed(ctx: UnitContext, patch: NonNullable<UnitProgress["patch"]>): Promise<void> {
  const { unitId, ledger } = ctx;
  try {
    const seeded = await ctx.patcher.seedCommit?.({ unitId, branch: patch.branch });
    if (!seeded) return;
    patch.headSha = seeded.headSha;
    if (!lastOf(ledger, "SONAR_RED_SEEDED", unitId)) {
      ledger.append({ type: "SONAR_RED_SEEDED", at: ctx.iso(), unitId, ...seeded });
    }
  } catch (err) {
    ctx.journal.needsYou(unitId, `seeding the Sonar demo bug failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The PR of another unit's fix for this rule, open or merged, as far as the ledger knows. */
function proposedFix(ctx: UnitContext): number | undefined {
  const { ledger, unitId, ruleId } = ctx;
  for (const { event } of ledger.list({ type: "PR_OPENED" })) {
    if (event.type !== "PR_OPENED" || event.unitId === unitId) continue;
    if (event.kind === "fix" && event.ruleId === ruleId) return event.number;
  }
  // Ledgers written before PR_OPENED named the rule still say it in the unit's ending.
  for (const { event } of ledger.list({ type: "UNIT_DONE" })) {
    if (event.type !== "UNIT_DONE" || event.unitId === unitId) continue;
    const { kind, ruleId: fixed, pr } = event.detail ?? {};
    if (kind === "fix" && fixed === ruleId && typeof pr === "number") return pr;
  }
  return undefined;
}

/** One fix per rule: a later unit of a rule that already has a fix PR is held. */
function holdAsProposed(ctx: UnitContext, pr: number): Promise<StepResult> {
  const reasons = [`fix_already_proposed: PR #${pr}`];
  const detail = { kind: "fix", ruleId: ctx.rule.id, pr, held: true, reasons };
  return endWith(ctx, { status: "done", held: true, detail });
}

const patcher: Step = async (ctx) => {
  const { progress } = ctx;
  const kind = kindOf(progress, ctx.queuedKind);
  if (progress.patch === undefined) {
    const proposed = kind === "fix" ? proposedFix(ctx) : undefined;
    if (proposed !== undefined) return holdAsProposed(ctx, proposed);
    const stopped = await firstPatch(ctx, kind);
    if (stopped) return stopped;
  }
  const patch = progress.patch as NonNullable<UnitProgress["patch"]>;
  if (progress.seedPending) {
    await seedRed(ctx, patch);
    delete progress.seedPending;
    await ctx.save();
  }
  const next = kind === "fix" ? "prober_after" : "integrator_open_pr";
  return { next, summary: `${kind} committed at ${short(patch.headSha)}` };
};

const proberAfter: Step = async (ctx) => {
  const { progress } = ctx;
  const patch = progress.patch as NonNullable<UnitProgress["patch"]>;
  if (progress.after === undefined) {
    const outcome = await ctx.prober.probe(ctx.rule, "after", { branch: patch.branch, headSha: patch.headSha });
    progress.after = outcome.verdict;
    progress.afterEvidence = evidenceOf(outcome);
    await ctx.save();
  }
  return { next: "integrator_open_pr", summary: `probe after: ${progress.after} on ${short(patch.headSha)}` };
};

/** The after-probe of the first patch; a test unit has none and passes. */
const firstAfter = (ctx: UnitContext): ProbeVerdict =>
  asProbeVerdict(kindOf(ctx.progress, ctx.queuedKind) === "fix" ? (ctx.progress.after as RuleVerdict) : "pass");

/** The ledger's PR or a new one. */
async function ensurePr(ctx: UnitContext): Promise<PrRef> {
  const { unitId, rule, progress } = ctx;
  if (progress.pr) return progress.pr;
  const opened = lastOf(ctx.ledger, "PR_OPENED", unitId);
  const patch = progress.patch as NonNullable<UnitProgress["patch"]>;
  const kind = kindOf(progress, ctx.queuedKind);
  progress.pr = opened
    ? { number: opened.number, headSha: opened.headSha }
    : await ctx.integrator.openPr({
        unitId,
        ruleId: rule.id,
        kind,
        branch: patch.branch,
        title: `crosscheck(${kind}): ${rule.id}`,
        body: ctx.prompts.prBody({
          unitId,
          rule,
          kind,
          before: progress.before as RuleVerdict,
          after: firstAfter(ctx),
          evidence: progress.evidence ?? [],
          testRun: patch.testRun,
        }),
      });
  await ctx.save();
  return progress.pr;
}

/** Ends the unit on a merge the ledger already has. */
function endMerged(ctx: UnitContext, pr: number, extra: Record<string, unknown>): Promise<StepResult> {
  const kind = kindOf(ctx.progress, ctx.queuedKind);
  const detail = { kind, ruleId: ctx.rule.id, pr, ...extra, merged: true };
  return endWith(ctx, { status: "done", detail, ...changesOf(ctx.progress) });
}

const openPr: Step = async (ctx) => {
  const pr = await ensurePr(ctx);
  const merged = lastOf(ctx.ledger, "MERGED", ctx.unitId);
  if (merged) return endMerged(ctx, merged.pr, { mergeSha: merged.mergeSha });
  return { next: "gatekeeper", summary: `PR #${pr.number} opened at ${short(pr.headSha)}` };
};

const gatekeeper: Step = async (ctx) => {
  const { unitId, progress } = ctx;
  const pr = progress.pr as PrRef;
  if (progress.receipt === undefined) {
    progress.receipt = await ctx.gate.wait({ unitId, pr: pr.number, headSha: pr.headSha });
    await ctx.save();
  }
  const { status, analyzedSha } = progress.receipt;
  const summary = `gate ${status} on ${short(pr.headSha)}, PR #${pr.number}`;
  const analyzed = analyzedSha === pr.headSha;
  if ((status === "ERROR" && analyzed) || lastOf(ctx.ledger, "SONAR_FIXUP_STARTED", unitId)) {
    return { next: "sonar_fixup", summary };
  }
  // A gate that did not pass needs no review: the merge holds it on the receipt alone.
  return { next: status === "OK" && analyzed ? "review_input" : "integrator_merge", summary };
};

type FixupStop = { kind: "failed"; reason: string } | { kind: "paused"; resumeAt: number };

interface Round {
  pr: number;
  fromSha: string;
  branch: string;
  firstHead: string;
}

function recordFixupStart(ctx: UnitContext, red: SonarReceipt, round: Round): void {
  const { unitId, ledger } = ctx;
  if (lastOf(ledger, "SONAR_FIXUP_STARTED", unitId)) return;
  ledger.append({
    type: "SONAR_FIXUP_STARTED",
    at: ctx.iso(),
    unitId,
    pr: round.pr,
    fromSha: round.fromSha,
    conditions: red.conditions
      .filter((c) => c.status === "ERROR")
      .map(({ metricKey, actualValue, errorThreshold }) => ({
        metricKey,
        ...(actualValue !== undefined ? { actualValue } : {}),
        ...(errorThreshold !== undefined ? { errorThreshold } : {}),
      })),
    issues: (red.issues ?? []).slice(0, MAX_LEDGER_ISSUES),
  });
}

function failFixup(ctx: UnitContext, round: Round, reason: string): FixupStop {
  const { pr, fromSha } = round;
  ctx.ledger.append({ type: "SONAR_FIXUP_FAILED", at: ctx.iso(), unitId: ctx.unitId, pr, fromSha, reason });
  return { kind: "failed", reason };
}

async function fixupPatch(ctx: UnitContext, red: SonarReceipt, round: Round): Promise<FixupStop | undefined> {
  const { unitId, rule, progress } = ctx;
  const fixup = (progress.fixup ??= {});
  if (fixup.patch) return undefined;
  const kind = kindOf(progress, ctx.queuedKind);
  const outcome = await ctx.patcher.patch({
    unit: { id: unitId, kind, summary: `sonar fix-up for ${rule.id}` },
    rule,
    prompt: ctx.prompts.fixup(rule, kind, red),
    ladder: ctx.ladder,
    fixup: true,
  });
  if (outcome.kind === "paused") return outcome;
  if (outcome.kind === "failed") return failFixup(ctx, round, outcome.reason);
  const noCommit = "no_changes: tirion produced no new commit";
  if (outcome.kind === "covered") return failFixup(ctx, round, noCommit);
  // `committed` also counts the first patch, so the head must really have moved.
  const unmoved = outcome.headSha === round.fromSha || outcome.headSha === round.firstHead;
  if (!outcome.committed || unmoved) return failFixup(ctx, round, noCommit);
  if (kind === "test" && outcome.testRun?.verdict !== "pass") return failFixup(ctx, round, "test_run_not_pass");
  fixup.patch = {
    headSha: outcome.headSha,
    ...(outcome.testRun ? { testRun: outcome.testRun } : {}),
    ...(outcome.changes ? { changes: outcome.changes } : {}),
  };
  await ctx.save();
  return undefined;
}

async function fixupProbe(ctx: UnitContext, round: Round, headSha: string): Promise<FixupStop | undefined> {
  if (kindOf(ctx.progress, ctx.queuedKind) !== "fix") return undefined;
  const fixup = ctx.progress.fixup as NonNullable<UnitProgress["fixup"]>;
  if (fixup.after === undefined) {
    const outcome = await ctx.prober.probe(ctx.rule, "after", { branch: round.branch, headSha });
    fixup.after = outcome.verdict;
    fixup.afterEvidence = evidenceOf(outcome);
    await ctx.save();
  }
  return fixup.after === "pass" ? undefined : failFixup(ctx, round, `after_probe ${fixup.after} on ${headSha}`);
}

async function fixupGate(ctx: UnitContext, round: Round, headSha: string): Promise<FixupStop | undefined> {
  const fixup = ctx.progress.fixup as NonNullable<UnitProgress["fixup"]>;
  if (!fixup.receipt) {
    fixup.receipt = await ctx.gate.wait({ unitId: ctx.unitId, pr: round.pr, headSha });
    await ctx.save();
  }
  const { status, headSha: judged, analyzedSha } = fixup.receipt;
  if (status === "OK" && judged === headSha && analyzedSha === headSha) return undefined;
  return failFixup(ctx, round, `gate ${status} on ${headSha}`);
}

/**
 * The unit's single Sonar fix-up round: patch again on top of the red head, push to the same PR and ask the
 * gate about the new head. Every step is skipped when the ledger or `progress` already has it.
 */
async function runFixup(ctx: UnitContext, red: SonarReceipt, round: Round): Promise<FixupStop | undefined> {
  const { unitId, ledger } = ctx;
  const { pr, fromSha, branch } = round;
  recordFixupStart(ctx, red, round);
  const earlier = lastOf(ledger, "SONAR_FIXUP_FAILED", unitId);
  if (earlier) return { kind: "failed", reason: earlier.reason };
  const unpatched = await fixupPatch(ctx, red, round);
  if (unpatched) return unpatched;
  const headSha = ctx.progress.fixup?.patch?.headSha as string;
  if (!lastOf(ledger, "SONAR_FIXUP_PUSHED", unitId)) {
    await ctx.integrator.pushFixup({ unitId, pr, branch, headSha });
    ledger.append({ type: "SONAR_FIXUP_PUSHED", at: ctx.iso(), unitId, pr, fromSha, headSha });
  }
  const stopped = (await fixupProbe(ctx, round, headSha)) ?? (await fixupGate(ctx, round, headSha));
  if (stopped) return stopped;
  if (!lastOf(ledger, "SONAR_FIXUP_PASSED", unitId)) {
    ledger.append({ type: "SONAR_FIXUP_PASSED", at: ctx.iso(), unitId, pr, fromSha, headSha });
  }
  return undefined;
}

const sonarFixup: Step = async (ctx) => {
  const { unitId, rule, progress } = ctx;
  const red = progress.receipt as SonarReceipt;
  const patch = progress.patch as NonNullable<UnitProgress["patch"]>;
  const pr = (progress.pr as PrRef).number;
  const stop = await runFixup(ctx, red, { pr, fromSha: red.headSha, branch: patch.branch, firstHead: patch.headSha });
  if (!stop) {
    const headSha = progress.fixup?.patch?.headSha as string;
    return { next: "review_input", summary: `fix-up passed the gate at ${short(headSha)}, PR #${pr}` };
  }
  if (stop.kind === "paused") return { paused: stop.resumeAt };
  const reason = `sonar fix-up failed: ${stop.reason}`;
  ctx.journal.needsYou(unitId, `PR #${pr} for ${unitId} held: ${reason}`);
  const last = progress.fixup?.receipt ?? red;
  return endWith(ctx, {
    status: "done",
    held: true,
    detail: { kind: kindOf(progress, ctx.queuedKind), ruleId: rule.id, pr, held: true, reasons: [reason] },
    lesson: { outcome: "sonar_failed", reason: `gate ${last.status}`, ...sonarFacts(last) },
    ...changesOf(progress),
  });
};

/** The proofs the merge is decided on: a passed fix-up replaces them with the new head's. */
function proofOf(ctx: UnitContext): {
  receipt: SonarReceipt;
  after: ProbeVerdict;
  afterEvidence: ProbeEvidence[] | undefined;
  testRun: TestRunSummary | undefined;
} {
  const { progress } = ctx;
  if (lastOf(ctx.ledger, "SONAR_FIXUP_PASSED", ctx.unitId)) {
    const fixup = progress.fixup as NonNullable<UnitProgress["fixup"]>;
    const { afterEvidence, patch } = fixup;
    return { receipt: fixup.receipt as SonarReceipt, after: "pass", afterEvidence, testRun: patch?.testRun };
  }
  const { afterEvidence, patch } = progress;
  return { receipt: progress.receipt as SonarReceipt, after: firstAfter(ctx), afterEvidence, testRun: patch?.testRun };
}

/** Records the verdict once per head; a verdict already in the ledger wins over a replayed one. */
async function recordReview(ctx: UnitContext, verdict: Verdict): Promise<StepResult> {
  const { unitId, ledger, progress } = ctx;
  const pr = (progress.pr as PrRef).number;
  const { headSha } = proofOf(ctx).receipt;
  const known = lastOf(ledger, "REVIEW_VERDICT", unitId);
  const final = known?.headSha === headSha ? known : verdict;
  if (final !== known) {
    ledger.append({ type: "REVIEW_VERDICT", at: ctx.iso(), unitId, pr, headSha, ...verdict, model: ctx.reviewModel });
  }
  progress.review = { headSha, verdict: final.verdict, reasons: final.reasons };
  await ctx.save();
  return { next: "integrator_merge", summary: `review ${final.verdict} on ${short(headSha)}, PR #${pr}` };
}

const reviewInput: Step = async (ctx) => {
  const { rule, progress } = ctx;
  const { receipt, after, afterEvidence, testRun } = proofOf(ctx);
  // The verdict, plus what each probed identity saw.
  const probed = (verdict: string, evidence: ProbeEvidence[] | undefined): string =>
    evidence?.length ? `${verdict} (${ctx.prompts.evidence(rule, evidence)})` : verdict;
  if (progress.review?.headSha === receipt.headSha) return recordReview(ctx, progress.review);
  const branch = (progress.patch as NonNullable<UnitProgress["patch"]>).branch;
  let diff: string | undefined;
  try {
    diff = await ctx.patcher.diff?.({ branch, headSha: receipt.headSha });
  } catch {
    // Nothing to read means nothing to approve.
    return recordReview(ctx, { verdict: "hold", reasons: ["diff_unavailable"] });
  }
  const kind = kindOf(progress, ctx.queuedKind);
  const reasons = holdReasonsOf({ rule, kind, aspect: ctx.aspect, diff });
  // What the model has been seen to approve is held without asking it.
  if (reasons.length > 0) return recordReview(ctx, { verdict: "hold", reasons });
  const prompt = buildReviewPrompt({
    rule,
    kind,
    aspect: ctx.aspect,
    facts: ctx.facts,
    before: probed(progress.before as RuleVerdict, progress.evidence),
    after: probed(after, afterEvidence),
    testRun,
    receipt,
    diff,
  });
  return { next: "reviewer", summary: "review requested", output: { prompt } };
};

/** The agent's answer, or the marker its error handler leaves when the reviewer stayed unreachable. */
function answerOf(input: Readonly<Record<string, unknown>>): Verdict | undefined {
  if (input["unavailable"] === true) return { verdict: "hold", reasons: ["reviewer_unavailable"] };
  const blockedBy = input["blockedBy"];
  if (typeof blockedBy === "string") return { verdict: "hold", reasons: [`reviewer_guardrail_blocked: ${blockedBy}`] };
  return parseVerdict(String(input["content"] ?? ""));
}

const reviewCheck: Step = async (ctx, input) => {
  const verdict = answerOf(input);
  if (!verdict) return { next: "reviewer_retry", summary: "answer did not parse" };
  return recordReview(ctx, verdict);
};

const reviewRetryCheck: Step = async (ctx, input) =>
  recordReview(ctx, answerOf(input) ?? { verdict: "hold", reasons: ["reviewer_unparseable"] });

const merge: Step = async (ctx) => {
  const { unitId, rule, progress } = ctx;
  const pr = (progress.pr as PrRef).number;
  const merged = lastOf(ctx.ledger, "MERGED", unitId);
  if (merged) return endMerged(ctx, merged.pr, { mergeSha: merged.mergeSha });
  const kind = kindOf(progress, ctx.queuedKind);
  const { receipt, after, testRun } = proofOf(ctx);
  const certificate = makeCertificate({
    unitId,
    ruleId: rule.id,
    kind,
    ...(kind === "fix" ? { before: asProbeVerdict(progress.before as RuleVerdict) } : {}),
    after,
    ...(testRun ? { testRun } : {}),
  });
  const review = progress.review ? { review: progress.review } : {};
  const result = await ctx.integrator.merge({ unitId, pr, certificate, receipt, kind, ...review });
  if (result.kind === "merged") return endMerged(ctx, pr, { mergeSha: result.mergeSha });
  if (result.kind === "already_merged") return endMerged(ctx, pr, { alreadyMerged: true });
  // Fix PRs get their NEEDS_YOU from the integrator; held test PRs are announced here.
  if (kind === "test") ctx.journal.needsYou(unitId, `test PR #${pr} for ${unitId} held: ${result.reasons.join("; ")}`);
  const gateFailed = receipt.status !== "OK";
  return endWith(ctx, {
    status: "done",
    held: true,
    detail: { kind, ruleId: rule.id, pr, held: true, reasons: result.reasons },
    lesson: {
      outcome: gateFailed ? "sonar_failed" : "failed",
      reason: gateFailed ? `gate ${receipt.status}` : `held_for_review: ${result.reasons.join("; ")}`,
      ...sonarFacts(receipt),
    },
    ...changesOf(progress),
  });
};

const finish: Step = async (ctx) => {
  const { unitId, ruleId, rule, progress } = ctx;
  const end = progress.end as UnitEnd;
  await ctx.journal.close({ unitId, ruleId, rule, kind: kindOf(progress, ctx.queuedKind) }, end);
  return { next: "output", summary: describeEnd(end) };
};

export const STEPS: Readonly<Record<ToolNodeId, Step>> = {
  prober_before: proberBefore,
  patcher,
  prober_after: proberAfter,
  integrator_open_pr: openPr,
  gatekeeper,
  sonar_fixup: sonarFixup,
  review_input: reviewInput,
  review_check: reviewCheck,
  review_retry_check: reviewRetryCheck,
  integrator_merge: merge,
  finish,
};
