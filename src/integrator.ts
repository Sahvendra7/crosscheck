import type { SonarReceipt } from "./gatekeeper.js";
import type { Ledger } from "./ledger.js";
import type { Exec } from "./patcher.js";
import { isAlwaysDenied, type ProbeVerdict } from "./prober.js";
import type { ProbeEvidence } from "./run.js";
import type { PolicyRule } from "./surveyor.js";
import { bundledTarget, isRemoteOf, isSafeBranchName, PROTECTED_UPSTREAM, type Target } from "./target.js";

export interface PrRef {
  number: number;
  headSha: string;
}

export interface PrState extends PrRef {
  merged: boolean;
  state: string;
}

/** Whether the PR merges cleanly into its base; `UNKNOWN` while GitHub has not decided. */
export type MergeState = "MERGEABLE" | "CONFLICTING" | "UNKNOWN";

export interface GitHubClient {
  mergeState(pr: number): Promise<MergeState>;
  findOpenPr(head: string): Promise<PrRef | undefined>;
  createPr(args: { head: string; base: string; title: string; body: string }): Promise<PrRef>;
  getPr(number: number): Promise<PrState>;
  merge(number: number, opts: { sha: string }): Promise<{ mergeSha: string }>;
  push(branch: string): Promise<void>;
}

export interface GhClientOptions {
  repo: string;
  exec: Exec;
  /** Working directory of the fork's git checkout (where `git push` runs). Defaults to ".". */
  cwd?: string;
  /** Git remote that must point at the fork. Defaults to "origin". */
  remote?: string;
  /** Defaults to the target's base branch. */
  base?: string;
  /** Names the only allowed repository. Defaults to the bundled target. */
  target?: Target;
}

/** The allowlist: the target's fork and nothing else. No upstream is ever allowed. */
function assertForkRepo(repo: string, { fork, upstream }: Target): void {
  const normalized = repo.trim().toLowerCase();
  const refused = [PROTECTED_UPSTREAM, upstream].find((name) => name.toLowerCase() === normalized);
  if (refused !== undefined) throw new Error(`refusing to use upstream repository ${refused}`);
  if (normalized !== fork.toLowerCase()) {
    throw new Error(`refusing repository "${repo}": only ${fork} is allowed`);
  }
}

function assertBranchName(branch: string, base: string): void {
  if (!isSafeBranchName(branch)) throw new Error(`refusing unsafe branch name "${branch}"`);
  if (branch === base) throw new Error(`refusing to push the base branch "${base}"`);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`could not parse ${what} output as JSON`);
  }
}

function prRefOf(value: unknown, what: string): PrRef {
  const rec = asRecord(value);
  const number = rec?.["number"];
  const headSha = rec?.["headRefOid"];
  if (typeof number !== "number" || typeof headSha !== "string" || headSha === "") {
    throw new Error(`${what} returned no PR number and head SHA`);
  }
  return { number, headSha };
}

/** Asked once at startup: the target's fork must be a GitHub fork, and of the configured upstream. */
export async function assertForkOfUpstream(target: Target, exec: Exec, cwd: string): Promise<void> {
  const { fork, upstream } = target;
  assertForkRepo(fork, target);
  const res = await exec("gh", ["repo", "view", fork, "--json", "isFork,parent"], { cwd });
  if (res.code !== 0) throw new Error(`gh repo view failed (exit ${res.code}): ${res.stderr.trim()}`);
  const view = asRecord(parseJson(res.stdout, "gh repo view"));
  if (view?.["isFork"] !== true) throw new Error(`refusing repository "${fork}": it is not a fork`);
  const parent = asRecord(view["parent"]);
  const login = asRecord(parent?.["owner"])?.["login"];
  const name = parent?.["name"];
  const actual = typeof login === "string" && typeof name === "string" ? `${login}/${name}` : "unknown";
  if (actual.toLowerCase() !== upstream.toLowerCase()) {
    throw new Error(`refusing repository "${fork}": its parent is ${actual}, not ${upstream}`);
  }
}

/**
 * GitHub client backed by the `gh` CLI and `git push`, both run through the injected `exec`
 * (the orchestrator process holds the credentials; Tirion never does).
 */
