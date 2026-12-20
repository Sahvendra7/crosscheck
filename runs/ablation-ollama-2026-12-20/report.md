# CrossCheck Morning Report

## Run window

- Started: 2026-12-20T12:08:17.713Z
- Finished: 2026-12-20T13:27:00.868Z (stop_at)
- Runs: 1 started, 1 finished

## Units

- Queued: 5
- Done: 1
- Failed: 2
  - `test:POST /api/websites/{websiteId}/goals`: exit 143: timeout or termination: agent error: interrupted by termination signal (SIGTERM) | stderr:  the session tirion: cancelled after 30m 00s, 53 tool calls, 6 failed, 3 files, qwen3.5:9b, 1,690,244 input and 9,283 output tokens, $0.00, session sess_9afc6346ac0fa7c3 error: interrupted by termination signal (SIGTERM) next: continue it in the session with `tirion --resume sess_9afc6346ac0fa7c3`
  - `test:DELETE /api/websites/{websiteId}/goals/{goalId}`: exit 1: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permi... | stderr: rmission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permission-mode auto-approve-ask allows each request once without saving rules, and a matching PermissionRequest hook can answer the request

## Breaches found (0)

None.

## PRs opened (1)

- #69 for `test:GET /api/websites/{websiteId}/goals` at `440083572c728712108813ba52fa9053b59b5380`, gate OK

## PRs merged (1)

- #69 for `test:GET /api/websites/{websiteId}/goals`, merge commit `7ce8c7b5dd0e45e8539d99eb40e3115a70c9eb15`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Provider ladder overrides

- `run-2026-12-20T12:08:17.713Z`: tiers `ollama:qwen3.5:9b`, escalation to Claude off

## Provider fallbacks (0)

None.

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (0)

None.

## Slept through cooldowns (0)

None.

## Lessons learned (3)

- test:DELETE /api/websites/{websiteId}/goals/{goalId} failed: exit 1: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --pro…. (injected into 0 prompt(s))
- test:POST /api/websites/{websiteId}/goals failed: exit 143: timeout or termination: agent error: interrupted by termination signal (SIGTERM) | stderr: the session tirion: cancelled after 30m 00s, 53 tool calls, 6 failed, 3 files, qwen3.5:9b, 1,690,2…. (injected into 1 prompt(s))
- test:GET /api/websites/{websiteId}/goals merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))

Prompts that received lessons: 2

## Needs you

Nothing needs you.

## Chain verification

OK: 36 events, hash chain intact
