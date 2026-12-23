# How to present CrossCheck

Based on the [winner analysis](./WINNER_README_ANALYSIS.md) and the [project audit](./CURRENT_PROJECT_AUDIT.md). Scores are my judgement, not measurements.

## The choice

| Out of 5 | A. Can one customer open another's data? | B. The merge no model can cause | C. The crew that survives the night |
|---|---:|---:|---:|
| Clarity | 5 | 3 | 4 |
| Originality | 4 | 4 | 2 |
| Technical credibility | 4 | 5 | 4 |
| Judge appeal | 5 | 4 | 4 |
| Memorability | 5 | 3 | 3 |
| Fits what is built | 4 | 5 | 5 |
| **Total** | **27** | **24** | **22** |

- **A** opens with a question anyone understands and has a real bug behind it.
- **B** is the most rigorous, but it answers a question the reader has not asked yet.
- **C** describes what every entry in an overnight hackathon must do.

**Chosen: A.** B becomes the rule in "How it works", and C becomes the proof in the results table. A's risk is that readers expect new holes, so the first screen says none was found.

## The message

- **Problem:** change one ID in a web address and you may see someone else's records. Teams test login, and rarely test this.
- **Tagline:** Can one customer open another customer's data? CrossCheck spends the night trying, and by morning the missing tests are merged.
- **What is unique:** it attacks with valid logins in awkward situations, and merges only what code and SonarQube have proven.
- **Best technical achievement:** catching the swapped-ID hole that the obvious attack misses, and having Tirion fix it unaided.
- **Best three features:** the attackers; the exact-commit SonarQube gate that hands its issues back to Tirion; jobs that resume mid-step after a crash.
- **Best evidence:** the historical Umami hole (3 found, then 0), 287 merged pull requests anyone can open, and 13 ledgers anyone can check.
- **Look:** real screenshots first, one attack diagram, one crew diagram. No mascots or extra badges in the README.

## Demo in under 60 seconds

| Time | Show | Say |
|---|---|---|
| 0–10 s | the swapped-ID diagram | "My website, your record. Umami once said yes." |
| 10–25 s | the benchmark output: 3 holes, then 0 | "We put that bug back. CrossCheck found it and Tirion fixed it in 29 seconds." |
| 25–40 s | PR #309, down to the green SonarQube comment | "Overnight it writes the missing tests. Nothing merges until SonarQube passes that commit." |
| 40–50 s | the drill: killed, resumed, `PASS` | "Kill it and it carries on." Say that the drill uses stand-ins. |
| 50–60 s | the morning report | "98 merged, 2 failed, and it tells you which." |

## Improvements, by priority

| | Item | State |
|---|---|---|
| **P0** | Record the demo video and link it at the top of the README | **needs you** |
| **P0** | Fix or label the invented event names on the website's Proofs page | done, and live |
| **P0** | Correct "every route" to 126 of 147 | done |
| **P0** | First screen that says what, why and how well | done |
| **P1** | Real screenshots of the report and a pull request | done |
| **P1** | Swapped-ID diagram and a simpler crew diagram | done |
| **P1** | One job from start to finish | done |
| **P1** | Limits section | done |
| **P1** | Shorter try-it path, with stand-ins named | done |
| **P1** | Run some removed-teammate tests on a broken build | not done: needs new test work |
| **P2** | Move hashes and the failure list to docs | done |
| **P2** | GIF of the crash drill | not done: the video covers it |
| **P2** | Plainer wording in `JUDGES.md` | not done |
| **P2** | Try a second app | not done: too large for today |

No application code needed to change for any item marked done.
