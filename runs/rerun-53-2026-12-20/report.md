# CrossCheck Morning Report

## Run window

- Started: 2026-12-20T02:49:16.121Z
- Finished: 2026-12-20T02:54:18.996Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 1
- Done: 1
- Failed: 0

## Breaches found (0)

None.

## PRs opened (1)

- #67 for `test:GET /api/pixels/{pixelId}/shares` at `3f07d6d4bf3b9af4d430bd669c21c90d60d0515a`, gate OK

## PRs merged (1)

- #67 for `test:GET /api/pixels/{pixelId}/shares`, merge commit `b22c54954f505a9718dd51b9958ecf3e1995133f`, certificate ok: true, test run: pass, new tests: 1

## Provider fallbacks (1)

- 2026-12-20T02:49:23.157Z: `github-copilot` -> `claude_code` on `test:GET /api/pixels/{pixelId}/shares`: exit 1: rate or usage limit: provider request failed: GitHub Copilot 429 Too Many Requests: Sorry, you've exceeded your rate limit for utility models. Please review our [Terms of Service](https://docs.github.com/en/site-policy/gi...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (0)

None.

## Slept through cooldowns (0)

None.

## Lessons learned (1)

- test:GET /api/pixels/{pixelId}/shares merged: new test in tests/api/pixels.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))

Prompts that received lessons: 0

## Needs you

Nothing needs you.

## Chain verification

OK: 17 events, hash chain intact
