import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSandboxEnv } from "./child-env.js";
import type { Ledger } from "./ledger.js";
import type { State } from "./state.js";
import { safeUnitId } from "./unit-id.js";

export interface Tier {
  readonly profile: string;
  readonly model: string;
}

export const TIERS: readonly Tier[] = [
  { profile: "claude_code", model: "claude-sonnet-5-5" },
  { profile: "github-copilot", model: "gpt-4.1" },
  { profile: "google", model: "gemini-3.1-flash-lite" },
] as const;

export const LADDER_STATE_KEY = "provider_ladder";
export const DEFAULT_COOLDOWN_MS = 3_600_000;

export interface LadderState {
  activeTierIndex: number;
  cooldownUntil: Record<string, number>;
  exhaustedWindow?: number;
}

export interface TirionResultFile {
  exit_classification?: string;
  error?: string;
  final_text?: string;
  [key: string]: unknown;
}

export type ExitClassification =
  | { kind: "ok" }
  | { kind: "fallback"; reason: string; auth?: boolean }
  | { kind: "unit_failed"; reason: string };

const FALLBACK_CLASSIFICATIONS = new Set([
  "rate_limited",
  "usage_limit_reached",
  "usage_limited",
  "quota_exceeded",
  "connection_lost",
  "provider_unavailable",
]);
const RATE_LIMIT_RE = /rate.?limit|\b429\b|quota|usage.?limit|session.?(cap|limit)/i;
const AUTH_RE = /no provider is configured|no API key found|not signed in|unauthori[sz]ed|\b401\b/i;
const SIGN_IN_RE = /plan is unavailable|not logged in|please run .*login|authentication/i;
/** Tirion's stderr progress lines quote tool arguments, which may mention sign-in words. */
const TOOL_LINE_RE = /^tool: .*$/gm;
const RETRIED_TEXT = "while the provider was being retried";
const STDERR_TAIL_LENGTH = 300;

function summarize(text: string): string {
  const line = text.split("\n").find((l) => l.trim() !== "") ?? "";
  const trimmed = line.trim();
  return trimmed.length > 200 ? `${trimmed.slice(0, 200)}...` : trimmed;
}

export function classifyTirionExit(
  code: number,
  result: { exit_classification?: string; error?: string; final_text?: string } | undefined,
  stderr: string,
): ExitClassification {
  if (code === 0) return { kind: "ok" };
  if (code === 75) return { kind: "fallback", reason: "exit 75: provider unreachable after retries" };

  const error = result?.error ?? "";
  const text = `${error}\n${stderr}`;
  const detail = summarize(error) || summarize(stderr);
  const suffix = detail ? `: ${detail}` : "";

  if (code === 143) {
    if (text.includes(RETRIED_TEXT)) {
      return { kind: "fallback", reason: `exit 143 while the provider was being retried${suffix}` };
    }
    return { kind: "unit_failed", reason: `exit 143: timeout or termination${suffix}` };
  }

  if (code === 1) {
    // Checked first: an unavailable plan needs the user even if Tirion classifies it as a provider fault.
    const signInText = `${error}\n${result?.final_text ?? ""}\n${stderr.replace(TOOL_LINE_RE, "")}`;
    if (SIGN_IN_RE.test(signInText)) {
      return { kind: "fallback", reason: `exit 1: sign-in problem${suffix}`, auth: true };
    }
    const cls = result?.exit_classification;
    if (cls !== undefined && FALLBACK_CLASSIFICATIONS.has(cls)) {
      return { kind: "fallback", reason: `exit 1: ${cls}${suffix}` };
    }
    if (RATE_LIMIT_RE.test(text)) {
      return { kind: "fallback", reason: `exit 1: rate or usage limit${suffix}` };
    }
    if (AUTH_RE.test(text)) {
      return { kind: "fallback", reason: `exit 1: sign-in problem${suffix}`, auth: true };
    }
  }

  return { kind: "unit_failed", reason: `exit ${code}${suffix}` };
}

