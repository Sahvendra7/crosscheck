# CrossCheck Morning Report

## Run window

- Started: 2026-12-22T00:19:30.454Z
- Finished: 2026-12-22T00:37:51.280Z (max_units)
- Runs: 1 started, 1 finished

## Units

- Queued: 63
- Done: 3
- Failed: 1
  - `swap:DELETE /api/teams/{teamId}/users/{userId}`: no_test_added

## Already covered (0)

None.

## Breaches found (0)

None.

## PRs opened (3)

- #143 for `swap:GET /api/teams/{teamId}/users/{userId}` at `0ce8cfc9b3f7cf29b8f4548ec741dcab72b7ae57`, gate OK
- #144 for `swap:POST /api/teams/{teamId}/users/{userId}` at `0597e77c06d41463dccda1f80e98c69bf783cdfa`, gate OK
- #145 for `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `8399804e3a977c6a4ee9bd4c740abb8809ebd276`, gate OK

## PRs merged (3)

- #143 for `swap:GET /api/teams/{teamId}/users/{userId}`, merge commit `939cb8cd3025f20e910ea00de6e3591c24e0e147`, certificate ok: true, test run: pass, new tests: 1
- #144 for `swap:POST /api/teams/{teamId}/users/{userId}`, merge commit `afa416329ef103d548c80e4f67ab77af8f8bcde5`, certificate ok: true, test run: pass, new tests: 1
- #145 for `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `da81cf7db787134755fb2ee225c20b9495d8491b`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (3 approved, 0 held)

- #143 for `swap:GET /api/teams/{teamId}/users/{userId}` at `0ce8cfc9`: approve (The test correctly asserts the parent-swap denial for the hostile identity using its own parent ID with the owner's child ID, checks that no leaked sensitive data is returned, and verifies the owner's object remains unchanged. No unrelated files are touched.)
- #144 for `swap:POST /api/teams/{teamId}/users/{userId}` at `0597e77c`: approve (The test correctly asserts parent-swap denial using the hostile identity sending its own team ID with the owner's child ID, checks appropriate error statuses, verifies the owner's object remains unchanged, and does not touch unrelated files.)
- #145 for `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `8399804e`: approve (The test correctly asserts the parent-swap denial for the hostile user (viewer) using unauthorized parent IDs, verifies status codes 401 or 404, and checks that the owner's object remains unchanged.)

## Crew workflows

- Handoffs: 21
- Resumed workflows: 0

## Provider ladder overrides

- `run-2026-12-22T00:19:30.451Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (2)

- 2026-12-22T00:19:43.845Z: `google` -> `google-2` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T00:19:47.397Z: `google-2` -> `google-3` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (4)

- 2026-12-22T00:19:54.670Z: `swap:DELETE /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): no_test_added
- 2026-12-22T00:20:29.386Z: `swap:GET /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): no_test_added
- 2026-12-22T00:26:44.938Z: `swap:POST /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): no_test_added
- 2026-12-22T00:33:33.191Z: `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/annotations.spec.ts › Annotations › DELETE /api/websites/{websiteId}/annotations/{annotationId} denies a hostile user swapping in another parent website, tests/api/annotations.spec.ts › Annotations › POST /api/websites/{websiteId}/annotations/{annotationId} is limited to the owner and team members

## Slept through cooldowns (0)

None.

## Lessons learned (4)

- swap:DELETE /api/websites/{websiteId}/annotations/{annotationId} (test) merged: unlike the failed swap:POST /api/websites/{websiteId}/annotations/{annotationId} it used expect, test; new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:POST /api/teams/{teamId}/users/{userId} (test) merged: unlike the failed swap:DELETE /api/teams/{teamId}/users/{userId} it used expect, test; new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:GET /api/teams/{teamId}/users/{userId} (test) merged: unlike the failed swap:DELETE /api/teams/{teamId}/users/{userId} it used expect, test; new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- swap:DELETE /api/teams/{teamId}/users/{userId} (test) failed TEST_RUN: no_test_added. (injected into 2 prompt(s))

Prompts that received lessons: 4
Prompts that received a failure lesson: 4

## Needs you

Nothing needs you.

## Chain verification

OK: 155 events, hash chain intact
