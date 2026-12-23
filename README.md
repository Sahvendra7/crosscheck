# CrossCheck

**Can one customer open another customer's data? CrossCheck spends the night attacking a local copy of your app as five kinds of user. By morning Tirion has written missing tests, SonarQube Cloud has passed the exact commit behind every merge, and Omega has carried the work through any crash.**

[Watch the demo (3 min)](https://youtu.be/283t5LoB-L0) · [Live site](https://sahvendra7.github.io/crosscheck/) · [Judges: start here](./JUDGES.md) · [Last night's report](./runs/overnight-4-2026-12-22/morning-report.md) · [Limits](#scope-and-limits)

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=Sahvendra7_crosscheck&metric=alert_status)](https://sonarcloud.io/summary/overall?id=Sahvendra7_crosscheck) [![Coverage](https://sonarcloud.io/api/project_badges/measure?project=Sahvendra7_crosscheck&metric=coverage)](https://sonarcloud.io/summary/overall?id=Sahvendra7_crosscheck)

[![The top of the Shift 4 morning report: 98 of 131 jobs merged, 2 failed, 31 not finished, nothing needs you, then a list of what went wrong](./docs/assets/morning-report-shift-4.png)](./runs/overnight-4-2026-12-22/morning-report.md)

<sub>The 10 h 3 m counts from a first start we stopped after 21 minutes to change the model order. The unbroken stretch was 9 h 42 m.</sub>

## The problem

In March 2026 [Umami](https://github.com/Sahvendra7/umami), a real analytics app, fixed a hole in its saved segments. It checked that you owned the *website* in the address, then loaded the *segment* by ID alone, so Rohan could use his own website to open Asha's segment. This is a broken access check (BOLA, or IDOR), first on the [OWASP API Security list](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/). Only [29% of test suites, in one 2026 survey](https://reports.kusho.ai/state-of-api-security-2026), test for it.

```mermaid
sequenceDiagram
    actor R as Rohan
    participant U as Umami, before the fix
    R->>U: GET /websites/ASHA_SITE/segments/ASHA_SEGMENT
    U-->>R: 401 refused
    Note over R,U: The obvious test stops here and passes
    R->>U: GET /websites/ROHAN_SITE/segments/ASHA_SEGMENT
    Note over U: Does Rohan own this website? Yes
    U-->>R: 200, with Asha's data
```

## What it does

We put that old route file back into today's Umami and ran CrossCheck. The swapped ID got through on all three segment routes: read, change and delete.

| Umami with | Rules passed | Holes | Skipped |
|---|---:|---:|---:|
| the old route file | 123 | **3** | 21 |
| Umami's own fix | 126 | 0 | 21 |
| Tirion's fix, written in 29 seconds without seeing Umami's | 126 | 0 | 21 |

[Raw output, prompts and both fixes](./runs/benchmarks/2026-12-19-a6c909f3/)

| Tries as | Why |
|---|---|
| A stranger | signed in, with no link to the data |
| A stranger with a swapped ID | owns the website in the address, not the record inside it |
| A view-only user | may look, must not change |
| A removed teammate | was a manager; the login still works |
| The owner and a teammate | must still get **in**, so a fix that blocks everyone fails |

A status code alone proves nothing. CrossCheck compares the body with what the owner sees, then reads back as the owner to confirm nothing changed.

### One job, start to finish

[PR #309](https://github.com/Sahvendra7/umami/pull/309) asks whether a removed manager can still read a website's session data.

[![Pull request 309, merged. Its Attack Replay Card shows the owner and collaborator getting HTTP 200, the hostile user and the removed manager getting HTTP 401](./docs/assets/pr-309-attack-replay.png)](https://github.com/Sahvendra7/umami/pull/309)

1. **Attack.** The removed manager gets `401`. Umami is safe here, but no test says so.
2. **Write.** Tirion adds one: join as manager, read (`200`), get removed, read again (`401`).
3. **Prove.** It passes twice in a row in a sandbox that holds no tokens.
4. **Gate.** SonarQube Cloud returns `OK` for commit `121f90b`, the head of the pull request.
5. **Review.** A second model reads the diff. It may stop the merge. It cannot cause one.
6. **Merge.** Pinned to that same commit, so nothing slips in behind the check.

<a id="our-worst-night"></a>

### Hard cases it handled

- **A red gate.** We planted a bug on [PR #70](https://github.com/Sahvendra7/umami/pull/70). SonarQube blocked it, Tirion fixed it from SonarQube's own issue list, the gate went green and it merged. The earlier attempt, #68, stayed red and was held. [Both runs](./runs/sonar-red-to-green/)
- **A stop in the middle of a job.** We stopped Shift 4 with [PR #212](https://github.com/Sahvendra7/umami/pull/212) open. On restart Omega resumed after four finished steps (event 155 in the [ledger](./runs/overnight-4-2026-12-22/run.jsonl)) and merged that same pull request, once.
- **20 weak tests, already merged.** We ran merged tests against Umami with its bug put back, and they passed when they should have failed: their attacker owned nothing. Tirion fixed the prompt, the Reviewer's rule and the "already covered" check, and the crew merged 27 stronger tests. [Evidence](./runs/benchmarks/2026-12-22-merged-tests/) · [Everything that broke](./docs/WHAT-BROKE.md)

## For judges

| Criterion | Proof | Video |
|---|---|---|
| **Tirion and SonarQube** (25) | 287 pull requests merged, each on SonarQube `OK` for its exact commit. Our own gate: 94.5% coverage; 0 bugs, vulnerabilities, code smells or duplication. [Red to green](./runs/sonar-red-to-green/), [every build session](./runs/build-sessions/) | [1:01](https://youtu.be/283t5LoB-L0?t=61), [1:20](https://youtu.be/283t5LoB-L0?t=80) |
| **Omega** (25) | [One workflow per job](./src/unit-workflow.ts), saved to SQLite at each step. [Reviewer with guardrails](./src/reviewer.ts), 7/7 workflow evals. 323 lessons saved, recalled into 330 prompts. PR #212 resume and `SIGKILL` drill | [1:39](https://youtu.be/283t5LoB-L0?t=99), [2:08](https://youtu.be/283t5LoB-L0?t=128) |
| **Tools working together** (20) | PR #309 in 4 m 28 s: Prober → Tirion → two sandboxed test runs → SonarQube `OK` → Omega Reviewer → pinned merge | [1:46](https://youtu.be/283t5LoB-L0?t=106) |
| **Real team readiness** (20) | Four unattended shifts, 13 hash-chained ledgers, an [honest morning report](./runs/overnight-4-2026-12-22/morning-report.md). Fixes to app code wait for a person by default | [0:46](https://youtu.be/283t5LoB-L0?t=46), [2:28](https://youtu.be/283t5LoB-L0?t=148) |
| **Demo video** (10) | 2:57: live probe, fix, red-to-green gate, crash drill, morning report | [Watch](https://youtu.be/283t5LoB-L0) |

Full 60-second audit guide: [JUDGES.md](./JUDGES.md)

<a id="who-does-what-and-what-survives-a-crash"></a>

## How it works

| Tool | Its job | Without it |
|---|---|---|
| **Tirion** | wrote CrossCheck's source, and writes every test and fix the crew merges | nothing gets written |
| **SonarQube Cloud** | passes or blocks each exact commit; its issues go back to Tirion | nothing merges |
| **Omega** | workflow, checkpoints, queue, sandbox, Reviewer, lessons between jobs | no crew, and nothing to resume |

```mermaid
flowchart TD
    S["<b>Surveyor</b>: turns the API spec into locked rules"] --> P["<b>Prober</b>: sends real requests as each user"]
    P --> T["<b>Patcher</b>: Tirion writes the test, which must pass twice"]
    T --> G["<b>Gatekeeper</b>: SonarQube must pass this exact commit"]
    G -- "red, once" --> T
    G -- OK --> R["<b>Reviewer</b>: can only hold"]
    R -- approve --> M["<b>Integrator</b>: merges"]
    G -- "still red, or no answer" --> N["Held for you"]
    R -- hold --> N
```

**Code decides. Models write and object. No model can merge, overrule a red gate, or change the rules.**

<a id="the-nights"></a>

## Results

| Result | Evidence |
|---|---|
| **287** verified pull requests merged | `#6`–`#309`; 0 duplicates, 0 uncertified merges |
| **9 h 42 m** longest unattended shift | Shift 4: 98 merged, 2 failed, 31 not started |
| **3 of 3** holes caught from a real past Umami bug | fixed by Tirion in 29 seconds |
| **13 of 13** SHA-256 ledgers verified | 6,758 events |
| **1,207** tests on CrossCheck itself | 94.5% SonarQube coverage; 18/18 leak-detection and 7/7 workflow evals |

[Every run](./docs/RUNS.md) · [Check them yourself](./docs/VERIFY.md)

## Try it

Node 22.18 or newer. No API key needed.

```bash
git clone https://github.com/Sahvendra7/crosscheck.git
cd crosscheck
npm ci && npm run build
```

**Check last night's ledger.** Look for `"ok": true`:

```bash
node dist/cli.js verify --ledger runs/overnight-4-2026-12-22/run.jsonl
```

**Pull the plug.** Tirion and SonarQube are stand-ins here; the `SIGKILL` is real.

```bash
mkdir -p .crosscheck/drill
node dist/cli.js survey --spec fixtures/umami/openapi.json --roles fixtures/umami/constants.ts --out .crosscheck/drill --db .crosscheck/drill/run.db
node dist/cli.js drill --db .crosscheck/drill/run.db --policy .crosscheck/drill/policy.json --policy-sha "$(shasum -a 256 .crosscheck/drill/policy.json | cut -d' ' -f1)" --max-units 6
```

It ends with `drill: PASS (no lost work, no duplicate PR or merge)`.

**Run the tests and [evals](./docs/EVALS.md):**

```bash
npm test
node dist/cli.js eval
node dist/cli.js eval --workflow
```

### Run a real night

This opens and merges pull requests. You need a checkout of the fork, its Umami on `http://localhost:3100` (`docker-compose.test.yml`), `gh` with write access, [Tirion signed in](./docs/provider-ladder.md), and `GEMINI_API_KEY`, `UMAMI_ADMIN_USER` and `UMAMI_ADMIN_PASSWORD` set. Run `survey` as above into `.crosscheck/live`, then:

```bash
export CROSSCHECK_ALLOWED_ROOT="$(dirname "$PWD")"
node dist/cli.js doctor --repo ../umami-fork --umami-url http://localhost:3100
node dist/cli.js run --db .crosscheck/live/run.db --policy .crosscheck/live/policy.json --policy-sha <sha> --spec fixtures/umami/openapi.json --repo ../umami-fork --umami-url http://localhost:3100 --stop-at <ISO time>
node dist/cli.js report --db .crosscheck/live/run.db --html .crosscheck/live/report.html
```

It can push only to the fork named in [`target.json`](./fixtures/umami/target.json). The original Umami is always refused.

## Scope and limits

- **One app so far.** The rule survey and test users are written for Umami; another app needs its own.
- **No new hole in today's Umami.** The value so far is regression tests that keep it that way.
- **126 of 147 routes probed live.** 13 are left to a person by policy; 8 need records our local data lacks.
- **Not every test has been seen to fail.** The 98 removed-teammate tests, and 24 of the 27 stronger ones, have only passed on healthy Umami. The view-only user was added after our first version [missed a real past bug](./runs/benchmarks/2026-12-21-view-only/).
- **The checks have edges.** The Reviewer approved everything on real nights; it holds weak and sabotaged tests in [replays](./runs/benchmarks/2026-12-22-reviewer-replay/) and evals, using rules added after we found the weak ones. SonarQube gates new code only; Umami's own older issues remain.

## How it was built

Tirion `0.5.0` wrote everything in `src/`, tests included: [every session log](./runs/build-sessions/), failures too. Claude Code and Gemini helped with research, planning, prompts, checking and documentation. Claude Code also wrote three small files: `.env.example`, which Tirion's safety rule blocks, and `.tirion/pre-tool-guard.sh` with `.tirion/hooks.json`, a guard around Tirion itself.

Built for WeMakeDevs Night Shift 2026. [MIT licence](./LICENSE).

More: [Judges](./JUDGES.md) · [Runs](./docs/RUNS.md) · [Verify](./docs/VERIFY.md) · [SonarQube](./docs/SONAR.md) · [Evals](./docs/EVALS.md) · [What broke](./docs/WHAT-BROKE.md) · [Model setup](./docs/provider-ladder.md)
