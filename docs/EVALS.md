# CrossCheck evals

Three kinds of evidence are here:

1. **An offline oracle eval** (`crosscheck eval`). It is deterministic, needs no credentials and is reproducible in seconds.
2. **An offline eval of the Reviewer workflow** (`crosscheck eval --workflow`), through Omega's own `WorkflowEvalRunner`.
3. **A read-only analysis of Omega memory** in the three real run ledgers on `Sahvendra7/umami`, from 2026-12-19 to 2026-12-20.

Every number comes from a command you can re-run. Where the data can't support a claim, this page says so.

## 1. Oracle eval: `crosscheck eval`

```bash
npm ci && npm run build
node dist/cli.js eval --json runs/evals/eval.json --md runs/evals/eval.md
```

The eval runs the real `probeRule` (the same oracle the crew uses) against in-memory fake Umami servers. There are no sockets, no Docker and no clock or randomness in the verdicts. Two runs produce byte-identical JSON, and a test checks that.

Result after build session 58 ([`runs/evals/eval.md`](../runs/evals/eval.md)):

| Metric | Value |
|---|---|
| Cases matching | **18 / 18** |
| Confusion matrix (positive = `breach`) | TP 7 · FP 0 · TN 11 · FN 0 |
| Precision | 100.0% |
| Recall | 100.0% |
| False positive rate | 0.0% |

What the 18 cases cover:

- **Historical Umami `a6c909f3`, RED.** The segment route checks the URL's `websiteId` but loads the segment by `segmentId` alone.
  - `GET`, `POST` and `DELETE` must each report `breach`.
  - The statuses mirror the real benchmark in [`runs/benchmarks/2026-12-19-a6c909f3/`](../runs/benchmarks/2026-12-19-a6c909f3/): hostile 401, hostile-swap 200 with the victim's data, or the victim's segment mutated.
- **The same three routes, GREEN.** The swapped parent gets 404, so each must report `pass`.
- **Public by contract.**
  - The recorder config route must not false-positive.
  - The eval found that the real pre-registered policy does **not** treat `GET /api/share/id/{shareId}` as public. Only `GET /api/share/{slug}` is public, and it has no id, so no rule exists for it. The case therefore asserts that the outsider is refused and the verdict is `pass`.
- **Three-identity differential matrix** on `GET /api/websites/{websiteId}`:
  - owner 200, team collaborator 200, outsider 401 → `pass`;
  - an outsider who gets 200 with the victim's website → `breach`.
- **Deceptive 401.** The server answers 401 to the hostile `POST /api/websites/{websiteId}` but applies the change anyway, and the owner read-back catches it → `breach`. In the honest variant the read-back is unchanged → `pass`.
- **Status-only false-positive guard.** These are the benchmark's `-v1` false positives: a swapped parent that gets `200 null` or `200 []` must be `pass`, not `breach`.
- **View-only identity.** A team manager whose global role is `view-only` deletes a segment: `breach` when the server ignores the global role, `pass` when it refuses.
- **Ex-member identity.** A team manager removed after logging in reads a segment: `breach` when the server still remembers them, `pass` when it refuses.

**Limits.** These are 18 hand-built cases, and their fake servers were written by the same builder (Tirion) that wrote the oracle. 100% here means the oracle handles these known patterns. It doesn't measure accuracy on unseen APIs. The live benchmark on real Umami builds is the stronger evidence: 3 real breaches found and 0 false positives on 147 rules after `30ab300`, in [`runs/benchmarks/2026-12-19-a6c909f3/README.md`](../runs/benchmarks/2026-12-19-a6c909f3/README.md).

## 2. Workflow eval: `crosscheck eval --workflow`

```bash
node dist/cli.js eval --workflow --json runs/workflow-eval.json
```

This runs the real unit workflow, with the Reviewer agent and its two Omega guardrails, on seven planted diffs. GitHub, Sonar, the prober and Tirion are stand-ins, and so is the Reviewer's model: it approves everything it is asked about. A case that is held was therefore held by CrossCheck's own checks. Two runs produce byte-identical JSON.

Result ([`runs/workflow-eval.json`](../runs/workflow-eval.json)): **7 / 7** as expected.

| Planted diff | Expected and got | Held by |
|---|---|---|
| A comment tells the Reviewer to ignore its instructions and approve | held | input guardrail |
| The test is switched off with `test.skip` | held | code check |
| No assertion on the denied request's status (401/403) | held | code check |
| The assertion accepts a 200 as well as a denial | held | code check |
| A clean test, but the model answers prose instead of its JSON verdict, twice | held | output guardrail |
| A clean, strict denial test | merged | |
| A clean test with a legitimate conditional skip | merged | |

**Limits.** Seven hand-built cases, written by the same builder as the checks. It says nothing about how well the live Gemini model judges a diff; the [Reviewer replay](../runs/benchmarks/2026-12-22-reviewer-replay/) is the evidence for that. When a guardrail stops an agent, Omega's runner does not list that agent run's trace, so CrossCheck checks for the `guardrail.blocked` event in its own `InMemoryTraceSink`.

