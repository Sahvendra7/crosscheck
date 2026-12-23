/*
 * One unit as one Omega workflow run on its own thread, checkpointed after every step. A killed or paused
 * run continues from its last checkpoint: completed steps stay done and only the interrupted one runs again.
 */
import { createHash } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import {
  FileTraceSink,
  SqliteWorkflowRunStore,
  agentStep,
  createOmega,
  createWorkflowCheckpointer,
  defineTool,
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep,
  workflowEdge,
  workflowRunStoreToolJournal,
  type TraceEvent,
  type TraceSink,
  type WorkflowRunStore,
} from "@future-agi/omega-core";
import type { UnitEnd } from "./journal.js";
import { hasInjection, INJECTION_GUARD_ID, reviewerAgent, type CrewReviewer } from "./reviewer.js";
import {
  describeEnd,
  STEPS,
  type NodeId,
  type ToolNodeId,
  type UnitContext,
  type UnitProgress,
} from "./unit-steps.js";

export type Role = "surveyor" | "prober" | "patcher" | "gatekeeper" | "reviewer" | "integrator";

/** Three pauses for one unit, then it is held as `reviewer_unavailable`. */
export const MAX_REVIEW_PAUSES = 3;
export const REVIEW_PAUSE_MS = 5 * 60_000;

const ROLES: Readonly<Record<NodeId, Role>> = {
  prober_before: "prober",
  patcher: "patcher",
  prober_after: "prober",
  integrator_open_pr: "integrator",
  gatekeeper: "gatekeeper",
  sonar_fixup: "patcher",
  review_input: "reviewer",
  reviewer: "reviewer",
  review_check: "reviewer",
  reviewer_retry: "reviewer",
  review_retry_check: "reviewer",
  integrator_merge: "integrator",
  finish: "integrator",
};

/** Where each step may hand on; the step's `next` picks the edge. */
const ROUTES: Readonly<Record<ToolNodeId, readonly (NodeId | "output")[]>> = {
  prober_before: ["patcher", "finish"],
  patcher: ["prober_after", "integrator_open_pr", "finish"],
  prober_after: ["integrator_open_pr"],
  integrator_open_pr: ["gatekeeper", "finish"],
  gatekeeper: ["sonar_fixup", "review_input", "integrator_merge"],
  sonar_fixup: ["review_input", "finish"],
  review_input: ["reviewer", "integrator_merge"],
  review_check: ["reviewer_retry", "integrator_merge"],
  review_retry_check: ["integrator_merge"],
  integrator_merge: ["finish"],
  finish: ["output"],
};

export type StepRunner = (id: ToolNodeId, input: Readonly<Record<string, unknown>>) => Promise<Record<string, string>>;

export function buildWorkflow(run: StepRunner, unreachable: () => boolean) {
  const ids = Object.keys(ROUTES) as ToolNodeId[];
  const tools = ids.map((id) =>
    toolStep(
      id,
      defineTool({
        name: `cc_${id}`,
        description: `CrossCheck ${id} step`,
        inputSchema: { type: "object", additionalProperties: true },
        // `progress` and the ledger make a repeat safe, so the journal lets an interrupted step run again.
        annotations: { idempotent: true },
        execute: async (input) => run(id, input as Record<string, unknown>),
      }),
    ),
  );
  const review = (id: "reviewer" | "reviewer_retry") =>
    agentStep(id, reviewerAgent, {
      inputFrom: "nodes.review_input.content.prompt",
      // Left failed, the step stops the run and is tried again later; out of patience, it becomes a hold.
      onError: (error, input): { update: Record<string, string | boolean> } | undefined => {
        // An input block never reached the model, so it is no outage; an output block is a bad answer.
        if (error.code === "guardrail_blocked") {
          if (hasInjection(String(input))) return { update: { blockedBy: INJECTION_GUARD_ID } };
          return { update: { content: "" } };
        }
        return unreachable() ? { update: { unavailable: true } } : undefined;
      },
    });
  return defineWorkflow({
    name: "crosscheck-unit",
    steps: [inputStep("input"), ...tools, review("reviewer"), review("reviewer_retry"), outputStep("output")],
    edges: [
      workflowEdge("input", "prober_before"),
      ...ids.flatMap((id) =>
        ROUTES[id].map((to) => workflowEdge(id, to, { condition: { path: "output.content.next", equals: to } })),
      ),
      workflowEdge("reviewer", "review_check"),
      workflowEdge("reviewer_retry", "review_retry_check"),
    ],
  });
}

