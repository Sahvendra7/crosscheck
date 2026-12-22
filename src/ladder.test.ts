import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLedger, spendOf, type Ledger, type LedgerEntry, type SessionUsage } from "./ledger.js";
import {
  classifyTirionExit,
  createLadder,
  LADDER_STATE_KEY,
  parseTiers,
  spawnTirionProcess,
  TIERS,
  TIERS_BY_KIND,
  usageOf,
  type LadderOptions,
  type LadderState,
  type SpawnResult,
  type TirionResultFile,
} from "./ladder.js";
import { openState, type State } from "./state.js";
import { safeUnitId } from "./unit-id.js";

// Real SQLite and process I/O: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const U1 = safeUnitId("u1");

describe("classifyTirionExit", () => {
  it("0 is ok", () => {
    expect(classifyTirionExit(0, undefined, "")).toEqual({ kind: "ok" });
  });
  it("75 falls back", () => {
    expect(classifyTirionExit(75, undefined, "").kind).toBe("fallback");
  });
  it("143 with the retry text falls back (error or stderr)", () => {
    const a = classifyTirionExit(143, { error: "cancelled while the provider was being retried" }, "");
    const b = classifyTirionExit(143, undefined, "timeout while the provider was being retried");
    expect(a.kind).toBe("fallback");
    expect(b.kind).toBe("fallback");
  });
  it("other 143 is unit_failed", () => {
    expect(classifyTirionExit(143, undefined, "").kind).toBe("unit_failed");
    expect(classifyTirionExit(143, { error: "SIGTERM" }, "boom").kind).toBe("unit_failed");
  });
  it.each([
    "rate_limited",
    "usage_limit_reached",
    "usage_limited",
    "quota_exceeded",
    "connection_lost",
    "provider_unavailable",
  ])("exit 1 with classification %s falls back", (cls) => {
    const v = classifyTirionExit(1, { exit_classification: cls }, "");
    expect(v.kind).toBe("fallback");
    expect(v).not.toHaveProperty("auth");
  });
  it.each([
    ["Rate limit hit", ""],
    ["", "HTTP 429 too many"],
    ["quota used", ""],
    ["", "usage-limit reached"],
    ["session cap", ""],
    ["Session_Limit", ""],
  ])("exit 1 with text %j / %j falls back", (error, stderr) => {
    expect(classifyTirionExit(1, { error }, stderr).kind).toBe("fallback");
  });
  it.each([
    "no provider is configured",
    "no API key found",
    "You are not signed in",
    "Unauthorized",
    "unauthorised",
    "HTTP 401",
  ])("exit 1 with %j falls back with auth", (text) => {
    expect(classifyTirionExit(1, { error: text }, "")).toMatchObject({ kind: "fallback", auth: true });
    expect(classifyTirionExit(1, undefined, text)).toMatchObject({ kind: "fallback", auth: true });
  });
  const PLAN_ERROR = "error: This Claude plan is unavailable. Check the session's provider and try again.";
  it.each([PLAN_ERROR, "Not logged in", "Please run claude auth login", "Authentication failed"])(
    "exit 1 with %j in stderr, error or final text is auth",
    (text) => {
      const auth = { kind: "fallback", auth: true };
      expect(classifyTirionExit(1, undefined, text)).toMatchObject(auth);
      expect(classifyTirionExit(1, { error: text }, "")).toMatchObject(auth);
      expect(classifyTirionExit(1, { final_text: text }, "")).toMatchObject(auth);
    },
  );
  it("treats an unavailable plan as auth even when classified as a provider fault", () => {
    const v = classifyTirionExit(1, { exit_classification: "provider_unavailable" }, PLAN_ERROR);
    expect(v).toMatchObject({ kind: "fallback", auth: true });
  });
  it("ignores sign-in words in tool progress lines and on other exit codes", () => {
    const stderr = "tirion: session s1\ntool: grep, authentication|not logged in\nerror: tests failing";
    expect(classifyTirionExit(1, undefined, stderr).kind).toBe("unit_failed");
    expect(classifyTirionExit(2, undefined, PLAN_ERROR).kind).toBe("unit_failed");
  });
  it("does not match 429/401 inside longer numbers", () => {
    expect(classifyTirionExit(1, { error: "id 14290 and 4011" }, "").kind).toBe("unit_failed");
  });
  it("plain exit 1 is unit_failed", () => {
    const v = classifyTirionExit(1, { exit_classification: "failed", error: "tests failing" }, "");
    expect(v).toMatchObject({ kind: "unit_failed" });
    expect(classifyTirionExit(1, undefined, "").kind).toBe("unit_failed");
  });
  it("unknown exit codes are unit_failed, even with rate-limit text", () => {
    expect(classifyTirionExit(2, { error: "429" }, "429").kind).toBe("unit_failed");
  });
  it("truncates long details", () => {
    const v = classifyTirionExit(1, undefined, `\n${"x".repeat(500)}`);
    expect(v.kind).toBe("unit_failed");
    if (v.kind === "unit_failed") expect(v.reason.length).toBeLessThan(260);
  });
});

describe("parseTiers", () => {
  it("splits each entry on the first colon only", () => {
    expect(parseTiers("ollama:qwen3.5:9b, claude_code:claude-sonnet-5-5")).toEqual([
      { profile: "ollama", model: "qwen3.5:9b" },
      { profile: "claude_code", model: "claude-sonnet-5-5" },
    ]);
  });

  it.each(["", "ollama", ":m", "p:", "p: ", "a:b,", "a:b,,c:d", "../x:m"])("rejects %j", (text) => {
    expect(() => parseTiers(text)).toThrow("must be <profile:model>");
  });
});

