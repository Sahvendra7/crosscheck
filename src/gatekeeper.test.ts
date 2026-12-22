import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSonarClient,
  fetchSonarPrIssues,
  fetchSonarPrMeasures,
  waitForGate,
  type SonarClient,
} from "./gatekeeper.js";
import { openLedger, type Ledger } from "./ledger.js";

const KEY = "Sahvendra7_umami";
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);

function fakeClock(start = Date.parse("2026-01-01T00:00:00.000Z")) {
  let t = start;
  return {
    now: () => new Date(t),
    sleep: async (ms: number) => {
      t += ms;
    },
  };
}

const listBody = (sha: string | undefined, key = "7") => ({
  pullRequests: [{ key: "3", commit: { sha: "c".repeat(40) } }, { key, ...(sha ? { commit: { sha } } : {}) }],
});

describe("gatekeeper", () => {
  let dir: string;
  let ledger: Ledger;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-gate-"));
    ledger = openLedger(join(dir, "ledger.db"));
  });
  afterEach(() => {
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("ignores a stale sha, then accepts the fresh one and records the verdict", async () => {
    const clock = fakeClock();
    let listCalls = 0;
    const calls: string[] = [];
    const sonar: SonarClient = async (path) => {
      calls.push(path);
      if (path.startsWith("/api/project_pull_requests/list")) {
        listCalls++;
        // Stale for the first two reads, fresh afterwards.
        return listBody(listCalls <= 2 ? OLD : NEW);
      }
      if (path.startsWith("/api/qualitygates/project_status")) {
        return { projectStatus: { status: "OK", conditions: [{ status: "OK", metricKey: "new_violations" }] } };
      }
      throw new Error(`unexpected ${path}`);
    };
    const receipt = await waitForGate({
      sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger,
    });
    expect(receipt).toMatchObject({ pr: 7, headSha: NEW, analyzedSha: NEW, status: "OK" });
    expect(receipt.conditions).toEqual([{ status: "OK", metricKey: "new_violations" }]);
    expect(receipt.issues).toBeUndefined();
    // No verdict was read while the stale sha was reported.
    expect(calls.findIndex((c) => c.includes("project_status"))).toBeGreaterThanOrEqual(2);
    expect(calls).toContain(`/api/project_pull_requests/list?project=${KEY}`);
    expect(calls).toContain(`/api/qualitygates/project_status?projectKey=${KEY}&pullRequest=7`);
    const verdicts = ledger.list({ type: "GATE_VERDICT" });
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]?.event).toMatchObject({ pr: 7, headSha: NEW, analyzedSha: NEW, status: "OK" });
  });

  it("returns an ERROR verdict with its conditions and the new issues", async () => {
    const clock = fakeClock();
    const sonar: SonarClient = async (path) => {
      if (path.startsWith("/api/project_pull_requests/list")) return listBody(NEW);
      if (path.startsWith("/api/qualitygates/project_status")) {
        return {
          projectStatus: {
            status: "ERROR",
            conditions: [
              { status: "ERROR", metricKey: "new_security_hotspots_reviewed", comparator: "LT", errorThreshold: "100", actualValue: "0" },
              { status: "OK", metricKey: "new_coverage" },
              "junk",
            ],
          },
        };
      }
      return { issues: [{ rule: "ts:S1", severity: "MAJOR", type: "BUG", message: "m", component: "k:src/a.ts", line: 4 }] };
    };
    const receipt = await waitForGate({
      sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger,
    });
    expect(receipt.status).toBe("ERROR");
    expect(receipt.conditions).toEqual([
      { status: "ERROR", metricKey: "new_security_hotspots_reviewed", comparator: "LT", errorThreshold: "100", actualValue: "0" },
      { status: "OK", metricKey: "new_coverage" },
    ]);
    expect(receipt.issues).toHaveLength(1);
    expect(ledger.list({ type: "GATE_VERDICT" })[0]?.event).toMatchObject({ status: "ERROR" });
  });

  it("keeps the verdict when the issue lookup fails and maps unknown statuses to NONE", async () => {
    const clock = fakeClock();
    const sonar: SonarClient = async (path) => {
      if (path.startsWith("/api/project_pull_requests/list")) return listBody(NEW);
      if (path.startsWith("/api/qualitygates/project_status")) return { projectStatus: { status: "WARN" } };
      throw new Error("issues down");
    };
    const warn = await waitForGate({ sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger });
    expect(warn).toMatchObject({ status: "WARN", conditions: [] });
    expect(warn.issues).toBeUndefined();

    const none: SonarClient = async (path) =>
      path.startsWith("/api/project_pull_requests/list") ? listBody(NEW) : { nothing: true };
    const r = await waitForGate({ sonar: none, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger });
    expect(r.status).toBe("NONE");
  });

  it("polls again when the analyzed commit moves while the verdict is read", async () => {
    const clock = fakeClock();
    let listCalls = 0;
    const sonar: SonarClient = async (path) => {
      if (path.startsWith("/api/project_pull_requests/list")) {
        listCalls++;
        // 1st read matches, re-check (2nd) shows a newer push, then it matches again.
        return listBody(listCalls === 2 ? OLD : NEW);
      }
      return { projectStatus: { status: "OK" } };
    };
    const receipt = await waitForGate({ sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger });
    expect(receipt.status).toBe("OK");
    expect(listCalls).toBe(4);
    expect(ledger.list({ type: "GATE_VERDICT" })).toHaveLength(1);
  });

  it("times out with NEEDS_YOU and never an OK verdict", async () => {
    const clock = fakeClock();
    const sleep = vi.fn(clock.sleep);
    const sonar: SonarClient = async () => listBody(OLD);
    const receipt = await waitForGate({
      sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep, ledger,
      pollMs: 1000, timeoutMs: 3000, unitId: "fix:rule-1",
    });
    expect(receipt).toMatchObject({ pr: 7, headSha: NEW, analyzedSha: "", status: "TIMEOUT", conditions: [] });
    expect(sleep).toHaveBeenCalledTimes(3);
    expect(ledger.list({ type: "GATE_VERDICT" })).toEqual([]);
    const needs = ledger.list({ type: "NEEDS_YOU" });
    expect(needs).toHaveLength(1);
    const ev = needs[0]?.event as { unitId: string; reason: string };
    expect(ev.unitId).toBe("fix:rule-1");
    expect(ev.reason).toContain("PR #7");
    expect(ev.reason).toContain(NEW);
  });

  it("times out when the PR is never listed or sonar keeps failing, with a default unit id", async () => {
    const clock = fakeClock();
    await waitForGate({
      sonar: async () => ({ pullRequests: [{ key: "9", commit: { sha: NEW } }] }),
      projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger, pollMs: 500, timeoutMs: 1000,
    });
    await waitForGate({
      sonar: async () => {
        throw new Error("boom");
      },
      projectKey: KEY, pr: 8, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger, pollMs: 500, timeoutMs: 1000,
    });
    await waitForGate({
      sonar: async () => "not an object",
      projectKey: KEY, pr: 9, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger, pollMs: 500, timeoutMs: 500,
    });
    const events = ledger.list({ type: "NEEDS_YOU" }).map((e) => e.event as { unitId: string; reason: string });
    expect(events.map((e) => e.unitId)).toEqual(["pr-7", "pr-8", "pr-9"]);
    expect(events[0]?.reason).toContain("PR not analyzed yet");
    expect(events[1]?.reason).toContain("boom");
    expect(ledger.list({ type: "GATE_VERDICT" })).toEqual([]);
  });

  it("returns CONFLICT at once, with NEEDS_YOU and no verdict", async () => {
    const clock = fakeClock();
    const sleep = vi.fn(clock.sleep);
    const sonar = vi.fn(async () => listBody(NEW));
    const receipt = await waitForGate({
      sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep, ledger,
      unitId: "test:r1", isConflicting: async () => true,
    });
    expect(receipt).toEqual({
      pr: 7, headSha: NEW, analyzedSha: "", status: "CONFLICT", conditions: [], at: "2026-01-01T00:00:00.000Z",
    });
    expect(sleep).not.toHaveBeenCalled();
    expect(sonar).not.toHaveBeenCalled();
    expect(ledger.list({ type: "GATE_VERDICT" })).toEqual([]);
    expect(ledger.list({ type: "NEEDS_YOU" }).map((e) => e.event)).toEqual([
      expect.objectContaining({
        unitId: "test:r1",
        reason: `PR #7 at ${NEW} conflicts with master; Sonar will not analyze it`,
      }),
    ]);
  });

  it("ignores a failing conflict check for that poll only", async () => {
    const clock = fakeClock();
    const isConflicting = vi.fn(async () => {
      throw new Error("gh down");
    });
    const sonar: SonarClient = async (path) =>
      path.startsWith("/api/project_pull_requests/list") ? listBody(NEW) : { projectStatus: { status: "OK" } };
    const ok = await waitForGate({
      sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger, isConflicting,
    });
    expect(ok.status).toBe("OK");

    const timedOut = await waitForGate({
      sonar: async () => listBody(OLD), projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep,
      ledger, isConflicting, pollMs: 500, timeoutMs: 1000,
    });
    expect(timedOut.status).toBe("TIMEOUT");
    expect(isConflicting).toHaveBeenCalledTimes(4);
  });

  it("maps issues, tolerating missing fields", async () => {
    let seen = "";
    const sonar: SonarClient = async (path) => {
      if (path.startsWith("/api/hotspots")) return {};
      seen = path;
      return {
        issues: [
          { rule: "typescript:S3776", severity: "CRITICAL", type: "CODE_SMELL", message: "too complex", component: `${KEY}:src/x.ts`, line: 12, extra: 1 },
          { rule: "r2" },
          null,
        ],
      };
    };
    const issues = await fetchSonarPrIssues(sonar, KEY, 7);
    expect(seen).toBe(`/api/issues/search?componentKeys=${KEY}&pullRequest=7&resolved=false&ps=100`);
    expect(issues).toEqual([
      { rule: "typescript:S3776", severity: "CRITICAL", type: "CODE_SMELL", message: "too complex", component: "src/x.ts", line: 12 },
      { rule: "r2", severity: "", type: "", message: "", component: "", line: null },
    ]);
    expect(await fetchSonarPrIssues(async () => ({}), KEY, 7)).toEqual([]);
  });

  const bothEndpoints =
    (down: string[] = [], seen: string[] = []): SonarClient =>
    async (path) => {
      seen.push(path);
      if (down.some((part) => path.includes(part))) throw new Error(`${part(path)} down`);
      return path.startsWith("/api/hotspots")
        ? {
            hotspots: [
              { ruleKey: "ts:S5852", vulnerabilityProbability: "MEDIUM", component: `${KEY}:src/lib/h.ts`, line: 3, message: "slow regex" },
            ],
          }
        : { issues: [{ rule: "ts:S1", severity: "MAJOR", type: "BUG", message: "m", component: `${KEY}:src/a.ts`, line: 4 }] };
    };
  const part = (path: string): string => (path.startsWith("/api/hotspots") ? "hotspots" : "issues");
  const ISSUE = { rule: "ts:S1", severity: "MAJOR", type: "BUG", message: "m", component: "src/a.ts", line: 4 };
  const HOTSPOT = {
    rule: "ts:S5852", severity: "MEDIUM", type: "SECURITY_HOTSPOT", message: "slow regex", component: "src/lib/h.ts", line: 3,
  };

  it("merges issues and unreviewed hotspots with repo-relative paths", async () => {
    const seen: string[] = [];
    expect(await fetchSonarPrIssues(bothEndpoints([], seen), KEY, 7)).toEqual([ISSUE, HOTSPOT]);
    expect(seen).toContain(`/api/hotspots/search?projectKey=${KEY}&pullRequest=7&status=TO_REVIEW&ps=100`);
  });

  it("keeps one endpoint's results when the other fails, and throws only when both do", async () => {
    expect(await fetchSonarPrIssues(bothEndpoints(["/api/hotspots"]), KEY, 7)).toEqual([ISSUE]);
    expect(await fetchSonarPrIssues(bothEndpoints(["/api/issues"]), KEY, 7)).toEqual([HOTSPOT]);
    await expect(fetchSonarPrIssues(bothEndpoints(["/api/"]), KEY, 7)).rejects.toThrow("issues down");
  });

  describe("measures", () => {
    const MEASURES_PATH = "/api/measures/component";
    const measuresBody = {
      component: {
        key: KEY,
        measures: [
          { metric: "new_security_hotspots", periods: [{ index: 1, value: "0", bestValue: true }] },
          { metric: "new_security_rating", periods: [{ index: 1, value: "1.0", bestValue: true }] },
        ],
        pullRequest: "7",
      },
    };
    /** A Sonar whose gate is `status` on NEW; `measures` answers the measures path. */
    const gateSonar = (status: string, measures: () => Promise<unknown>, paths: string[] = []): SonarClient => async (path) => {
      paths.push(path);
      if (path.startsWith("/api/project_pull_requests/list")) return listBody(NEW);
      if (path.startsWith("/api/qualitygates/project_status")) return { projectStatus: { status, conditions: [] } };
      if (path.startsWith(MEASURES_PATH)) return measures();
      return {};
    };
    const wait = (sonar: SonarClient) => {
      const clock = fakeClock();
      return waitForGate({ sonar, projectKey: KEY, pr: 7, headSha: NEW, now: clock.now, sleep: clock.sleep, ledger });
    };
    const verdicts = () => ledger.list({ type: "GATE_VERDICT" }).map((e) => e.event);

    it("attaches the measures to the receipt and the verdict of an OK gate", async () => {
      const paths: string[] = [];
      const receipt = await wait(gateSonar("OK", async () => measuresBody, paths));
      const expected = { new_security_hotspots: "0", new_security_rating: "1.0" };
      expect(receipt).toMatchObject({ status: "OK", measures: expected });
      expect(verdicts()).toEqual([expect.objectContaining({ status: "OK", analyzedSha: NEW, measures: expected })]);
      expect(paths).toContain(
        `${MEASURES_PATH}?component=${KEY}&pullRequest=7&metricKeys=new_coverage,new_security_rating,new_reliability_rating,new_maintainability_rating,new_security_hotspots`,
      );
    });

    it("reads period, plain value and skips unrequested or valueless metrics", async () => {
      const sonar: SonarClient = async () => ({
        component: {
          measures: [
            { metric: "new_coverage", period: { value: "88.5" } },
            { metric: "new_reliability_rating", value: "2.0" },
            { metric: "new_maintainability_rating", periods: [] },
            { metric: "ncloc", value: "100" },
            { metric: "new_security_rating", periods: [{ value: 1 }] },
          ],
        },
      });
      expect(await fetchSonarPrMeasures(sonar, KEY, 7)).toEqual({ new_coverage: "88.5", new_reliability_rating: "2.0" });
      expect(await fetchSonarPrMeasures(async () => "nope", KEY, 7)).toEqual({});
    });

    it("leaves the field out when the measures are empty", async () => {
      const receipt = await wait(gateSonar("OK", async () => ({ component: { measures: [] } })));
      expect(receipt.status).toBe("OK");
      expect(receipt).not.toHaveProperty("measures");
      expect(verdicts()[0]).not.toHaveProperty("measures");
    });

    it("still returns an OK receipt and one OK verdict when the request fails with HTTP 500", async () => {
      const client = createSonarClient("https://sonar.test", async (url) =>
        String(url).includes(MEASURES_PATH)
          ? new Response("boom", { status: 500 })
          : Response.json(String(url).includes("project_pull_requests") ? listBody(NEW) : { projectStatus: { status: "OK" } }),
      );
      const receipt = await wait(client);
      expect(receipt.status).toBe("OK");
      expect(receipt).not.toHaveProperty("measures");
      expect(verdicts()).toEqual([expect.objectContaining({ status: "OK" })]);
      expect(verdicts()[0]).not.toHaveProperty("measures");
    });

    it("gives up after 10 seconds on a request that never answers", async () => {
      vi.useFakeTimers();
      try {
        const pending = wait(gateSonar("OK", () => new Promise(() => {})));
        await vi.advanceTimersByTimeAsync(9_999);
        expect(verdicts()).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        const receipt = await pending;
        expect(receipt.status).toBe("OK");
        expect(receipt).not.toHaveProperty("measures");
        expect(verdicts()).toEqual([expect.objectContaining({ status: "OK" })]);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("asks for no measures on an ERROR gate", async () => {
      const paths: string[] = [];
      const receipt = await wait(gateSonar("ERROR", async () => measuresBody, paths));
      expect(receipt.status).toBe("ERROR");
      expect(paths.some((p) => p.startsWith(MEASURES_PATH))).toBe(false);
      expect(receipt).not.toHaveProperty("measures");
    });
  });

  describe("createSonarClient", () => {
    it("fetches JSON from the configured base url", async () => {
      const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
      const client = createSonarClient("https://sonar.test/", fetchImpl as unknown as typeof fetch);
      expect(await client("/api/x?a=1")).toEqual({ ok: 1 });
      expect(fetchImpl).toHaveBeenCalledWith("https://sonar.test/api/x?a=1", expect.anything());
    });

    const ok = () => vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    const sentHeaders = async (token: string | undefined): Promise<unknown> => {
      const fetchImpl = ok();
      await createSonarClient(undefined, fetchImpl as unknown as typeof fetch, token)("/api/x");
      return fetchImpl.mock.calls[0]?.[1]?.headers;
    };

    it("sends a bearer token only when one is given", async () => {
      expect(await sentHeaders("t0k\n")).toEqual({ Accept: "application/json", Authorization: "Bearer t0k" });
      expect(await sentHeaders(undefined)).toEqual({ Accept: "application/json" });
      expect(await sentHeaders("")).toEqual({ Accept: "application/json" });
    });

    it("never repeats the token in an error", async () => {
      const leak = async () => {
        throw new Error("invalid header value: Bearer t0k");
      };
      await expect(createSonarClient(undefined, leak, "t0k")("/api/x")).rejects.toThrow(
        "sonar request /api/x failed: invalid header value: Bearer ***",
      );
      await expect(createSonarClient(undefined, leak)("/api/x")).rejects.toThrow("Bearer t0k");
      const denied = async () => new Response("", { status: 401 });
      await expect(createSonarClient(undefined, denied, "t0k")("/api/x")).rejects.toThrow(
        /^sonar request \/api\/x failed with status 401$/,
      );
    });

    it("throws on a non-2xx response", async () => {
      const fetchImpl = vi.fn(async () => new Response("no", { status: 503 }));
      const client = createSonarClient(undefined, fetchImpl as unknown as typeof fetch);
      await expect(client("/api/x")).rejects.toThrow(/503/);
      expect(fetchImpl).toHaveBeenCalledWith("https://sonarcloud.io/api/x", expect.anything());
    });
  });
});
