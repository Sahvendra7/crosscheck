# Do the crew's merged tests catch the bug they are for?

A green test proves little until it has failed on broken code. On 2026-12-22 tests the crew had already merged into the fork were run, each one alone, against two builds of Umami: a healthy one, and one with a real, since-fixed bug put back. A useful test fails on the buggy build and passes on the healthy one.

| Tests | Buggy build | Healthy build | Verdict |
|---|---|---|---|
| 21 view-only tests (Shift #3) | 20 fail, 1 passes | 21 pass | 20 catch the bug, 1 does not |
| 2 segment parent-swap tests (Shift #3) | **both pass** | not run alone | **both miss the bug** |
| 3 segment parent-swap tests, after the fix (PRs #185, #186, #187) | 3 fail | 3 pass | all 3 catch the bug |

## What went wrong, and the fix

A parent-swap test asks: can someone reach another owner's record by putting their own website id in the URL? The 18 swap tests merged in Shift #3 used Umami's `viewer` account as the attacker, and so did the annotation tests merged in the trials just before it. `viewer` owns nothing, so it was refused at the website check and the test never reached the check it was written for. The crew's own instructions caused this, the Sonar gate could not see it, and the Reviewer approved the tests.

Tirion sessions 53 and 54 changed three things: the instructions now say the attacker must own the parent, an older test counts as cover only if its attacker does, and the Reviewer holds a swap test whose attacker does not. The corrected tests are added next to the weak ones, because the crew may not delete a test that used to run.

The Reviewer was then replayed on the merged weak tests: it held 17 of 17. The 18th, PR #146, could not be matched to its commit and was not replayed.

**The first fix was not enough.** In the rerun that followed, one unit (`DELETE /api/websites/{websiteId}/annotations/{annotationId}`) still ended as "already covered" by a weak `viewer` test: the model ignored the new instruction, and no Reviewer sees a unit that opens no PR. Session 55 replaces that trust with a fixed rule in the code: an existing test counts as swap cover only if its title says the attacker owns the parent. With that rule the crew redid the unit and merged a proper test (PR #210).

Umami itself was not left unchecked: the live Prober already sends this attack with an owner's account, separately from the tests.

## Limits

- The buggy segment build covers three endpoints. The other corrected swap tests have only been shown to pass on a healthy build.
- The view-only test that misses the bug is `DELETE /api/teams/{teamId}`.
- In the full API suite on the healthy build, 469 tests passed and 1 failed. The failing one is Umami's own (`event-data.spec.ts`): it expects an exact object and the API now also returns `grandTotal`.

## Files

- `view-only-on-buggy-umami.txt`, `view-only-on-healthy-umami.txt`
- `segment-swap-before-fix.txt`, `segment-swap-after-fix.txt`
- `reviewer-replay-of-weak-swap-tests.txt`
- `full-suite-healthy-umami.txt`: fork master after PR #211, which includes all 27 corrected parent-swap tests
