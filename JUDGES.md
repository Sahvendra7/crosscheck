# CrossCheck — Judge & Sponsor Verification Guide (60-Second Audit)

> **WeMakeDevs Night Shift 2026** | [Watch the demo (3 min)](https://youtu.be/283t5LoB-L0) | [Live site](https://sahvendra7.github.io/crosscheck/) | [Every run](./docs/RUNS.md) | Repo: [`Sahvendra7/crosscheck`](https://github.com/Sahvendra7/crosscheck) | Target Fork: `Sahvendra7/umami` *(upstream `umami-software/umami` is never touched and is refused in code and `.tirion/hooks.json`)*

**Sponsor Quick-Jump:**
- **Sonar Judges (25 pts + Tie-Breaker):** Jump to [Criterion 1](#criterion-1-tirion--sonarqube-25-pts--sonar), [Merge Acceptance Contract](#2-fail-closed-merge-acceptance-contract-7-conditions), [`runs/sonar-red-to-green/`](./runs/sonar-red-to-green/), and [`runs/build-sessions/`](./runs/build-sessions/).
- **Future AGI Judges (25 pts + Tie-Breaker):** Jump to [Criterion 2](#criterion-2-omega-25-pts--future-agi), the [60-Second `SIGKILL` Drill](#b-automated-pull-the-plug-sigkill-crash-resume-drill), and [Unplug Any Sponsor](#3-unplug-any-sponsor-proof-why-none-are-bolted-on).
- **WeMakeDevs Judges (20 pts Real-Team + Best Morning Report):** Jump to [Criterion 4](#criterion-4-would-a-real-team-leave-this-running-20-pts--wemakedevs), [`runs/benchmarks/2026-12-19-a6c909f3/`](./runs/benchmarks/2026-12-19-a6c909f3/), [`docs/EVALS.md`](./docs/EVALS.md), and the latest [morning report](./runs/overnight-4-2026-12-22/morning-report.md) ([HTML](./runs/overnight-4-2026-12-22/morning-report.html)).

CrossCheck is an autonomous overnight **cross-tenant authorization (BOLA/IDOR) verification and regression-test crew**. Across Night Shift 2026 submissions, it targets OWASP API1 / cross-user object authorization — closing a measured **65 / 147 (44%)** hostile-denial test gap on a real production analytics codebase (Umami) across **287 verified merged PRs** (`#6`–`#309`, **0 open PRs**, **0 held**, **0 uncertified merges**).

---

## 1. 60-Second Zero-Token Verification (Run Locally, No API Keys Needed)

Every claim below can be verified offline in under 60 seconds with zero credentials:

```bash
gh repo clone Sahvendra7/crosscheck && cd crosscheck
npm ci && npm run build && npm test && npm run typecheck
```

### A. Deterministic Offline Oracle Eval Suite (`18/18`, 100% P/R, 0% FPR)
```bash
node dist/cli.js eval
# Expected: 18/18 pass, 100% precision, 100% recall, 0% false-positive rate (see docs/EVALS.md)
node dist/cli.js eval --workflow
# Expected: 7/7. The real Reviewer workflow holds planted bad diffs and passes good ones
```

### B. Automated Pull-the-Plug (`SIGKILL`) Crash-Resume Drill
Spawns a real child process, sends `SIGKILL` mid-unit, restarts from the SQLite ledger + Omega state, and runs `verify`:

```bash
mkdir -p .crosscheck/judge-drill
node dist/cli.js survey --spec fixtures/umami/openapi.json --roles fixtures/umami/constants.ts --out .crosscheck/judge-drill --db .crosscheck/judge-drill/run.db
node dist/cli.js drill --db .crosscheck/judge-drill/run.db --policy .crosscheck/judge-drill/policy.json --policy-sha "$(shasum -a 256 .crosscheck/judge-drill/policy.json | cut -d' ' -f1)" --max-units 6
```
The killed unit continues from its last finished Omega step, and PASS also requires that every unit finished. Expected result: `drill: PASS (no lost work, no duplicate PR or merge)`, `duplicatePrs: []`, `duplicateMerges: []`, `uncertifiedMerges: []`.

### C. Cryptographic Hash-Chain Tamper Proof (2-Line Check)
Flip 1 character in the SQLite `cc_ledger` table and confirm `crosscheck verify` immediately catches the tamper:

```bash
cp .crosscheck/judge-drill/run.db .crosscheck/judge-drill/tampered.db
node -e "import('node:sqlite').then(({DatabaseSync})=>{const d=new DatabaseSync('.crosscheck/judge-drill/tampered.db');d.exec(\"UPDATE cc_ledger SET event=replace(event,'UNIT_QUEUED','TAMPERED') WHERE seq=1\");d.close()})"
node dist/cli.js verify --db .crosscheck/judge-drill/tampered.db
# Expected: exit code 1, chain.ok = false, brokenAt = 1
```

### D. Verify the Real Overnight Runs (No Database Needed)
```bash
node dist/cli.js verify --ledger runs/overnight-2-2026-12-20/ledger.jsonl
# Expected: ok = true, 1104 events checked, 0 duplicates, 0 uncertified merges
```
To read that night as a plain timeline, one line per event with its own UTC time (rendered from the ledger, ending in the entry count and head hash):
```bash
node dist/cli.js log --ledger runs/overnight-2-2026-12-20/ledger.jsonl
```
Head hashes for all thirteen ledgers are in [docs/VERIFY.md](./docs/VERIFY.md#all-thirteen-ledgers).

---

## 2. Fail-Closed Merge Acceptance Contract (7 Conditions)

No PR can ever be merged unless **all 7 conditions** pass simultaneously. Missing, failed, or stale evidence fails closed:

| # | Gate Condition | Enforced By | Failure Behavior |
|---|---|---|---|
| 1 | Target repo === `Sahvendra7/umami` (upstream `umami-software/umami` refused) | `src/integrator.ts` + live `--hooks-config` `.tirion/hooks.json` | Hard throw / exit 2 before any git/gh call |
| 2 | SHA-256 judge-file locks intact + zero edits to protected paths + zero `untrusted_node_modules` | `src/patcher.ts` + `src/test-runner.ts` + `.tirion/hooks.json` | Unit fails (caught 2 real instances in Shift #2); worktree discarded |
| 3 | Sandboxed **2× Playwright soak** `TEST_RUN` passes with ≥1 new test & 0 regressions vs `base` | `src/test-runner.ts` | Blocks PR open (`no_test_added` / flake / regression); escalates once to Claude |
| 4 | SonarQube Cloud `commit.sha === headSha` AND `status === OK` (or live RED → Tirion fix-up → GREEN) | `src/gatekeeper.ts` | Stale SHAs ignored; `ERROR` triggers coverage-aware fix-up or holds fail-closed; timeout → `NEEDS_YOU` |
| 5 | `DifferentialAuthCertificate` written to hash-chained `cc_ledger` + Attack Replay Card in PR body | `src/integrator.ts`, `src/verify.ts` | `crosscheck verify` fails any uncertified merge |
| 6 | Merge pinned via `gh pr merge --match-head-commit <headSha>` (`autoMergeFixes: false` for `src/` fixes) | `src/integrator.ts` | Refuses merge if branch moved; `src/` fixes held for human review |
| 7 | Reviewer agent approved this exact `headSha` *(added 2026-12-22; earlier runs did not have it)* | `src/reviewer.ts`, `src/unit-steps.ts` | Held with its reasons; no answer after 3 tries → held as `reviewer_unavailable` |

---

## 3. "Unplug Any Sponsor" Proof (Why None Are Bolted On)

| Sponsor Component Unplugged | Exact Failure Mode in CrossCheck | Where It Lives in Code |
|---|---|---|
| **Unplug Omega** (`@future-agi/omega-core`, `-memory` `1.5.0`) | No unit workflow or checkpoints, no Reviewer agent, no durable work queue (`openUnitQueue`), no `SqliteByteStore` per-model cooldown state, no `SubagentSupervisor` + `LocalSandbox({inheritEnv:false})` token-isolated execution, and no `FileMemoryStore` cross-unit lessons recall across restarts. | `src/unit-workflow.ts`, `src/reviewer.ts`, `src/surveyor.ts`, `src/state.ts`, `src/patcher.ts`, `src/lessons.ts` |
| **Unplug Tirion** (`tirion` headless CLI) | Zero code or Playwright regression tests are generated. All **saved build sessions** of CrossCheck itself (`runs/build-sessions/`) and every PR on `Sahvendra7/umami` are authored by Tirion via `createShellSubagentProfile`. | `src/ladder.ts`, `src/patcher.ts`, `runs/build-sessions/` |
| **Unplug SonarQube Cloud** (`Sahvendra7_crosscheck` & `Sahvendra7_umami`) | `Gatekeeper` refuses to issue a `SonarReceipt` unless `api/project_pull_requests/list` confirms `commit.sha === headSha` and `status === OK` (and cannot drive the live RED → Tirion fix-up → GREEN loop). `Integrator` fails closed without both `DifferentialAuthCertificate` and `SonarReceipt`. | `src/gatekeeper.ts`, `src/integrator.ts`, `.github/workflows/sonar.yml` |

---

## 4. Rubric-by-Rubric Evidence Map

### Criterion 1: Tirion & SonarQube (25 pts — Sonar)
- **Rule 03 Compliance (Tirion builds CrossCheck):** 100% of `src/` and `tests/` written by Tirion, backed by the saved `result-json` + `.log` file of every session, failed ones included, in [`runs/build-sessions/`](./runs/build-sessions/). *(Disclosed exceptions, written with Claude Code rather than Tirion: `.env.example`, which holds empty variable names only because Tirion's own safety rule blocks `.env*` files; and the 22-line `.tirion/pre-tool-guard.sh` with its `.tirion/hooks.json`, a safety net loaded around Tirion itself.)*
- **CrossCheck's Own SonarQube Cloud Gate (`Sahvendra7_crosscheck`):** **Quality Gate Passed** on `main` — **94.5% Sonar coverage**, **1,207 tests**, **0 bugs**, **0 vulnerabilities**, **0.0% duplication**, **Security Rating A** (`typescript:S4036` at `src/ladder.ts:110` explicitly reviewed and Accepted with justification because Tirion requires `PATH` while all tokens are stripped). Task 41 (`015aba7`) cleared all **9 remaining Sonar code smells** (6× `S8786` regex backtracking via `src/trim.ts` + rewrites, 2× `S7773` `Number.parseInt`, 1× `S7737` default parameter) with **679 tests passing** and **99.8% local line coverage** (policy SHA `08057f09…` unchanged).
- **Live Sonar RED → Tirion Fix-up → Sonar GREEN ([`runs/sonar-red-to-green/`](./runs/sonar-red-to-green/)):** On **PR `#70`**, SonarQube Cloud returned `ERROR` on commit `2224bd43` (`typescript:S1764`, `typescript:S3923`, 0.0% new-code coverage). CrossCheck fetched the exact Sonar issues, dispatched Tirion on the same branch (`f2bc53cd` fixed both bugs + added a Vitest unit test), waited for Sonar `OK` on `f2bc53cd`, and merged (`90271fb3`). On the earlier `r2` run (PR `#68`), when coverage stayed at 0.0%, CrossCheck held `#68` fail-closed (`SONAR_FIXUP_FAILED`) instead of force-merging.
- **Target Fork SonarQube Cloud Gate (`Sahvendra7_umami`):** Vitest `lcov` coverage wired into fork CI in `Sahvendra7/umami#4` (1,559 unit tests). Every CrossCheck PR is gated on **exact-SHA** Sonar analysis (`analyzedSha === headSha`) before `--match-head-commit` merge — **287 verified PRs merged on OK** (`#6`–`#309`, **0 open PRs**, **0 held**).
- **Defense-in-Depth Inside Tirion:** Runs under `--access workspace --prompt-permission-mode fail-on-ask --hooks-config .tirion/hooks.json` inside an isolated git worktree with `LocalSandbox({inheritEnv:false})` plus anti-tampering `untrusted_node_modules` refusal (caught 2 real instances in Shift #2 and 3 in Shift #3).

### Criterion 2: Omega (25 pts — Future AGI)
- **Correct Packages:** Uses `@future-agi/omega-core` and `@future-agi/omega-memory` at **`1.5.0`** (zero `@omega/*` imports).
- **One Omega workflow per unit (`src/unit-workflow.ts`):** Surveyor → Prober → Patcher → Integrator → Gatekeeper → Reviewer → Integrator, checkpointed to SQLite after every step, each handover a `HANDOFF` ledger event. After `SIGKILL` the unit continues from its last finished step (`WORKFLOW_RESUMED`). See [the role table](./README.md#who-does-what-and-what-survives-a-crash). Added 2026-12-21/22.
- **Reviewer agent (`src/reviewer.ts`):** an Omega model agent that reads each diff and can only hold it, never merge it or overrule a gate. Two `GuardrailCheck`s sit on it: planted instructions in the diff, and a malformed answer. Neither has had to block anything in a real shift; `crosscheck eval --workflow` shows both blocking on planted cases.
- **Durable Execution & State:** `SqliteByteStore` persists per-model (`profile:model`) provider-ladder cooldowns and active tier state; Omega's durable work queue deduplicates units by idempotency key and resumes mid-unit after `SIGKILL`.
- **Sandboxed Subagent Execution:** `SubagentSupervisor` + `createShellSubagentProfile` + `LocalSandbox({inheritEnv:false})` executes both Tirion and Tirion-generated 2× Playwright soak tests without exposing GitHub/Sonar tokens.
- **Live Cross-Unit Learning (`@future-agi/omega-memory`):** `FileMemoryStore` persists structured lessons in `<db-dir>/lessons/lessons.json` across restarts. Across Overnight Shift #1 (47 lessons → 46 prompts), Morning Requeue (14 → 13), Rerun `#53` (1), Overnight Shift #2 (**75 lessons → 74 prompts**), Redo `#97` (1), Shift #3 (46 → 53), the 2026-12-22 trials and swap reruns (39 → 44) and Shift #4 (100 → 100), Omega recorded **323 runtime lessons**, and **330 worker prompts** were given lessons from earlier units.
- **Real Live `kill -9` Recovery:** In the live rehearsal, PID `87947` was killed with `kill -9` immediately after PR [#6](https://github.com/Sahvendra7/umami/pull/6) opened and before Sonar/merge. Re-running the identical command attached to the existing open PR with **0 new Tirion calls, 0 duplicate PRs, and 0 duplicate merges**, waited for Sonar on `ae2d6d1c`, persisted the certificate, and merged (`recovered: 1`).

### Criterion 3: Two Tools Working Together (20 pts — Tie-Breaker)
- **Exact *Best*-Tier Loop:**
  1. **Surveyor (deterministic)** parses OpenAPI + `ROLE_PERMISSIONS` into a SHA-256-locked `policy.json` and enqueues durable Omega units (`crosscheck doctor` verifies preflight health).
  2. **Prober (deterministic)** tests 5 identities (owner, collaborator, hostile stranger, view-only user, removed team manager) + **parent-swap BOLA probes** with response-body inspection and owner read-back (`crosscheck eval` proves 18/18, 100% P/R, 0% FPR offline).
  3. **Omega + Tirion Patcher** injects recalled `FileMemoryStore` lessons, invokes Tirion in a fresh git worktree with live `--hooks-config` and per-model multi-key routing (`google` → `google-2` → `google-3` → `claude_code`, or `$0` local `ollama:qwen3.5:9b`).
  4. **Pre-PR Sandboxed 2× Soak `TEST_RUN`** checks for `untrusted_node_modules`, runs touched `tests/api/*.spec.ts` twice in a row against local Umami in the token-free sandbox, and compares against `base`.
  5. **Gatekeeper (Sonar)** polls SonarQube Cloud until `commit.sha === headSha` and `status === OK`; on `ERROR`, fetches exact Sonar issues and dispatches a coverage-aware Tirion fix-up on the same branch before re-polling.
  6. **Integrator** persists `DifferentialAuthCertificate` + `SonarReceipt` in the hash-chained `cc_ledger`, embeds the Attack Replay Card + pre-merge proof in the PR body, merges with `gh pr merge --match-head-commit <sha>`, and deletes the merged branch + worktree.

### Criterion 4: Would a Real Team Leave This Running? (20 pts — WeMakeDevs)
- **Real-World Historical Proof (`runs/benchmarks/2026-12-19-a6c909f3/`):**
  - Against Umami's real historical segment IDOR (`a6c909f3^`), CrossCheck's parent-swap probe caught **3/3 breaches** (`123 pass / 3 breach / 0 broken / 21 skipped`).
  - Without seeing Umami's real fix, Tirion patched `a6c909f3^` in **29 seconds** (`+8 -4` lines using `getWebsiteSegment(websiteId, segmentId)`), flipping the full 147-rule surface to **126 pass / 0 breach / 0 broken** with zero over-blocking, and wrote 3 regression tests (`57s`) that fail on RED (4 failed) and pass on both Umami's fix and Tirion's fix (11/11 passed).
- **Four Unattended Shifts (6h 35m, 8h 07m, 5h 13m and 9h 42m):**
  - **Shift #1 (`runs/overnight-2026-12-19/`, 6h 35m) + Requeue (`runs/requeue-2026-12-20/`, 1h 36m) + Rerun `#53` (`runs/rerun-53-2026-12-20/`, 5m):** **43 PRs merged** (`29 + 13 + 1`), 14/14 overnight Sonar timeout holds cleared fail-closed, 4 bad units blocked pre-PR, 9 Copilot 429 fallbacks, 4 Claude escalations, **983 SHA-256 events** (`ok: true`).
  - **Shift #2 (`runs/overnight-2-2026-12-20/`, 8h 07m, `queue_empty`, `exit 0`, 0 crashes) + Redo `#97` (`runs/redo-97-2026-12-21/`, 8m):** Processed all **78 remaining units** to completion: **69 PRs merged** (`68` in Shift #2 `#71`–`#139` ex `#97` + `1` Redo `#140`), 3 skipped by design (replay fixtures), 6 blocked pre-PR (**2× `untrusted_node_modules` anti-tampering refusals**, 3× model fail, 1× test fail), 24 live multi-key Gemini fallbacks, 4 Claude escalations, **76 Omega lessons → 74 prompts**, **1,127 SHA-256 events** (`ok: true`).
  - **Shift #3 (`runs/overnight-3-2026-12-22/`, 5h 13m, `queue_empty`, `exit 0`, 0 crashes):** the first shift with the Omega unit workflow and the Reviewer. 63 units: **39 PRs merged** (`#146`–`#184`), 7 already covered, 10 skipped by design, 7 failed before a PR, **1,144 SHA-256 events** (`ok: true`).
  - **Shift #4 (`runs/overnight-4-2026-12-22/`, 9h 42m, `stop_at`, `exit 0`, 0 crashes):** **98 PRs merged** (`#212`–`#309`), all for the `ex-member` identity, 2 failed before a PR, 31 left in the queue, **2,370 SHA-256 events** (`ok: true`).
  - **We tested the crew's own tests, and 20 were too weak:** 18 parent-swap tests from Shift #3 and 2 from the trials before it used an attacker who owned nothing, so they could not catch the bug they were for. We found the cause, had Tirion fix it, and the crew merged **27 corrected tests** (`#185`–`#211`). The 3 segment tests now fail on Umami with its real bug put back and pass on healthy Umami: [`runs/benchmarks/2026-12-22-merged-tests/`](./runs/benchmarks/2026-12-22-merged-tests/).
  - **`$0` Local Ollama Ablation (`runs/ablation-ollama-2026-12-20/`, 1h 19m):** `qwen3.5:9b` only with `--no-escalate` merged **PR `#69`** with 2× soak + Attack Replay Card + Sonar OK (`36` events, `ok: true`).
- **Human-in-the-Loop by Default:** `autoMergeFixes` is **off** by default — test PRs auto-merge only with passing 2× soak `TEST_RUN` + `DifferentialAuthCertificate` + exact-SHA `SonarReceipt`, while production `src/` security fixes and 13 ambiguous/destructive admin routes stay held in **Needs you**.

---

## 5. Verified Live PRs & Artifacts Index

| Artifact / PR | What It Proves | Reference / Path |
|---|---|---|
| `Sahvendra7_crosscheck` Sonar Gate | 94.5% Sonar coverage, 0 bugs, 0 vulns, 0 open issues | SonarQube Cloud project `Sahvendra7_crosscheck` |
| Sonar issues found and fixed in our own code | Each issue, the commit and Tirion session that closed it, and every red-to-green gate | [`docs/SONAR.md`](./docs/SONAR.md) |
| View-only benchmark | A real Umami bug class our first probe missed (0 found), then caught (23) after adding an identity | [`runs/benchmarks/2026-12-21-view-only/`](./runs/benchmarks/2026-12-21-view-only/) |
| Reviewer trial on real PRs | Approved 8 of 8 good tests; held 7 of 8 sabotaged copies, 0 of 4 wrong-attacker cases before the fix and 4 of 4 after; the miss is documented | [`runs/benchmarks/2026-12-22-reviewer/`](./runs/benchmarks/2026-12-22-reviewer/) |
| Reviewer replay, larger | 20 of 20 weak tests we had merged are now held, 105 of 105 sabotaged copies held, 48 of 48 others approved; before the fix it approved all 21 copies that never checked the denial | [`runs/benchmarks/2026-12-22-reviewer-replay/`](./runs/benchmarks/2026-12-22-reviewer-replay/) |
| Do the merged tests catch real bugs? | 20 of 21 view-only tests catch the bug class; the first parent-swap tests did not, the corrected segment ones do (3 of 3); every miss is listed | [`runs/benchmarks/2026-12-22-merged-tests/`](./runs/benchmarks/2026-12-22-merged-tests/) |
| Offline Oracle Evals (`crosscheck eval`) | 18/18 deterministic fixtures, 100% precision/recall, 0% FPR | [`docs/EVALS.md`](./docs/EVALS.md) |
| `Sahvendra7/umami` PRs #3–#5 | Plumbing: E2E PR, Vitest `lcov` Sonar CI (1,559 tests), pre-PR sandboxed `TEST_RUN` | Merge commits `fe92c94`, `397ba61`, `4173df8` |
| `Sahvendra7/umami` PRs #6–#9 | Live `kill -9` recovery on PR #6 + saved certificates + `omega-memory` recall (193 events) | [PR #6](https://github.com/Sahvendra7/umami/pull/6)–[#9](https://github.com/Sahvendra7/umami/pull/9) |
| Historical `a6c909f3` Benchmark | Real Umami segment IDOR caught RED → patched GREEN in 29s | [`runs/benchmarks/2026-12-19-a6c909f3/`](./runs/benchmarks/2026-12-19-a6c909f3/) |
| Tirion Build Session Logs | Rule 03 proof, failed sessions included | [`runs/build-sessions/`](./runs/build-sessions/) |
| Overnight Shift #1 (6h 35m) | 43 opened, 29 merged, 14 held fail-closed, 760 SHA-256 events (`ok: true`) | [`runs/overnight-2026-12-19/`](./runs/overnight-2026-12-19/) |
| Morning Requeue (1h 36m) + Rerun `#53` | 14/14 overnight holds cleared (`#54`–`#67`), 223 SHA-256 events (`ok: true`) | [`runs/requeue-2026-12-20/`](./runs/requeue-2026-12-20/) & [`runs/rerun-53-2026-12-20/`](./runs/rerun-53-2026-12-20/) |
| `$0` Local Ollama Ablation (1h 19m) | `qwen3.5:9b` only → PR `#69` merged w/ 2× soak + Sonar OK (36 events, `ok: true`) | [`runs/ablation-ollama-2026-12-20/`](./runs/ablation-ollama-2026-12-20/) |
| Live Sonar RED → Tirion Fix-up → GREEN | PR `#70` (`2224bd43` RED → `f2bc53cd` GREEN → `90271fb3` merged; `#68` held fail-closed) | [`runs/sonar-red-to-green/`](./runs/sonar-red-to-green/) |
| Overnight Shift #2 (8h 07m, `queue_empty`) | 68 merged (`#71`–`#139` ex `#97`), 2× `untrusted_node_modules` refusals, 1,104 SHA-256 events (`ok: true`) | [`runs/overnight-2-2026-12-20/`](./runs/overnight-2-2026-12-20/) |
| Redo `#97` (8m, `queue_empty`) | Closed conflicted `#97`, merged PR `#140`, 23 SHA-256 events (`ok: true`, 0 open PRs) | [`runs/redo-97-2026-12-21/`](./runs/redo-97-2026-12-21/) |
| Shift #3 (5h 13m, `queue_empty`) | 39 merged (`#146`–`#184`), each Reviewer-approved, 1,144 SHA-256 events (`ok: true`) | [`runs/overnight-3-2026-12-22/`](./runs/overnight-3-2026-12-22/) |
| Shift #4 (9h 42m, `stop_at`) | 98 merged (`#212`–`#309`), each Reviewer-approved, 2,370 SHA-256 events (`ok: true`) | [`runs/overnight-4-2026-12-22/`](./runs/overnight-4-2026-12-22/) |
| Workflow evals (`crosscheck eval --workflow`) | 7/7 through Omega's `WorkflowEvalRunner` | [`runs/workflow-eval.json`](./runs/workflow-eval.json) |
| Breaches as Sonar external issues | The 3 real `a6c909f3` breaches in SonarQube's generic issue format | [`runs/a6c909f3-sonar-external-issues.json`](./runs/a6c909f3-sonar-external-issues.json) |
| Trials A and B | 5 crashes from one lease bug with 0 duplicate PRs, then the fixed run | [`runs/trial-2026-12-22/`](./runs/trial-2026-12-22/) & [`runs/trial-b-2026-12-22/`](./runs/trial-b-2026-12-22/) |
| Parent-swap rerun | 27 corrected tests merged (`#185`–`#211`) | [`trial-c`](./runs/trial-c-2026-12-22/), [`swap-rerun`](./runs/swap-rerun-2026-12-22/), [`swap-redo`](./runs/swap-redo-2026-12-22/) |
| Native Tirion `PreToolUse` Guard | Live `--hooks-config` exit-2 block on `umami-software/umami` and protected paths | [`.tirion/hooks.json`](./.tirion/hooks.json) & [`.tirion/pre-tool-guard.sh`](./.tirion/pre-tool-guard.sh) |
