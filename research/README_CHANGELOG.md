# README changes, 2026-12-23

The README went from about 2,800 words to about 2,100. No application code changed.

| Change | Why | Learned from |
|---|---|---|
| Opens with the user's question | the old first line needed security knowledge | Precedent Graph |
| Results and a real screenshot come first | proof before explanation | Recall Tracer, Dibs |
| Says early that no new hole was found and 20 tests were weak | readers would assume otherwise | Gatekeeper, flagsmith-prove-it |
| The swapped-ID attack has its own section and diagram | it is the cleverest part and was buried | Precedent Graph |
| Follows PR #309 from attack to merge | one real case beats a feature list | Bugline, Dibs |
| Simple crew diagram and one rule: code decides | replaces a 30-line ASCII diagram | Recall Tracer, Dibs |
| One line per tool, with what stops without it | the old table listed class names | CareCircle, Bugline |
| Shift 4's real recovery added | it was only in the ledger | Dibs, linking claims to artifacts |
| Try-it steps name their stand-ins and expected output | honest and quicker | Dibs, Recall Tracer |
| Limits section | they were scattered or missing | Precedent Graph, FlagGuard |

## Corrected

- "Every API route that takes an ID" is now 126 of 147 probed, with the reasons for the other 21.
- The benchmark now says that one old route file was put into today's Umami.
- The removed-teammate tests are described as not yet proven on a broken build.
- A broken link to the crash drill in `JUDGES.md` works again.

## Moved, not deleted

| What | Now in |
|---|---|
| Ledger table with hashes, and the path guard | [`docs/VERIFY.md`](../docs/VERIFY.md) |
| The full "What broke" list | [`docs/WHAT-BROKE.md`](../docs/WHAT-BROKE.md) |
| Merge conditions, class names, package detail | already in [`JUDGES.md`](../JUDGES.md) |

## Left out

- The 65-of-147 baseline gap. It is still in `JUDGES.md`, but I did not find its raw data in the repo, so the README does not lead with it.
- The fork's gate badge. It is green while the fork's overall rating is E, which could mislead.

## Added

- `docs/assets/morning-report-shift-4.png`: the published HTML report, cropped.
- `docs/assets/pr-309-attack-replay.png`: the public GitHub page, cropped.
