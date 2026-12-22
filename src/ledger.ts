import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { accrueSpend, ZERO_SPEND, type OmegaSpend } from "@future-agi/omega-core";
import { compareCodePoints } from "./compare.js";
import type { SonarIssue } from "./gatekeeper.js";
import type { DifferentialAuthCertificate } from "./integrator.js";
import type { Lesson } from "./lessons.js";

/** What one Tirion session used, from its result file's `usage.turn`; cached tokens are part of the input. */
export interface SessionUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedInputTokens?: number;
  /** Tirion's own estimate. */
  usd?: number;
}

export type LedgerEvent =
  | {
      type: "RUN_STARTED";
      at: string;
      runId: string;
      target?: string;
      policySha?: string;
      /** `stub` for simulated runs; absent (old events) means `live`. */
      mode?: "live" | "stub";
      /** Set by `run --tiers`: the order that replaced the ladder's for every unit kind. */
      tiers?: { profile: string; model: string }[];
      /** Whether a failed test unit may be retried once on Claude; absent in old events. */
      escalate?: boolean;
      /** Units run as Omega workflows with a Reviewer; absent in old events, whose merges had none. */
      workflow?: "omega";
    }
  /** A killed or paused unit continued its saved workflow run. */
  | { type: "WORKFLOW_RESUMED"; at: string; unitId: string; runId: string; completedSteps: string[] }
  /** A step of one role passed work to a step of another. */
  | { type: "HANDOFF"; at: string; unitId: string; from: string; to: string; summary: string }
  | {
      type: "REVIEW_VERDICT";
      at: string;
      unitId: string;
      pr: number;
      headSha: string;
      verdict: "approve" | "hold";
      reasons: string[];
      model: string;
    }
  | { type: "UNIT_QUEUED"; at: string; unitId: string; detail?: Record<string, unknown> }
  | { type: "UNIT_STARTED"; at: string; unitId: string; runId?: string; attempt?: number }
  | { type: "UNIT_DONE"; at: string; unitId: string; detail?: Record<string, unknown> }
  | { type: "UNIT_FAILED"; at: string; unitId: string; reason: string }
  | {
      type: "PROBE_RESULT";
      at: string;
      unitId: string;
      verdict: string;
      detail?: Record<string, unknown>;
    }
  | {
      type: "PROVIDER_FALLBACK";
      at: string;
      unitId: string;
      from: string;
      /** The model of the tier it fell back from; absent in old events, whose cooldown covers the whole profile. */
      model?: string;
      to: string | null;
      reason: string;
    }
  /** One Tirion start on a ladder tier; the report counts units and sessions per profile and model. */
  | { type: "PROVIDER_SESSION"; at: string; unitId: string; profile: string; model: string; sessionId: string }
  /** What a Tirion session used, recorded for every spawn whose result file reported it, failed or not. */
  | { type: "SPEND_RECORDED"; at: string; unitId: string; profile: string; model: string; usage: SessionUsage }
  /** A test unit failed its test run on a cheaper tier and is retried once on Claude. */
  | { type: "ESCALATED_TO_CLAUDE"; at: string; unitId: string; fromProfile: string; fromModel: string; reason: string }
  /** The run waited for a tier's cooldown to end instead of stopping. */
  | { type: "RUN_SLEPT"; at: string; until: string; reason: string }
  | {
      type: "ESCALATED_PROVIDER_EXHAUSTED";
      at: string;
      unitId: string;
      cooldownUntil: Record<string, number>;
    }
  | {
      type: "TEST_RUN";
      at: string;
      unitId: string;
      command: string;
      files: string[];
      newTests: string[];
      passed: string[];
      failed: string[];
      verdict: "pass" | "fail";
      soak?: { runs: number; required: number };
      /** The first assertion line of a run that failed. */
      assertion?: string;
    }
  | { type: "WORKTREES_PRUNED"; at: string; removed: string[] }
  | {
      type: "PR_OPENED";
      at: string;
      unitId: string;
      number: number;
      headSha: string;
      /** Absent in old events. */
      ruleId?: string;
      kind?: "test" | "fix";
    }
  | {
      type: "GATE_VERDICT";
      at: string;
      pr: number;
      headSha: string;
      analyzedSha: string;
      status: string;
      /** Sonar's measures for the PR, when the gate passed and they were read in time; absent in old events. */
      measures?: Record<string, string>;
    }
  | {
      /** The proof the integrator decided on, recorded whether it merged or refused. */
      type: "CERTIFICATE";
      at: string;
      unitId: string;
      pr: number;
      /** The head SHA of the gate verdict the decision was made for. */
      headSha: string;
      certificate: DifferentialAuthCertificate;
    }
  | { type: "MERGED"; at: string; unitId: string; pr: number; mergeSha: string }
  /** The one fix-up round of a unit whose head the Sonar gate rejected. */
  | {
      type: "SONAR_FIXUP_STARTED";
      at: string;
      unitId: string;
      pr: number;
      fromSha: string;
      /** The failed conditions only. */
      conditions: { metricKey: string; actualValue?: string; errorThreshold?: string }[];
      issues: SonarIssue[];
    }
  | { type: "SONAR_FIXUP_PUSHED"; at: string; unitId: string; pr: number; fromSha: string; headSha: string }
  | { type: "SONAR_FIXUP_PASSED"; at: string; unitId: string; pr: number; fromSha: string; headSha: string }
  | { type: "SONAR_FIXUP_FAILED"; at: string; unitId: string; pr: number; fromSha: string; reason: string }
  /** `run --seed-sonar-red` added a deliberate Sonar bug to the unit's branch. */
  | { type: "SONAR_RED_SEEDED"; at: string; unitId: string; branch: string; headSha: string; file: string }
  | { type: "LESSON_RECORDED"; at: string; unitId: string; lesson: Lesson }
  /** The units whose lessons went into this unit's prompt; `results` says, in the same order, how each had ended. */
  | {
      type: "LESSONS_RECALLED";
      at: string;
      unitId: string;
      lessonUnitIds: string[];
      /** Absent in old events. */
      results?: ("success" | "failure")[];
    }
  | { type: "LESSON_ERROR"; at: string; unitId: string; error: string }
  | { type: "NEEDS_YOU"; at: string; unitId: string; reason: string }
  | {
      type: "RUN_FINISHED";
      at: string;
      runId?: string;
      reason?: string;
      counts?: Record<string, number>;
      summary?: Record<string, unknown>;
      /** Tirion's use over the whole ledger; absent in old events and when no session reported any. */
      spend?: OmegaSpend;
    };

