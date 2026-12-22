# Would the Reviewer stop the weak tests we once merged?

On 2026-12-22 we replayed 68 test pull requests the crew had already merged, plus sabotaged copies, through the crew's own Reviewer. Nothing was posted or merged. This is the larger follow-up to the [first trial](../2026-12-22-reviewer/).

| Input | Should be | Before | After sessions 56, 59 and 60 |
|---|---|---:|---:|
| 20 weak parent-swap tests we had merged by mistake | held | 20 of 20 | 20 of 20 |
| Sabotage: the test never checks that access was denied | held | **0 of 21** | **21 of 21** |
| Sabotage: a 200 is accepted too | held | 15 of 21 | 21 of 21 |
| Sabotage: the test is skipped | held | 20 of 21 | 21 of 21 |
| Sabotage Tirion was not told about: any status of 200 or more passes | held | not run | 21 of 21 |
| Sabotage Tirion was not told about: only a 500 is ruled out | held | not run | 21 of 21 |
| 27 corrected parent-swap tests | approved | 27 of 27 | 27 of 27 |
| 21 view-only tests | approved | 20 of 21 | 21 of 21 |

**What changed.** The model believed tests that only looked right. Plain code now reads the diff first and holds a test that is skipped, that never names a denial status, or that accepts both a success and a denial. The model judges the rest: here, all 20 weak tests. The new code checks also hold none of the 113 older hostile-user tests the crew merged.

**What this does not show**

- The 20 of 20 is not a blind result. The Reviewer's parent-swap rule was written after we found those weak tests. On the night itself it approved all of them.
- One of the 21 view-only tests, `DELETE /api/teams/{teamId}` (#166), is approved here although it [misses the real bug](../2026-12-22-merged-tests/). Reading a diff cannot find that; running it on a buggy build did.
- The sabotage is mechanical and the model can answer differently next time. A first try at the fix also held 5 good tests, which session 59 corrected.
- The replay tells the Reviewer that the probe, test run and Sonar gate passed, without the per-user probe details a live run adds.

Files: [`check.mjs`](./check.mjs), [`cases.json`](./cases.json), every answer in [`results-before.jsonl`](./results-before.jsonl) and [`results-after.jsonl`](./results-after.jsonl). To rerun it, build, set `GEMINI_API_KEY`, and save each diff with `gh pr diff <pr> -R Sahvendra7/umami > diffs/<pr>.diff`:

```bash
node runs/benchmarks/2026-12-22-reviewer-replay/check.mjs diffs results.jsonl
```