interface Step {
  code: number;
  stderr?: string;
  result?: { exit_classification?: string; error?: string; provider?: string };
}

describe("ladder", () => {
  let dir: string;
  let dbPath: string;
  let ledger: Ledger;
  let state: State;
  let clock: number;
  let script: Record<string, Step[]>;
  let calls: { args: string[]; env: Record<string, string> }[];

  const spawnTirion = async (
    args: string[],
    env: Record<string, string>,
  ): Promise<SpawnResult> => {
    calls.push({ args, env });
    const profile = env.TIRION_BUILD_PROVIDER_PROFILE as string;
    const step = script[profile]?.shift() ?? { code: 0 };
    const resultFile = args[args.indexOf("--result-file") + 1] as string;
    if (step.result) writeFileSync(resultFile, JSON.stringify(step.result));
    return { code: step.code, stderr: step.stderr ?? "", resultFile };
  };

  const open = () => {
    ledger = openLedger(dbPath);
    state = openState(dbPath);
  };
  const make = () =>
    createLadder({ ledger, state, now: () => clock, spawnTirion, cooldownMs: 3_600_000 });
  const task = (unitId = "u1") => ({
    unitId,
    prompt: "fix it",
    cwd: "/work",
    timeoutSec: 600,
    resultDir: dir,
  });
  /** Event types other than the per-spawn session records, which have their own test. */
  const types = () =>
    ledger
      .list()
      .map((e) => e.event.type)
      .filter((t) => t !== "PROVIDER_SESSION");
  const profiles = () => calls.map((c) => c.env.TIRION_BUILD_PROVIDER_PROFILE);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-ladder-"));
    dbPath = join(dir, "run.db");
    clock = Date.parse("2026-12-19T00:00:00.000Z");
    script = {};
    calls = [];
    open();
  });
  afterEach(() => {
    ledger.close();
    state.close();
    rmSync(dir, { recursive: true, force: true });
  });

  describe("per-model cooldowns", () => {
    const TWO_MODELS = [
      { profile: "google", model: "a" },
      { profile: "google", model: "b" },
    ];
    const makeTwo = () =>
      createLadder({ ledger, state, now: () => clock, spawnTirion, cooldownMs: 3_600_000, tiers: TWO_MODELS });
    const models = () => calls.map((c) => c.env.TIRION_BUILD_BASE_MODEL);

    it("leaves the other model of the same profile usable", async () => {
      script = { google: [{ code: 75 }] };
      const ladder = makeTwo();
      expect(await ladder.run(task())).toMatchObject({ kind: "ok", model: "b" });
      expect(models()).toEqual(["a", "b"]);
      expect((await ladder.status()).cooldownUntil).toEqual({ "google:a": clock + 3_600_000 });
      expect(await ladder.available("google")).toBe(true);
      expect(ledger.list({ type: "PROVIDER_FALLBACK" })[0]?.event).toMatchObject({ from: "google", model: "a" });
      expect(ledger.verifyChain().ok).toBe(true);
    });

    it("rebuilds the per-model key from the ledger", async () => {
      script = { google: [{ code: 75 }] };
      await makeTwo().run(task());
      await state.set(LADDER_STATE_KEY, { activeTierIndex: 0, cooldownUntil: {} });
      calls = [];
      const ladder = makeTwo();
      expect((await ladder.status()).cooldownUntil).toEqual({ "google:a": clock + 3_600_000 });
      await ladder.run(task("u2"));
      expect(models()).toEqual(["b"]);
    });

    it("tries the other model after a denial, without a cooldown", async () => {
      script = { google: [{ code: 1, result: { exit_classification: "permission_fail" } }] };
      const ladder = makeTwo();
      expect(await ladder.run(task())).toMatchObject({ kind: "ok", model: "b" });
      expect((await ladder.status()).cooldownUntil).toEqual({});
    });

    it("resumes a pinned profile at its earliest model and escalates exhaustion once", async () => {
      script = { google: [{ code: 75 }, { code: 75 }] };
      const ladder = makeTwo();
      const paused = { kind: "paused", resumeAt: clock + 3_600_000 };
      expect(await ladder.run(task())).toEqual(paused);
      expect(await ladder.run(task("u2"))).toEqual(paused);
      expect(await ladder.run({ ...task(), only: "google" })).toEqual(paused);
      expect(await ladder.available("google")).toBe(false);
      expect(ledger.list({ type: "ESCALATED_PROVIDER_EXHAUSTED" })).toHaveLength(1);
    });

    it.each([
      ["stored cooldown", () => state.set(LADDER_STATE_KEY, { activeTierIndex: 0, cooldownUntil: { google: clock + 1000 } })],
      [
        "fallback event without a model",
        async () => {
          const at = new Date(clock).toISOString();
          ledger.append({ type: "PROVIDER_FALLBACK", at, unitId: "u0", from: "google", to: null, reason: "x" });
        },
      ],
    ])("blocks every model of the profile on a legacy %s", async (_name, seed) => {
      await seed();
      const ladder = makeTwo();
      expect((await ladder.run(task())).kind).toBe("paused");
      expect(await ladder.available("google")).toBe(false);
      expect(calls).toEqual([]);
      expect((await ladder.status()).cooldownUntil).toHaveProperty("google");
      clock += 3_600_000;
      expect((await ladder.run(task("u2"))).kind).toBe("ok");
    });
  });

  it("keeps a google-<N> alias as the tier's name and asks for its key variable on an auth failure", async () => {
    script = { "google-2": [{ code: 1, result: { error: "no API key found" } }] };
    const tiers = parseTiers("google-2:gemini-3.5-flash,google-3:gemini-3.5-flash-lite");
    const ladder = createLadder({ ledger, state, now: () => clock, spawnTirion, cooldownMs: 3_600_000, tiers });
    expect(await ladder.run(task())).toMatchObject({ kind: "ok", profile: "google-3" });
    expect((await ladder.status()).cooldownUntil).toEqual({ "google-2:gemini-3.5-flash": clock + 3_600_000 });
    const events = ledger.list().map((e) => e.event);
    expect(events).toContainEqual(expect.objectContaining({ type: "PROVIDER_SESSION", profile: "google-2" }));
    expect(events).toContainEqual(expect.objectContaining({ type: "PROVIDER_FALLBACK", from: "google-2" }));
    expect(events).toContainEqual(
      expect.objectContaining({ type: "NEEDS_YOU", reason: "Sign in again: export GEMINI_API_KEY_2" }),
    );
  });

  it("exports the default tiers", () => {
    expect(TIERS.map((t) => t.profile)).toEqual(["claude_code", "github-copilot", "google"]);
    expect(TIERS_BY_KIND.fix).toBe(TIERS);
  });

  it.each([
    [
      "test" as const,
      ["github-copilot/gpt-4.1", "claude_code/claude-sonnet-5-5", "google/gemini-3.5-flash-lite"],
    ],
    [
      "fix" as const,
      ["claude_code/claude-sonnet-5-5", "github-copilot/gpt-4.1", "google/gemini-3.5-flash-lite"],
    ],
  ])("walks the %s order", async (kind, expected) => {
    script = { claude_code: [{ code: 75 }], "github-copilot": [{ code: 75 }] };
    const out = await make().run({ ...task(), kind });
    expect(out).toMatchObject({ kind: "ok", profile: "google", model: "gemini-3.5-flash-lite" });
    const tried = calls.map((c) => `${c.env.TIRION_BUILD_PROVIDER_PROFILE}/${c.env.TIRION_BUILD_BASE_MODEL}`);
    expect(tried).toEqual(expected);
  });

  it("shares cooldowns between the two orders", async () => {
    script = { "github-copilot": [{ code: 75 }] };
    const ladder = make();
    await ladder.run({ ...task(), kind: "test" });
    calls = [];
    script = { claude_code: [{ code: 75 }] };
    await ladder.run({ ...task("u2"), kind: "fix" });
    expect(profiles()).toEqual(["claude_code", "google"]);
    expect(await ladder.available("claude_code")).toBe(false);
    expect(await ladder.available("google")).toBe(true);
  });

  it("runs a pinned task on that profile alone", async () => {
    const ladder = make();
    const out = await ladder.run({ ...task(), kind: "test", only: "claude_code" });
    expect(out).toMatchObject({ kind: "ok", profile: "claude_code" });
    expect(profiles()).toEqual(["claude_code"]);
    expect((await ladder.status()).activeTierIndex).toBe(1);
  });

  it("does not fail over or declare exhaustion when the pinned profile is unavailable", async () => {
    script = { claude_code: [{ code: 75 }] };
    const ladder = make();
    const paused = { kind: "paused", resumeAt: clock + 3_600_000 };
    expect(await ladder.run({ ...task(), only: "claude_code" })).toEqual(paused);
    expect(await ladder.run({ ...task(), only: "claude_code" })).toEqual(paused);
    expect(profiles()).toEqual(["claude_code"]);
    expect(types()).toEqual(["PROVIDER_FALLBACK"]);
    expect(ledger.list({ type: "PROVIDER_FALLBACK" })[0]?.event).toMatchObject({ to: null });
  });

  it("runs the full chain: 75 -> 429 -> ok, with distinct sessions", async () => {
    script = {
      claude_code: [{ code: 75 }],
      "github-copilot": [{ code: 1, result: { error: "HTTP 429 Too Many Requests" } }],
      google: [{ code: 0, result: { provider: "google" } }],
    };
    const ladder = make();
    const out = await ladder.run(task());
    expect(out).toEqual({
      kind: "ok",
      profile: "google",
      model: "gemini-3.5-flash-lite",
      resultFile: join(dir, `${U1}-google.json`),
    });
    expect(profiles()).toEqual(["claude_code", "github-copilot", "google"]);

    const sessions = calls.map((c) => c.args[c.args.indexOf("--session-id") + 1]);
    expect(sessions).toEqual([`cc-${U1}-claude_code`, `cc-${U1}-github-copilot`, `cc-${U1}-google`]);
    expect(new Set(sessions).size).toBe(3);

    const first = calls[0] as (typeof calls)[number];
    expect(first.args).toEqual([
      "--prompt",
      "fix it",
      "--cd",
      "/work",
      "--format",
      "result-json",
      "--result-file",
      join(dir, `${U1}-claude_code.json`),
      "--access",
      "workspace",
      "--prompt-permission-mode",
      "fail-on-ask",
      "--session-id",
      `cc-${U1}-claude_code`,
      "--resume-existing",
      "--timeout",
      "600",
    ]);
    expect(first.env).toEqual({
      TIRION_BUILD_PROVIDER_PROFILE: "claude_code",
      TIRION_BUILD_BASE_MODEL: "claude-sonnet-5-5",
    });
    expect(calls[1]?.env.TIRION_BUILD_BASE_MODEL).toBe("gpt-4.1");
    expect(calls[2]?.env.TIRION_BUILD_BASE_MODEL).toBe("gemini-3.5-flash-lite");

    const fallbacks = ledger.list({ type: "PROVIDER_FALLBACK" }).map((e) => e.event);
    expect(fallbacks).toMatchObject([
      { from: "claude_code", to: "github-copilot", unitId: "u1" },
      { from: "github-copilot", to: "google", unitId: "u1" },
    ]);
    expect(fallbacks[0]).toHaveProperty("at", new Date(clock).toISOString());
    expect(ledger.verifyChain().ok).toBe(true);

    const st = await ladder.status();
    expect(st.activeTierIndex).toBe(2);
    expect(st.cooldownUntil).toEqual({
      "claude_code:claude-sonnet-5-5": clock + 3_600_000,
      "github-copilot:gpt-4.1": clock + 3_600_000,
    });
  });

  it("records a session with profile and model before each spawn", async () => {
    script = { claude_code: [{ code: 75 }], "github-copilot": [{ code: 0 }] };
    await make().run(task());
    const sessions = ledger.list({ type: "PROVIDER_SESSION" }).map((e) => e.event);
    expect(sessions).toMatchObject([
      { unitId: "u1", profile: "claude_code", model: "claude-sonnet-5-5", sessionId: `cc-${U1}-claude_code` },
      { unitId: "u1", profile: "github-copilot", model: "gpt-4.1", sessionId: `cc-${U1}-github-copilot` },
    ]);
    expect(ledger.list()[0]?.event.type).toBe("PROVIDER_SESSION");
  });

  it("names the ladder's profile, not the result file's provider", async () => {
    script = {
      claude_code: [{ code: 75 }],
      "github-copilot": [{ code: 0, result: { provider: "github_copilot" } }],
    };
    const out = await make().run(task());
    expect(out).toMatchObject({ kind: "ok", profile: "github-copilot" });
    expect(JSON.stringify(ledger.list())).not.toContain("github_copilot");
  });

  it("persists cooldowns across reopening the db", async () => {
    script = { claude_code: [{ code: 75 }] };
    await make().run(task());
    ledger.close();
    state.close();
    open();
    calls = [];
    const out = await make().run(task("u2"));
    expect(out).toMatchObject({ kind: "ok", profile: "github-copilot" });
    expect(profiles()).toEqual(["github-copilot"]);
  });

  it("repairs a crash between ledger append and state save", async () => {
    script = { claude_code: [{ code: 75 }] };
    await make().run(task());
    // simulate the crash: the state write never happened
    await state.set(LADDER_STATE_KEY, { activeTierIndex: 0, cooldownUntil: {} });
    calls = [];
    const ladder = make();
    expect((await ladder.status()).cooldownUntil["claude_code:claude-sonnet-5-5"]).toBe(clock + 3_600_000);
    const out = await ladder.run(task("u2"));
    expect(out).toMatchObject({ kind: "ok", profile: "github-copilot" });
    expect(profiles()).toEqual(["github-copilot"]);
    const saved = await state.get<LadderState>(LADDER_STATE_KEY);
    expect(saved?.cooldownUntil["claude_code:claude-sonnet-5-5"]).toBe(clock + 3_600_000);
  });

  it("repairs when the state row is missing entirely", async () => {
    script = { claude_code: [{ code: 75 }] };
    await make().run(task());
    ledger.close();
    state.close();
    rmSync(dbPath);
    // fresh state db but ledger events preserved: re-append the fallback
    open();
    ledger.append({
      type: "PROVIDER_FALLBACK",
      at: new Date(clock).toISOString(),
      unitId: "u1",
      from: "claude_code",
      to: "github-copilot",
      reason: "x",
    });
    calls = [];
    await make().run(task("u2"));
    expect(profiles()).toEqual(["github-copilot"]);
  });

  it("takes the max of stored and ledger cooldowns", async () => {
    await state.set(LADDER_STATE_KEY, {
      activeTierIndex: 0,
      cooldownUntil: { claude_code: clock + 10_000_000 },
    });
    ledger.append({
      type: "PROVIDER_FALLBACK",
      at: new Date(clock).toISOString(),
      unitId: "u0",
      from: "claude_code",
      to: null,
      reason: "x",
    });
    ledger.append({
      type: "PROVIDER_FALLBACK",
      at: "not-a-date",
      unitId: "u0",
      from: "google",
      to: null,
      reason: "x",
    });
    const st = await make().status();
    expect(st.cooldownUntil).toEqual({ claude_code: clock + 10_000_000 });
  });

  it("does not fail over on plain exit 1", async () => {
    script = { claude_code: [{ code: 1, result: { exit_classification: "failed", error: "tests failing" } }] };
    const out = await make().run(task());
    expect(out).toMatchObject({ kind: "unit_failed", profile: "claude_code" });
    expect(profiles()).toEqual(["claude_code"]);
    expect(types()).toEqual([]);
  });

  it("uses one safe id for the result file and session of a real unit id", async () => {
    const unitId = "test:POST /api/admin/teams/{teamId}/2fa";
    const id = safeUnitId(unitId);
    const out = await make().run(task(unitId));
    expect(out).toMatchObject({ resultFile: join(dir, `${id}-claude_code.json`) });
    const args = calls[0]?.args ?? [];
    expect(args[args.indexOf("--session-id") + 1]).toBe(`cc-${id}-claude_code`);
  });

  it("puts the last 300 characters of stderr in a unit_failed reason", async () => {
    const stderr = `head-marker\n${"x".repeat(400)}\nthe real\ncause\n`;
    script = { claude_code: [{ code: 2, stderr }] };
    const out = await make().run(task());
    expect(out.kind).toBe("unit_failed");
    if (out.kind !== "unit_failed") return;
    expect(out.reason).toBe(`exit 2: head-marker | stderr: ${"x".repeat(285)} the real cause`);
  });

  const DENIED = { exit_classification: "permission_fail", error: "denied: grep authentication 401" };

  it("moves to the next tier on permission_fail, without a cooldown", async () => {
    script = { "github-copilot": [{ code: 1, result: DENIED }] };
    const ladder = make();
    const out = await ladder.run({ ...task(), kind: "test" });
    expect(out).toMatchObject({ kind: "ok", profile: "claude_code" });
    expect(profiles()).toEqual(["github-copilot", "claude_code"]);
    expect(types()).toEqual(["PROVIDER_FALLBACK"]);
    expect(ledger.list({ type: "PROVIDER_FALLBACK" })[0]?.event).toMatchObject({
      from: "github-copilot",
      to: "claude_code",
      reason: "exit 1: permission_fail",
    });
    // Neither the stored state nor the rebuild from the ledger cools the profile down.
    expect((await ladder.status()).cooldownUntil).toEqual({});
    calls = [];
    await make().run({ ...task("u2"), kind: "test" });
    expect(profiles()).toEqual(["github-copilot"]);
  });

  it("fails the unit on permission_fail at the last tier", async () => {
    const step = { code: 1, result: DENIED };
    script = { claude_code: [step], "github-copilot": [step], google: [step] };
    const out = await make().run(task());
    expect(out).toEqual({ kind: "unit_failed", profile: "google", reason: `exit 1: ${DENIED.error}` });
    expect(profiles()).toEqual(["claude_code", "github-copilot", "google"]);
    expect(types()).toEqual(["PROVIDER_FALLBACK", "PROVIDER_FALLBACK"]);
  });

  it("does not wrap back to an earlier tier when the last one is denied", async () => {
    script = { claude_code: [{ code: 75 }] };
    const ladder = make();
    await ladder.run(task());
    clock += 1;
    calls = [];
    script = { "github-copilot": [{ code: 75 }], google: [{ code: 1, result: DENIED }] };
    expect(await ladder.run(task("u2"))).toMatchObject({ kind: "unit_failed", profile: "google" });
    expect(profiles()).toEqual(["github-copilot", "google"]);
  });

  it("fails a pinned task on permission_fail", async () => {
    script = { claude_code: [{ code: 1, result: DENIED }] };
    const out = await make().run({ ...task(), only: "claude_code" });
    expect(out).toMatchObject({ kind: "unit_failed", profile: "claude_code" });
    expect(types()).toEqual([]);
  });

  it("resumes on the cooling tiers' time when the tiers after a denied one are exhausted", async () => {
    script = {
      claude_code: [{ code: 1, result: DENIED }],
      "github-copilot": [{ code: 75 }],
      google: [{ code: 75 }],
    };
    expect(await make().run(task())).toEqual({ kind: "paused", resumeAt: clock + 3_600_000 });
  });

  it("does not fail over on plain 143", async () => {
    script = { claude_code: [{ code: 143, result: { exit_classification: "cancelled", error: "SIGTERM" } }] };
    const out = await make().run(task());
    expect(out).toMatchObject({ kind: "unit_failed", profile: "claude_code" });
    expect(profiles()).toEqual(["claude_code"]);
    expect(types()).toEqual([]);
  });

  it("fails over on 143 with the retry text", async () => {
    script = {
      claude_code: [
        { code: 143, result: { error: "cancelled while the provider was being retried" } },
      ],
    };
    const out = await make().run(task());
    expect(out).toMatchObject({ kind: "ok", profile: "github-copilot" });
    expect(types()).toEqual(["PROVIDER_FALLBACK"]);
  });

  it("adds NEEDS_YOU with the tier's sign-in step on auth failure", async () => {
    script = {
      claude_code: [{ code: 1, stderr: "no provider is configured" }],
      "github-copilot": [{ code: 1, result: { error: "401 Unauthorized" } }],
      google: [{ code: 1, stderr: "no API key found" }],
    };
    const out = await make().run(task());
    expect(out.kind).toBe("paused");
    const needs = ledger
      .list({ type: "NEEDS_YOU" })
      .map((e) => (e.event.type === "NEEDS_YOU" ? e.event.reason : ""));
    expect(needs[0]).toContain("claude auth login");
    expect(needs[1]).toContain("tirion auth login github-copilot");
    expect(needs[2]).toContain("export GEMINI_API_KEY");
    // fallback is appended before the NEEDS_YOU for the same tier
    expect(types().slice(0, 2)).toEqual(["PROVIDER_FALLBACK", "NEEDS_YOU"]);
  });

  it("falls back and asks for sign-in when the Claude plan is unavailable", async () => {
    const stderr = "error: This Claude plan is unavailable. Check the session's provider and try again.";
    script = { claude_code: [{ code: 1, stderr }] };
    const out = await make().run(task());
    expect(out).toMatchObject({ kind: "ok", profile: "github-copilot" });
    expect(types()).toEqual(["PROVIDER_FALLBACK", "NEEDS_YOU"]);
    expect(ledger.list({ type: "PROVIDER_FALLBACK" })[0]?.event).toMatchObject({ from: "claude_code" });
    expect(ledger.list({ type: "NEEDS_YOU" })[0]?.event).toMatchObject({
      reason: "Sign in again: claude auth login",
    });
  });

  it("uses a generic sign-in step for unknown profiles", async () => {
    const tiers = [{ profile: "custom", model: "m" }];
    script = { custom: [{ code: 1, stderr: "not signed in" }] };
    const ladder = createLadder({ ledger, state, now: () => clock, spawnTirion, tiers });
    expect((await ladder.run(task())).kind).toBe("paused");
    const needs = ledger.list({ type: "NEEDS_YOU" })[0]?.event;
    expect(needs).toMatchObject({ reason: "Sign in again: check credentials for custom" });
    expect(ledger.list({ type: "PROVIDER_FALLBACK" })[0]?.event).toMatchObject({ to: null });
  });

  it("pauses once per exhaustion window with zero spawns on repeat", async () => {
    script = {
      claude_code: [{ code: 1, result: { error: "429" } }],
      "github-copilot": [{ code: 75 }],
      google: [{ code: 1, result: { exit_classification: "quota_exceeded" } }],
    };
    const ladder = make();
    const out = await ladder.run(task());
    expect(out).toEqual({ kind: "paused", resumeAt: clock + 3_600_000 });
    expect(calls).toHaveLength(3);
    expect(types().filter((t) => t === "ESCALATED_PROVIDER_EXHAUSTED")).toHaveLength(1);
    expect(types().filter((t) => t === "NEEDS_YOU")).toHaveLength(1);
    const n = ledger.list().length;

    clock += 60_000;
    expect(await ladder.run(task("u2"))).toEqual({ kind: "paused", resumeAt: out.kind === "paused" ? out.resumeAt : 0 });
    expect(await make().run(task("u3"))).toMatchObject({ kind: "paused" });
    expect(calls).toHaveLength(3);
    expect(ledger.list()).toHaveLength(n);
    expect((await ladder.status()).exhaustedWindow).toBe(clock - 60_000 + 3_600_000);
  });

  it("does not duplicate the escalation if state was lost after the ledger write", async () => {
    script = {
      claude_code: [{ code: 75 }],
      "github-copilot": [{ code: 75 }],
      google: [{ code: 75 }],
    };
    await make().run(task());
    const n = ledger.list().length;
    const saved = await state.get<LadderState>(LADDER_STATE_KEY);
    await state.set(LADDER_STATE_KEY, { ...saved, exhaustedWindow: undefined });
    expect((await make().run(task("u2"))).kind).toBe("paused");
    expect(ledger.list()).toHaveLength(n);
  });

  it("returns to tier 1 after the cooldown passes", async () => {
    script = { claude_code: [{ code: 75 }] };
    const ladder = make();
    await ladder.run(task());
    expect(profiles()).toEqual(["claude_code", "github-copilot"]);

    clock += 3_599_999;
    calls = [];
    await ladder.run(task("u2"));
    expect(profiles()).toEqual(["github-copilot"]);

    clock += 1;
    calls = [];
    const out = await ladder.run(task("u3"));
    expect(out).toMatchObject({ kind: "ok", profile: "claude_code" });
    expect(profiles()).toEqual(["claude_code"]);
    expect((await ladder.status()).activeTierIndex).toBe(0);
  });

  it("starts a new exhaustion window after recovery and re-exhaustion", async () => {
    script = {
      claude_code: [{ code: 75 }, { code: 75 }],
      "github-copilot": [{ code: 75 }, { code: 75 }],
      google: [{ code: 75 }, { code: 75 }],
    };
    const ladder = make();
    await ladder.run(task());
    clock += 4_000_000;
    await ladder.run(task("u2"));
    expect(types().filter((t) => t === "ESCALATED_PROVIDER_EXHAUSTED")).toHaveLength(2);
  });

  it("tolerates a missing or invalid result file", async () => {
    script = { claude_code: [{ code: 1 }] };
    expect(await make().run(task())).toMatchObject({ kind: "unit_failed" });
    writeFileSync(join(dir, `${U1}-claude_code.json`), "not json");
    script = { claude_code: [{ code: 1 }] };
    expect(await make().run(task())).toMatchObject({ kind: "unit_failed" });
    writeFileSync(join(dir, `${U1}-claude_code.json`), "42");
    script = { claude_code: [{ code: 1 }] };
    expect(await make().run(task())).toMatchObject({ kind: "unit_failed" });
  });

  it("prefers the spawn's resultFile and an injected readResult", async () => {
    const ladder = createLadder({
      ledger,
      state,
      now: () => clock,
      spawnTirion: async () => ({ code: 1, stderr: "", resultFile: "/elsewhere.json" }),
      readResult: (p) => (p === "/elsewhere.json" ? { exit_classification: "rate_limited" } : undefined),
      tiers: [
        { profile: "a", model: "m" },
        { profile: "b", model: "m" },
      ],
    });
    // both tiers return rate_limited -> exhausted
    expect((await ladder.run(task())).kind).toBe("paused");
    expect(ledger.list({ type: "PROVIDER_FALLBACK" })).toHaveLength(2);
  });
});

