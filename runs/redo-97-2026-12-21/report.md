# CrossCheck Morning Report

## Run window

- Started: 2026-12-21T05:15:29.364Z
- Finished: 2026-12-21T05:23:16.008Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 1
- Done: 1
- Failed: 0

## Breaches found (0)

None.

## PRs opened (1)

- #140 for `test:GET /api/websites/{websiteId}/goals/{goalId}/stats` at `da7ca94ce3e3e459438dad332c6a85712d112f44`, gate OK

## PRs merged (1)

- #140 for `test:GET /api/websites/{websiteId}/goals/{goalId}/stats`, merge commit `929ebdacf3ba8d6902b89e887c34ff409312a352`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Provider ladder overrides

- `run-2026-12-21T05:15:29.363Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (2)

- 2026-12-21T05:15:36.845Z: `google` -> `google-2` on `test:GET /api/websites/{websiteId}/goals/{goalId}/stats`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-21T05:15:41.028Z: `google-2` -> `google-3` on `test:GET /api/websites/{websiteId}/goals/{goalId}/stats`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (1)

- 2026-12-21T05:17:16.965Z: `test:GET /api/websites/{websiteId}/goals/{goalId}/stats` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/goals/{goalId}/stats is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/funnels is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/funnels/stats is limited to the owner and team members, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/funnels is limited to the owner and team members, tests/api/websites.spec.ts › Websites › DELETE /api/websites/{websiteId}/funnels/{funnelId} is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/funnels/{funnelId} is limited to the owner and team members, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/funnels/{funnelId} is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/funnels/{funnelId}/chart is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/funnels/{funnelId}/stats is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/funnels/{funnelId}/times is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/daterange is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/export returns a zip archive, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/export is limited to the owner and team members, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/reset clears the website data, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/reset is limited to the owner and team members, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/transfer moves a website between owners, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/transfer allows the owner, not team members or unrelated users, tests/api/websites.spec.ts › Websites › DELETE /api/websites/{websiteId} deletes a website, tests/api/websites.spec.ts › Websites › DELETE /api/websites/{websiteId} allows the owner and team members, not unrelated users

## Slept through cooldowns (0)

None.

## Lessons learned (1)

- test:GET /api/websites/{websiteId}/goals/{goalId}/stats merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))

Prompts that received lessons: 0

## Needs you

Nothing needs you.

## Chain verification

OK: 23 events, hash chain intact
