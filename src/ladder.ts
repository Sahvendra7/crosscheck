import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aliasKeyName, buildSandboxEnv } from "./child-env.js";
import type { Ledger, SessionUsage } from "./ledger.js";
import type { State } from "./state.js";
import { safeUnitId } from "./unit-id.js";

export interface Tier {
  readonly profile: string;
  readonly model: string;
}

const CLAUDE: Tier = { profile: "claude_code", model: "claude-sonnet-5-5" };
const COPILOT: Tier = { profile: "github-copilot", model: "gpt-4.1" };
const GOOGLE: Tier = { profile: "google", model: "gemini-3.5-flash-lite" };

/** The order for `fix` units, and for callers that name no unit kind. */
export const TIERS: readonly Tier[] = [CLAUDE, COPILOT, GOOGLE];

/** Parses `<profile:model>[,<profile:model>...]`; only the first `:` splits, so model names may hold more. */
export function parseTiers(text: string): Tier[] {
  return text.split(",").map((raw) => {
    const entry = raw.trim();
    const at = entry.indexOf(":");
    const profile = entry.slice(0, Math.max(at, 0)).trim();
    const model = at < 0 ? "" : entry.slice(at + 1).trim();
    // The profile names a result file and a session, so it must not carry path characters.
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(profile) || model === "") {
      throw new Error(`--tiers entry "${entry}" must be <profile:model>`);
    }
    return { profile, model };
  });
}

/** Cost-aware orders per unit kind. Cooldowns are keyed by profile and model, so both orders share them. */
export const TIERS_BY_KIND: Readonly<Record<"test" | "fix", readonly Tier[]>> = {
  test: [COPILOT, CLAUDE, GOOGLE],
  fix: TIERS,
};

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
  /** Unknown JSON: read it with `usageOf`. */
  usage?: unknown;
  [key: string]: unknown;
}

const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/**
 * What the session just run used, from `usage.turn`; `usage.session` adds up resumed sessions, so it is not
 * read. Any field may be null or missing: only finite numbers >= 0 count.
 */
export function usageOf(result: TirionResultFile | undefined): SessionUsage | undefined {
  const usage = result?.usage;
  const turn: unknown = usage !== null && typeof usage === "object" ? (usage as Record<string, unknown>)["turn"] : undefined;
  if (turn === null || typeof turn !== "object") return undefined;
  const fields = turn as Record<string, unknown>;
  const input = count(fields["input_tokens"]);
  const output = count(fields["output_tokens"]);
  if (input === undefined && output === undefined) return undefined;
  const cached = count(fields["cached_input_tokens"]);
  const micros = count(fields["estimated_usd_micros"]);
  return {
    inputTokens: input ?? 0,
    outputTokens: output ?? 0,
    totalTokens: (input ?? 0) + (output ?? 0),
    ...(cached === undefined ? {} : { cachedInputTokens: cached }),
    ...(micros === undefined ? {} : { usd: micros / 1e6 }),
  };
}

export type ExitClassification =
  | { kind: "ok" }
  | { kind: "fallback"; reason: string; auth?: boolean }
  /** A denied request says nothing about the provider: try the next tier, without a cooldown. */
  | { kind: "denied"; reason: string; failReason: string }
  | { kind: "unit_failed"; reason: string };

const PERMISSION_FAIL_REASON = "exit 1: permission_fail";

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
    // The model got as far as a tool call, so sign-in or limit words in its text mean nothing here.
    if (result?.exit_classification === "permission_fail") {
      return { kind: "denied", reason: PERMISSION_FAIL_REASON, failReason: `exit 1${suffix}` };
    }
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
  /** Picks the tier order; defaults to `fix`. */
  kind?: "test" | "fix";
  /**
   * Run on this profile alone, never failing over. When it is cooling down the outcome is `paused`
   * and nothing is escalated, because the other tiers may still be available.
   */
  only?: string;
}

