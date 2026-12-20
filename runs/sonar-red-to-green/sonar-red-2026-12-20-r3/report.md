# CrossCheck Morning Report

## Run window

- Started: 2026-12-20T13:27:56.046Z
- Finished: 2026-12-20T13:39:39.778Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 1
- Done: 1
- Failed: 0

## Breaches found (0)

None.

## PRs opened (1)

- #70 for `test:GET /api/websites/{websiteId}/funnels` at `2224bd435a9c78322ff534b2cd4a028b4edd612f`, gate OK (seeded red (demo))

## PRs merged (1)

- #70 for `test:GET /api/websites/{websiteId}/funnels`, merge commit `90271fb35343cc3bd1b97a7e9d0692fa67180c62`, certificate ok: true, test run: pass, new tests: 1 (seeded red (demo))

## Sonar fix-ups (red → green)

- sonarFixups: 1
- sonarFixupsPassed: 1
- #70 for `test:GET /api/websites/{websiteId}/funnels`: `2224bd43` → `f2bc53cd`, rules: `typescript:S1764`, `typescript:S3923`, passed (seeded red (demo))

## Provider fallbacks (1)

- 2026-12-20T13:33:58.347Z: `github-copilot` -> `claude_code` on `test:GET /api/websites/{websiteId}/funnels`: exit 1: rate or usage limit: provider request failed: GitHub Copilot 429 Too Many Requests: Sorry, you've exceeded your rate limit for utility models. Please review our [Terms of Service](https://docs.github.com/en/site-policy/gi...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (1)

- 2026-12-20T13:28:11.664Z: `test:GET /api/websites/{websiteId}/funnels` from `github-copilot` (`gpt-4.1`): no_test_added (seeded red (demo))

## Slept through cooldowns (0)

None.

## Lessons learned (1)

- test:GET /api/websites/{websiteId}/funnels merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures; changed src/lib/crosscheck-sonar-drill.test.ts, src/lib/crosscheck-sonar-drill.ts. (injected into 0 prompt(s)) (seeded red (demo))

Prompts that received lessons: 0

## Needs you

Nothing needs you.

## Chain verification

OK: 26 events, hash chain intact