export interface LedgerEntry {
  seq: number;
  prev_hash: string;
  hash: string;
  event: LedgerEvent;
}

export type ChainFailureReason =
  | "content_hash_mismatch"
  | "prev_hash_mismatch"
  | "non_contiguous_seq";

export interface ChainVerification {
  ok: boolean;
  checked: number;
  brokenAt?: number;
  reason?: ChainFailureReason;
}

export interface Ledger {
  append(event: LedgerEvent): LedgerEntry;
  list(filter?: { type?: string }): LedgerEntry[];
  verifyChain(): ChainVerification;
  close(): void;
}

/**
 * Every recorded session folded into one spend. The dollars are Tirion's own estimate when the session has
 * one, else what accrueSpend prices (0 for a model it does not list). Reasoning tokens are already in the
 * output count, so none are passed.
 */
export function spendOf(entries: readonly LedgerEntry[]): OmegaSpend {
  let spent = ZERO_SPEND;
  for (const { event } of entries) {
    if (event.type !== "SPEND_RECORDED") continue;
    const { usage, model } = event;
    const accrued = accrueSpend(
      spent,
      {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        ...(usage.cachedInputTokens === undefined ? {} : { cacheReadInputTokens: usage.cachedInputTokens }),
      },
      model,
    );
    spent = usage.usd === undefined ? accrued : { ...accrued, usd: spent.usd + usage.usd };
  }
  return spent;
}

export const GENESIS_HASH = "genesis";