export interface SpawnResult {
  code: number;
  stderr: string;
  resultFile: string;
}

export type SpawnTirion = (args: string[], env: Record<string, string>) => Promise<SpawnResult>;

/** Real spawn of the `tirion` binary. `command` is overridable for tests. */
export function spawnTirionProcess(
  args: string[],
  env: Record<string, string>,
  command = "tirion",
): Promise<SpawnResult> {
  const idx = args.indexOf("--result-file");
  const resultFile = idx >= 0 ? (args[idx + 1] ?? "") : "";
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      // Allowlisted env only; PATH stays inherited because it is needed to find `tirion`.
      env: buildSandboxEnv(env, process.env),
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      resolve({ code: code ?? (signal === null ? 1 : 143), stderr, resultFile });
    });
  });
}

export interface LadderTask {
  unitId: string;
  prompt: string;
  cwd: string;
  timeoutSec: number;
  resultDir: string;
}

export type LadderOutcome =
  | { kind: "ok"; profile: string; resultFile: string }
  | { kind: "unit_failed"; profile: string; reason: string }
  | { kind: "paused"; resumeAt: number };

export interface LadderOptions {
  ledger: Ledger;
  state: State;
  now?: () => number;
  spawnTirion: SpawnTirion;
  tiers?: readonly Tier[];
  cooldownMs?: number;
  /** Reads Tirion's result JSON; returns undefined when missing or invalid. */
  readResult?: (path: string) => TirionResultFile | undefined;
}

export interface Ladder {
  run(task: LadderTask): Promise<LadderOutcome>;
  status(): Promise<LadderState>;
}

const SIGN_IN_STEPS: Record<string, string> = {
  claude_code: "claude auth login",
  "github-copilot": "tirion auth login github-copilot",
  google: "export GEMINI_API_KEY",
};

function defaultReadResult(path: string): TirionResultFile | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return parsed !== null && typeof parsed === "object" ? (parsed as TirionResultFile) : undefined;
  } catch {
    return undefined;
  }
}