export type LadderOutcome =
  /** `finalText` is Tirion's closing answer, when its result file holds one. */
  | { kind: "ok"; profile: string; model?: string; resultFile: string; finalText?: string }
  | { kind: "unit_failed"; profile: string; reason: string }
  | { kind: "paused"; resumeAt: number };

export interface LadderOptions {
  ledger: Ledger;
  state: State;
  now?: () => number;
  spawnTirion: SpawnTirion;
  /** One order for every unit kind; by default each kind has its own (`TIERS_BY_KIND`). */
  tiers?: readonly Tier[];
  /** A hooks JSON file every Tirion launch loads through `--hooks-config`. */
  hooksConfig?: string;
  cooldownMs?: number;
  /** Reads Tirion's result JSON; returns undefined when missing or invalid. */
  readResult?: (path: string) => TirionResultFile | undefined;
}

export interface Ladder {
  run(task: LadderTask): Promise<LadderOutcome>;
  status(): Promise<LadderState>;
  /** Whether some tier of this profile is not cooling down right now. */
  available(profile: string): Promise<boolean>;
}

const SIGN_IN_STEPS: Record<string, string> = {
  claude_code: "claude auth login",
  "github-copilot": "tirion auth login github-copilot",
  google: "export GEMINI_API_KEY",
};

const tierKey = (tier: Tier): string => `${tier.profile}:${tier.model}`;

/**
 * When a tier may run again: the later of its own cooldown and a profile-only one, which ledgers and state
 * written before cooldowns were per model still hold.
 */
