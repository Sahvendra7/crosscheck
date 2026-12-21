import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SonarReceipt } from "./gatekeeper.js";
import {
  assertForkOfUpstream,
  createGhClient,
  makeCertificate,
  mergeIfProven,
  openOrReuse,
  renderAttackReplayCard,
  type GitHubClient,
  type PrState,
} from "./integrator.js";
import { openLedger, type Ledger } from "./ledger.js";
import type { ExecResult } from "./patcher.js";
import { bundledTarget } from "./target.js";

const HEAD = "a".repeat(40);
const MOVED = "d".repeat(40);
const AT = new Date("2026-01-01T00:00:00.000Z");
const now = () => AT;

class FakeGh implements GitHubClient {
  pushes: string[] = [];
  created = 0;
  merges: { number: number; sha: string }[] = [];
  prs = new Map<number, PrState>();
  byHead = new Map<string, number>();

  async mergeState() {
    return "MERGEABLE" as const;
  }
  async push(branch: string) {
    this.pushes.push(branch);
  }
  async findOpenPr(head: string) {
    const n = this.byHead.get(head);
    const pr = n === undefined ? undefined : this.prs.get(n);
    return pr && pr.state === "OPEN" ? { number: pr.number, headSha: pr.headSha } : undefined;
  }
  async createPr({ head }: { head: string; base: string; title: string; body: string }) {
    this.created++;
    const pr: PrState = { number: 40 + this.created, headSha: HEAD, merged: false, state: "OPEN" };
    this.prs.set(pr.number, pr);
    this.byHead.set(head, pr.number);
    return { number: pr.number, headSha: pr.headSha };
  }
  async getPr(number: number) {
    const pr = this.prs.get(number);
    if (!pr) throw new Error("no such pr");
    return { ...pr };
  }
  async merge(number: number, { sha }: { sha: string }) {
    this.merges.push({ number, sha });
    const pr = this.prs.get(number);
    if (pr) {
      pr.merged = true;
      pr.state = "MERGED";
    }
    return { mergeSha: "m".repeat(40) };
  }
}

const receipt = (over: Partial<SonarReceipt> = {}): SonarReceipt => ({
  pr: 41,
  headSha: HEAD,
  analyzedSha: HEAD,
  status: "OK",
  conditions: [],
  at: AT.toISOString(),
  ...over,
});

const testRun = { command: "c", newTests: ["t"], verdict: "pass" as const };

describe("renderAttackReplayCard", () => {
  const path = "/api/websites/{websiteId}/goals/{goalId}";
  const rows = (card: string): string[] => card.split("\n").slice(4);

  it("shows each identity's scope, expectation, observation and verdict", () => {
    const card = renderAttackReplayCard({
      method: "delete",
      path,
      evidence: [
        { identity: "hostile", expect: "deny", status: 401, verdict: "pass" },
        { identity: "hostile-swap", status: 200, verdict: "breach", reason: "victim_mutated" },
        { identity: "collaborator", expect: "allow", status: 200, verdict: "pass" },
        { identity: "owner", expect: "allow", status: 400, verdict: "broken", reason: "owner_rejected_valid_request" },
      ],
    });
    expect(card.split("\n").slice(0, 4)).toEqual([
      `Rule: \`DELETE ${path}\``,
      "",
      "| Identity | Request Scope | Expected | Observed | Verdict |",
      "| --- | --- | --- | --- | --- |",
    ]);
    expect(rows(card)).toEqual([
      "| Owner | own website | allow | HTTP 400 | broken |",
      "| Collaborator | team website | allow | HTTP 200 | pass |",
      "| Hostile | victim's object | deny | HTTP 401 | pass |",
      "| Hostile / Parent-Swap | attacker's parent + victim's child | deny | HTTP 200, victim_mutated | breach |",
    ]);
  });

  it.each([
    ["victim_data_returned", "victim_data_returned"],
    ["scoped_noop", "unchanged"],
  ])("states the read-back outcome %s", (reason, shown) => {
    const evidence = [{ identity: "hostile-swap" as const, status: 200, verdict: "pass" as const, reason }];
    expect(renderAttackReplayCard({ method: "GET", path, evidence })).toContain(`| HTTP 200, ${shown} |`);
  });

  it("says which identities were not probed, and fills a missing expectation from the rule", () => {
    const card = renderAttackReplayCard({
      method: "GET",
      path: "/api/teams/{teamId}",
      evidence: [{ identity: "owner", status: 200, verdict: "pass" }],
      expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
    });
    expect(rows(card)).toEqual([
      "| Owner | own team | allow | HTTP 200 | pass |",
      "| Collaborator | — | — | not probed | — |",
      "| Hostile | — | — | not probed | — |",
    ]);
  });

  it("escapes pipes and newlines in cells", () => {
    const evidence = [{ identity: "owner" as const, status: 200, verdict: "a|b\r\nc\\" as "pass" }];
    const card = renderAttackReplayCard({ method: "GET", path: "/api/me", evidence });
    expect(rows(card)[0]).toBe("| Owner | own object | — | HTTP 200 | a\\|b c\\\\ |");
  });
});