describe("ladder options", () => {
  let dir: string;
  let ledger: Ledger;
  let state: State;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-ladder-opt-"));
    ledger = openLedger(join(dir, "l.db"));
    state = openState(join(dir, "l.db"));
  });
  afterEach(() => {
    state.close();
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Runs one unit on an override order and returns what each spawn was given. */
  async function spawned(task: { kind?: "test" | "fix"; only?: string }, hooksConfig?: string) {
    const calls: { args: string[]; env: Record<string, string> }[] = [];
    const ladder = createLadder({
      ledger,
      state,
      tiers: parseTiers("ollama:qwen3.5:9b"),
      ...(hooksConfig !== undefined ? { hooksConfig } : {}),
      spawnTirion: async (args, env) => {
        calls.push({ args, env });
        return { code: 0, stderr: "", resultFile: "" };
      },
    });
    await ladder.run({ unitId: "u", prompt: "p", cwd: "/w", timeoutSec: 1, resultDir: dir, ...task });
    return calls;
  }

  it.each(["test", "fix"] as const)("uses the override order for %s units", async (kind) => {
    const [call] = await spawned({ kind });
    expect(call?.env).toEqual({ TIRION_BUILD_PROVIDER_PROFILE: "ollama", TIRION_BUILD_BASE_MODEL: "qwen3.5:9b" });
    expect(call?.args).not.toContain("--hooks-config");
  });

  it("still runs a pinned profile the override leaves out", async () => {
    const [call] = await spawned({ only: "claude_code" });
    expect(call?.env.TIRION_BUILD_PROVIDER_PROFILE).toBe("claude_code");
  });

  it("passes the hooks file to every launch", async () => {
    const [call] = await spawned({}, "/run dir/crosscheck-hooks.json");
    expect(call?.args.slice(-2)).toEqual(["--hooks-config", "/run dir/crosscheck-hooks.json"]);
  });
});