const coolsUntil = (cooldownUntil: Readonly<Record<string, number>>, tier: Tier): number =>
  Math.max(cooldownUntil[tierKey(tier)] ?? 0, cooldownUntil[tier.profile] ?? 0);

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
  const tiersFor = (kind: LadderTask["kind"]): readonly Tier[] => options.tiers ?? TIERS_BY_KIND[kind ?? "fix"];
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
      if (Number.isNaN(at) || ev.reason === PERMISSION_FAIL_REASON) continue;
      const until = at + cooldownMs;
      const key = ev.model === undefined ? ev.from : tierKey({ profile: ev.from, model: ev.model });
      if (until > (current.cooldownUntil[key] ?? Number.NEGATIVE_INFINITY)) {
        current.cooldownUntil[key] = until;
        changed = true;
      }
    }
    return { current, changed };
  }

  const cooled = (current: LadderState, tier: Tier, at: number): boolean =>
    coolsUntil(current.cooldownUntil, tier) <= at;

  /** The order a task runs in; a pinned profile still runs when an override order leaves it out. */
  const orderFor = (kind: LadderTask["kind"], only: string | undefined): readonly Tier[] => {
    const ordered = tiersFor(kind);
    return only === undefined || ordered.some((t) => t.profile === only)
      ? ordered
      : TIERS.filter((t) => t.profile === only);
  };

  function windowAlreadyEscalated(tiers: readonly Tier[], window: number): boolean {
    return ledger.list({ type: "ESCALATED_PROVIDER_EXHAUSTED" }).some((entry) => {
      const ev = entry.event;
      if (ev.type !== "ESCALATED_PROVIDER_EXHAUSTED") return false;
      const values = tiers.map((t) => coolsUntil(ev.cooldownUntil, t));
      return Math.min(...values) === window;
    });
  }

  async function pause(
    task: LadderTask,
    current: LadderState,
    denied: ReadonlySet<string>,
  ): Promise<LadderOutcome> {
    // A denied tier is not cooling down, so it must not set the resume time.
    const tiers = tiersFor(task.kind).filter((t) => !denied.has(tierKey(t)));
    const resumeAt = Math.min(...tiers.map((t) => coolsUntil(current.cooldownUntil, t)));
    if (current.exhaustedWindow !== resumeAt) {
      if (!windowAlreadyEscalated(tiers, resumeAt)) {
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

    async available(profile) {
      const { current } = await load();
      const at = now();
      return orderFor(undefined, profile).some((t) => t.profile === profile && cooled(current, t, at));
    },

    async run(task) {
      const tiers = orderFor(task.kind, task.only);
      /** Tiers that hit a permission denial in this run; they are not tried again for this unit. */
      const denied = new Set<string>();
      const usable = (t: Tier): boolean =>
        (task.only === undefined || t.profile === task.only) && !denied.has(tierKey(t));
      const loaded = await load();
      const current = loaded.current;
      if (loaded.changed) await state.set(LADDER_STATE_KEY, current);

      for (;;) {
        const at0 = now();
        const idx = tiers.findIndex((t) => usable(t) && cooled(current, t, at0));
        if (idx < 0) {
          if (task.only === undefined) return pause(task, current, denied);
          const pinned = tiers.filter(usable).map((t) => coolsUntil(current.cooldownUntil, t));
          return { kind: "paused", resumeAt: pinned.length > 0 ? Math.min(...pinned) : at0 };
        }
        const tier = tiers[idx] as Tier;
        if (current.activeTierIndex !== idx) {
          current.activeTierIndex = idx;
          await state.set(LADDER_STATE_KEY, current);
        }

        const id = safeUnitId(task.unitId);
        // shortcut: result file and session id are per profile, not per model; tiers sharing a profile share them.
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
          ...(options.hooksConfig !== undefined ? ["--hooks-config", options.hooksConfig] : []),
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
        const result = readResult(file);
        // Telemetry only: a failed session was paid for too, and nothing here may fail the unit.
        // shortcut: a session killed before it writes leaves the previous result file of the same unit and profile, which is then counted again; delete the file before each spawn if that matters.
        try {
          const usage = usageOf(result);
          if (usage) {
            ledger.append({
              type: "SPEND_RECORDED",
              at: iso(now()),
              unitId: task.unitId,
              profile: tier.profile,
              model: tier.model,
              usage,
            });
          }
        } catch {
          // Spend is not worth a unit.
        }
        const verdict = classifyTirionExit(spawned.code, result, spawned.stderr);

        if (verdict.kind === "ok") {
          const said = typeof result?.final_text === "string" ? { finalText: result.final_text } : {};
          return { kind: "ok", profile: tier.profile, model: tier.model, resultFile: file, ...said };
        }
        const failed = (why: string): LadderOutcome => {
          const tail = spawned.stderr.trim().slice(-STDERR_TAIL_LENGTH).replace(/\s+/g, " ");
          const reason = tail === "" ? why : `${why} | stderr: ${tail}`;
          return { kind: "unit_failed", profile: tier.profile, reason };
        };
        if (verdict.kind === "unit_failed") return failed(verdict.reason);

        // Fallback: ledger first, then state, so a crash in between is repairable.
        const at = now();
        // For a denial only later tiers count: the last tier in the order fails the unit.
        const nextIdx = tiers.findIndex(
          (t, i) => (verdict.kind === "denied" ? i > idx : i !== idx) && usable(t) && cooled(current, t, at),
        );
        if (verdict.kind === "denied") {
          // Nothing left to try now (the last tier, a pinned one, or the rest cooling down).
          if (nextIdx < 0) return failed(verdict.failReason);
          denied.add(tierKey(tier));
        }
        ledger.append({
          type: "PROVIDER_FALLBACK",
          at: iso(at),
          unitId: task.unitId,
          from: tier.profile,
          model: tier.model,
          to: nextIdx >= 0 ? (tiers[nextIdx] as Tier).profile : null,
          reason: verdict.reason,
        });
        if (verdict.kind === "denied") continue;
        current.cooldownUntil[tierKey(tier)] = at + cooldownMs;
        await state.set(LADDER_STATE_KEY, current);
        if (verdict.auth) {
          const keyName = aliasKeyName(tier.profile);
          const step =
            SIGN_IN_STEPS[tier.profile] ?? (keyName ? `export ${keyName}` : `check credentials for ${tier.profile}`);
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
