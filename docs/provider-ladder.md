# CrossCheck provider ladder: setup, spec and test results (19 Dec 2026)

Everything here was checked against Tirion 0.5.0 on this Mac: its help text, `tirion config schema`, and `tirion config validate`, run in a throwaway `TIRION_HOME`. Your real `~/.tirion` was not touched.

## 0. Corrections to the plan

| Plan said | Tirion actually | What to use |
|---|---|---|
| Profile `claude` for Claude Pro | `claude` resolves to **`anthropic`**, which takes **API keys only** | **`claude_code`**: Tirion drives your installed Claude Code, which carries the Claude Pro sign-in |
| Claude Pro via `tirion auth login` | `claude_code` reports: "Claude Code 2.1.278 is older than 2.1.346, the oldest version Tirion works with" | Update Claude Code first (step 1a) |
| Profile `copilot` | `tirion auth login github_copilot` failed: `Provider profile "github-copilot" does not exist; create it in Config first` | Declare **`github-copilot`** (hyphen) in config with an `oauth` binding (1d). Use that exact name everywhere: env var, session IDs, ledger |
| Copilot "via GitHub Pro" | — | **Check this:** GitHub Pro (the account plan) and a Copilot plan are separate products. Confirm your account has an active Copilot plan, and that its monthly request limits can cover hours of agent work |
| Copilot model | "ids are not listable for this provider — pass an exact model id" | You must name the exact model ID, both in the sign-in and in `TIRION_BUILD_BASE_MODEL` |
| `GEMINI_API_KEY` | Tirion reads keys **only from an explicit binding**: "environment variables never choose a source automatically" | Bind the name `GEMINI_API_KEY` in config (snippet below) |
| `gemini-3.5-flash` / flash-lite | `gemini-3.5-flash` is curated. `gemini-3.5-flash-lite` is "catalog only"; the curated cheap one is `gemini-3.1-flash-lite` | Main: `gemini-3.5-flash`. Cheap: `gemini-3.1-flash-lite` |
| Store `PROVIDER_FALLBACK` in "Omega's hash-chained ledger" | Omega's chained ledger (`createPromotionLedger`) only accepts **promotion verdicts** (`PromotionDecision`) | CrossCheck keeps its **own** hash-chained ledger table in the same SQLite file. Tier state goes in Omega's `SqliteByteStore` |
| Tirion has its own fallback? | No. `build_base_model_fallback` only picks a model when none is set. There is no provider failover | The ladder lives in CrossCheck (spec below) |

## 1. Setup: you run these yourself

**a. Claude Pro (tier 1).**

```bash
claude update
```

Then sign in with the Claude Pro account (it opens your browser):

```bash
claude auth login
```

Then check:

```bash
tirion auth status
```

The `claude_code` row should read *configured*. Claude Code 2.1.353 is installed, which is new enough.

**b. GitHub Copilot (tier 2).** This works only after the config in 1d is in place:

```bash
tirion auth login github-copilot --models gpt-4.1
```

**c. Gemini (tier 3).** Export `GEMINI_API_KEY` in the shell that launches the crew. Never put it in a file in the repo.

**d. Config.** Done 19 Dec: these blocks were added to `~/.tirion/config/user-settings.toml` (backup in `user-settings.toml.bak-20261219`), and `tirion config validate` reports OK:

```toml
[provider_profiles.github-copilot.authentication.primary]
source = "oauth"
scope = "user"
id = "github_copilot"

[provider_profiles.google.authentication.primary]
source = "environment"
name = "GEMINI_API_KEY"
```

