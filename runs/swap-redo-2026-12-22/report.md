# CrossCheck Morning Report

## Run window

- Started: 2026-12-22T08:58:50.104Z
- Finished: 2026-12-22T09:12:06.680Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 2
- Done: 2
- Failed: 0

## Already covered (0)

None.

## Breaches found (0)

None.

## PRs opened (2)

- #210 for `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `7ea0fa53451718f2b7682858c92de9b8e597bd60`, gate OK
- #211 for `swap:POST /api/websites/{websiteId}/goals/{goalId}` at `007bbb947e68435d0a1e9445020f149bccd40b40`, gate OK

## PRs merged (2)

- #210 for `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `f8d3277e558942ecdb09756e245fd88ecb7f62fc`, certificate ok: true, test run: pass, new tests: 1
- #211 for `swap:POST /api/websites/{websiteId}/goals/{goalId}`, merge commit `60e8f7c477ab65886f4bc8b855e3d8423c7b2d37`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (2 approved, 0 held)

- #210 for `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `7ea0fa53`: approve (The test correctly creates an attacker user with its own parent website, verifies it has access to it, and attempts a parent swap attack on DELETE /api/websites/{websiteId}/annotations/{annotationId} using its own valid website ID with the owner's annotation ID. It asserts proper denial (401 or 404))
- #211 for `swap:POST /api/websites/{websiteId}/goals/{goalId}` at `007bbb94`: approve (The test correctly creates an independent user who owns their own parent website, asserts success on their own resource, and then attempts a parent swap attack on the owner's goal. It checks for expected denial status codes (401 or 404), verifies that the owner's object remains completely unchanged,)

## Crew workflows

- Handoffs: 12
- Resumed workflows: 0

## Provider ladder overrides

- `run-2026-12-22T08:58:50.101Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (3)

- 2026-12-22T08:58:57.919Z: `google` -> `google-2` on `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T08:59:06.406Z: `google-2` -> `google-3` on `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T09:00:03.851Z: `google-3` -> `claude_code` on `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (0)

None.

## Slept through cooldowns (0)

None.

## Lessons learned (2)

- swap:POST /api/websites/{websiteId}/goals/{goalId} (test) merged: unlike the failed swap:POST /api/websites/{websiteId}/goals/{goalId} it used expect, test; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:DELETE /api/websites/{websiteId}/annotations/{annotationId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/annotations.spec.ts; new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))

Prompts that received lessons: 2
Prompts that received a failure lesson: 2

## Needs you

Nothing needs you.

## Chain verification

OK: 52 events, hash chain intact