describe("makeCertificate", () => {
  it("is ok for a passing test unit with no before verdict", () => {
    expect(makeCertificate({ unitId: "u", ruleId: "r", kind: "test", after: "pass", testRun })).toEqual({
      unitId: "u", ruleId: "r", kind: "test", after: "pass", lockedFiles: [], testRun, ok: true,
    });
  });
  it("is not ok when after is not a pass", () => {
    expect(makeCertificate({ unitId: "u", ruleId: "r", kind: "test", after: "breach", testRun }).ok).toBe(false);
    expect(makeCertificate({ unitId: "u", ruleId: "r", kind: "test", after: "broken", testRun }).ok).toBe(false);
  });
  it("needs a passing test run for a test unit, and refuses a failed one for any unit", () => {
    const failed = { ...testRun, verdict: "fail" as const };
    expect(makeCertificate({ unitId: "u", ruleId: "r", kind: "test", after: "pass" }).ok).toBe(false);
    expect(makeCertificate({ unitId: "u", ruleId: "r", kind: "test", after: "pass", testRun: failed }).ok).toBe(false);
    const fix = { unitId: "u", ruleId: "r", kind: "fix" as const, before: "breach" as const, after: "pass" as const };
    expect(makeCertificate({ ...fix, testRun: failed }).ok).toBe(false);
    expect(makeCertificate({ ...fix, testRun }).ok).toBe(true);
  });
  it("requires a fix to go from breach or broken to pass", () => {
    const files = [{ path: "a.test.ts", sha256: "x" }];
    const fix = (before?: "pass" | "breach" | "broken") =>
      makeCertificate({ unitId: "u", ruleId: "r", kind: "fix", ...(before ? { before } : {}), after: "pass", lockedFiles: files });
    expect(fix("breach").ok).toBe(true);
    expect(fix("broken").ok).toBe(true);
    expect(fix("pass").ok).toBe(false);
    expect(fix(undefined).ok).toBe(false);
    expect(fix("breach").lockedFiles).toEqual(files);
  });
});

