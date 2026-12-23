/*
 * "How far to trust this": short facts computed from the ledger, each true for any ledger, and the limits
 * of what a ledger can show. A fact the ledger cannot support is not made.
 */
import type { LedgerEvent } from "./ledger.js";
import { distinctBreaches, findStubs } from "./report.js";
import { escapeHtml, list, plural } from "./html-kit.js";
import type { Target } from "./target.js";
import type { VerifyResult } from "./verify.js";

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>;

/** What the ledger knew of one PR when it merged. */
export interface MergeCheck {
  /** The gate said OK on exactly the head that was merged. */
  gateOk: boolean;
  /** The Reviewer approved exactly the head that was merged. */
  reviewed: boolean;
}

interface PrState {
  /** The newest head the ledger names for the PR. */
  head?: string;
  /** The head the integrator's certificate was decided for. */
  certHead?: string;
  gate?: Of<"GATE_VERDICT">;
  approved?: string;
}

function checkOf(state: PrState): MergeCheck {
  const head = state.certHead ?? state.head;
  if (head === undefined) return { gateOk: false, reviewed: false };
  const { gate } = state;
  const gateOk = gate?.status === "OK" && gate.headSha === head && gate.analyzedSha === head;
  return { gateOk, reviewed: state.approved === head };
}

function track(e: LedgerEvent, state: (pr: number) => PrState): void {
  if (e.type === "PR_OPENED") state(e.number).head = e.headSha;
  else if (e.type === "SONAR_FIXUP_PUSHED" || e.type === "SONAR_FIXUP_PASSED") state(e.pr).head = e.headSha;
  else if (e.type === "GATE_VERDICT") state(e.pr).gate = e;
  else if (e.type === "CERTIFICATE") state(e.pr).certHead = e.headSha;
  else if (e.type === "REVIEW_VERDICT") state(e.pr).approved = e.verdict === "approve" ? e.headSha : undefined;
}

/** One check per merged PR, made with only what the ledger recorded before its first merge. */
export function mergeChecks(events: readonly LedgerEvent[]): MergeCheck[] {
  const states = new Map<number, PrState>();
  const state = (pr: number): PrState => {
    const found = states.get(pr) ?? {};
    states.set(pr, found);
    return found;
  };
  const merged = new Set<number>();
  const checks: MergeCheck[] = [];
  for (const e of events) {
    if (e.type !== "MERGED") track(e, state);
    else if (!merged.has(e.pr)) {
      merged.add(e.pr);
      checks.push(checkOf(state(e.pr)));
    }
  }
  return checks;
}

function checkedFacts(events: readonly LedgerEvent[], verify: VerifyResult): string[] {
  const checks = mergeChecks(events);
  const verified = [
    `Duplicate pull requests: <strong>${verify.duplicatePrs.length}</strong>.`,
    `Duplicate merges: <strong>${verify.duplicateMerges.length}</strong>.`,
    `Uncertified merges: <strong>${verify.uncertifiedMerges.length}</strong>.`,
  ];
  if (checks.length === 0) return ["No pull request was merged, so no merge was checked.", ...verified];
  const gated = checks.filter((c) => c.gateOk).length;
  const reviewed = checks.filter((c) => c.reviewed).length;
  const review = events.some((e) => e.type === "REVIEW_VERDICT")
    ? `<strong>${reviewed} of ${checks.length}</strong> merged pull requests were approved by the Reviewer on that head.`
    : "This ledger has no Reviewer: it records no review verdict, so no merge was reviewed.";
  return [
    `<strong>${gated} of ${checks.length}</strong> merged pull requests had a Sonar gate OK on exactly the merged head.`,
    review,
    ...verified,
  ];
}

function limitFacts(events: readonly LedgerEvent[], target: Target): string[] {
  const breaches = distinctBreaches(events, findStubs(events).units).length;
  const found =
    breaches === 0
      ? "The crew found no new vulnerability in this run."
      : `The crew recorded ${plural(breaches, "distinct breach", "distinct breaches")}.`;
  return [
    `Only one application was tested: ${escapeHtml(target.name)}, in the fork ${escapeHtml(target.fork)}.`,
    found,
    "A passing test proves only the denial it checks.",
    "Dollar figures are Tirion's own estimates and leave out the Reviewer's model calls.",
  ];
}

/** The panel's HTML; `target` and every ledger value in it are escaped. */
export function renderTrustPanel(events: readonly LedgerEvent[], verify: VerifyResult, target: Target): string {
  const stub =
    findStubs(events).runs.size > 0
      ? '<p class="banner">This ledger comes from a stub drill: nothing in it is evidence.</p>\n'
      : "";
  return [
    '<div class="panel">',
    `${stub}<h3>Checked in the ledger</h3>`,
    list(checkedFacts(events, verify), "None."),
    "<h3>Limits</h3>",
    list(limitFacts(events, target), "None."),
    "</div>",
  ].join("\n");
}