/** JSON with object keys sorted recursively; arrays keep their order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort(compareCodePoints)) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

function computeHash(seq: number, prev: string, event: unknown): string {
  return createHash("sha256").update(canonicalJson({ seq, prev, event })).digest("hex");
}

/** One stored entry, its event still as JSON text: how both the db and an exported JSONL hold it. */
export interface LedgerRow {
  seq: number | bigint;
  prev_hash: string;
  hash: string;
  event: string;
}

export function toEntries(rows: readonly LedgerRow[]): LedgerEntry[] {
  return rows.map((r) => ({
    seq: Number(r.seq),
    prev_hash: r.prev_hash,
    hash: r.hash,
    event: JSON.parse(r.event) as LedgerEvent,
  }));
}

/** The one hash-chain check: the db ledger and an exported JSONL both run their rows through it. */
export function checkChain(rows: readonly LedgerRow[]): ChainVerification {
  let expectedSeq = 0;
  let prev = GENESIS_HASH;
  let checked = 0;
  for (const row of rows) {
    const seq = Number(row.seq);
    const fail = (reason: ChainFailureReason): ChainVerification => ({
      ok: false,
      checked,
      brokenAt: seq,
      reason,
    });
    if (seq !== expectedSeq) return fail("non_contiguous_seq");
    if (row.prev_hash !== prev) return fail("prev_hash_mismatch");
    let event: unknown;
    try {
      event = JSON.parse(row.event);
    } catch {
      return fail("content_hash_mismatch");
    }
    if (computeHash(seq, row.prev_hash, event) !== row.hash) {
      return fail("content_hash_mismatch");
    }
    prev = row.hash;
    expectedSeq = seq + 1;
    checked++;
  }
  return { ok: true, checked };
}

const ALL_ROWS_SQL = "SELECT seq, prev_hash, hash, event FROM cc_ledger ORDER BY seq ASC";

/** Every row in seq order. Opens read-only: no table is created and no row changes. */
export function readLedgerRows(dbPath: string): LedgerRow[] {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare(ALL_ROWS_SQL).all() as unknown as LedgerRow[];
  } finally {
    db.close();
  }
}

/** `onAppend` is told every event once it is committed: the one hook a live log needs. */
export function openLedger(dbPath: string, onAppend?: (event: LedgerEvent) => void): Ledger {
  const db = new DatabaseSync(dbPath);
  db.exec(
    "CREATE TABLE IF NOT EXISTS cc_ledger (seq INTEGER PRIMARY KEY, prev_hash TEXT NOT NULL, hash TEXT NOT NULL, event TEXT NOT NULL)",
  );
  const lastStmt = db.prepare("SELECT seq, hash FROM cc_ledger ORDER BY seq DESC LIMIT 1");
  const insertStmt = db.prepare(
    "INSERT INTO cc_ledger (seq, prev_hash, hash, event) VALUES (?, ?, ?, ?)",
  );
  const allStmt = db.prepare(ALL_ROWS_SQL);

  return {
    append(event) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const last = lastStmt.get() as { seq: number | bigint; hash: string } | undefined;
        const seq = last ? Number(last.seq) + 1 : 0;
        const prev = last ? last.hash : GENESIS_HASH;
        const canonical = canonicalJson(event);
        const hash = computeHash(seq, prev, JSON.parse(canonical));
        insertStmt.run(seq, prev, hash, canonical);
        db.exec("COMMIT");
        const entry = { seq, prev_hash: prev, hash, event: JSON.parse(canonical) as LedgerEvent };
        onAppend?.(entry.event);
        return entry;
      } catch (err) {
        // A failing hook comes after the commit, when there is nothing left to roll back.
        if (db.isTransaction) db.exec("ROLLBACK");
        throw err;
      }
    },

    list(filter) {
      const entries = toEntries(allStmt.all() as unknown as LedgerRow[]);
      return filter?.type === undefined ? entries : entries.filter((e) => e.event.type === filter.type);
    },

    verifyChain() {
      return checkChain(allStmt.all() as unknown as LedgerRow[]);
    },

    close() {
      db.close();
    },
  };
}
