# CrossCheck Morning Report

## Run window

- Started: 2026-12-22T06:01:05.856Z
- Finished: 2026-12-22T06:19:23.019Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 3
- Done: 3
- Failed: 0

## Already covered (0)

None.

## Breaches found (0)

None.

## PRs opened (3)

- #185 for `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}` at `2d93540188922cc0c5bb8fb3f6cea0f4d6398733`, gate OK
- #186 for `swap:GET /api/websites/{websiteId}/segments/{segmentId}` at `37938f0a987aead3ba0c66f8c97fba733979daa8`, gate OK
- #187 for `swap:POST /api/websites/{websiteId}/segments/{segmentId}` at `9158609e97540ae84e42644cb6a8f4093e7d6a9f`, gate OK

## PRs merged (3)

- #185 for `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`, merge commit `c111c0285bb5bae01ed9eaa1ad953aee0d5ebd45`, certificate ok: true, test run: pass, new tests: 1
- #186 for `swap:GET /api/websites/{websiteId}/segments/{segmentId}`, merge commit `d303c5cce40825893a4ad6ce75d71c388a665f88`, certificate ok: true, test run: pass, new tests: 1
- #187 for `swap:POST /api/websites/{websiteId}/segments/{segmentId}`, merge commit `3a9afc1dad13f6f1b99c4b4c153d47014f9765ba`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (3 approved, 0 held)

- #185 for `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}` at `2d935401`: approve (The test correctly implements the parent-swap denial check for the DELETE segments route, verifying that an attacker owning their own website cannot delete another user's segment via path manipulation, and properly cleans up resources.)
- #186 for `swap:GET /api/websites/{websiteId}/segments/{segmentId}` at `37938f0a`: approve (The test correctly implements the parent-swap denial test case, ensuring the attacker owns its own created parent website and tests the expected denial (401 or 404) without leaking data or altering the owner's object.)
- #187 for `swap:POST /api/websites/{websiteId}/segments/{segmentId}` at `9158609e`: approve (The test correctly implements the parent-swap denial check, creates its own valid attacker parent via createUser and login, asserts successful self-operation, attempts the swap, expects 401 or 404, and asserts the owner object remains unchanged.)

## Crew workflows

- Handoffs: 18
- Resumed workflows: 0

## Provider ladder overrides

- `run-2026-12-22T06:01:05.850Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (3)

- 2026-12-22T06:01:16.259Z: `google` -> `google-2` on `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T06:01:24.804Z: `google-2` -> `google-3` on `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T06:02:06.056Z: `google-3` -> `claude_code` on `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (0)

None.

## Slept through cooldowns (0)

None.

## Lessons learned (3)

- swap:POST /api/websites/{websiteId}/segments/{segmentId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/segments/{segmentId} it used the same helpers and files with other code; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:GET /api/websites/{websiteId}/segments/{segmentId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/segments/{segmentId} it used the same helpers and files with other code; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- swap:DELETE /api/websites/{websiteId}/segments/{segmentId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/segments/{segmentId} it used the same helpers and files with other code; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))

Prompts that received lessons: 3
Prompts that received a failure lesson: 3

## Needs you

Nothing needs you.

## Chain verification

OK: 74 events, hash chain intact
