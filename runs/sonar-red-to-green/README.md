# Live proof: SonarQube RED → Tirion fix-up → SonarQube GREEN → merged (2026-12-20)

**Target:** `Sahvendra7/umami`, unit `test:GET /api/websites/{websiteId}/funnels`.

**Command** (CrossCheck at `b2bec36`):

```bash
crosscheck run --seed-sonar-red ...
```

**The red is seeded, and the ledger says so.** `--seed-sonar-red` adds one commit with a known bug pattern (`src/lib/crosscheck-sonar-drill.ts`). The ledger records a `SONAR_RED_SEEDED` event, and the Morning Report labels the unit "seeded red (demo)". Everything after the seed is the real, unscripted loop: the Sonar analysis, the issue fetch, Tirion's fix, the second analysis and the merge.

## The successful run: `sonar-red-2026-12-20-r3/`, PR [#70](https://github.com/Sahvendra7/umami/pull/70), merged

| Step | Commit | Evidence (ledger event) |
|---|---|---|
| Tirion writes the regression test, which passes a 2x soak in the sandbox | `00a7a6d1` | `TEST_RUN pass` (Copilot added no test, so the crew escalated to Claude) |
| Seeded bug commit | `2224bd43` | `SONAR_RED_SEEDED` |
| PR opened | `2224bd43` | `PR_OPENED #70` |
| **SonarQube RED** on the exact head | `2224bd43` | `GATE_VERDICT ERROR`: `new_reliability_rating` 3 > 1, `new_coverage` 0.0 < 80 |
| Issues fetched from SonarQube Cloud | | `SONAR_FIXUP_STARTED`: `typescript:S1764` MAJOR BUG at `src/lib/crosscheck-sonar-drill.ts:3`, and `typescript:S3923` MAJOR BUG at the same line |
| Tirion fix-up on the same branch | `f2bc53cd` | Removes the identical sub-expression and the constant ternary, and adds `src/lib/crosscheck-sonar-drill.test.ts` (Vitest) so the new lines are covered. The test run still passes. The Copilot tier hit a 429, so the fix-up ran on Claude. |
| Pushed to the same PR | `f2bc53cd` | `SONAR_FIXUP_PUSHED` (no second `PR_OPENED`) |
| **SonarQube GREEN** on the new head | `f2bc53cd` | `GATE_VERDICT OK`, `SONAR_FIXUP_PASSED` |
| Certificate and merge (`--match-head-commit`) | merge `90271fb3` | `CERTIFICATE`, `MERGED` at 13:39:39Z |

`verify` is ok: the chain is intact, with no duplicate PRs, no duplicate merges and no uncertified merges.

## The runs before it, kept on purpose

**`sonar-red-2026-12-20/`: the unit failed before any PR.**

- After 10 s, the Copilot tier exited with `permission_fail`: `fail-on-ask` denied a request.
- In that version a permission failure ended the unit instead of trying the next tier.
- Fixed in `b2bec36`: `permission_fail` now falls through to the next tier.

**`sonar-red-2026-12-20-r2/`: PR #68 failed closed.**

- Red on `f35a19d5`. Tirion's fix-up `2873c4b1` removed both bugs, so reliability went back to A.
- Coverage on new code stayed 0.0%, because the fix-up prompt only asked for route tests, and Sonar's coverage here comes from Vitest lcov.
- The second verdict was `ERROR`, so the crew recorded `SONAR_FIXUP_FAILED` and `NEEDS_YOU` and **held the PR**. It never force-merged.
- Fixed in `b2bec36`: the fix-up prompt is coverage-aware.
- PR #68 was then closed as superseded, and the unit was rerun as r3.

Each folder has `verify.json`, `report.md`, `report.html` and `run.log`.
