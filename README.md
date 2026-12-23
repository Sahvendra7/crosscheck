# CrossCheck

**An overnight crew that finds out whether one customer can reach another customer's data, and writes the missing tests while you sleep.**

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=Sahvendra7_crosscheck&metric=alert_status)](https://sonarcloud.io/summary/overall?id=Sahvendra7_crosscheck) [![Coverage](https://sonarcloud.io/api/project_badges/measure?project=Sahvendra7_crosscheck&metric=coverage)](https://sonarcloud.io/summary/overall?id=Sahvendra7_crosscheck) [![Fork gate](https://sonarcloud.io/api/project_badges/measure?project=Sahvendra7_umami&metric=alert_status)](https://sonarcloud.io/summary/overall?id=Sahvendra7_umami)

**[See the live site](https://sahvendra7.github.io/crosscheck/)** · **[Judges: start here](./JUDGES.md)** · [Every run](./docs/RUNS.md) · [What broke](#what-broke--what-crosscheck-refused-to-touch) · [What Sonar found in our code](./docs/SONAR.md)

Changing one ID in a web address should never open someone else's records. Most test suites never check it (the bug is known as BOLA or IDOR). CrossCheck tries it on every API route that takes an ID. **Tirion** writes the test or fix, **SonarQube Cloud** has to pass that exact commit, and **Omega** keeps the crew going through crashes.

| On a fork of Umami, a real analytics app | Result |
|---|---|
| Pull requests written by Tirion and merged | **287**, each after Sonar passed that exact commit |
| Latest night | **98 merged in 9 h 42 m**, 2 failed, 31 still queued at the stop time: [morning report](./runs/overnight-4-2026-12-22/morning-report.md) |
| Longest nights alone | **9 h 42 m** and **8 h 07 m**, no crash in either |
| Work repeated after a crash or restart | **0** duplicate pull requests or merges |
| Real past Umami bug put back | **found**, then fixed by Tirion in 29 seconds |
| New holes found in today's Umami | **0**: the gap was missing tests, not a live leak |
| CrossCheck's own checks | **1,207** tests, **94.5%** Sonar coverage, **18/18** oracle evals, **7/7** workflow evals |
| Our worst mistake | the crew merged **20 tests too weak to catch the bug**. We found it, fixed the cause and [published it](#what-broke--what-crosscheck-refused-to-touch) |

---

## Why CrossCheck? The 44% Authorization Blind Spot

In 2026 API security benchmarks ([KushoAI State of API Security 2026](https://reports.kusho.ai/state-of-api-security-2026)), **91%** of test suites check that *authentication* is required, yet only **29%** test *cross-user object authorization* (BOLA / OWASP API1 — responsible for 22% of API security failures).

We measured this exact gap on **Umami** (a real Next.js + Prisma analytics app) by instrumenting all 279 tests in its own `tests/api` suite against a live local instance:

| Metric (Umami `71b7be5`) | Count | Share |
|---|---:|---:|
| Object-ID API operations in OpenAPI spec | **147** | 100% |
| Have a hostile cross-user denial test | 82 | 56% |
| **Missing hostile cross-user denial test (the gap)** | **65** | **44%** |
| — never called by the API suite at all | 17 | 12% |
| — called only by owner/admin, never a hostile user | 48 | 33% |

**CrossCheck runs unattended overnight against a fork (`Sahvendra7/umami`) to systematically probe every object-ID operation across 3 identities + parent-swap IDs, generate permanent Playwright regression tests via Tirion, verify them with a 2× Playwright soak in a token-free anti-tampering sandbox, gate every PR on exact-SHA SonarQube Cloud analysis (with automated Sonar RED → Tirion fix-up → GREEN recovery), and deliver a cryptographically verified Morning Report.**

---

## Architecture: How Omega, Tirion & SonarQube Work Together

```text
OpenAPI Spec + ROLE_PERMISSIONS
        │
        ▼
  [1. Surveyor] ──► SHA-256 locked policy.json + durable Omega work queue
        │           + `crosscheck doctor` preflight diagnostics
        ▼
  [2. Prober]   ──► 3 identities (Owner / Collaborator / Hostile)
        │           + Parent-Swap BOLA probe (own websiteId + victim segmentId)
        │           + Response-body & owner read-back oracle
        │           + `crosscheck eval` offline oracle suite (18/18, 100% P/R, 0% FPR)
        ▼
  [3. Patcher]  ──► Omega SubagentSupervisor + LocalSandbox({inheritEnv:false})
        │           + Omega FileMemoryStore (cross-unit lessons recalled into prompt)
        │           + Live PreToolUse guard (--hooks-config) + untrusted_node_modules refusal
        │           + Multi-key / per-model cooldown Tirion ladder (--tiers / --no-escalate):
        │               google (3.5-flash) → google-2 → google-3 (flash-lite) → Claude Sonnet 5.5
        │               (plus $0 local Ollama qwen3.5:9b mode; auto-escalates once to Claude)
        ▼
  [4. Pre-PR TEST_RUN] ──► 2× Playwright soak of touched tests/api/*.spec.ts in token-free sandbox
        │                  (blocks no_test_added, untrusted_node_modules, & regressions vs base)
        ▼
  [5. Sonar Gatekeeper] ──► Polls SonarQube Cloud until commit.sha === headSha AND status === OK
        │                   (on ERROR: fetches Sonar issues → Tirion coverage-aware fix-up → re-polls)
        ▼
  [6. Integrator] ──► Persists DifferentialAuthCertificate in hash-chained cc_ledger
                      Embeds Attack Replay Card + pre-merge proof in PR body
                      gh pr merge --match-head-commit <sha> → deletes branch + worktree
                      Morning Report (MD + self-contained HTML)
```

### Who does what, and what survives a crash

Each unit runs as its own Omega workflow (`src/unit-workflow.ts`), checkpointed to SQLite after every step:

| Role | Does | Hands over |
|---|---|---|
| Surveyor | turns the API spec into locked rules and queues one unit per rule | the queued unit |
| Prober | sends the real requests, before and after a fix | allowed/denied results |
| Patcher | has Tirion write the test or fix, then runs it twice | a tested commit |
| Integrator | opens the PR; at the end, merges it | the PR and its head SHA |
| Gatekeeper | waits for SonarQube Cloud on that exact SHA; a red gate goes back to Tirion once | the Sonar verdict |
| Reviewer | code holds skipped tests and tests that never check the denial; an Omega model agent reads the rest | approve or hold |

- Every handover is a `HANDOFF` event in the ledger. Code decides everything except the Reviewer's opinion, and **the Reviewer can only hold a PR**: it cannot merge, or overrule a red gate or a failed test.
- After a crash the unit continues from its last finished step (`WORKFLOW_RESUMED` lists the steps it did not repeat). `verify` fails a run that merged without the Reviewer's approval of that exact commit.
- Replayed on 20 weak tests we had merged and 105 sabotaged copies, the Reviewer now holds all of them and none of 48 others ([results and limits](./runs/benchmarks/2026-12-22-reviewer-replay/)).
- The Reviewer agent has two Omega `GuardrailCheck`s: one stops a diff that tries to give it instructions, one rejects a malformed answer. Sonar's security, reliability, maintainability and hotspot ratings are recorded in the ledger with every verdict. Both were live in Shift 4.
- `crosscheck eval --workflow` runs that same workflow through Omega's `WorkflowEvalRunner` against planted bad diffs ([result](./runs/workflow-eval.json)).
- The workflow and the Reviewer were added on 2026-12-21/22. Runs published before that used the same gates and ledger, without them.

### Unplug Any Sponsor (Nothing Is Bolted On)

| Unplug This | What Halts Cleanly | Code |
|---|---|---|
| **Omega** (`@future-agi/omega-core`, `-memory` `1.5.0`) | No unit workflow or checkpoints, no Reviewer agent, no durable work queue, no `SqliteByteStore` per-model cooldown state, no `LocalSandbox({inheritEnv:false})` isolation, no `FileMemoryStore` cross-unit lessons across restarts. | `src/unit-workflow.ts`, `src/reviewer.ts`, `src/surveyor.ts`, `src/state.ts`, `src/patcher.ts`, `src/lessons.ts` |
| **Tirion** (`tirion` headless CLI) | Zero regression tests or patches written. 100% of `crosscheck/src/` and `tests/` and every fork PR are authored by Tirion. | `src/ladder.ts`, `src/patcher.ts`, [`runs/build-sessions/`](./runs/build-sessions/) |
| **SonarQube Cloud** (`Sahvendra7_crosscheck`, `Sahvendra7_umami`) | `Gatekeeper` blocks merge unless `analyzedSha === headSha` and gate is `OK` (and drives live RED → Tirion fix-up → GREEN); `Integrator` refuses uncertified merges. | `src/gatekeeper.ts`, `src/integrator.ts`, `.github/workflows/sonar.yml` |

---

## Real Historical Benchmark: Umami `a6c909f3` Segment IDOR (RED → GREEN in 29s)

To prove CrossCheck catches **real production BOLA bugs** (not synthetic toys), we replayed Umami's historical commit `a6c909f3` (*"Fix IDOR for segment"*), where the route checked permission on the URL's `websiteId` but loaded the segment by `segmentId` alone.

Full raw logs, diffs, prompts, and Tirion session files live in [`runs/benchmarks/2026-12-19-a6c909f3/`](./runs/benchmarks/2026-12-19-a6c909f3/).

| Server (Full 147-Rule Surface) | Pass | Breach | Broken | Skipped | `segments.spec.ts` |
|---|---:|---:|---:|---:|---|
| **RED** (`a6c909f3^`, pre-fix) | 123 | **3** (`GET`/`POST`/`DELETE` parent-swap) | 0 | 21 | **4 failed** (3 new + 1 upstream) |
| **GREEN** (`a6c909f3`, Umami's real fix) | **126** | **0** | 0 | 21 | **11 passed** |
| **GREEN** (**Tirion's independent 29s fix**) | **126** | **0** | 0 | 21 | **11 passed** |

- Without seeing Umami's real fix, Tirion independently replaced the lookup with `getWebsiteSegment(websiteId, segmentId)` (`+8 -4` lines in 29s) with **zero over-blocking** across all 126 active rules, and wrote 3 regression tests (`57s`) covering hostile, outsider, **swapped IDs**, owner, and collaborator.
- In addition, **`crosscheck eval`** ([`docs/EVALS.md`](./docs/EVALS.md)) provides a **18/18** deterministic offline oracle benchmark (**100% precision, 100% recall, 0% FPR**) runnable offline with zero API keys.

### Second benchmark: a real bug class CrossCheck first missed

Umami `f8b51b1d8` and `cd130e47c` fixed users downgraded to `view-only` who could still write through a team role. With both fixes reversed, our original three-identity probe found **nothing**. We added a fourth identity, `view-only`, and it found **23** breaches there and **0** on today's Umami. Tirion's 32-second fix for one of those rules cleared 12 of the 23. The identity was added *because of* these bugs, so this shows coverage of the class, not a blind detection: [`runs/benchmarks/2026-12-21-view-only/`](./runs/benchmarks/2026-12-21-view-only/).

### A third question: does leaving the team end the access?

The newest identity, `ex-member`, is a team manager who logs in and is then removed. Their login still works, so only a fresh membership check stops them. Today's Umami refused them on all **116** routes we could probe. In Shift 4 the crew merged 98 tests that pin this.

---

## The Nights

| Run | Alone for | Merged | What happened |
|---|---:|---:|---|
| [Shift 1](./runs/overnight-2026-12-19/), 19 Dec | 6 h 35 m | 29 | 14 more held because Sonar never answered; all 14 redone and merged the next morning |
| [Shift 2](./runs/overnight-2-2026-12-20/), 20 Dec | 8 h 07 m | 68 | 6 jobs failed before a pull request; 1 conflicted, later redone |
| [Shift 3](./runs/overnight-3-2026-12-22/), 22 Dec | 5 h 13 m | 39 | First night with a checkpointed Omega workflow per job and the Reviewer; 18 of its tests were too weak |
| [Reruns](./runs/swap-rerun-2026-12-22/), 22 Dec | 2 h 38 m | 27 | Corrected tests merged next to the weak ones |
| [Shift 4](./runs/overnight-4-2026-12-22/), 22–23 Dec | 9 h 42 m | 98 | All tests for the `ex-member` identity. We stopped it once, 21 minutes in, to change the model order; 2 jobs failed and 31 were not started |

Requeues, trials, the local-model run and the Sonar red-to-green proof make up the rest of the 287: [every run, with times and ledger checks](./docs/RUNS.md).

---

## What Broke & What CrossCheck Refused to Touch

Real overnight engineering isn't spotless — here are the real bugs, rate limits, anti-tampering catches, and refusals CrossCheck surfaced and kept in the record:

1. **Anti-tampering refusal caught live in Shift #2 (`untrusted_node_modules`):** On 2 units (`goals/{goalId}` and `pageviews`), Tirion created a `node_modules` folder inside the worktree. CrossCheck refused to run `TEST_RUN` or open a PR because an agent-created `node_modules` could smuggle a fake test runner.
2. **Parent-swap blind spot caught by real benchmark:** CrossCheck's initial naive hostile probe missed `a6c909f3^` because the attacker pairs their *own* `websiteId` with the victim's `segmentId`. Tirion added parent-swap probes (`2cdc921`) and body/read-back verification (`793434f`, `30ab300`), eliminating 5 false-positive `200` empty-body routes (kept as `-v1` files in the benchmark folder).
3. **14 SonarQube Cloud timeouts held fail-closed in Shift #1 → 14/14 cleared; PR `#97` conflict held fail-closed in Shift #2 → replaced by `#140`:** When fork Actions paused in Shift #1, CrossCheck refused every uncertified merge and cleared 14/14 (`#54`–`#67`) once re-enabled. In Shift #2, PR `#97` conflicted with `#98` so GitHub skipped Sonar CI; CrossCheck held `#97` fail-closed until it was cleanly redone and merged as **PR `#140`**.
4. **Live Sonar RED → fail-closed (`#68`) → coverage-aware fix-up (`#70`):** In `runs/sonar-red-to-green/sonar-red-2026-12-20-r2/`, Tirion fixed both seeded bugs (`S1764`, `S3923`) on PR `#68` but left new-code coverage at 0.0%; CrossCheck held `#68` fail-closed (`SONAR_FIXUP_FAILED`). After making the fix-up prompt coverage-aware (`b2bec36`), PR `#70` fixed both bugs, added a Vitest unit test, flipped Sonar `ERROR → OK`, and merged cleanly.
5. **10 bad units blocked pre-PR + 33 live provider fallbacks:** Across the first two shifts and their requeue and redo runs, pre-PR gates blocked 10 bad units (4 in Shift #1 + 6 in Shift #2) before any PR opened, while 33 live provider fallbacks (Copilot 429s + multi-key Gemini `RESOURCE_EXHAUSTED`) failed over automatically with `0` crash loops.
6. **Human-in-the-loop refusals & `$0` local Ollama reality check:** `autoMergeFixes` defaults to `false`, 13 ambiguous/destructive admin routes stay escalated to **Needs you**, and our `$0` Ollama ablation (`qwen3.5:9b`) proved full pipeline parity (`PR #69` merged) while honestly documenting its 33% solve rate and 25–30 min/unit speed.
7. **Our crew merged 20 tests that would have missed the bug.** Shift #3's 18 parent-swap tests, and the 2 annotation ones merged in the trials before it, used an attacker who owned nothing, so the request was refused before it reached the check under test. They passed Sonar, the 2× soak and the Reviewer. We found it by running merged tests against a build of Umami with the real bug put back: the two segment tests from that night passed there, when they should have failed. Tirion fixed the instructions, the Reviewer's rule and the "already covered" rule (sessions 53–55), and the crew merged 27 corrected tests. All 3 corrected segment tests now fail on the buggy build and pass on the healthy one. Results, limits and raw output: [`runs/benchmarks/2026-12-22-merged-tests/`](./runs/benchmarks/2026-12-22-merged-tests/).
8. **A queue lease that expired mid-unit crashed Trial A 5 times.** The launcher restarted the crew each time, and no PR was opened or merged twice. Session 50 (`ae8c031`) keeps the lease for the whole run; no run has crashed since.

---

## Verify in 60 Seconds

```bash
npm ci && npm run build && npm test && npm run typecheck

# 1. Deterministic offline oracle evaluation suite (18/18, zero API keys)
node dist/cli.js eval

#    The Reviewer workflow against planted bad diffs, through Omega's WorkflowEvalRunner
node dist/cli.js eval --workflow

# 2. Offline pull-the-plug (SIGKILL) crash-resume drill (zero API keys)
mkdir -p .crosscheck/judge-drill
node dist/cli.js survey --spec fixtures/umami/openapi.json --roles fixtures/umami/constants.ts --out .crosscheck/judge-drill --db .crosscheck/judge-drill/run.db
node dist/cli.js drill --db .crosscheck/judge-drill/run.db --policy .crosscheck/judge-drill/policy.json --policy-sha "$(shasum -a 256 .crosscheck/judge-drill/policy.json | cut -d' ' -f1)" --max-units 6

# 3. Generate Markdown + self-contained HTML Morning Report from the ledger
node dist/cli.js report --db .crosscheck/judge-drill/run.db --html .crosscheck/judge-drill/report.html
```

### Verify the real overnight runs from the raw ledgers

Every run's hash-chained ledger is published as plain JSONL next to its log and report, so you don't have to trust our summary:

```bash
node dist/cli.js verify --ledger runs/overnight-2-2026-12-20/ledger.jsonl
```

| Ledger | Events | Head hash (first 8 … last 5) |
|---|---:|---|
| `runs/overnight-2026-12-19/` | 760 | `6577c0a6…91e72` |
| `runs/requeue-2026-12-20/` | 206 | `f6157386…10881` |
| `runs/rerun-53-2026-12-20/` | 17 | `3b941cf0…376bd` |
| `runs/ablation-ollama-2026-12-20/` | 36 | `b48c98ac…36c12` |
| `runs/overnight-2-2026-12-20/` | 1,104 | `a577e4d1…0138e` |
| `runs/redo-97-2026-12-21/` | 23 | `e5f97f38…3ed18` |
| `runs/trial-2026-12-22/` | 173 | `42111a36…482e3` |
| `runs/trial-b-2026-12-22/` | 155 | `3fb52b5e…a12d4` |
| `runs/overnight-3-2026-12-22/` | 1,144 | `ded8682b…0eb5e` |
| `runs/trial-c-2026-12-22/` | 74 | `5e24376c…e5795` |
| `runs/swap-rerun-2026-12-22/` | 644 | `3094c5ee…e9ad1` |
| `runs/swap-redo-2026-12-22/` | 52 | `49551c5c…7b6e6` |
| `runs/overnight-4-2026-12-22/` (`run.jsonl`) | 2,370 | `717ea766…1cb28` |

Any edited, reordered or removed event in the middle breaks the chain. Cutting events off the *end* does not, which is why the counts and head hashes are listed here. The ledgers are published exactly as exported; in the 2026-12-22 `run.log` files the home folder path is shortened to `~/`.

### Path Guard (`CROSSCHECK_ALLOWED_ROOT`)
All CLI path flags (`--spec`, `--roles`, `--out`, `--db`, `--policy`, `--repo`, `--html`) are restricted to the current working directory unless `CROSSCHECK_ALLOWED_ROOT` is set:

```bash
export CROSSCHECK_ALLOWED_ROOT="$(dirname "$PWD")"
node dist/cli.js run --db .crosscheck/live/run.db --policy .crosscheck/live/policy.json --policy-sha <sha> --spec fixtures/umami/openapi.json --repo ../umami-fork --umami-url http://localhost:3100
```

---

## Tooling & Rule 03 Disclosure

- **Code Author:** **Tirion** (`0.5.0`) wrote 100% of `src/` and `tests/` in the headless sessions logged in [`runs/build-sessions/`](./runs/build-sessions/), including the ones that failed or hit a limit.
- **Runtime Orchestration:** **Omega** (`@future-agi/omega-core`, `-memory` `1.5.0`) + **SonarQube Cloud** (`Sahvendra7_crosscheck`, `Sahvendra7_umami`).
- **Auxiliary Planning & Review:** Claude Code and Gemini were used for architecture research, prompt orchestration, external test/CI verification, and documentation drafts. *(Disclosed exceptions, written with Claude Code rather than Tirion: `.env.example`, which holds empty variable names only because Tirion's own safety rule blocks `.env*` files; and the 22-line `.tirion/pre-tool-guard.sh` with its `.tirion/hooks.json`, a safety net loaded around Tirion itself.)*
- **Target Safety:** CrossCheck may push to exactly one repository, the fork named in its target file ([`fixtures/umami/target.json`](./fixtures/umami/target.json), or `--target <file>`). At startup it checks with GitHub that this really is a fork of the configured upstream. The upstream is always refused, and `umami-software/umami` is refused even if a target file leaves it out; `.tirion/hooks.json` blocks it inside unit sessions too.
- **Using it on another repo:** the target file covers the repositories, Sonar project and prompt facts. The policy survey and the probe's test users are still written for Umami's API, so another app needs its own versions of those.