export function createLadder(options: LadderOptions): Ladder {
  const { ledger, state, spawnTirion } = options;
  const now = options.now ?? Date.now;
  const tiers = options.tiers ?? TIERS;
  const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const readResult = options.readResult ?? defaultReadResult;
  const iso = (ms: number): string => new Date(ms).toISOString();

  /** Stored state merged (max) with cooldowns rebuilt from the ledger. */
  async function load(): Promise<{ current: LadderState; changed: boolean }> {
    const stored = await state.get<LadderState>(LADDER_STATE_KEY);
    const current: LadderState = {
      activeTierIndex: stored?.activeTierIndex ?? 0,
      cooldownUntil: { ...(stored?.cooldownUntil ?? {}) },
    };
    if (stored?.exhaustedWindow !== undefined) current.exhaustedWindow = stored.exhaustedWindow;
    let changed = stored === undefined;
    for (const entry of ledger.list({ type: "PROVIDER_FALLBACK" })) {
      const ev = entry.event;
      if (ev.type !== "PROVIDER_FALLBACK") continue;
      const at = Date.parse(ev.at);
      if (Number.isNaN(at)) continue;
      const until = at + cooldownMs;
      if (until > (current.cooldownUntil[ev.from] ?? Number.NEGATIVE_INFINITY)) {
        current.cooldownUntil[ev.from] = until;
        changed = true;
      }
    }
    return { current, changed };
  }

  function firstAvailable(current: LadderState, at: number): number {
    return tiers.findIndex((t) => (current.cooldownUntil[t.profile] ?? 0) <= at);
  }

  function windowAlreadyEscalated(window: number): boolean {
    return ledger.list({ type: "ESCALATED_PROVIDER_EXHAUSTED" }).some((entry) => {
      const ev = entry.event;
      if (ev.type !== "ESCALATED_PROVIDER_EXHAUSTED") return false;
      const values = tiers.map((t) => ev.cooldownUntil[t.profile] ?? 0);
      return Math.min(...values) === window;
    });
  }

  async function pause(task: LadderTask, current: LadderState): Promise<LadderOutcome> {
    const resumeAt = Math.min(...tiers.map((t) => current.cooldownUntil[t.profile] ?? 0));
    if (current.exhaustedWindow !== resumeAt) {
      if (!windowAlreadyEscalated(resumeAt)) {
        const at = iso(now());
        ledger.append({
          type: "ESCALATED_PROVIDER_EXHAUSTED",
          at,
          unitId: task.unitId,
          cooldownUntil: { ...current.cooldownUntil },
        });
        ledger.append({
          type: "NEEDS_YOU",
          at,
          unitId: task.unitId,
          reason: `All providers are cooling down; work resumes at ${iso(resumeAt)}`,
        });
      }
      current.exhaustedWindow = resumeAt;
      await state.set(LADDER_STATE_KEY, current);
    }
    return { kind: "paused", resumeAt };
  }

  return {
    async status() {
      return (await load()).current;
    },

    async run(task) {
      const loaded = await load();
      const current = loaded.current;
      if (loaded.changed) await state.set(LADDER_STATE_KEY, current);

      for (;;) {
        const idx = firstAvailable(current, now());
        if (idx < 0) return pause(task, current);
        const tier = tiers[idx] as Tier;
        if (current.activeTierIndex !== idx) {
          current.activeTierIndex = idx;
          await state.set(LADDER_STATE_KEY, current);
        }

        const id = safeUnitId(task.unitId);
        const resultFile = join(task.resultDir, `${id}-${tier.profile}.json`);
        const sessionId = `cc-${id}-${tier.profile}`;
        const args = [
          "--prompt",
          task.prompt,
          "--cd",
          task.cwd,
          "--format",
          "result-json",
          "--result-file",
          resultFile,
          "--access",
          "workspace",
          "--prompt-permission-mode",
          "fail-on-ask",
          "--session-id",
          sessionId,
          "--resume-existing",
          "--timeout",
          String(task.timeoutSec),
        ];
        const env = {
          TIRION_BUILD_PROVIDER_PROFILE: tier.profile,
          TIRION_BUILD_BASE_MODEL: tier.model,
        };
        ledger.append({
          type: "PROVIDER_SESSION",
          at: iso(now()),
          unitId: task.unitId,
          profile: tier.profile,
          model: tier.model,
          sessionId,
        });
        const spawned = await spawnTirion(args, env);
        const file = spawned.resultFile || resultFile;
        const verdict = classifyTirionExit(spawned.code, readResult(file), spawned.stderr);

        if (verdict.kind === "ok") return { kind: "ok", profile: tier.profile, resultFile: file };
        if (verdict.kind === "unit_failed") {
          const tail = spawned.stderr.trim().slice(-STDERR_TAIL_LENGTH).replace(/\s+/g, " ");
          const reason = tail === "" ? verdict.reason : `${verdict.reason} | stderr: ${tail}`;
          return { kind: "unit_failed", profile: tier.profile, reason };
        }

        // Fallback: ledger first, then state, so a crash in between is repairable.
        const at = now();
        const nextIdx = tiers.findIndex(
          (t, i) => i !== idx && (current.cooldownUntil[t.profile] ?? 0) <= at,
        );
        ledger.append({
          type: "PROVIDER_FALLBACK",
          at: iso(at),
          unitId: task.unitId,
          from: tier.profile,
          to: nextIdx >= 0 ? (tiers[nextIdx] as Tier).profile : null,
          reason: verdict.reason,
        });
        current.cooldownUntil[tier.profile] = at + cooldownMs;
        await state.set(LADDER_STATE_KEY, current);
        if (verdict.auth) {
          const step = SIGN_IN_STEPS[tier.profile] ?? `check credentials for ${tier.profile}`;
          ledger.append({
            type: "NEEDS_YOU",
            at: iso(at),
            unitId: task.unitId,
            reason: `Sign in again: ${step}`,
          });
        }
      }
    },
  };
}
