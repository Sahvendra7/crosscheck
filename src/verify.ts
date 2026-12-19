import { compareCodePoints } from "./compare.js";
import { openLedger, type ChainVerification } from "./ledger.js";

export interface VerifyResult {
  ok: boolean;
  chain: ChainVerification;
  duplicatePrs: string[];
  duplicateMerges: string[];
  unitsQueued: number;
  unitsDone: number;
  unitsFailed: number;
  fallbacks: number;
  escalations: number;
}

function duplicates(keys: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) dup.add(key);
    seen.add(key);
  }
  return [...dup].sort(compareCodePoints);
}

/** Check the ledger's hash chain and the exactly-once rules for PRs and merges. */
export function verifyRun(dbPath: string): VerifyResult {
  const ledger = openLedger(dbPath);
  try {
    const chain = ledger.verifyChain();
    const prUnits: string[] = [];
    const mergeKeys: string[] = [];
    const queued = new Set<string>();
    const done = new Set<string>();
    const failed = new Set<string>();
    let fallbacks = 0;
    let escalations = 0;

    for (const { event } of ledger.list()) {
      switch (event.type) {
        case "PR_OPENED":
          prUnits.push(event.unitId);
          break;
        case "MERGED":
          mergeKeys.push(event.unitId, `PR #${event.pr}`);
          break;
        case "UNIT_QUEUED":
          queued.add(event.unitId);
          break;
        case "UNIT_DONE":
          done.add(event.unitId);
          break;
        case "UNIT_FAILED":
          failed.add(event.unitId);
          break;
        case "PROVIDER_FALLBACK":
          fallbacks++;
          break;
        case "ESCALATED_PROVIDER_EXHAUSTED":
          escalations++;
          break;
        default:
          break;
      }
    }

    // One MERGED event contributes its unit and its PR; a repeat of either is a duplicate.
    const duplicatePrs = duplicates(prUnits);
    const duplicateMerges = duplicates(mergeKeys);
    return {
      ok: chain.ok && duplicatePrs.length === 0 && duplicateMerges.length === 0,
      chain,
      duplicatePrs,
      duplicateMerges,
      unitsQueued: queued.size,
      unitsDone: done.size,
      unitsFailed: failed.size,
      fallbacks,
      escalations,
    };
  } finally {
    ledger.close();
  }
}