export function createGhClient({
  repo,
  exec,
  cwd = ".",
  remote = "origin",
  target = bundledTarget(),
  base = target.baseBranch,
}: GhClientOptions): GitHubClient {
  assertForkRepo(repo, target);

  const run = async (cmd: string, args: string[]): Promise<string> => {
    const res = await exec(cmd, args, { cwd });
    if (res.code !== 0) {
      throw new Error(`${cmd} ${args.slice(0, 2).join(" ")} failed (exit ${res.code}): ${res.stderr.trim()}`);
    }
    return res.stdout;
  };

  const view = async (number: number, fields: string): Promise<Record<string, unknown>> => {
    const out = await run("gh", ["pr", "view", String(number), "--repo", repo, "--json", fields]);
    const rec = asRecord(parseJson(out, "gh pr view"));
    if (!rec) throw new Error("gh pr view returned no object");
    return rec;
  };

  return {
    async mergeState(pr) {
      const res = await exec(
        "gh",
        ["pr", "view", String(pr), "--repo", repo, "--json", "mergeable", "--jq", ".mergeable"],
        { cwd },
      );
      const state = res.code === 0 ? res.stdout.trim() : "";
      return state === "MERGEABLE" || state === "CONFLICTING" ? state : "UNKNOWN";
    },

    async findOpenPr(head) {
      const out = await run("gh", [
        "pr", "list", "--repo", repo, "--head", head, "--base", base, "--state", "open",
        "--json", "number,headRefOid", "--limit", "1",
      ]);
      const list = parseJson(out, "gh pr list");
      if (!Array.isArray(list) || list.length === 0) return undefined;
      return prRefOf(list[0], "gh pr list");
    },

    async createPr({ head, base: prBase, title, body }) {
      if (prBase !== base) throw new Error(`refusing PR base "${prBase}": only ${base} is allowed`);
      const out = await run("gh", [
        "pr", "create", "--repo", repo, "--head", head, "--base", prBase, "--title", title, "--body", body,
      ]);
      const m = /\/pull\/(\d+)/.exec(out);
      if (!m) throw new Error("gh pr create did not print a pull request URL");
      return prRefOf(await view(Number(m[1]), "number,headRefOid"), "gh pr view");
    },

    async getPr(number) {
      const rec = await view(number, "number,headRefOid,state,mergedAt");
      const ref = prRefOf(rec, "gh pr view");
      const state = typeof rec["state"] === "string" ? rec["state"] : "UNKNOWN";
      const merged = state === "MERGED" || (typeof rec["mergedAt"] === "string" && rec["mergedAt"] !== "");
      return { ...ref, merged, state };
    },

    async merge(number, { sha }) {
      try {
        await run("gh", [
          "pr", "merge", String(number), "--repo", repo, "--squash", "--match-head-commit", sha, "--delete-branch",
        ]);
      } catch (err) {
        // The branch is deleted after the merge: a failed deletion must not lose the merge record.
        const after = await view(number, "headRefOid,state").catch(() => undefined);
        if (after?.["state"] !== "MERGED" || after["headRefOid"] !== sha) throw err;
      }
      const rec = await view(number, "mergeCommit");
      const oid = asRecord(rec["mergeCommit"])?.["oid"];
      if (typeof oid !== "string" || oid === "") throw new Error(`PR #${number} merged but no merge commit was reported`);
      return { mergeSha: oid };
    },

    async push(branch) {
      assertBranchName(branch, base);
      const url = await run("git", ["remote", "get-url", remote]);
      if (!isRemoteOf(url, target.fork)) {
        throw new Error(`refusing to push: remote "${remote}" does not point at ${target.fork}`);
      }
      await run("git", ["push", remote, `${branch}:refs/heads/${branch}`]);
    },
  };
}

export interface LockedFile {
  path: string;
  sha256: string;
}

/** The local run of the spec files a unit touched. */
export interface TestRunSummary {
  command: string;
  newTests: string[];
  verdict: "pass" | "fail";
  /** Consecutive passing runs on the branch, and how many were required. */
  soak?: { runs: number; required: number };
}

export interface DifferentialAuthCertificate {
  unitId: string;
  ruleId: string;
  kind: "test" | "fix";
  before?: ProbeVerdict;
  after: ProbeVerdict;
  lockedFiles: LockedFile[];
  /** Absent only when a fix unit touched no spec file. */
  testRun?: TestRunSummary;
  ok: boolean;
}

/**
 * `ok` only if `after` passes; for a fix, `before` was a breach or broken (the fix really changed
 * something); and the test run passed. A test unit must have one.
 */
export function makeCertificate(args: {
  unitId: string;
  ruleId: string;
  kind: "test" | "fix";
  before?: ProbeVerdict;
  after: ProbeVerdict;
  lockedFiles?: LockedFile[];
  testRun?: TestRunSummary;
}): DifferentialAuthCertificate {
  const { unitId, ruleId, kind, before, after, testRun } = args;
  const beforeOk = kind === "fix" ? before === "breach" || before === "broken" : true;
  const testOk = testRun === undefined ? kind === "fix" : testRun.verdict === "pass";
  return {
    unitId,
    ruleId,
    kind,
    ...(before !== undefined ? { before } : {}),
    after,
    lockedFiles: args.lockedFiles ?? [],
    ...(testRun !== undefined ? { testRun } : {}),
    ok: after === "pass" && beforeOk && testOk,
  };
}

