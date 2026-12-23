# CrossCheck

**Can one customer open another customer's data? CrossCheck spends the night trying, and by morning the missing tests are merged.**

Change one ID in a web address and you should be refused. When you are not, that is a broken access check (BOLA, also called IDOR), first on the [OWASP API Security list](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/). Teams test that login works. Few test this: [29% of suites, in one 2026 survey](https://reports.kusho.ai/state-of-api-security-2026).

CrossCheck is an overnight crew for that gap. It attacks a local copy of your app as five kinds of user. **Tirion** writes the missing test, **SonarQube Cloud** must pass that exact commit, and **Omega** carries the work through crashes.

[Watch the demo (3 min)](https://youtu.be/283t5LoB-L0) · [Live site](https://sahvendra7.github.io/crosscheck/) · [Judges: start here](./JUDGES.md) · [Last night's report](./runs/overnight-4-2026-12-22/morning-report.md) · [Our worst night](#our-worst-night) · [Limits](#limits)

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=Sahvendra7_crosscheck&metric=alert_status)](https://sonarcloud.io/summary/overall?id=Sahvendra7_crosscheck) [![Coverage](https://sonarcloud.io/api/project_badges/measure?project=Sahvendra7_crosscheck&metric=coverage)](https://sonarcloud.io/summary/overall?id=Sahvendra7_crosscheck)

| Four nights on a fork of [Umami](https://github.com/Sahvendra7/umami), a real analytics app | |
|---|---|
| Pull requests written by Tirion and merged | **287**, each after SonarQube passed it |
| Longest night alone | **9 h 42 m**: 98 merged, 2 failed, 31 not started |
| Pull requests opened or merged twice, crashes included | **0** |
| A real past Umami hole, put back | **found**, then fixed by Tirion in 29 seconds |
| New holes in today's Umami | **0**. What was missing was the tests |
| Tests we merged that were too weak | **20**. [We caught them and say how](#our-worst-night) |

This is what was waiting on the last morning:

[![The top of the Shift 4 morning report: 98 of 131 jobs merged, 2 failed, 31 not finished, nothing needs you, then a list of what went wrong](./docs/assets/morning-report-shift-4.png)](./runs/overnight-4-2026-12-22/morning-report.md)

<sub>Its 10 h 3 m counts from a first start that we stopped after 21 minutes to change the model order. The unbroken stretch was 9 h 42 m.</sub>

## The attack most tests miss

In March 2026 Umami fixed a hole in its saved segments. The route checked that you owned the *website* in the address, then loaded the *segment* by its ID alone. So an attacker used their own website and someone else's segment:

```mermaid
sequenceDiagram
    actor M as Mallory
    participant U as Umami, before the fix
    M->>U: GET /websites/ALICE/segments/ALICE-SEGMENT
    U-->>M: 401 refused
    Note over M,U: The obvious test stops here and passes
    M->>U: GET /websites/MALLORY/segments/ALICE-SEGMENT
    Note over U: Does Mallory own this website? Yes
    U-->>M: 200, with Alice's data
```

We put that route file back into today's Umami and ran CrossCheck on it. The obvious attack was refused, as above. The swapped one got through on all three segment routes: read, change and delete.

| Umami with | Rules passed | Holes | Skipped |
|---|---:|---:|---:|
| the old route file | 123 | **3** | 21 |
| Umami's own fix | 126 | 0 | 21 |
| Tirion's fix, written in 29 seconds without seeing Umami's | 126 | 0 | 21 |

[Raw output, prompts and both fixes](./runs/benchmarks/2026-12-19-a6c909f3/)

### Who it tries as

| User | What makes them a test |
|---|---|
| A stranger | signed in, with no link to the data |
| A stranger with a swapped ID | owns the website in the address, not the record inside it |
| A view-only user | may look, must not change |
| A removed teammate | was a manager; the login still works |
| The owner and a teammate | must still get **in**, so a fix that blocks everyone fails |

A `200` alone is not counted as a leak, and a `401` alone is not counted as safe. CrossCheck compares the body with what the owner sees, then checks as the owner that nothing changed.

## One job, start to finish

The last pull request of the last night, [#309](https://github.com/Sahvendra7/umami/pull/309), asks whether a removed manager can still read a website's session data.

[![Pull request 309, merged. Its Attack Replay Card shows the owner and collaborator getting HTTP 200, the hostile user and the removed manager getting HTTP 401](./docs/assets/pr-309-attack-replay.png)](https://github.com/Sahvendra7/umami/pull/309)

1. **Attack.** The removed manager gets `401`. Umami is safe here, but no test says so.
2. **Write.** Tirion adds a test: join as manager, read (`200`), get removed, read again (`401`), and confirm the website is untouched.
3. **Prove.** The test passes twice in a row in a sandbox that holds no tokens.
4. **Gate.** SonarQube Cloud returns `OK` for commit `121f90b`, the head of the pull request.
5. **Review.** A second model reads the diff. It may stop the merge. It cannot cause one.
6. **Merge.** Pinned to that same commit, so nothing can slip in behind the check.

The crew uses our GitHub login, so the pull requests carry our name.

## How it works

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

**Code decides. Models write and object.** No model can merge, overrule a red gate or change the rules.

### Who does what, and what survives a crash

Each job is one Omega workflow ([`src/unit-workflow.ts`](./src/unit-workflow.ts)), saved to SQLite after every step. If the process dies, the job continues from its last finished step.

- **It happened for real.** We stopped Shift 4 while [PR #212](https://github.com/Sahvendra7/umami/pull/212) was open. After the restart the crew skipped the finished steps and merged that same pull request (event 155 in the [ledger](./runs/overnight-4-2026-12-22/run.jsonl)).
- **Every handover is on the record** in a hash-chained log. `crosscheck verify` fails a run that merged anything twice or without its certificate, and, since the Reviewer joined on 22 December, without its approval.
- **It fails closed.** When SonarQube did not answer for 14 pull requests on the first night, all 14 waited. They were redone and merged the next morning.

### What each tool does here

| Tool | Its job | Without it |
|---|---|---|
| **Tirion** | wrote CrossCheck's source, and writes every test and fix the crew merges ([`ladder.ts`](./src/ladder.ts), [`patcher.ts`](./src/patcher.ts)) | nothing gets written |
| **SonarQube Cloud** | passes or blocks each exact commit; its issues go back to Tirion to fix ([`gatekeeper.ts`](./src/gatekeeper.ts)) | nothing merges |
| **Omega** | workflow, checkpoints, queue, sandbox, the Reviewer and its guardrails, lessons carried between jobs ([`unit-workflow.ts`](./src/unit-workflow.ts), [`reviewer.ts`](./src/reviewer.ts), [`lessons.ts`](./src/lessons.ts)) | no crew, and nothing to resume |

**Red to green, live:** on [PR #70](https://github.com/Sahvendra7/umami/pull/70) we planted a bug on purpose. SonarQube blocked it, Tirion fixed it from SonarQube's own issue list, the gate went green and it merged. The attempt before it stayed red and was held. [Both are published](./runs/sonar-red-to-green/).

SonarQube also gates CrossCheck's own code: [what it found and how each issue was closed](./docs/SONAR.md).

## The nights

| Run | Alone for | Merged | What happened |
|---|---:|---:|---|
| [Shift 1](./runs/overnight-2026-12-19/), 19 Dec | 6 h 35 m | 29 | 14 more held because SonarQube never answered; all redone and merged the next morning |
| [Shift 2](./runs/overnight-2-2026-12-20/), 20 Dec | 8 h 07 m | 68 | 6 jobs failed before a pull request; 1 conflicted, later redone |
| [Shift 3](./runs/overnight-3-2026-12-22/), 22 Dec | 5 h 13 m | 39 | first night with the Omega workflow per job and the Reviewer; 18 tests were too weak |
| [Reruns](./runs/swap-rerun-2026-12-22/), 22 Dec | 2 h 38 m | 27 | corrected tests, merged beside the weak ones |
| [Shift 4](./runs/overnight-4-2026-12-22/), 22–23 Dec | 9 h 42 m | 98 | the removed-teammate tests; 2 jobs failed, 31 not started |

Smaller runs make up the rest of the 287. "Reruns" adds up three runs, and its time is the longest of them. [Every run, with times and ledger checks](./docs/RUNS.md).

### Our worst night

On Shift 3 the crew merged 18 tests that could not catch the bug they were written for. Two more had gone in just before. All 20 used an attacker who owned nothing, so Umami refused them at the front door and the real check was never reached. They passed SonarQube, two test runs and the Reviewer.

**A passing test proves little until you have seen it fail.** We found this by running merged tests against Umami with the real bug put back. The two we tried passed, and should have failed.

Tirion then corrected the instructions, the Reviewer's rule and the rule for "already covered", and the crew merged 27 better tests. The three that cover the original hole now fail on the broken build and pass on the healthy one. The other 24 have only been shown to pass on a healthy build. [Full write-up](./runs/benchmarks/2026-12-22-merged-tests/) · [Everything else that broke](./docs/WHAT-BROKE.md)

## Try it

You need Node 22.18 or newer. None of this needs an API key.

```bash
git clone https://github.com/Sahvendra7/crosscheck.git
cd crosscheck
npm ci && npm run build
```

**Check last night's ledger.** Look for `"ok": true`:

```bash
node dist/cli.js verify --ledger runs/overnight-4-2026-12-22/run.jsonl
```

**Pull the plug.** This kills the crew partway through a job, restarts it and checks that nothing was lost or done twice. Tirion and SonarQube are stand-ins here; the crash is real.

```bash
mkdir -p .crosscheck/drill
node dist/cli.js survey --spec fixtures/umami/openapi.json --roles fixtures/umami/constants.ts --out .crosscheck/drill --db .crosscheck/drill/run.db
node dist/cli.js drill --db .crosscheck/drill/run.db --policy .crosscheck/drill/policy.json --policy-sha "$(shasum -a 256 .crosscheck/drill/policy.json | cut -d' ' -f1)" --max-units 6
```

It ends with `drill: PASS (no lost work, no duplicate PR or merge)`.

**Run the tests and evals:**

```bash
npm test
node dist/cli.js eval
node dist/cli.js eval --workflow
```

Expect 1,207 tests, 18 of 18 leak-detection cases and 7 of 7 workflow cases. The evals are small and hand-built: [what they do and do not show](./docs/EVALS.md).

### Run a real night

A live run opens and merges pull requests, so it needs more:

- a checkout of the fork, and a disposable Umami on `http://localhost:3100` (the fork's `docker-compose.test.yml` starts one)
- `gh` signed in with write access to the fork
- Tirion signed in to at least one model: [setup](./docs/provider-ladder.md)
- `GEMINI_API_KEY` for the Reviewer, plus `UMAMI_ADMIN_USER` and `UMAMI_ADMIN_PASSWORD` for the local Umami

Run `survey` as above, but into `.crosscheck/live`. Then check the machine, start the night and write the report:

```bash
export CROSSCHECK_ALLOWED_ROOT="$(dirname "$PWD")"
node dist/cli.js doctor --repo ../umami-fork --umami-url http://localhost:3100
node dist/cli.js run --db .crosscheck/live/run.db --policy .crosscheck/live/policy.json --policy-sha <sha> --spec fixtures/umami/openapi.json --repo ../umami-fork --umami-url http://localhost:3100 --stop-at <ISO time>
node dist/cli.js report --db .crosscheck/live/run.db --html .crosscheck/live/report.html
```

It can push to one repository only: the fork named in [`target.json`](./fixtures/umami/target.json). The original Umami project is always refused. Fixes to application code wait for a person by default.

## Limits

- **One app so far.** The target file covers the repository and the SonarQube project. The rule survey and the test users are written for Umami, so another app needs its own.
- **No new hole found.** Today's Umami refused every attack we could send. The value so far is the tests that keep it that way.
- **Not every route.** Of 147 operations that take an ID, 126 were probed live. 13 are left to a person by policy, and 8 need records our local data does not have.
- **The view-only attacker came second.** We added it after our first version missed a real Umami bug. It then found [23 holes with that bug put back](./runs/benchmarks/2026-12-21-view-only/). That shows the class is covered, not that we would have found it blind.
- **The removed-teammate tests have not been seen to fail.** All 98 pass on healthy Umami. We have not run them on a broken build.
- **The Reviewer approved everything it saw on real nights.** It holds the weak tests [when we replay them](./runs/benchmarks/2026-12-22-reviewer-replay/), using rules we added after finding them.
- **The gate judges new code.** The fork as a whole still rates E for security and D for reliability on SonarQube, from issues in Umami's own source.

## How it was built

Tirion `0.5.0` wrote everything in `src/`, tests included. [Every session log is here](./runs/build-sessions/), failures too. Claude Code and Gemini helped with research, planning, prompts, checking and documentation.

Three small files were written with Claude Code instead: `.env.example`, because Tirion's own safety rule blocks `.env*` files, and `.tirion/pre-tool-guard.sh` with its `.tirion/hooks.json`, a safety net around Tirion itself.

Built for WeMakeDevs Night Shift 2026. [MIT licence](./LICENSE).
