# SonarQube Cloud evidence

Live projects: [`Sahvendra7_crosscheck`](https://sonarcloud.io/summary/overall?id=Sahvendra7_crosscheck) (this repo) and [`Sahvendra7_umami`](https://sonarcloud.io/summary/overall?id=Sahvendra7_umami) (the fork every crew PR is gated on). Both use SonarQube Cloud's default quality gate, unmodified.

Everything below comes from the SonarQube Cloud API (`api/issues/search?resolved=true`, `api/project_analyses/search`), read on 2026-12-21 and 2026-12-22, and from this repo's git history and `runs/build-sessions/`.

## Issues Sonar found in CrossCheck's own code, and what closed them

| Rule | Type | File | Opened (UTC) | Closed (UTC) | Closed by |
|---|---|---|---|---|---|
| `tssecurity:S8707` path traversal (×2) | Vulnerability | `src/cli.ts` | 12-19 03:49 | 12-19 11:09 | `8d70b6f`, Tirion session 14 (`safePath`, `cli-args.ts`) |
| `tssecurity:S8705` command argument injection | Vulnerability | `src/cli.ts` | 12-19 03:49 | 12-19 11:09 | `8d70b6f`, session 14 (validated drill args) |
| `typescript:S2871` sort without compare (×3) | Bug | `src/verify.ts`, `src/prober.ts`, `src/ledger.ts` | 12-19 03:21–03:49 | 12-19 11:09 | `8d70b6f`, session 14 (`compareCodePoints`) |
| `typescript:S8786` super-linear regex | Code smell | `src/patcher.ts` | 12-19 03:40 | 12-19 11:41 | `81a8e29`, session 16 |
| `typescript:S2871` sort without compare | Bug | `src/test-runner.ts` | 12-19 11:52 | 12-19 12:09 | `0f759ca`, session 21 |
| `typescript:S2068` hard-coded password | Vulnerability | `src/eval.ts` | 12-20 11:55 | 12-20 13:50 | `d9a6c92`, session 39 (no suppression, no renaming) |
| 9 code smells (6× `S8786`, 2× `S7773`, 1× `S7737`) | Code smell | several | 12-19 / 12-20 | 12-21 | `015aba7`, session 41 |
| `typescript:S8786` super-linear regex | Code smell | `src/test-runner.ts` | 12-21 23:20 | 12-22 (PR #6) | `0a1497a`, session 52 |
| `typescript:S4036` PATH variable | Vulnerability | `src/ladder.ts` | 12-19 03:34 | marked **Won't fix** | reviewed: Tirion needs `PATH`; every token is stripped from the child env (`src/child-env.ts`) |

Two more issues show as closed but were **not** fixed in code. They came from the first analyses, which scanned the whole repo; once analysis was scoped to `src/` (`sonar-project.properties`), they dropped out:

- `typescript:S5852` (regex backtracking) in `fixtures/umami/constants.ts`: a copied Umami fixture, read as text and never run.
- `githubactions:S6505` (`npm ci` without `--ignore-scripts`) in `.github/workflows/sonar.yml`: this one was real, and leaving the scope is not a fix. Tirion session 45a2 changed the workflow to `npm ci --ignore-scripts`.

Session 14 wrote its patch and then stopped at a permission prompt before running the tests (`runs/build-sessions/14-sonar-fixes-claude_code.json`, `permission_fail`). The tests were run afterwards, before the commit.

## Quality gate: red, then green

| Went red on | Why | Went green on | Fix |
|---|---|---|---|
| `8292eb2` (12-19 03:34, first gated analysis) | the vulnerabilities and bugs above | `81a8e29` (12-19 11:41) | sessions 14 and 16 |
| `8975c82` (12-19 12:07) | new `S2871` bug in `src/test-runner.ts` | `0f759ca` (12-19 12:09) | session 21 |
| `84a53d6` (12-20 13:46) | new `S2068` hard-coded password in `src/eval.ts` | `d9a6c92` (12-20 13:50) | session 39 |
| `d42abf1` (12-21, PR #2) | new `S5850` bug in `src/target.ts` (ambiguous regex precedence) | `34ef241` | session 46, in 35 seconds, before the merge |
| `a65fd30` (12-22, PR #3) | new `S5332` vulnerability in `src/reviewer.ts` (an `http://` address in the offline test stub) | `ee547d8` | session 48, before the merge |

The gate itself was never changed or weakened.

## The crew's own Sonar loop on the fork

Every crew PR on `Sahvendra7/umami` waits for a SonarQube Cloud verdict on its exact head commit (`analyzedSha === headSha`), and is merged with `gh pr merge --match-head-commit` on that commit only.

The live red-to-green proof is [`runs/sonar-red-to-green/`](../runs/sonar-red-to-green/):

1. On PR #70, Sonar returned `ERROR` on `2224bd43` (`S1764`, `S3923`, 0.0% new-code coverage).
2. CrossCheck passed those exact issues to Tirion on the same branch.
3. Sonar returned `OK` on Tirion's fix-up `f2bc53cd`, and the PR was merged as `90271fb3`.

The earlier attempt, PR #68, stayed red on coverage and was held, not merged.