export interface AttackReplayCardInput {
  method: string;
  path: string;
  /** The before-probe's per-identity results. */
  evidence: readonly ProbeEvidence[];
  /** The rule's expectations, for older records that did not keep `expect`. */
  expect?: PolicyRule["expect"];
}

const CARD_ROWS: readonly { identity: ProbeEvidence["identity"]; label: string }[] = [
  { identity: "owner", label: "Owner" },
  { identity: "collaborator", label: "Collaborator" },
  { identity: "hostile", label: "Hostile" },
  { identity: "hostile-swap", label: "Hostile / Parent-Swap" },
  { identity: "view-only", label: "View-only / Team Manager" },
  { identity: "ex-member", label: "Ex-member / Removed Manager" },
];

/** Reasons that state what a read-back saw; `scoped_noop` means the victim's object did not change. */
const READ_BACK: Readonly<Record<string, string>> = {
  victim_mutated: "victim_mutated",
  victim_data_returned: "victim_data_returned",
  state_changed: "state_changed",
  silent_mutation: "silent_mutation",
  scoped_noop: "unchanged",
  scoped_empty: "scoped_empty",
  readback_failed: "readback_failed",
};

const tableCell = (text: string): string => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");

/** Whose object the probe asked for. */
function requestScope(identity: ProbeEvidence["identity"], path: string): string {
  if (identity === "hostile-swap") return "attacker's parent + victim's child";
  if (identity === "hostile") return "victim's object";
  // The collaborator and the view-only and removed managers only ever share the team's resources; the owner probes its own.
  const website = path.includes("{websiteId}");
  if (identity === "collaborator" || identity === "view-only" || identity === "ex-member") return website ? "team website" : "team object";
  if (website) return "own website";
  return path.includes("{teamId}") ? "own team" : "own object";
}

/** The before-probe as a Markdown table: who asked for what, and what the API did. */
export function renderAttackReplayCard({ method, path, evidence, expect }: AttackReplayCardInput): string {
  const rows = CARD_ROWS.flatMap(({ identity, label }) => {
    const found = evidence.filter((e) => e.identity === identity);
    // Only some rules probe the swap, view-only and ex-member identities: without evidence they have no row.
    if (found.length === 0) {
      return isAlwaysDenied(identity) ? [] : [[label, "—", "—", "not probed", "—"]];
    }
    return found.map((e) => {
      // The policy has no `hostile-swap`, `view-only` or `ex-member` entry: all must always be denied.
      const expected = isAlwaysDenied(identity) ? "deny" : (e.expect ?? expect?.[identity] ?? "—");
      const readBack = e.reason === undefined ? undefined : READ_BACK[e.reason];
      const observed = `HTTP ${e.status}${readBack ? `, ${readBack}` : ""}`;
      return [label, requestScope(identity, path), expected, observed, e.verdict];
    });
  });
  const line = (cells: readonly string[]): string => `| ${cells.map(tableCell).join(" | ")} |`;
  return [
    `Rule: \`${method.toUpperCase()} ${path}\``,
    "",
    line(["Identity", "Request Scope", "Expected", "Observed", "Verdict"]),
    "| --- | --- | --- | --- | --- |",
    ...rows.map(line),
  ].join("\n");
}

function hasEvent(ledger: Ledger, type: string, match: (event: Record<string, unknown>) => boolean): boolean {
  return ledger.list({ type }).some((e) => match(e.event as unknown as Record<string, unknown>));
}

export interface OpenOrReuseOptions {
  gh: GitHubClient;
  ledger: Ledger;
  unitId: string;
  /** Recorded with the PR, so a later unit of the same rule knows a fix is already proposed. */
  ruleId?: string;
  kind?: "test" | "fix";
  branch: string;
  title: string;
  body: string;
  base?: string;
  now?: () => Date;
}

