# CrossCheck Morning Report

## Run window

- Started: 2026-12-21T23:21:53.818Z
- Finished: 2026-12-22T00:10:17.816Z (max_units)
- Runs: 6 started, 1 finished

## Units

- Queued: 63
- Done: 2
- Failed: 4
  - `swap:GET /api/teams/{teamId}/users/{userId}`: exit 1: tirion: session sess_98cbb92c2b3a6d74 | stderr: early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `pnpm test tests/api/teams.spec.ts` still fails, continue it in the session with `tirion --resume sess_98cbb92c2b3a6d74`
  - `swap:POST /api/teams/{teamId}/users/{userId}`: untrusted_node_modules
  - `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`: generated_test_failed: tests/api/annotations.spec.ts › Annotations › DELETE /api/websites/{websiteId}/annotations/{annotationId} denies a hostile user swapping in their own websiteId, tests/api/annotations.spec.ts › Annotations › GET /api/websites/{websiteId}/annotations/{annotationId} is limited to the owner and team members, tests/api/annotations.spec.ts › Annotations › POST /api/websites/{websiteId}/annotations/{annotationId} is limited to the owner and team members
  - `swap:POST /api/websites/{websiteId}/annotations/{annotationId}`: no_test_added

## Already covered (0)

None.

## Breaches found (0)

None.

## PRs opened (2)

- #141 for `swap:DELETE /api/teams/{teamId}/users/{userId}` at `c71cda7fa3b93912d48dc5c4a0c771b13b2a213e`, gate OK
- #142 for `swap:GET /api/websites/{websiteId}/annotations/{annotationId}` at `99fc3371ea0ea318cb0a8816e467ca6f1fe99dc2`, gate OK

## PRs merged (2)

- #141 for `swap:DELETE /api/teams/{teamId}/users/{userId}`, merge commit `cb6c92b1bcdea8a9fae310a23da7e7c787dfd6d6`, certificate ok: true, test run: pass, new tests: 1
- #142 for `swap:GET /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `5889b9423c979116bd12b817ac91ea2ca4a9ffd1`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (2 approved, 0 held)

- #141 for `swap:DELETE /api/teams/{teamId}/users/{userId}` at `c71cda7f`: approve (The test correctly asserts the parent-swap denial for DELETE /api/teams/{teamId}/users/{userId} using the hostile identity (viewer) with its own teamId and the owner's child ID, and verifies the owner's record remains unchanged.)
- #142 for `swap:GET /api/websites/{websiteId}/annotations/{annotationId}` at `99fc3371`: approve (The new test correctly asserts the parent-swap denial for the hostile user using viewer, checks status codes 401/404, ensures the owner's object is unchanged, and touches no unrelated files.)

## Crew workflows

- Handoffs: 24
- Resumed workflows: 0

## Provider ladder overrides

- `run-2026-12-21T23:21:53.815Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on
- `run-2026-12-21T23:42:58.785Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on
- `run-2026-12-21T23:57:28.466Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on
- `run-2026-12-22T00:00:42.879Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on
- `run-2026-12-22T00:02:22.150Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on
- `run-2026-12-22T00:09:53.349Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (3)

- 2026-12-21T23:25:35.375Z: `google` -> `google-2` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-21T23:34:34.413Z: `google-2` -> `google-3` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-21T23:59:23.375Z: `google-3` -> `claude_code` on `swap:POST /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: tirion: session sess_4eae506bc9d67f5a

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (1)

- 2026-12-21T23:35:01.105Z: `swap:DELETE /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/teams.spec.ts › DELETE /api/teams/{teamId}/users/{userId} prevents parent-swap denial

## Slept through cooldowns (0)

None.

## Lessons learned (6)

- swap:POST /api/websites/{websiteId}/annotations/{annotationId} (test) failed TEST_RUN: no_test_added. (injected into 0 prompt(s))
- swap:GET /api/websites/{websiteId}/annotations/{annotationId} (test) merged: unlike the failed swap:DELETE /api/websites/{websiteId}/annotations/{annotationId} it used the same helpers and files with other code; new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- swap:DELETE /api/websites/{websiteId}/annotations/{annotationId} (test) failed TEST_RUN: generated_test_failed: tests/api/annotations.spec.ts › Annotations › DELETE /api/websites/{websiteId}/annotat…; assertion: Error: create website: expected HTTP 200, got 401: {"error":{"message":"Unauthorized",…. (injected into 2 prompt(s))
- swap:POST /api/teams/{teamId}/users/{userId} (test) failed: untrusted_node_modules. (injected into 0 prompt(s))
- swap:GET /api/teams/{teamId}/users/{userId} (test) failed: exit 1: tirion: session sess_98cbb92c2b3a6d74 | stderr: early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, w…. (injected into 1 prompt(s))
- swap:DELETE /api/teams/{teamId}/users/{userId} (test) merged: new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))

Prompts that received lessons: 6
Prompts that received a failure lesson: 4

## Needs you

Nothing needs you.

## Chain verification

OK: 173 events, hash chain intact