describe("integrator", () => {
  let dir: string;
  let ledger: Ledger;
  let gh: FakeGh;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-integrator-"));
    ledger = openLedger(join(dir, "ledger.db"));
    gh = new FakeGh();
  });
  afterEach(() => {
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const open = () =>
    openOrReuse({ gh, ledger, unitId: "u1", branch: "cc/u1", title: "t", body: "b", now });
  const cert = (kind: "test" | "fix" = "test", after: "pass" | "breach" = "pass") =>
    makeCertificate({
      unitId: "u1",
      ruleId: "r1",
      kind,
      ...(kind === "fix" ? { before: "breach" as const } : {}),
      after,
      testRun,
    });

  describe("openOrReuse", () => {
    it("opens one PR and does not duplicate it or its ledger event on re-run", async () => {
      const first = await open();
      const second = await open();
      expect(second).toEqual(first);
      expect(first).toEqual({ number: 41, headSha: HEAD });
      expect(gh.created).toBe(1);
      expect(gh.pushes).toEqual(["cc/u1", "cc/u1"]);
      expect(ledger.list({ type: "PR_OPENED" })).toHaveLength(1);
    });

    it("records PR_OPENED for a reused PR the ledger has not seen, using the real clock by default", async () => {
      gh.prs.set(9, { number: 9, headSha: HEAD, merged: false, state: "OPEN" });
      gh.byHead.set("cc/u1", 9);
      const pr = await openOrReuse({ gh, ledger, unitId: "u1", branch: "cc/u1", title: "t", body: "b" });
      expect(pr.number).toBe(9);
      expect(gh.created).toBe(0);
      expect(ledger.list({ type: "PR_OPENED" })[0]?.event).toMatchObject({ unitId: "u1", number: 9, headSha: HEAD });
    });
  });

  describe("mergeIfProven", () => {
    const merge = (over: Partial<Parameters<typeof mergeIfProven>[0]> = {}) =>
      mergeIfProven({
        gh,
        ledger,
        unitId: "u1",
        pr: 41,
        certificate: cert(),
        receipt: receipt(),
        kind: "test",
        review: { headSha: HEAD, verdict: "approve", reasons: [] },
        now,
        ...over,
      });

    beforeEach(async () => {
      await open();
    });

    it("merges a proven test PR pinned to the verified sha, exactly once", async () => {
      const out = await merge();
      expect(out).toEqual({ kind: "merged", mergeSha: "m".repeat(40) });
      expect(gh.merges).toEqual([{ number: 41, sha: HEAD }]);
      expect(ledger.list({ type: "MERGED" })).toHaveLength(1);
      expect(ledger.list({ type: "MERGED" })[0]?.event).toMatchObject({ unitId: "u1", pr: 41, mergeSha: "m".repeat(40) });

      expect(await merge()).toEqual({ kind: "already_merged" });
      expect(gh.merges).toHaveLength(1);
      expect(ledger.list({ type: "MERGED" })).toHaveLength(1);
    });

    it("records the certificate before merging, once per decision", async () => {
      const seen: string[] = [];
      const inner = gh.merge.bind(gh);
      gh.merge = async (number, opts) => {
        seen.push(...ledger.list().map((e) => e.event.type));
        return inner(number, opts);
      };
      const certificate = cert();
      await merge({ certificate });
      expect(seen).toContain("CERTIFICATE");
      await merge({ certificate }); // already merged: nothing left to decide
      expect(ledger.list({ type: "CERTIFICATE" }).map((e) => e.event)).toEqual([
        { type: "CERTIFICATE", at: AT.toISOString(), unitId: "u1", pr: 41, headSha: HEAD, certificate },
      ]);
    });

    it("records the certificate of every refusal", async () => {
      const certificate = cert("test", "breach");
      await merge({ certificate });
      await merge({ certificate });
      const recorded = ledger.list({ type: "CERTIFICATE" }).map((e) => e.event);
      expect(recorded).toHaveLength(2);
      expect(recorded[0]).toMatchObject({ pr: 41, headSha: HEAD, certificate: { ok: false } });
      expect(ledger.list({ type: "MERGED" })).toEqual([]);
    });

    it("does nothing when the PR is already merged on GitHub", async () => {
      const pr = gh.prs.get(41) as PrState;
      pr.merged = true;
      pr.state = "MERGED";
      expect(await merge()).toEqual({ kind: "already_merged" });
      expect(gh.merges).toEqual([]);
      expect(ledger.list({ type: "MERGED" })).toEqual([]);
    });

    it.each([
      ["no review", undefined, "no reviewer approval for the gated head"],
      ["a review that holds", { headSha: HEAD, verdict: "hold" as const, reasons: ["weak"] }, "reviewer held: weak"],
      ["a hold without reasons", { headSha: HEAD, verdict: "hold" as const, reasons: [] }, "reviewer held: no reason given"],
      [
        "an approval of an older head",
        { headSha: MOVED, verdict: "approve" as const, reasons: [] },
        `review is for ${MOVED}, not gated head ${HEAD}`,
      ],
    ])("does not merge with %s", async (_name, review, reason) => {
      // Not through `merge`, which approves by default.
      const proofs = { gh, ledger, unitId: "u1", pr: 41, certificate: cert(), receipt: receipt(), kind: "test" as const, now };
      const out = await mergeIfProven({ ...proofs, ...(review ? { review } : {}) });
      expect(out).toEqual({ kind: "held", reasons: [reason] });
      expect(gh.merges).toEqual([]);
    });

    it("holds when the certificate is not ok", async () => {
      const out = await merge({ certificate: cert("test", "breach") });
      expect(out).toEqual({ kind: "held", reasons: ["differential auth certificate is not ok"] });
      expect(gh.merges).toEqual([]);
      expect(ledger.list({ type: "NEEDS_YOU" })).toEqual([]); // only held fixes escalate
    });

    it("refuses a test certificate without a passing test run, even one marked ok", async () => {
      const { testRun: _dropped, ...bare } = cert();
      const out = await merge({ certificate: bare });
      expect(out).toEqual({ kind: "held", reasons: ["certificate has no passing test run"] });
      expect(gh.merges).toEqual([]);
    });

    it("holds when the gate is not OK, for every non-OK status", async () => {
      for (const status of ["ERROR", "WARN", "NONE", "TIMEOUT", "CONFLICT"] as const) {
        const out = await merge({ receipt: receipt({ status }) });
        expect(out).toEqual({ kind: "held", reasons: [`Sonar quality gate status is ${status}, not OK`] });
      }
      expect(gh.merges).toEqual([]);
    });

    it("holds when the analyzed sha differs from the head sha", async () => {
      const out = await merge({ receipt: receipt({ analyzedSha: MOVED }) });
      expect(out.kind).toBe("held");
      expect((out as { reasons: string[] }).reasons[0]).toContain(`Sonar analyzed ${MOVED}`);
      const none = await merge({ receipt: receipt({ analyzedSha: "" }) });
      expect((none as { reasons: string[] }).reasons[0]).toContain("analyzed nothing");
      expect(gh.merges).toEqual([]);
    });

    it("holds when the PR head moved after the verdict", async () => {
      (gh.prs.get(41) as PrState).headSha = MOVED;
      const out = await merge();
      expect(out).toEqual({
        kind: "held",
        reasons: [`PR head moved to ${MOVED} since the gate verdict for ${HEAD}`],
      });
      expect(gh.merges).toEqual([]);
    });

    it("holds a closed PR, a certificate for another unit and a receipt for another PR", async () => {
      (gh.prs.get(41) as PrState).state = "CLOSED";
      const out = await merge({
        certificate: makeCertificate({ unitId: "other", ruleId: "r", kind: "test", after: "pass", testRun }),
        receipt: receipt({ pr: 99 }),
      });
      expect(out.kind).toBe("held");
      const reasons = (out as { reasons: string[] }).reasons.join("|");
      expect(reasons).toContain("is CLOSED, not open");
      expect(reasons).toContain("certificate is for unit other");
      expect(reasons).toContain("receipt is for PR #99");
    });

    it("reports every missing proof at once", async () => {
      const out = await merge({
        certificate: cert("test", "breach"),
        receipt: receipt({ status: "ERROR", analyzedSha: MOVED }),
      });
      expect((out as { reasons: string[] }).reasons).toHaveLength(3);
    });

    it("holds fixes by default with a single NEEDS_YOU, and merges with autoMergeFixes", async () => {
      const args = { kind: "fix" as const, certificate: cert("fix") };
      const held = await merge(args);
      expect(held).toMatchObject({ kind: "held" });
      expect((held as { reasons: string[] }).reasons[0]).toContain("autoMergeFixes");
      await merge(args); // re-run: no duplicate escalation
      expect(ledger.list({ type: "NEEDS_YOU" })).toHaveLength(1);
      expect(ledger.list({ type: "NEEDS_YOU" })[0]?.event).toMatchObject({ unitId: "u1" });
      expect(gh.merges).toEqual([]);

      const merged = await merge({ ...args, autoMergeFixes: true });
      expect(merged.kind).toBe("merged");
      expect(gh.merges).toEqual([{ number: 41, sha: HEAD }]);
    });

    it("holds an auto-merge fix whose proofs are missing and escalates it", async () => {
      const out = await merge({ kind: "fix", autoMergeFixes: true, certificate: cert("fix", "breach") });
      expect(out.kind).toBe("held");
      expect(ledger.list({ type: "NEEDS_YOU" })).toHaveLength(1);
    });

    it("propagates a merge failure without recording MERGED", async () => {
      gh.merge = async () => {
        throw new Error("head changed");
      };
      await expect(merge()).rejects.toThrow("head changed");
      expect(ledger.list({ type: "MERGED" })).toEqual([]);
    });
  });
});