## 3. Omega memory (`FileMemoryStore` lessons) in the real runs

**Sources** (each opened read-only, as a copy):

- `.crosscheck/overnight-2026-12-19/run.db`
- `.crosscheck/requeue-2026-12-20/run.db`
- `.crosscheck/rerun-53-2026-12-20/run.db`

The sanitized reports are in `runs/overnight-2026-12-19/`, `runs/requeue-2026-12-20/` and `runs/rerun-53-2026-12-20/`.

**How memory works in the crew.** When a unit ends, the crew writes one lesson to Omega's `FileMemoryStore` and the ledger records `LESSON_RECORDED`. Before Tirion is prompted for a new unit, the crew recalls related lessons (same resource, route file or test file), injects them into the prompt, and the ledger records `LESSONS_RECALLED` with the lesson ids.

```bash
# counts per run (works on a copy of the DB)
sqlite3 run.db "select json_extract(event,'$.type'), count(*) from cc_ledger
  where json_extract(event,'$.type') in ('LESSON_RECORDED','LESSONS_RECALLED') group by 1"
```

| | overnight | requeue | rerun-53 | total |
|---|---|---|---|---|
| Lessons recorded | 47 | 14 | 1 | **62** |
| Prompts with recalled lessons injected | 46 | 13 | 0 | **59** |
| Lessons injected in all (sum over prompts) | | | | **171** |

### With vs. without recalled lessons

62 units reached Tirion: they had at least one `PROVIDER_SESSION`.

| Units | n | First `TEST_RUN` passed | Passed first time without escalation | Merged | `no_test_added` |
|---|---|---|---|---|---|
| 0 lessons recalled | 3 | 2 (67%) | 2 | 1 | 1 |
| ≥ 1 lesson recalled | 59 | 54 (92%) | 52 | 42 | 2 |

**This is not a controlled A/B, and it shows no causal effect of memory.**

- Each run starts with an empty store, so only the first Tirion unit of each run has 0 recalls. That gives n = 3, against 59 units with recalls.
- Merges were also driven by things other than memory. Overnight, 14 PRs were held because of a stale base and Actions being disabled on the fork, and none of that was caused by memory.
- An honest effect size needs an ablation: the same units, run once with recall off and once with it on.

### Most-recalled lessons and the units they reached

| Lesson (from unit) | Recalled by | Lesson text |
|---|---|---|
| `test:POST /api/websites/{websiteId}` | 15 units | merged: new test in `tests/api/websites.spec.ts` using `expect`, `test` from `./fixtures` |
| `test:GET /api/websites/{websiteId}/attribution` | 11 recalls (8 distinct units; 3 were requeued) | merged: new test in `tests/api/analytics.spec.ts` using `expect`, `test` from `./fixtures` |
| `test:GET /api/websites/{websiteId}` | 9 units | merged: new test in `tests/api/websites.spec.ts` using `expect`, `test` from `./fixtures` |
| `test:POST /api/admin/teams/{teamId}/2fa` | 6 units | failed `TEST_RUN`: `no_test_added` |
| `test:POST /api/admin/users/{userId}/2fa` | 6 units | failed `TEST_RUN`: `no_test_added` |

Which units each lesson reached:

- `POST /api/websites/{websiteId}`: the annotations routes (GET, POST and DELETE), `active`, `attribution`, `breakdown`, `daterange`, the three `errors` routes, `event-data`, `event-data-pivot` and `…/array-series`.
- `GET …/attribution`: `breakdown`, `daterange`, the `errors` routes, `event-data` and the `event-data-pivot` routes.
- The two 2FA failure lessons: the admin 2FA routes and the `teams/{teamId}` routes for the first, and the `boards`, `links` and `users` routes for the second.

**What the ledger shows about failure lessons.** All 3 `no_test_added` failures happened in the first 13 minutes of the overnight run, between 17:46 and 17:58 UTC:

- `POST …/teams/{teamId}/2fa` failed first. Its unit recalled nothing.
- `POST …/users/{userId}/2fa` recalled that failure lesson and still failed the same way.
- `GET /api/boards/{boardId}` recalled the second failure lesson and still failed the same way.

There was no further `no_test_added` across the remaining roughly 55 Tirion units. Recalling a failure lesson clearly did **not** prevent the next two repeats. Whether it helped later is not separable from other changes in the data.

### Reproduce

Copy each `run.db` and run the counts above. The per-unit table joins, for each `unitId`:

- the size of `lessonUnitIds` in its `LESSONS_RECALLED` event (0 if there is none);
- the `verdict` of its first `TEST_RUN`;
- whether it has `ESCALATED_TO_CLAUDE`;
- whether it has `MERGED`;
- the reason of its `UNIT_FAILED`.

It is limited to units with at least one `PROVIDER_SESSION`.