- `github-copilot` must be declared. Without the `oauth` binding, login stops with "Choose primary credentials in this Provider profile's Authentication settings".
- `claude_code` needs no table, because Claude Code holds its own sign-in.
- Provider profiles have no model field. The model is chosen per call by `TIRION_BUILD_BASE_MODEL` (or a `[model_profiles.*]` entry, which the ladder doesn't need).

**Tier selection, per Tirion call:**

| Tier | `TIRION_BUILD_PROVIDER_PROFILE` | `TIRION_BUILD_BASE_MODEL` |
|---|---|---|
| 1 | `claude_code` | leave unset (Claude Code's default) until we see its model list after the update |
| 2 | `github-copilot` | `gpt-4.1` |
| 3 | `google` | `gemini-3.5-flash-lite` (smoke-tested). `gemini-3.5-flash` was overloaded on 19 Dec; retest it before relying on it |
| ablation only | `ollama` | `qwen3.5:9b` |

## 2. Fallback spec (for Tirion to build into CrossCheck)

**State.** In the run's SQLite file:
- Omega's `SqliteByteStore`, key `provider_ladder`, holds `{activeTierIndex, cooldownUntil: {profile: epochMs}}`.
- CrossCheck's ledger table `cc_ledger(seq, prev_hash, hash, event)`, where `hash = sha256({seq, prev, event})` and `prev` starts at `"genesis"`.

**Choosing a tier.** The order depends on the unit kind. `test` units try `github-copilot` → `claude_code` → `google`; `fix` units try `claude_code` → `github-copilot` → `google`. Use the first tier in that order whose `cooldownUntil` has passed. Cooldowns are keyed by profile and shared by both orders.

**Escalation.** A `test` unit that a non-Claude tier leaves with `no_test_added` or `generated_test_failed` is retried once on `claude_code` in a fresh worktree, after an `ESCALATED_TO_CLAUDE` event. If Claude is cooling down, the unit just fails.

**Sleeping.** With `--stop-at`, a run whose tiers are all cooling down appends `RUN_SLEPT`, waits until the earliest cooldown ends (or `--stop-at`), and retries the unit.

**How to classify each Tirion exit:**

| Tirion result | Meaning | Action |
|---|---|---|
| exit `0` | done | `UNIT_DONE` |
| exit `75` | provider unreachable after Tirion's own retries | fail over |
| exit `1` with `exit_classification` in {`rate_limited`, `usage_limit_reached`, `usage_limited`, `quota_exceeded`, `connection_lost`, `provider_unavailable`}, **or** `error`/stderr matching `rate.?limit\|429\|quota\|usage.?limit\|session.?(cap\|limit)` | rate limit or session cap | fail over |
| exit `1` with `no provider is configured\|no API key found\|not signed in\|unauthori[sz]ed\|401` | sign-in missing or expired (seen for real when `GEMINI_API_KEY` was unset) | fail over **and** add a Needs-you row with that tier's sign-in step: `claude auth login`, `tirion auth login github-copilot`, or `export GEMINI_API_KEY` |
| exit `1` with `plan is unavailable\|not logged in\|please run .*login\|authentication` in `error`, `final_text` or stderr (its `tool:` progress lines ignored); checked before the other exit `1` rows | sign-in not found (seen in the sandbox without `USER`, `LOGNAME`, `TMPDIR`) | same as the row above |
| any other exit `1` | the model failed, not the provider | `UNIT_FAILED`; **no** failover, so another provider doesn't get to retry a bad fix |
| exit `143` whose `error` contains `while the provider was being retried` | the provider was overloaded and Tirion retried until the timeout (seen live with Gemini, 19 Dec) | fail over |
| any other exit `143` | `--timeout` or SIGTERM while the model was working | escalate the unit; not a provider fault |

The classification names in the third row come from the Tirion binary's strings; only `success` and `cancelled` have been seen in a real result so far. That's why the text match stays as a backup.

**Timeouts.** Tirion has no setting to cap its provider retries (checked in `tirion config schema`), so an overloaded provider burns the call's whole `--timeout`. Keep the per-call timeout short enough that a stuck provider costs minutes, not half an hour. Or watch the `--format jsonl` stream for retry events and stop the call early.

**Order of a failover**, which makes it crash-safe:
1. Append `PROVIDER_FALLBACK {unitId, from, to, reason, at}` to the ledger.
2. Set `cooldownUntil[from] = at + 60 min` and save the state.
3. Start the next tier.

At startup, cooldowns are rebuilt from the ledger's `PROVIDER_FALLBACK` events, taking the larger value. So a kill between steps 1 and 2 loses nothing.

**Sessions.** The session ID is `cc-<unitId>-<profile>`, always passed with `--resume-existing`. A restart on the same tier reattaches; a new tier always starts its own clean session.

**Exhaustion.** When every tier is cooling down, append `ESCALATED_PROVIDER_EXHAUSTED {unitId, cooldownUntil}`, add a Needs-you row, and exit `69`. No provider is called at all.
- **Add in the real build:** merge these into one Needs-you row per exhaustion window. The spike adds one per unit.
- **Add in the real build:** pause the work queue until the earliest `cooldownUntil`, rather than escalating every queued unit.

**Morning Report** lists every `PROVIDER_FALLBACK` and `ESCALATED_PROVIDER_EXHAUSTED` event, and the `verifyChain` result.

**Gatekeeper (Sonar).** Pass the exact `headSha` just pushed. Trust a quality-gate verdict only once Sonar's analysed commit for that PR (`api/project_pull_requests/list` → `commit.sha`) equals that `headSha`. Today a poll without this check reported a stale red result.

## 3. Test results

**Mock tests: done** (re-run 19 Dec with the `github-copilot` name). These ran in `/private/tmp/claude-501/s/033563758021/scratchpad/spikes/ladder/` using a fake `tirion` that fails on demand. The harness uses Omega's real `SqliteByteStore`. It is throwaway, not for the submission.

| Test | Setup | Result |
|---|---|---|
| A. failover chain | Claude exit 75, Copilot 429, Gemini ok | ✅ `claude_code → github-copilot → google`. Three distinct session IDs (`cc-u1-claude_code`, `cc-u1-github-copilot`, `cc-u1-google`). Two `PROVIDER_FALLBACK` events, chain verifies, both tripped tiers on a 60-min cooldown |
| B. `kill -9` | Claude 429; ladder SIGKILLed while Copilot was running | ✅ State kept `activeTierIndex 1` and Claude with 60.0 min left. The restart **did not call Claude**, reattached `cc-u2-github-copilot` with `--resume-existing`, and finished |
| C. all tiers fail | 429, exit 75, 429 | ✅ Three fallbacks, then `ESCALATED_PROVIDER_EXHAUSTED`, a Needs-you row, exit 69. An immediate re-run escalated with **0 provider calls** |
| D. model failure | Claude exits 1 with a failing-tests error | ✅ `UNIT_FAILED`, no failover |
| E1. kill between ledger write and state write | state row deleted after a fallback | ✅ Restart still skipped Claude; the cooldown was rebuilt from the ledger |
| E2. tamper | edited one ledger event | ✅ Chain check reports broken |
| F. sign-in missing | Claude prints "no provider is configured" | ✅ Failed over to Copilot; Needs-you row `Sign in again: claude auth login` |
| G. overload until timeout | Claude exits 143 with "while the provider was being retried" | ✅ Failed over to Copilot |
| H. plain timeout | Claude exits 143 from SIGTERM | ✅ `UNIT_FAILED`, no failover |

**Smoke tests.**

| Tier | Result |
|---|---|
| 1. `claude_code` (Claude Pro) | ✅ 19 Dec: exit 0, `exit_classification: success`, model `claude-sonnet-5-5` (Claude Code's default; `TIRION_BUILD_BASE_MODEL` left unset), reply `ok`, 3 s. Tirion showed an estimated $0.06; on the Pro plan this counts against the plan's usage, not a bill |
| 2. `github-copilot` (Copilot) | ✅ 19 Dec: exit 0, `success`, model `gpt-4.1` (served as `gpt-4.1-2025-04-14`), reply `ok`, 3 s. Sign-in token auto-refreshes about every 24 h. Other models the account offers: `gpt-4o`, `gpt-6-luna`, `claude-haiku-4.5` (only `gpt-4.1` is enabled) |
| 3. `google` (Gemini) | ✅ on `gemini-3.1-flash-lite`: exit 0, `success`, reply `ok.`, 2 s, $0.0024. ⚠️ On `gemini-3.5-flash` the key authenticated but Google answered "This model is currently experiencing high demand". Tirion retried until `--timeout` (2 min), then exited **143** with `exit_classification: cancelled` |

Note: `result-json`'s `provider` field reports the vendor (`github_copilot`), not the profile name (`github-copilot`). The ledger must record the profile name the ladder chose, never this field.

Note: `tirion providers models claude_code` lists no models on this route, so pin tier 1's model by exact ID if needed, e.g. `TIRION_BUILD_BASE_MODEL=claude-sonnet-5-5`.

The remaining tiers will run the same call: Once 1a–1d are done, I'll run one headless call per tier and expect exit 0:

```bash
TIRION_BUILD_PROVIDER_PROFILE=<profile> TIRION_BUILD_BASE_MODEL=<model> tirion --prompt "Reply with the word ok." --format result-json --access manual --prompt-permission-mode fail-on-ask --timeout 120
```

I'll check `exit_code`, `provider` and `effective_model` in each result. These calls use a little of each plan's quota.

## 4. Sonar note: `sonar.tests`

The fork already has `sonar.tests=src,tests` with `sonar.test.inclusions=src/**/*.test.ts,src/**/*.test.tsx,tests/**/*.ts`, and the `src` unit tests are excluded from sources. So the new Playwright specs under `tests/` are **already counted as tests, not as uncovered source**.

Changing it to `sonar.tests=tests` alone would make it worse: Umami's own `src/**/*.test.ts` unit tests would become neither source nor tests. I've left the setting as it is. The real coverage gap is the missing lcov upload (see `saturday-checks-results.md`).