describe("createGhClient", () => {
  type Call = { cmd: string; args: string[]; cwd: string };
  const ok = (stdout = ""): ExecResult => ({ code: 0, stdout, stderr: "" });

  function setup(handler: (call: Call) => ExecResult) {
    const calls: Call[] = [];
    const exec = async (cmd: string, args: string[], opts: { cwd: string }) => {
      const call = { cmd, args, cwd: opts.cwd };
      calls.push(call);
      return handler(call);
    };
    return { calls, exec };
  }

  it("refuses upstream and any non-fork repo at construction", () => {
    const { exec } = setup(() => ok());
    expect(() => createGhClient({ repo: "umami-software/umami", exec })).toThrow(/upstream/);
    expect(() => createGhClient({ repo: "Umami-Software/Umami", exec })).toThrow(/upstream/);
    expect(() => createGhClient({ repo: "someone/else", exec })).toThrow(/only Sahvendra7\/umami/);
    expect(() => createGhClient({ repo: "Sahvendra7/umami", exec })).not.toThrow();
  });

  const OTHER = { ...bundledTarget(), fork: "acme/shop", upstream: "shop-org/shop", baseBranch: "main" };

  it("allows exactly the given target's fork, and never an upstream", () => {
    const { exec } = setup(() => ok());
    const create = (repo: string) => () => createGhClient({ repo, exec, target: OTHER });
    expect(create("Acme/Shop")).not.toThrow();
    expect(create("shop-org/shop")).toThrow(/upstream repository shop-org\/shop/);
    // Refused although this target never names it.
    expect(create("umami-software/umami")).toThrow(/upstream repository umami-software\/umami/);
    expect(create("Sahvendra7/umami")).toThrow(/only acme\/shop/);
  });

  it("takes the base branch and the pushable remote from the target", async () => {
    let url = "git@github.com:acme/shop-fork.git";
    const { calls, exec } = setup((c) => (c.args[0] === "remote" ? ok(url) : ok()));
    const client = createGhClient({ repo: "acme/shop", exec, target: OTHER });
    await expect(client.push("cc/u1")).rejects.toThrow(/does not point at acme\/shop/);
    await expect(client.push("main")).rejects.toThrow(/base branch "main"/);
    await expect(client.createPr({ head: "h", base: "master", title: "", body: "" })).rejects.toThrow(/only main/);
    url = "git@github.com:acme/shop.git";
    await client.push("cc/u1");
    expect(calls.at(-1)?.args).toEqual(["push", "origin", "cc/u1:refs/heads/cc/u1"]);
  });

  const view = (isFork: boolean, owner: string, name: string) =>
    ok(JSON.stringify({ isFork, parent: { name, owner: { login: owner } } }));

  it("accepts a fork of the configured upstream, asking GitHub once", async () => {
    const { calls, exec } = setup(() => view(true, "Shop-Org", "Shop"));
    await expect(assertForkOfUpstream(OTHER, exec, "/fork")).resolves.toBeUndefined();
    expect(calls).toEqual([{ cmd: "gh", args: ["repo", "view", "acme/shop", "--json", "isFork,parent"], cwd: "/fork" }]);
  });

  it.each([
    ["it is not a fork", ok(JSON.stringify({ isFork: false, parent: null }))],
    ["it is not a fork", ok("{}")],
    ["its parent is other/shop, not shop-org/shop", view(true, "other", "shop")],
    ["its parent is unknown, not shop-org/shop", ok(JSON.stringify({ isFork: true, parent: null }))],
    ["could not parse gh repo view", ok("nope")],
    ["gh repo view failed (exit 1): auth required", { code: 1, stdout: "", stderr: "auth required\n" }],
  ])("refuses the repository when %s", async (message, result: ExecResult) => {
    const { exec } = setup(() => result);
    await expect(assertForkOfUpstream(OTHER, exec, ".")).rejects.toThrow(message);
  });

  it("does not even ask GitHub about a protected repository", async () => {
    const { calls, exec } = setup(() => view(true, "shop-org", "shop"));
    const target = { ...OTHER, fork: "umami-software/umami" };
    await expect(assertForkOfUpstream(target, exec, ".")).rejects.toThrow(/upstream repository/);
    expect(calls).toEqual([]);
  });

  it("mergeState maps gh output, with anything unexpected as UNKNOWN", async () => {
    const results = [
      ok("MERGEABLE\n"),
      ok("CONFLICTING\n"),
      ok("UNKNOWN\n"),
      ok(""),
      ok("something else"),
      { code: 1, stdout: "CONFLICTING", stderr: "auth required" },
    ];
    const { calls, exec } = setup(() => results[calls.length - 1] ?? ok());
    const client = createGhClient({ repo: "Sahvendra7/umami", exec, cwd: "/work" });
    const seen: string[] = [];
    for (let i = 0; i < results.length; i++) seen.push(await client.mergeState(12));
    expect(seen).toEqual(["MERGEABLE", "CONFLICTING", "UNKNOWN", "UNKNOWN", "UNKNOWN", "UNKNOWN"]);
    expect(calls[0]).toEqual({
      cmd: "gh",
      args: ["pr", "view", "12", "--repo", "Sahvendra7/umami", "--json", "mergeable", "--jq", ".mergeable"],
      cwd: "/work",
    });
  });

  it("findOpenPr maps gh output, returning undefined for none", async () => {
    const { calls, exec } = setup((c) =>
      c.args[2] === "list" || c.args.includes("list") ? ok(calls.length === 1 ? "[]" : JSON.stringify([{ number: 5, headRefOid: HEAD }])) : ok(),
    );
    const client = createGhClient({ repo: "Sahvendra7/umami", exec, cwd: "/work" });
    expect(await client.findOpenPr("cc/u1")).toBeUndefined();
    expect(await client.findOpenPr("cc/u1")).toEqual({ number: 5, headSha: HEAD });
    expect(calls[0]).toMatchObject({ cmd: "gh", cwd: "/work" });
    expect(calls[0]?.args).toEqual(expect.arrayContaining(["--repo", "Sahvendra7/umami", "--head", "cc/u1", "--base", "master"]));
  });

  it("createPr creates then reads the head sha back", async () => {
    const { calls, exec } = setup((c) =>
      c.args[1] === "create"
        ? ok("https://github.com/Sahvendra7/umami/pull/12\n")
        : ok(JSON.stringify({ number: 12, headRefOid: HEAD })),
    );
    const client = createGhClient({ repo: "Sahvendra7/umami", exec });
    expect(await client.createPr({ head: "cc/u1", base: "master", title: "T", body: "B" })).toEqual({ number: 12, headSha: HEAD });
    expect(calls[0]?.args).toEqual(expect.arrayContaining(["--title", "T", "--body", "B", "--base", "master"]));
    expect(calls[1]?.args.slice(0, 3)).toEqual(["pr", "view", "12"]);
  });

  it("createPr refuses a non-master base and a missing URL", async () => {
    const { exec } = setup(() => ok("no url here"));
    const client = createGhClient({ repo: "Sahvendra7/umami", exec });
    await expect(client.createPr({ head: "h", base: "main", title: "", body: "" })).rejects.toThrow(/base/);
    await expect(client.createPr({ head: "h", base: "master", title: "", body: "" })).rejects.toThrow(/pull request URL/);
  });

  it("getPr derives merged from state or mergedAt", async () => {
    const bodies = [
      { number: 1, headRefOid: HEAD, state: "OPEN", mergedAt: null },
      { number: 1, headRefOid: HEAD, state: "MERGED", mergedAt: "2026-01-01T00:00:00Z" },
      { number: 1, headRefOid: HEAD, state: "CLOSED", mergedAt: "2026-01-01T00:00:00Z" },
      { number: 1, headRefOid: HEAD },
    ];
    let i = 0;
    const { exec } = setup(() => ok(JSON.stringify(bodies[i++])));
    const client = createGhClient({ repo: "Sahvendra7/umami", exec });
    expect(await client.getPr(1)).toEqual({ number: 1, headSha: HEAD, merged: false, state: "OPEN" });
    expect((await client.getPr(1)).merged).toBe(true);
    expect((await client.getPr(1)).merged).toBe(true);
    expect(await client.getPr(1)).toMatchObject({ merged: false, state: "UNKNOWN" });
  });

  it("merge pins the head commit and reads the merge commit", async () => {
    const { calls, exec } = setup((c) =>
      c.args[1] === "merge" ? ok() : ok(JSON.stringify({ mergeCommit: { oid: "m".repeat(40) } })),
    );
    const client = createGhClient({ repo: "Sahvendra7/umami", exec });
    expect(await client.merge(12, { sha: HEAD })).toEqual({ mergeSha: "m".repeat(40) });
    expect(calls[0]?.args).toEqual(
      expect.arrayContaining(["--match-head-commit", HEAD, "--repo", "Sahvendra7/umami", "--delete-branch"]),
    );
  });

  it("merge keeps a merge whose branch deletion failed, and rethrows a merge that did not happen", async () => {
    let state = { state: "MERGED", headRefOid: HEAD };
    const { exec } = setup((c) => {
      if (c.args[1] === "merge") return { code: 1, stdout: "", stderr: "failed to delete remote branch" };
      return ok(JSON.stringify(c.args.includes("mergeCommit") ? { mergeCommit: { oid: "m".repeat(40) } } : state));
    });
    const client = createGhClient({ repo: "Sahvendra7/umami", exec });
    expect(await client.merge(12, { sha: HEAD })).toEqual({ mergeSha: "m".repeat(40) });
    for (const other of [{ state: "OPEN", headRefOid: HEAD }, { state: "MERGED", headRefOid: MOVED }]) {
      state = other;
      await expect(client.merge(12, { sha: HEAD })).rejects.toThrow(/failed to delete/);
    }
  });

  it("merge fails when no merge commit is reported", async () => {
    const { exec } = setup((c) => (c.args[1] === "merge" ? ok() : ok(JSON.stringify({ mergeCommit: null }))));
    await expect(createGhClient({ repo: "Sahvendra7/umami", exec }).merge(1, { sha: HEAD })).rejects.toThrow(/no merge commit/);
  });

  it("surfaces command failures and unparsable output", async () => {
    const failing = setup(() => ({ code: 1, stdout: "", stderr: "auth required\n" }));
    await expect(createGhClient({ repo: "Sahvendra7/umami", exec: failing.exec }).getPr(1)).rejects.toThrow(/auth required/);
    const garbage = setup(() => ok("not json"));
    const client = createGhClient({ repo: "Sahvendra7/umami", exec: garbage.exec });
    await expect(client.getPr(1)).rejects.toThrow(/JSON/);
    await expect(client.findOpenPr("x")).rejects.toThrow(/JSON/);
    const arrayish = setup(() => ok("[1]"));
    await expect(createGhClient({ repo: "Sahvendra7/umami", exec: arrayish.exec }).getPr(1)).rejects.toThrow(/no object/);
    const noSha = setup(() => ok(JSON.stringify([{ number: 1 }])));
    await expect(createGhClient({ repo: "Sahvendra7/umami", exec: noSha.exec }).findOpenPr("x")).rejects.toThrow(/head SHA/);
  });

  it("push verifies the remote is the fork, then pushes the branch", async () => {
    const { calls, exec } = setup((c) => (c.cmd === "git" && c.args[0] === "remote" ? ok("git@github.com:Sahvendra7/umami.git\n") : ok()));
    const client = createGhClient({ repo: "Sahvendra7/umami", exec, cwd: "/fork" });
    await client.push("cc/u1");
    expect(calls.map((c) => [c.cmd, ...c.args])).toEqual([
      ["git", "remote", "get-url", "origin"],
      ["git", "push", "origin", "cc/u1:refs/heads/cc/u1"],
    ]);
    expect(calls.every((c) => c.cwd === "/fork")).toBe(true);
  });

  it("push refuses an upstream remote, an unknown remote, the base branch and unsafe names", async () => {
    for (const url of ["https://github.com/umami-software/umami.git", "https://github.com/other/repo.git"]) {
      const { calls, exec } = setup(() => ok(url));
      await expect(createGhClient({ repo: "Sahvendra7/umami", exec }).push("cc/u1")).rejects.toThrow(/does not point at/);
      expect(calls).toHaveLength(1); // never reached `git push`
    }
    const { calls, exec } = setup(() => ok("https://github.com/Sahvendra7/umami"));
    const client = createGhClient({ repo: "Sahvendra7/umami", exec });
    await expect(client.push("master")).rejects.toThrow(/base branch/);
    await expect(client.push("--force")).rejects.toThrow(/unsafe/);
    await expect(client.push("a..b")).rejects.toThrow(/unsafe/);
    await expect(client.push("has space")).rejects.toThrow(/unsafe/);
    expect(calls).toEqual([]);
  });
});