/** Push the branch, reuse an already-open PR for it or create one; `PR_OPENED` is recorded once per unit. */
export async function openOrReuse(opts: OpenOrReuseOptions): Promise<PrRef> {
  const { gh, ledger, unitId, ruleId, kind, branch, title, body } = opts;
  const now = opts.now ?? (() => new Date());
  await gh.push(branch);
  const pr =
    (await gh.findOpenPr(branch)) ?? (await gh.createPr({ head: branch, base: opts.base ?? bundledTarget().baseBranch, title, body }));
  if (!hasEvent(ledger, "PR_OPENED", (e) => e["unitId"] === unitId)) {
    ledger.append({
      type: "PR_OPENED",
      at: now().toISOString(),
      unitId,
      number: pr.number,
      headSha: pr.headSha,
      ...(ruleId ? { ruleId } : {}),
      ...(kind ? { kind } : {}),
    });
  }
  return { number: pr.number, headSha: pr.headSha };
}

export type MergeOutcome =
  | { kind: "merged"; mergeSha: string }
  | { kind: "already_merged" }
  | { kind: "held"; reasons: string[] };

export interface MergeIfProvenOptions {
  gh: GitHubClient;
  ledger: Ledger;
  unitId: string;
  pr: number;
  certificate: DifferentialAuthCertificate;
  receipt: SonarReceipt;
  kind: "test" | "fix";
  /** The Reviewer's verdict; without an approval of the gated head nothing merges. */
  review?: { headSha: string; verdict: "approve" | "hold"; reasons: string[] };
  autoMergeFixes?: boolean;
  now?: () => Date;
}

/** Why the review does not let `headSha` merge, if it does not. */
function reviewObjection(review: MergeIfProvenOptions["review"], headSha: string): string | undefined {
  if (!review) return "no reviewer approval for the gated head";
  if (review.verdict !== "approve") return `reviewer held: ${review.reasons.join(", ") || "no reason given"}`;
  return review.headSha === headSha ? undefined : `review is for ${review.headSha}, not gated head ${headSha}`;
}

/**
 * Merge only with all proofs: an ok certificate, a Sonar OK verdict and a reviewer approval for the exact
 * head SHA, which must still be the PR's head. The merge is pinned to that SHA. Idempotent: a merged PR is never merged twice.
 */
export async function mergeIfProven(opts: MergeIfProvenOptions): Promise<MergeOutcome> {
  const { gh, ledger, unitId, pr, certificate, receipt, kind } = opts;
  const autoMergeFixes = opts.autoMergeFixes ?? false;
  const now = opts.now ?? (() => new Date());

  if (hasEvent(ledger, "MERGED", (e) => e["unitId"] === unitId)) return { kind: "already_merged" };
  const current = await gh.getPr(pr);
  if (current.merged) return { kind: "already_merged" };

  const reasons: string[] = [];
  if (current.state.toUpperCase() !== "OPEN") reasons.push(`PR #${pr} is ${current.state}, not open`);
  if (certificate.unitId !== unitId) reasons.push(`certificate is for unit ${certificate.unitId}, not ${unitId}`);
  if (!certificate.ok) reasons.push("differential auth certificate is not ok");
  if (kind === "test" && certificate.testRun?.verdict !== "pass") reasons.push("certificate has no passing test run");
  if (receipt.pr !== pr) reasons.push(`Sonar receipt is for PR #${receipt.pr}, not #${pr}`);
  if (receipt.status !== "OK") reasons.push(`Sonar quality gate status is ${receipt.status}, not OK`);
  if (receipt.analyzedSha !== receipt.headSha) {
    reasons.push(`Sonar analyzed ${receipt.analyzedSha || "nothing"}, not head ${receipt.headSha}`);
  }
  if (current.headSha !== receipt.headSha) {
    reasons.push(`PR head moved to ${current.headSha} since the gate verdict for ${receipt.headSha}`);
  }
  if (kind === "fix" && !autoMergeFixes) reasons.push("fix PRs are not auto-merged (autoMergeFixes is off)");
  const objection = reviewObjection(opts.review, receipt.headSha);
  if (objection) reasons.push(objection);

  // Recorded before acting, so every merge and refusal can be audited from the ledger.
  ledger.append({ type: "CERTIFICATE", at: now().toISOString(), unitId, pr, headSha: receipt.headSha, certificate });

  if (reasons.length > 0) {
    if (kind === "fix") {
      const reason = `fix PR #${pr} held: ${reasons.join("; ")}`;
      if (!hasEvent(ledger, "NEEDS_YOU", (e) => e["unitId"] === unitId && e["reason"] === reason)) {
        ledger.append({ type: "NEEDS_YOU", at: now().toISOString(), unitId, reason });
      }
    }
    return { kind: "held", reasons };
  }

  const { mergeSha } = await gh.merge(pr, { sha: receipt.headSha });
  ledger.append({ type: "MERGED", at: now().toISOString(), unitId, pr, mergeSha });
  return { kind: "merged", mergeSha };
}
