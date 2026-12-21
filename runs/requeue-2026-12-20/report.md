# CrossCheck Morning Report

## Run window

- Started: 2026-12-20T00:31:31.704Z
- Finished: 2026-12-20T02:08:02.032Z (queue_empty)
- Runs: 2 started, 1 finished

## Units

- Queued: 14
- Done: 14
- Failed: 0

## Breaches found (0)

None.

## PRs opened (14)

- #53 for `test:GET /api/pixels/{pixelId}/shares` at `e820cf0d14249f220e9d24fee4dd72b89dbf41c7`
- #54 for `test:GET /api/teams/{teamId}/links` at `a68b7acff8730c4601594ba2a6c119310f72d42c`, gate OK
- #55 for `test:GET /api/teams/{teamId}/pixels` at `530eef6d5dac884f96f6ecf996b1f6eee2120203`, gate OK
- #56 for `test:POST /api/teams/{teamId}/users` at `7d34a90b7939e91247a324db13428dbc10bd4a64`, gate OK
- #57 for `test:DELETE /api/teams/{teamId}/users/{userId}` at `605c3fd050759ac5c684e19021856a7b1c143c65`, gate OK
- #58 for `test:GET /api/teams/{teamId}/websites` at `625cdb61fa1628773e48475087a7bb91de26fa43`, gate OK
- #59 for `test:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `e87331cd1c3bd5a7ce08dd17d2b43194410f8b47`, gate OK
- #60 for `test:GET /api/websites/{websiteId}/annotations/{annotationId}` at `5894bba2d545c1db58bbe98347702936cf1bd544`, gate OK
- #61 for `test:POST /api/websites/{websiteId}/annotations/{annotationId}` at `dbe961d9d762be391edbd3538fdeadfabae70517`, gate OK
- #62 for `test:GET /api/websites/{websiteId}/attribution` at `717c51fad5d399202b5b62e52081efae41a68ebf`, gate OK
- #63 for `test:GET /api/websites/{websiteId}/errors/stats` at `04fbbe69f483136af394436b77900e26689ce3dd`, gate OK
- #64 for `test:GET /api/websites/{websiteId}/errors/values` at `e2645fb335088aebc25e702496db42c6168cd115`, gate OK
- #65 for `test:GET /api/websites/{websiteId}/event-data-pivot` at `6ba6b825b8fb9be5653d39197dbb24d351fc90ab`, gate OK
- #66 for `test:GET /api/websites/{websiteId}/event-data-pivot/array-series` at `dd678e3d7a6b279298d79a5c56cc58f6a07af203`, gate OK

## PRs merged (13)

- #54 for `test:GET /api/teams/{teamId}/links`, merge commit `74e68f8f0eb5a7a3c7ccd231287d174347d96852`, certificate ok: true, test run: pass, new tests: 1
- #55 for `test:GET /api/teams/{teamId}/pixels`, merge commit `e38197cc6b29e22b4fae96b12749a65828e2b016`, certificate ok: true, test run: pass, new tests: 1
- #56 for `test:POST /api/teams/{teamId}/users`, merge commit `2fe28bcdbad2c34bca060f12fd52cdd82f34c520`, certificate ok: true, test run: pass, new tests: 1
- #57 for `test:DELETE /api/teams/{teamId}/users/{userId}`, merge commit `1e1ace1e50bc13f53ce2af86277befca78309707`, certificate ok: true, test run: pass, new tests: 1
- #58 for `test:GET /api/teams/{teamId}/websites`, merge commit `9c43a4c87c240d91e8a8c973a76442078a4e53cb`, certificate ok: true, test run: pass, new tests: 1
- #59 for `test:DELETE /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `79034f3568ab1590753d2978ae42589556427d12`, certificate ok: true, test run: pass, new tests: 1
- #60 for `test:GET /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `6b9ed114a56534b8c158c3dcb72537e6f8621279`, certificate ok: true, test run: pass, new tests: 1
- #61 for `test:POST /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `820409fc842cb1e2becd5ca121862960244de7ce`, certificate ok: true, test run: pass, new tests: 1
- #62 for `test:GET /api/websites/{websiteId}/attribution`, merge commit `32860e5b33ab29e89dd785e83a4c1a2a78bebba3`, certificate ok: true, test run: pass, new tests: 1
- #63 for `test:GET /api/websites/{websiteId}/errors/stats`, merge commit `5e0699adb9e0e8dfdfbd9b8432b88c09e54cb32e`, certificate ok: true, test run: pass, new tests: 1
- #64 for `test:GET /api/websites/{websiteId}/errors/values`, merge commit `1dfa8c0cfc9254b940a236addb9cdbfba0145b9a`, certificate ok: true, test run: pass, new tests: 1
- #65 for `test:GET /api/websites/{websiteId}/event-data-pivot`, merge commit `ae8ffabe8b5fc8c7a64f7890268c750499e894ee`, certificate ok: true, test run: pass, new tests: 1
- #66 for `test:GET /api/websites/{websiteId}/event-data-pivot/array-series`, merge commit `1fbd0b143b94f8f36a27cc774f2fccc8921c604c`, certificate ok: true, test run: pass, new tests: 1

## Provider fallbacks (2)

- 2026-12-20T00:31:37.705Z: `github-copilot` -> `claude_code` on `test:GET /api/pixels/{pixelId}/shares`: exit 1: rate or usage limit: provider request failed: GitHub Copilot 429 Too Many Requests: Sorry, you've exceeded your rate limit for utility models. Please review our [Terms of Service](https://docs.github.com/en/site-policy/gi...
- 2026-12-20T01:36:20.850Z: `github-copilot` -> `claude_code` on `test:POST /api/websites/{websiteId}/annotations/{annotationId}`: exit 1: rate or usage limit: provider request failed: GitHub Copilot 429 Too Many Requests: Sorry, you've exceeded your rate limit for utility models. Please review our [Terms of Service](https://docs.github.com/en/site-policy/gi...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (0)

None.

## Slept through cooldowns (0)

None.

## Lessons learned (14)

- test:GET /api/websites/{websiteId}/event-data-pivot/array-series merged: new test in tests/api/event-data.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- test:GET /api/websites/{websiteId}/event-data-pivot merged: new test in tests/api/event-data.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- test:GET /api/websites/{websiteId}/errors/values merged: new test in tests/api/errors.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- test:GET /api/websites/{websiteId}/errors/stats merged: new test in tests/api/errors.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/attribution merged: new test in tests/api/analytics.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:POST /api/websites/{websiteId}/annotations/{annotationId} merged: new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/annotations/{annotationId} merged: new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:DELETE /api/websites/{websiteId}/annotations/{annotationId} merged: new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/teams/{teamId}/websites merged: new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:DELETE /api/teams/{teamId}/users/{userId} merged: new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:POST /api/teams/{teamId}/users merged: new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/teams/{teamId}/pixels merged: new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/teams/{teamId}/links merged: new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/pixels/{pixelId}/shares failed the Sonar gate: gate TIMEOUT. (injected into 3 prompt(s))

Prompts that received lessons: 13

## Needs you

- `test:GET /api/pixels/{pixelId}/shares`: SonarQube gate for PR #53 at e820cf0d14249f220e9d24fee4dd72b89dbf41c7 timed out after 900000 ms (PR not analyzed yet)
- `test:GET /api/pixels/{pixelId}/shares`: test PR #53 for test:GET /api/pixels/{pixelId}/shares held: Sonar quality gate status is TIMEOUT, not OK; Sonar analyzed nothing, not head e820cf0d14249f220e9d24fee4dd72b89dbf41c7

## Chain verification

OK: 206 events, hash chain intact
