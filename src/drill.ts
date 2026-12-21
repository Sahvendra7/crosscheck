/*
 * What the kill drill checks. A valid ledger is not enough: the resumed run has to complete the very unit
 * that was killed, from its saved workflow when a step had already finished.
 */
import { openLedger, type LedgerEvent } from "./ledger.js";
import { completedSteps } from "./unit-workflow.js";

function events(db: string): LedgerEvent[] {
  const ledger = openLedger(db);
  try {
    return ledger.list().map((entry) => entry.event);
  } finally {
    ledger.close();
  }
}

/** Units started and not yet ended. */
export function openUnits(db: string): string[] {
  const open = new Set<string>();
  for (const event of events(db)) {
    if (event.type === "UNIT_STARTED") open.add(event.unitId);
    else if (event.type === "UNIT_DONE" || event.type === "UNIT_FAILED") open.delete(event.unitId);
  }
  return [...open];
}

/** How many events the ledger holds, so later ones can be told apart. */
export const ledgerLength = (db: string): number => events(db).length;

/** True while a unit has an agent session running since `mark`: at least one workflow step is behind it. */
export function agentAtWork(db: string, mark: number): boolean {
  try {
    const open = new Set(openUnits(db));
    return events(db)
      .slice(mark)
      .some((e) => e.type === "PROVIDER_SESSION" && open.has(e.unitId));
  } catch {
    return false; // the child holds a write lock right now; look again shortly
  }
}

export interface KilledUnit {
  unitId: string;
  /** Workflow steps saved as completed when the run died. */
  completed: number;
}

export interface KillSnapshot {
  /** Ledger length at the kill; everything after it is the resumed run's. */
  mark: number;
  units: KilledUnit[];
}

/** Read once the killed process is gone and before the next one starts. */
export async function snapshotKill(db: string): Promise<KillSnapshot> {
  const units: KilledUnit[] = [];
  for (const unitId of openUnits(db)) {
    units.push({ unitId, completed: (await completedSteps(db, unitId)).length });
  }
  return { mark: events(db).length, units };
}

export interface DrillCheck {
  ok: boolean;
  /** The numbers the verdict rests on. */
  lines: string[];
}

export function checkResume(db: string, kill: KillSnapshot): DrillCheck {
  const after = events(db).slice(kill.mark);
  const lines = [`units killed mid-flight: ${kill.units.length}`];
  let ok = kill.units.length > 0;
  for (const { unitId, completed } of kill.units) {
    const done = after.filter((e) => e.type === "UNIT_DONE" && e.unitId === unitId).length;
    const resumed = after.filter((e) => e.type === "WORKFLOW_RESUMED" && e.unitId === unitId).length;
    lines.push(
      `${unitId}: ${completed} step(s) completed before the kill, UNIT_DONE after it: ${done}, WORKFLOW_RESUMED after it: ${resumed}`,
    );
    if (done === 0 || (completed > 0 && resumed === 0)) ok = false;
  }
  return { ok, lines };
}
