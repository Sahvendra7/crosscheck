# CrossCheck: what is really there

Audited on 2026-12-23 at commit `4892da8`, from the source, the published ledgers and live GitHub and SonarQube Cloud data. "Checked" means I ran it or read it myself. This describes the project before the README rewrite.

## In short

- **What it does:** tests whether one signed-in user can reach another user's records through an API, then writes, checks and merges the missing regression tests without supervision.
- **Problem:** access checks on individual records (BOLA/IDOR) are easy to get wrong and rarely tested.
- **For:** teams with a multi-customer app and an API test suite.
- **What sets it apart:** it attacks with *valid* logins in awkward situations (own website plus someone else's record, a manager just removed), and no model can cause a merge.

## How it works

1. **Survey.** Reads the OpenAPI spec and role table and writes a policy file locked by its SHA-256. Umami gives 147 rules: 134 queued, 13 left to a person.
2. **Probe.** Sends real requests to a local Umami. Reads are compared with the owner's answer; writes are checked by reading back as the owner.
3. **Patch.** Tirion works in a fresh git worktree inside an Omega sandbox without tokens. A new test must pass twice.
4. **Gate.** Waits for SonarQube Cloud to report on the exact head commit. Red goes back to Tirion once.
5. **Review.** An Omega agent, behind plain-code checks, approves or holds.
6. **Merge.** `gh pr merge --match-head-commit`, then a certificate and a hash-chained ledger entry.

Built with TypeScript on Node 22.18+, SQLite, Vitest, Playwright, `@future-agi/omega-core` and `omega-memory` 1.5.0, Tirion 0.5.0, SonarQube Cloud and the GitHub CLI. It runs on one machine. The website is a separate static project on GitHub Pages.

**Decisions worth showing:** code decides and models only write or object; missing evidence means hold; every step can be repeated safely after a crash; the rules cannot be edited by the agent they judge.

## Checks and results

| Check | Result |
|---|---|
| Clean clone, `npm ci`, build, typecheck | pass |
| `npm test` | 40 files, 1,207 tests, all pass; 99.7% local line coverage |
| `eval` / `eval --workflow` | 18/18 and 7/7 |
| Offline crash drill | pass: killed mid-job, resumed, nothing repeated |
| `verify` on all 13 published ledgers | all `ok: true`; counts and hashes match the docs |
| Gate results inside those ledgers | 282 merges, 282 `OK` verdicts, 169 Reviewer approvals |
| The other 5 merged PRs (#6–#9, #70) | SonarQube check shows `pass` on GitHub |
| Merged PRs on GitHub, #6–#309 | 287 |
| SonarQube on this repo | gate OK, 94.5% coverage, 0 bugs, 0 vulnerabilities |
| SonarQube on the fork as a whole | gate OK, but security E and reliability D |

**Not checked:** a live overnight run, or the 82-of-147 baseline count of Umami's own tests, whose method is described but whose raw data I did not find in the repo.

## What state each part is in

| State | Parts |
|---|---|
| **Works, with live evidence** | survey, five user identities, swapped-ID attack, Tirion ladder with fallbacks, exact-commit gate, red-to-green loop, workflow resume, ledger, morning report |
| **Works, thin evidence** | Reviewer (approved all 169 on real nights; holds only shown in replays and evals); its two guardrails (never triggered live) |
| **Partial** | other apps: the target file is configurable, but the survey and test users are Umami-only |
| **Simulated, and says so** | crash drill (stand-ins for Tirion and SonarQube); workflow eval (stand-in model); planted SonarQube bug on PR #70 |
| **Off by default** | merging fixes to application code |
| **Planned** | nothing in the code is presented as planned |

## Performance and security

- Shift 4: 98 merges in 9 h 42 m, about 6 minutes each. Tirion's own estimate is $14.62, without Reviewer calls.
- Child processes get no GitHub or SonarQube token. One fork can be pushed to; the original project is refused in code and in Tirion's hook.
- A `node_modules` folder that appears during an agent run ends the job, since it could hold a fake test runner.

## Limits

- No new hole was found in today's Umami.
- 20 merged tests were too weak. 3 of the 27 replacements have been proven on a broken build.
- None of the 98 removed-teammate tests has been run on a broken build.
- The view-only attacker was added because of the bugs it is measured on.
- The historical benchmark swaps one old route file into today's Umami. It is not a full old build.
- Hashes prove a ledger was not edited after publishing. They do not prove the events happened; GitHub and SonarQube do that.

## How it was presented

**Strong already:** numbers with links, published failures, a separate judge guide.

**Impressive, but hard to find**
- Shift 4 resumed a job with its pull request open and merged that same one. This real recovery was not in the README.
- The swapped-ID attack, the cleverest part, was one line in an ASCII diagram.
- PR #309 shows the whole idea in one screen and was not linked.

**Missing:** any image, one job followed from start to finish, a limits section, and **a demo video, which the hackathon requires**.

**Overcomplicated:** a 30-line diagram full of internal names, a sentence of about 60 words in bold, and the hash table in the main flow.

**Inaccurate:** the README said CrossCheck tries *every* route that takes an ID. It is 126 of 147.

**What a judge would misunderstand**
- That it found new holes in Umami.
- That the drill uses real Tirion and SonarQube.
- That pull requests under the owner's name were written by hand.

## A risk outside this repository

The website's [Proofs page](https://sahvendra7.github.io/crosscheck/proofs/) says "6,722 events" and then shows five events as ledger entries. Four of the five types (`PROBE_COMPLETE`, `TEST_RUN_PASSED`, `PROCESS_RECOVERED`, `CERT_ISSUED_AND_MERGED`) do not exist in any published ledger. They retell the PR #6 rehearsal in friendlier words (`LEDGER_SAMPLE_CHAIN` in the site's `src/data/snapshot.ts`). The rules disqualify faked logs.

**Update, same day:** the page now shows entries 155 to 161 of the Shift 4 ledger with their real hashes. It is live.
