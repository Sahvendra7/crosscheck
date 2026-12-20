# CrossCheck Morning Report

## Run window

- Started: 2026-12-20T11:54:22.281Z
- Finished: 2026-12-20T12:07:50.579Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 1
- Done: 1
- Failed: 0

## Breaches found (0)

None.

## PRs opened (1)

- #68 for `test:GET /api/websites/{websiteId}/funnels` at `f35a19d56c5b60503fbf099802f19ecb67439200`, gate ERROR (seeded red (demo))

## PRs merged (0)

None.

## Sonar fix-ups (red → green)

- sonarFixups: 1
- sonarFixupsPassed: 0
- #68 for `test:GET /api/websites/{websiteId}/funnels`: `f35a19d5` → `2873c4b1`, rules: `typescript:S1764`, `typescript:S3923`, failed: gate ERROR on 2873c4b1c561db80d212406d9151b01773594c94 (seeded red (demo))

## Provider fallbacks (0)

None.

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (1)

- 2026-12-20T11:55:59.204Z: `test:GET /api/websites/{websiteId}/funnels` from `github-copilot` (`gpt-4.1`): generated_test_failed: tests/api/websites.spec.ts › Websites › POST /api/websites creates a website for the current user, tests/api/websites.spec.ts › Websites › POST /api/websites creates a website for a team, tests/api/websites.spec.ts › Websites › POST /api/websites accepts a fixed id, tests/api/websites.spec.ts › Websites › POST /api/websites validates the body, tests/api/websites.spec.ts › Websites › POST /api/websites requires a user that can create websites, tests/api/websites.spec.ts › Websites › GET /api/websites lists the current user websites, tests/api/websites.spec.ts › Websites › GET /api/websites?includeTeams includes team websites, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId} returns a website, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId} is limited to the owner and team members, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId} updates name and domain, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId} allows the owner and team members only, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId} manages the legacy share id, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId} updates the recorder config, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/recorder is public and CORS enabled, tests/api/websites.spec.ts › Websites › GET /api/websites/charts returns chart data for accessible websites, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/daterange returns the data window, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/daterange is limited to the owner and team members, tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/export returns a zip archive, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/reset clears the website data, tests/api/websites.spec.ts › Websites › POST /api/websites/{websiteId}/transfer moves a website between owners, tests/api/websites.spec.ts › Websites › DELETE /api/websites/{websiteId} deletes a website, tests/api/websites.spec.ts › Websites › DELETE /api/websites/{websiteId} allows the owner and team members, not unrelated users, SyntaxError: /Users/sahvendraz/Desktop/Night Shift/umami-fork/.crosscheck/worktrees/test-GET-api-websites-websiteId-funnels-ec623820/tests/api/websites.spec.ts: Unexpected token (58:0), Error: No tests found. (seeded red (demo))

## Slept through cooldowns (0)

None.

## Lessons learned (1)

- test:GET /api/websites/{websiteId}/funnels failed the Sonar gate: new_coverage. (injected into 0 prompt(s)) (seeded red (demo))

Prompts that received lessons: 0

## Needs you

- `test:GET /api/websites/{websiteId}/funnels`: PR #68 for test:GET /api/websites/{websiteId}/funnels held: sonar fix-up failed: gate ERROR on 2873c4b1c561db80d212406d9151b01773594c94

## Chain verification

OK: 24 events, hash chain intact