describe("spawnTirionProcess", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-spawn-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const script = (body: string): string => {
    const p = join(dir, "fake-tirion");
    writeFileSync(p, `#!/bin/sh\n${body}\n`);
    chmodSync(p, 0o755);
    return p;
  };

  it("captures exit code, stderr, env and the result file path", async () => {
    const cmd = script('echo "profile=$TIRION_BUILD_PROVIDER_PROFILE" >&2; exit 75');
    const out = await spawnTirionProcess(
      ["--result-file", "/tmp/r.json"],
      { TIRION_BUILD_PROVIDER_PROFILE: "google" },
      cmd,
    );
    expect(out.code).toBe(75);
    expect(out.stderr).toContain("profile=google");
    expect(out.resultFile).toBe("/tmp/r.json");
  });

  it("passes only the allowlisted env to the child, never host tokens", async () => {
    vi.stubEnv("GITHUB_TOKEN", "gh-host-token");
    vi.stubEnv("GH_TOKEN", "gh-cli-token");
    vi.stubEnv("SONAR_TOKEN", "sonar-host-token");
    vi.stubEnv("GEMINI_API_KEY", "gemini-fake");
    vi.stubEnv("USER", "cc-user");
    vi.stubEnv("LOGNAME", "cc-logname");
    vi.stubEnv("TMPDIR", tmpdir());
    try {
      const out = await spawnTirionProcess(
        [],
        { TIRION_BUILD_BASE_MODEL: "m", GITHUB_TOKEN: "gh-call-token" },
        script("env >&2"),
      );
      expect(out.code).toBe(0);
      expect(out.stderr).not.toMatch(/GITHUB_TOKEN|GH_TOKEN|SONAR_TOKEN/);
      expect(out.stderr).toContain("TIRION_BUILD_BASE_MODEL=m\n");
      expect(out.stderr).toContain("GEMINI_API_KEY=gemini-fake\n");
      expect(out.stderr).toContain(`PATH=${process.env["PATH"]}\n`);
      expect(out.stderr).toContain(`HOME=${process.env["HOME"]}\n`);
      expect(out.stderr).toContain("USER=cc-user\n");
      expect(out.stderr).toContain("LOGNAME=cc-logname\n");
      expect(out.stderr).toContain(`TMPDIR=${process.env["TMPDIR"]}\n`);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("maps a signal death to 143 and a missing flag to an empty result file", async () => {
    const cmd = script("kill -TERM $$");
    const out = await spawnTirionProcess([], {}, cmd);
    expect(out.code).toBe(143);
    expect(out.resultFile).toBe("");
  });

  it("rejects when the binary cannot be spawned", async () => {
    await expect(spawnTirionProcess([], {}, join(dir, "missing"))).rejects.toThrow();
  });
});

describe("usageOf", () => {
  it("reads a full usage.turn, with dollars from micros", () => {
    const usage = {
      turn: { input_tokens: 118115, output_tokens: 5561, cached_input_tokens: 100000, estimated_usd_micros: 160000 },
      session: { input_tokens: 999999, output_tokens: 999999 },
    };
    expect(usageOf({ usage })).toEqual({
      inputTokens: 118115,
      outputTokens: 5561,
      totalTokens: 123676,
      cachedInputTokens: 100000,
      usd: 0.16,
    });
  });

  it("keeps a partial usage and leaves the missing parts out", () => {
    expect(usageOf({ usage: { turn: { output_tokens: 7 } } })).toEqual({
      inputTokens: 0,
      outputTokens: 7,
      totalTokens: 7,
    });
  });

  it("ignores null fields, and is undefined without tokens", () => {
    const turn = { input_tokens: 5, output_tokens: null, cached_input_tokens: null, estimated_usd_micros: null };
    expect(usageOf({ usage: { turn } })).toEqual({ inputTokens: 5, outputTokens: 0, totalTokens: 5 });
    expect(usageOf({ usage: { turn: { input_tokens: null, output_tokens: null, estimated_usd_micros: 5 } } })).toBeUndefined();
  });

  it.each<[string, unknown]>([
    ["a string turn", { turn: "x" }],
    ["a null turn", { turn: null }],
    ["a string usage", "x"],
    ["negative and non-finite numbers", { turn: { input_tokens: -1, output_tokens: Number.POSITIVE_INFINITY } }],
    ["numbers as strings", { turn: { input_tokens: "5", output_tokens: "6" } }],
    ["no turn", { session: { input_tokens: 5, output_tokens: 6 } }],
  ])("is undefined for %s", (_name, usage) => {
    expect(usageOf({ usage })).toBeUndefined();
  });

  it("is undefined for an absent usage or result", () => {
    expect(usageOf({})).toBeUndefined();
    expect(usageOf(undefined)).toBeUndefined();
  });
});

describe("ladder spend", () => {
  let dir: string;
  let ledger: Ledger;
  let state: State;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-ladder-spend-"));
    ledger = openLedger(join(dir, "run.db"));
    state = openState(join(dir, "run.db"));
  });
  afterEach(() => {
    ledger.close();
    state.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const turn = { input_tokens: 100, output_tokens: 20, cached_input_tokens: 60, estimated_usd_micros: 2500 };
  const task = { unitId: "u1", prompt: "p", cwd: "/work", timeoutSec: 60, resultDir: "" };
  const make = (code: number, result: TirionResultFile | undefined, over: Partial<LadderOptions> = {}) =>
    createLadder({
      ledger,
      state,
      now: () => Date.parse("2026-12-19T00:00:00.000Z"),
      spawnTirion: async () => ({ code, stderr: "", resultFile: "r.json" }),
      readResult: () => result,
      ...over,
    });
  const spends = () => ledger.list({ type: "SPEND_RECORDED" }).map((e) => e.event);

  it("records the session's spend on success", async () => {
    const out = await make(0, { usage: { turn } }).run({ ...task, kind: "fix" });
    expect(out.kind).toBe("ok");
    expect(spends()).toEqual([
      {
        type: "SPEND_RECORDED",
        at: "2026-12-19T00:00:00.000Z",
        unitId: "u1",
        profile: "claude_code",
        model: "claude-sonnet-5-5",
        usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120, cachedInputTokens: 60, usd: 0.0025 },
      },
    ]);
  });

  it("records it for a failed exit too, and the outcome is unchanged", async () => {
    const out = await make(2, { usage: { turn } }).run({ ...task, kind: "fix" });
    expect(out).toMatchObject({ kind: "unit_failed", profile: "claude_code" });
    expect(spends()).toHaveLength(1);
  });

  it("records nothing without usage", async () => {
    expect((await make(0, { final_text: "x" }).run(task)).kind).toBe("ok");
    expect((await make(0, undefined).run(task)).kind).toBe("ok");
    expect(spends()).toEqual([]);
  });

  it("still returns its normal outcome when appending the spend throws", async () => {
    const failing: Ledger = {
      ...ledger,
      append(event) {
        if (event.type === "SPEND_RECORDED") throw new Error("disk full");
        return ledger.append(event);
      },
    };
    const out = await make(0, { usage: { turn }, final_text: "done" }, { ledger: failing }).run(task);
    expect(out).toMatchObject({ kind: "ok", finalText: "done" });
    expect(spends()).toEqual([]);
  });
});

describe("spendOf", () => {
  const at = "2026-12-19T00:00:00.000Z";
  const entry = (model: string, usage: SessionUsage, seq: number): LedgerEntry => ({
    seq,
    prev_hash: "",
    hash: "",
    event: { type: "SPEND_RECORDED", at, unitId: "u", profile: "p", model, usage },
  });

  it("is zero without sessions, and ignores other events", () => {
    const other: LedgerEntry = { seq: 0, prev_hash: "", hash: "", event: { type: "NEEDS_YOU", at, unitId: "u", reason: "r" } };
    expect(spendOf([])).toMatchObject({ inputTokens: 0, outputTokens: 0, totalTokens: 0, usd: 0 });
    expect(spendOf([other])).toMatchObject({ totalTokens: 0, usd: 0 });
  });

  it("adds sessions up, using Tirion's dollars when it has them and 0 for an unlisted model without", () => {
    const spend = spendOf([
      entry("unlisted-model", { inputTokens: 100, outputTokens: 10, totalTokens: 110, usd: 0.5 }, 0),
      entry("unlisted-model", { inputTokens: 40, outputTokens: 5, totalTokens: 45, cachedInputTokens: 30 }, 1),
      entry("unlisted-model", { inputTokens: 1, outputTokens: 1, totalTokens: 2, usd: 0.25 }, 2),
    ]);
    expect(spend).toMatchObject({ inputTokens: 141, outputTokens: 16, totalTokens: 157, usd: 0.75 });
  });
});