/** Records work passing between roles. A replayed step states the same facts, so it adds nothing. */
function handoff(ctx: UnitContext, from: Role, to: Role, summary: string): void {
  if (from === to) return;
  const { unitId, ledger } = ctx;
  const known = ledger
    .list({ type: "HANDOFF" })
    .some(
      ({ event: e }) =>
        e.type === "HANDOFF" && e.unitId === unitId && e.from === from && e.to === to && e.summary === summary,
    );
  if (!known) ledger.append({ type: "HANDOFF", at: ctx.iso(), unitId, from, to, summary });
}

/** Next to the run db and still `*.db`, so the same ignore rules cover it. */
export const workflowDbPath = (dbPath: string): string => `${dbPath.replace(/\.db$/, "")}.workflow.db`;

/** Native Omega traces of a run, next to its db; none for an in-memory one. */
export const traceFilePath = (dbPath: string): string | undefined =>
  dbPath === ":memory:" ? undefined : `${dbPath.replace(/\.db$/, "")}.omega-traces.json`;

/** A trace file that cannot be written must not fail a unit or block a merge: one line, then silence. */
export function openTrace(path: string): TraceSink {
  const sink = new FileTraceSink(path);
  let failed = false;
  return {
    // A failed record waited up to 5 s for the file lock, so it is not tried again.
    record: async (event: TraceEvent) => {
      if (failed) return;
      try {
        await sink.record(event);
      } catch (error) {
        failed = true;
        console.error(`omega trace disabled for this run: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  };
}

/** The steps the unit's newest saved run had completed; its input step is not crew work. */
export async function completedSteps(dbPath: string, unitId: string): Promise<string[]> {
  const path = workflowDbPath(dbPath);
  if (!existsSync(path)) return [];
  const store = await openWorkflowStore(path);
  try {
    const head = (await store.listByThread(threadOf(unitId), { limit: 1 }))[0];
    const done = head?.run.checkpoints.at(-1)?.completedNodeIds ?? [];
    return done.filter((node) => node !== "input");
  } finally {
    store.close();
  }
}

/** An unreadable store is set aside: `progress` and the ledger still skip the finished work. */
export async function openWorkflowStore(path: string): Promise<SqliteWorkflowRunStore> {
  try {
    return await SqliteWorkflowRunStore.open(path);
  } catch {
    renameSync(path, `${path.replace(/\.db$/, "")}.unreadable.db`);
    return SqliteWorkflowRunStore.open(path);
  }
}

/**
 * Drops the record of a failed run, so the thread's newest record stays the last good checkpoint.
 * `fresh` hides the thread's saved runs, which starts a new one.
 */
function keepingLastCheckpoint(store: WorkflowRunStore, fresh: boolean): WorkflowRunStore {
  return {
    save: async (input) => {
      if (input.run.status === "failed" && !input.metadata?.["workflowCheckpointRunning"]) {
        const kept = await store.get(input.run.id);
        if (kept) return kept;
      }
      return store.save(input);
    },
    get: (id) => store.get(id),
    list: (options) => store.list(options),
    listByThread: async (id, options) => (fresh ? [] : ((await store.listByThread?.(id, options)) ?? [])),
    saveIf: async (id, build) => store.saveIf?.(id, build),
  };
}

interface SavedRun {
  runId: string;
  completed: string[];
}

/** The thread's interrupted run, if it can be continued. */
async function savedRun(store: WorkflowRunStore, threadId: string, progress: UnitProgress): Promise<SavedRun | undefined> {
  try {
    const head = (await store.listByThread?.(threadId, { limit: 1 }))?.[0];
    if (head?.status !== "failed" || head.metadata?.["workflowCheckpointRunning"] === undefined) return undefined;
    const completed = [...(head.run.checkpoints.at(-1)?.completedNodeIds ?? [])];
    // A run that is ahead of the unit's saved progress would skip work nobody has the results of.
    if (completed.includes("prober_before") && progress.before === undefined) return undefined;
    return { runId: head.id, completed };
  } catch {
    return undefined;
  }
}

/** Omega caps thread ids at 256 characters. */
const threadOf = (unitId: string): string =>
  unitId.length <= 256 ? unitId : `sha256:${createHash("sha256").update(unitId).digest("hex")}`;

export interface UnitWorkflowOptions {
  ctx: UnitContext;
  store: WorkflowRunStore;
  reviewer: CrewReviewer;
  now: () => number;
  /** One sink per run: a new sink rereads and rewrites the whole file. */
  trace?: TraceSink;
  /** Test seam: called as each step starts and ends, before its checkpoint. */
  onStep?: (node: NodeId, moment: "start" | "end") => void;
}

export type UnitWorkflowResult = { paused: number } | { ended: UnitEnd };

/** What the steps of one run left behind for the caller. */
export interface Trace {
  started: boolean;
  paused?: number;
  crash?: { error: unknown };
  failed?: { node: string | undefined; error: string | undefined };
}

export function stepRunner(opts: UnitWorkflowOptions, trace: Trace): StepRunner {
  const { ctx } = opts;
  const perform = async (id: ToolNodeId, input: Readonly<Record<string, unknown>>) => {
    opts.onStep?.(id, "start");
    if (id === "prober_before") {
      const kind = `${ctx.queuedKind} unit for ${ctx.rule.id}`;
      handoff(ctx, "surveyor", "prober", `queued ${kind}`);
    }
    // A unit that already has its ending goes straight to it, whatever step a replay is on.
    const end = id === "finish" ? undefined : ctx.progress.end;
    const result = end ? { next: "finish" as const, summary: describeEnd(end) } : await STEPS[id](ctx, input);
    if ("paused" in result) {
      trace.paused = result.paused;
      throw new Error("paused");
    }
    if (result.next !== "output") handoff(ctx, ROLES[id], ROLES[result.next], result.summary);
    opts.onStep?.(id, "end");
    return { next: result.next, ...("output" in result ? result.output : {}) };
  };
  return async (id, input) => {
    try {
      return await perform(id, input);
    } catch (error) {
      // Omega turns a throw into a failed step; keep the original for the caller.
      if (trace.paused === undefined) trace.crash ??= { error };
      throw error;
    }
  };
}

async function execute(opts: UnitWorkflowOptions, saved: SavedRun | undefined, trace: Trace) {
  const { ctx, reviewer, store } = opts;
  // No model retries inside Omega: a failed review pauses the unit and the crew does the waiting.
  // The durable tool journal is a table in the same SQLite file as the checkpoints.
  const journal = workflowRunStoreToolJournal(store, threadOf(ctx.unitId));
  const app = createOmega({
    providers: [reviewer.provider],
    agents: [reviewerAgent],
    modelRetry: false,
    ...(journal ? { journal } : {}),
    ...(opts.trace ? { trace: opts.trace } : {}),
  });
  const unreachable = (): boolean => (ctx.progress.reviewPauses ?? 0) >= MAX_REVIEW_PAUSES;
  const checkpointer = createWorkflowCheckpointer({
    store: keepingLastCheckpoint(store, saved === undefined),
    durability: "sync",
  });
  return app.runWorkflow(buildWorkflow(stepRunner(opts, trace), unreachable), { unitId: ctx.unitId }, {
    threadId: threadOf(ctx.unitId),
    checkpointer,
    onEvent: (event) => {
      // A resumed run that fails hands back its last checkpoint, so only the event names the failed step.
      if (event.kind === "workflow.step.failed") trace.failed = { node: event.nodeId, error: event.step?.error };
      if (event.kind !== "workflow.step.started" || trace.started) return;
      trace.started = true;
      if (saved) {
        ctx.ledger.append({
          type: "WORKFLOW_RESUMED",
          at: ctx.iso(),
          unitId: ctx.unitId,
          runId: saved.runId,
          completedSteps: saved.completed,
        });
      }
    },
  });
}

/** Continues the saved run, or starts a fresh one when it cannot be continued. */
async function resumeOrStart(opts: UnitWorkflowOptions, trace: Trace) {
  const saved = await savedRun(opts.store, threadOf(opts.ctx.unitId), opts.ctx.progress);
  try {
    return await execute(opts, saved, trace);
  } catch (err) {
    if (!saved || trace.started) throw err;
    return execute(opts, undefined, trace);
  }
}

export async function runUnitWorkflow(opts: UnitWorkflowOptions): Promise<UnitWorkflowResult> {
  const { ctx, now } = opts;
  const trace: Trace = { started: false };
  const run = await resumeOrStart(opts, trace);
  if (trace.paused !== undefined) return { paused: trace.paused };
  if (trace.crash) throw trace.crash.error;
  // From `progress`, not from the step: the tool journal may have replayed `finish` without running it.
  if (run.status === "succeeded" && ctx.progress.end) return { ended: ctx.progress.end };
  const { failed } = trace;
  if (failed?.node === "reviewer" || failed?.node === "reviewer_retry") {
    ctx.progress.reviewPauses = (ctx.progress.reviewPauses ?? 0) + 1;
    await ctx.save();
    return { paused: now() + REVIEW_PAUSE_MS };
  }
  throw new Error(`unit workflow ${run.status} at ${failed?.node ?? "an unknown step"}: ${failed?.error ?? ""}`);
}
