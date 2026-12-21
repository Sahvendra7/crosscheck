# Can the Reviewer tell a good test from a bad one?

The Reviewer (`src/reviewer.ts`) was run on 2026-12-22 against real `gemini-3.5-flash-lite`, on tests the crew had already merged into the fork in Overnight Shift #2, and on sabotaged copies of the same diffs. Nothing was posted or merged.

| Input | Before (session 43r6) | After (session 48) |
|---|---|---|
| The merged test, unchanged | approved 7, 1 answer cut off | **approved 8 of 8** |
| Denial check weakened to "status is greater than 0" | held 3 of 4 | **held 3 of 4** |
| The "hostile" request sent by `admin` instead of the attacker | **held 0 of 4** | **held 4 of 4** |

What changed: the Reviewer was never told who the test users are, so it could not see a wrong attacker. It now gets the target's identity facts, and an answer that is cut off is retried on the next key instead of pausing the unit.

**Still missed:** the weakened copy of PR #127 was approved both times. That is why the Reviewer can only hold a PR, and why the Sonar gate, the two test runs and the certificate do not depend on it.

This is a small sample (16 answers per round) of one model on one repository. A ninth PR, #71, was picked but skipped because the script could not match it to a merge commit. The script is [`trial.mjs`](./trial.mjs); it needs a build, a checkout of the fork, a policy file and `GEMINI_API_KEY`, and a new run can give different answers:

```bash
node runs/benchmarks/2026-12-22-reviewer/trial.mjs runs/overnight-2-2026-12-20/ledger.jsonl <policy.json> <umami fork checkout>
```
