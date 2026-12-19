import { compareCodePoints } from "./compare.js";
import { openLedger, type ChainVerification } from "./ledger.js";

export interface VerifyResult {
  ok: boolean;
  chain: ChainVerification;
  duplicatePrs: string[];
  duplicateMerges: string[];
  /** Merged PRs with no earlier ok certificate for the head SHA the gate passed. */
  uncertifiedMerges: string[];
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

/** Check the ledger's hash chain, the exactly-once rules for PRs and merges, and each merge's certificate. */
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
    const gateShaByPr = new Map<number, string>();
    const certByPr = new Map<number, { ok: boolean; headSha: string }>();
    const uncertified: string[] = [];

    for (const { event } of ledger.list()) {
      switch (event.type) {
        case "PR_OPENED":
          prUnits.push(event.unitId);
          break;
        case "GATE_VERDICT":
          gateShaByPr.set(event.pr, event.headSha);
          break;
        case "CERTIFICATE":
          certByPr.set(event.pr, { ok: event.certificate.ok, headSha: event.headSha });
          break;
        case "MERGED": {
          mergeKeys.push(event.unitId, `PR #${event.pr}`);
          // Ledger order: only a certificate and a gate verdict recorded before the merge count.
          const cert = certByPr.get(event.pr);
          if (cert?.ok !== true || cert.headSha !== gateShaByPr.get(event.pr)) uncertified.push(`PR #${event.pr}`);
          break;
        }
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
    const uncertifiedMerges = [...new Set(uncertified)].sort(compareCodePoints);
    return {
      ok: chain.ok && duplicatePrs.length === 0 && duplicateMerges.length === 0 && uncertifiedMerges.length === 0,
      chain,
      duplicatePrs,
      duplicateMerges,
      uncertifiedMerges,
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
