# CrossCheck Morning Report

## Run window

- Started: 2026-12-22T06:19:29.039Z
- Finished: 2026-12-22T08:57:37.256Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 37
- Done: 35
- Failed: 2
  - `swap:POST /api/websites/{websiteId}/goals/{goalId}`: exit 1: warning: ~/Desktop/Night Shift/umami-fork/.crosscheck/worktrees/swap-POST-api-websites-websiteId-goals-goalId-26a51abb was deleted and recreated as a checkout of the same repository; it continues work... | stderr: ly because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `pnpm test tests/api/websites.spec.ts` still fails, continue it in the session with `tirion --resume sess_0b77d26fae7f20fd`
  - `swap:POST /api/websites/{websiteId}/segments/{segmentId}`: no_test_added

## Already covered (5)

- `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`: `tests/api/annotations.spec.ts` :: `DELETE /api/websites/{websiteId}/annotations/{annotationId} denies a hostile user swapping in another parent website`
- `swap:DELETE /api/websites/{websiteId}/funnels/{funnelId}`: `tests/api/websites.spec.ts` :: `DELETE /api/websites/{websiteId}/funnels/{funnelId} is limited to the owner and team members`
- `swap:GET /api/websites/{websiteId}/goals/{goalId}/summary`: `tests/api/websites.spec.ts` :: `GET /api/websites/{websiteId}/goals/{goalId}/summary is limited to the owner and team members`
- `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`: `tests/api/segments.spec.ts` :: `DELETE /api/websites/{websiteId}/segments/{segmentId} denies an attacker who owns the swapped-in parent website`
- `swap:GET /api/websites/{websiteId}/segments/{segmentId}`: `tests/api/segments.spec.ts` :: `GET /api/websites/{websiteId}/segments/{segmentId} denies an attacker who owns the swapped-in parent website`

## Breaches found (0)

None.

## PRs opened (22)

- #188 for `swap:DELETE /api/teams/{teamId}/users/{userId}` at `6d9e2fdb9e225cb0f97420fe2720531719fc77ed`, gate OK
- #189 for `swap:GET /api/teams/{teamId}/users/{userId}` at `5193d73c143cf28cf5a73383fe37426387e25fed`, gate OK
- #190 for `swap:POST /api/teams/{teamId}/users/{userId}` at `5e978e872423a03dccffb67ab6c7e4f7811462c1`, gate OK
- #191 for `swap:GET /api/websites/{websiteId}/annotations/{annotationId}` at `0877ae18aa458bb1ae9afc36c1758205a70763ff`, gate OK
- #192 for `swap:POST /api/websites/{websiteId}/annotations/{annotationId}` at `f247e6467f83b7f819e0acd6200726cc94584a90`, gate OK
- #193 for `swap:GET /api/websites/{websiteId}/event-data/{eventId}` at `408227a32774272ef81b7905cfc2c8f94956bb54`, gate OK
- #194 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}` at `b99968e7a034f43056e3dd48b70d16a6ba26faeb`, gate OK
- #195 for `swap:POST /api/websites/{websiteId}/funnels/{funnelId}` at `6d776e5c7b9a2ad71938b1a9acabcfab9c3bbb44`, gate OK
- #196 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown` at `7f063eb86db5a1f33a6c14ed37e387151e84ae4d`, gate OK
- #197 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart` at `7597772986d5f5ea7b09086d4f28f00b5dd154c7`, gate OK
- #198 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/stats` at `09797a3989e73245a8cb045ffef2de3246be322c`, gate OK
- #199 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/times` at `fda6f4ee3e9957a351f19972588c47710d6fd79a`, gate OK
- #200 for `swap:DELETE /api/websites/{websiteId}/goals/{goalId}` at `1da50375cf1ea4202574a202771c7875ac60e835`, gate OK
- #201 for `swap:GET /api/websites/{websiteId}/goals/{goalId}` at `44819c0ede43279c4449a67014cdbc2f725c1efa`, gate OK
- #202 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` at `1dd0e7f2f7e7db6ddf94c15946e8763ea0d42528`, gate OK
- #203 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/chart` at `75b9dc4ece288dac79f8369150d425c409cc2a2e`, gate OK
- #204 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/stats` at `79e9e48d08e0fd6590f8e78567827da36d99b468`, gate OK
- #205 for `swap:DELETE /api/websites/{websiteId}/sessions/{sessionId}` at `4631c6091bc383b978823b3bd632c296b4e04c0f`, gate OK
- #206 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}` at `e532701fe84bdcbcfa0b9771227e79f5562ac83e`, gate OK
- #207 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/activity` at `62e12917904a6081489ae9c8d5e4c1a19bce9def`, gate OK
- #208 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/properties` at `ceeee880123c2e1167d0c866d0d2625c487a7382`, gate OK
- #209 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/replays` at `1832b83a2f3c74cc8f0dc7703ab4a982047a1fef`, gate OK

## PRs merged (22)

- #188 for `swap:DELETE /api/teams/{teamId}/users/{userId}`, merge commit `c0e319ce910200d853d3467cd280bc55a89c6115`, certificate ok: true, test run: pass, new tests: 1
- #189 for `swap:GET /api/teams/{teamId}/users/{userId}`, merge commit `e1fd99721d7a74ee2aeaa228abf0e2b781d04e96`, certificate ok: true, test run: pass, new tests: 1
- #190 for `swap:POST /api/teams/{teamId}/users/{userId}`, merge commit `c2f557ba751f6edf877921baa3ec85aecc90c886`, certificate ok: true, test run: pass, new tests: 1
- #191 for `swap:GET /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `a29b0d39cb8953b2507e5c71ca4f898f14999c38`, certificate ok: true, test run: pass, new tests: 1
- #192 for `swap:POST /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `338298247bb4540d8061c2416f922c820b9f2145`, certificate ok: true, test run: pass, new tests: 1
- #193 for `swap:GET /api/websites/{websiteId}/event-data/{eventId}`, merge commit `4eb2e3fa7c47b393ad1f8f4700a6f79cb9340ddf`, certificate ok: true, test run: pass, new tests: 1
- #194 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `7a7a4be47fee1ffcc4b1bb802ee86d9f5e7eefd2`, certificate ok: true, test run: pass, new tests: 1
- #195 for `swap:POST /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `27492bf0382a11c4a49d069f9da06550821d948b`, certificate ok: true, test run: pass, new tests: 1
- #196 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown`, merge commit `6d8816ce790c72f501571910de4c7f1258d9abfe`, certificate ok: true, test run: pass, new tests: 1
- #197 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart`, merge commit `4b7a5ae563d52a43c5f8b9bb957a5157c7d4ca0d`, certificate ok: true, test run: pass, new tests: 1
- #198 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/stats`, merge commit `92c77c1a4c1dad042e6d5894d5a97ef17aa40b89`, certificate ok: true, test run: pass, new tests: 1
- #199 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/times`, merge commit `2230f008e7c5433ae452906b314e1f6455e1d965`, certificate ok: true, test run: pass, new tests: 1
- #200 for `swap:DELETE /api/websites/{websiteId}/goals/{goalId}`, merge commit `42e6649f78eae5265851f94d00dc47770708d11e`, certificate ok: true, test run: pass, new tests: 1
- #201 for `swap:GET /api/websites/{websiteId}/goals/{goalId}`, merge commit `baea6e1f788dad6adf0ceec15d6642b287f7df9f`, certificate ok: true, test run: pass, new tests: 1
- #202 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown`, merge commit `bf0afdcb4a0776a7e5efc5f5db5aba89618f4ec6`, certificate ok: true, test run: pass, new tests: 1
- #203 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/chart`, merge commit `101645c35da78d5bd9e71bc390ae2253f0ec73c5`, certificate ok: true, test run: pass, new tests: 1
- #204 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/stats`, merge commit `9e8d206c188ec6f530533306ed987f4f9e01bd8e`, certificate ok: true, test run: pass, new tests: 1
- #205 for `swap:DELETE /api/websites/{websiteId}/sessions/{sessionId}`, merge commit `90af187c72aa1bd9cc8bf7973e72f1b4e8653543`, certificate ok: true, test run: pass, new tests: 1
- #206 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}`, merge commit `d747eb63c8040dba2d5da6b50a21b98782aaf0e6`, certificate ok: true, test run: pass, new tests: 1
- #207 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/activity`, merge commit `1982020da9517c8382a4393afc0787957a7a1381`, certificate ok: true, test run: pass, new tests: 1
- #208 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/properties`, merge commit `1a7926d09ca93ef97de55357ac9a6d0f25b0d5d5`, certificate ok: true, test run: pass, new tests: 1
- #209 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/replays`, merge commit `94a2f6866ad8b9a6a56d48ee7ddeab0e8c89bcfe`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (22 approved, 0 held)

- #188 for `swap:DELETE /api/teams/{teamId}/users/{userId}` at `6d9e2fdb`: approve (The test correctly implements a parent-swap denial test by creating an ordinary user who owns their own team, asserts 2xx on their own resource, attempts the swap with the owner's child ID, and asserts the denial status as well as checking that the owner's object remains unchanged.)
- #189 for `swap:GET /api/teams/{teamId}/users/{userId}` at `5193d73c`: approve (The test properly creates an ordinary user as an attacker who owns their own team, verifies access to their own team resource, tests the parent swap using the attacker's own valid team ID with the owner's team member ID, asserts proper denial or scoped empty response, checks that no leaked data is p)
- #190 for `swap:POST /api/teams/{teamId}/users/{userId}` at `5e978e87`: approve (The new test correctly implements a parent swap test where the attacker creates and owns its own parent team, asserts success on its own resources, verifies the denial of the swapped request, and ensures the owner's object remains unchanged. Cleanup is properly handled.)
- #191 for `swap:GET /api/websites/{websiteId}/annotations/{annotationId}` at `0877ae18`: approve (The test properly creates an attacker user, verifies it owns its parent website by making successful requests, attempts a parent swap attack on the GET endpoint, asserts a correct denial status (401 or 404), and checks that the owner's resource remains unchanged.)
- #192 for `swap:POST /api/websites/{websiteId}/annotations/{annotationId}` at `f247e646`: approve (The test correctly implements the parent-swap denial check by creating an independent user, letting them own and verify their own parent website, attempting a swap attack with the owner's child ID, expecting 401 or 404, and asserting that the owner's resource remains unchanged.)
- #193 for `swap:GET /api/websites/{websiteId}/event-data/{eventId}` at `408227a3`: approve (The test creates an ordinary user, logs it in, creates its own website to own the parent, asserts 2xx on its own parent before the swap, attempts the parent-swap attack with the owner's child ID, and properly cleans up. All requirements met.)
- #194 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}` at `b99968e7`: approve (The test correctly creates an attacker user with its own website, asserts 200 on its own parent, executes a parent-swap attack with the owner's funnel, verifies the denial status (401 or 404) and checks that the owner's resource remains unchanged.)
- #195 for `swap:POST /api/websites/{websiteId}/funnels/{funnelId}` at `6d776e5c`: approve (The new test correctly implements the parent-swap denial test for POST /api/websites/{websiteId}/funnels/{funnelId}, creates an attacker with its own website, asserts 200 on its own parent, performs the swap attempt, checks for 401/404, verifies the owner's resource is unchanged, and properly cleans)
- #196 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown` at `7f063eb8`: approve (The test correctly implements the parent-swap denial test for the specified route.; The attacker is an ordinary user created via createUser and logged in via login, and owns the swapped-in parent website.; The test asserts the expected 401 or 404 denial status, checks that the response does not contain sensitive data, and verifies that the owner's object remains unchanged.; Proper cleanup of created entities is performed in the finally block.)
- #197 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart` at `75977729`: approve (The test correctly implements the parent-swap denial test for the specified route, verifies that the attacker owns the swapped-in parent, asserts the expected 401/404 denial status, checks that the owner's object is unchanged, and properly cleans up entities.)
- #198 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/stats` at `09797a39`: approve (The test properly creates an attacker user, logs them in, makes them own a separate parent website, successfully queries their own resource, and then tests the swapped parent ID with the owner's funnel ID ensuring a 401/404 denial and that the owner's resource remains unchanged.)
- #199 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/times` at `fda6f4ee`: approve (The test properly asserts the parent-swap denial for the specified route, creates its own attacker with a legitimate parent website, verifies it works, swaps the owner's child ID, and checks for 401 or 404 response status while ensuring the owner's data remains unchanged.)
- #200 for `swap:DELETE /api/websites/{websiteId}/goals/{goalId}` at `1da50375`: approve (The new test correctly implements the parent-swap denial test for DELETE /api/websites/{websiteId}/goals/{goalId} using an attacker created via createUser and logged in.; The test asserts that the attacker can successfully use their own website, attempts the swap, expects 401 or 404, and asserts that the owner's object remains unchanged afterwards.)
- #201 for `swap:GET /api/websites/{websiteId}/goals/{goalId}` at `44819c0e`: approve (The new test correctly implements the parent-swap denial test for the GET goals endpoint, ensures the attacker owns the swapped-in parent, uses proper assertions for 401/404, verifies the owner's object remains unchanged, and cleans up properly.)
- #202 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` at `1dd0e7f2`: approve (The new test correctly creates an independent attacker user who owns their own website, verifies successful access to their own resource, attempts a parent swap with the owner's goal, asserts denial (401 or 404), verifies that the owner's object remains unchanged, and cleans up properly.)
- #203 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/chart` at `75b9dc4e`: approve (The test properly creates an attacker user with its own owned website, verifies that the attacker can access its own resources, then attempts a parent-swap attack using its own valid website ID paired with the owner's goal ID, correctly asserting a denial (401 or 404). Cleanup is properly handled in)
- #204 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/stats` at `79e9e48d`: approve (The test correctly implements the parent-swap denial check by creating a distinct ordinary user who owns their own website, verifying that they can access their own stats successfully, attempting to access the owner's goal stats using the attacker's own parent website ID, asserting a 401 or 404 resp)
- #205 for `swap:DELETE /api/websites/{websiteId}/sessions/{sessionId}` at `4631c609`: approve (The test correctly implements the parent-swap denial test for DELETE /api/websites/{websiteId}/sessions/{sessionId}.; The attacker creates and owns its own parent website, verifies it works with a 200 status, and then attempts the swap attack.; The test asserts the appropriate denied statuses (401 or 404) and checks that the owner's object remains unchanged.)
- #206 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}` at `e532701f`: approve (The test correctly creates a separate attacker user, logs them in, makes them create their own parent website, asserts they can access it, and then tests a parent-swap attack using their own valid parent ID against the owner's session ID. It asserts proper denial (401 or 404) and checks that the own)
- #207 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/activity` at `62e12917`: approve (The test correctly creates an attacker user, verifies they own and can access their own website, attempts a parent-swap attack using their own website ID with the owner's session ID, verifies that access is denied or scoped empty without leaking data, checks that the owner's data remains unchanged, )
- #208 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/properties` at `ceeee880`: approve (The test properly creates an attacker user, verifies ownership of a swapped-in parent website, asserts denial or empty scoping when using it with the owner's child ID, and ensures cleanup is performed.)
- #209 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/replays` at `1832b83a`: approve (The new test correctly creates an attacker who owns its own parent website, verifies the attacker has access to it, performs a parent-swap attack by combining its own website ID with the owner's session ID, asserts that the request is denied or scoped empty with no leak of sensitive data, verifies t)

## Crew workflows

- Handoffs: 169
- Resumed workflows: 0

## Provider ladder overrides

- `run-2026-12-22T06:19:29.035Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (8)

- 2026-12-22T06:19:42.966Z: `google` -> `google-2` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T06:19:47.664Z: `google-2` -> `google-3` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T06:48:13.682Z: `google-3` -> `claude_code` on `swap:GET /api/websites/{websiteId}/annotations/{annotationId}`: exit 1: rate or usage limit: warning: ~/Desktop/Night Shift/umami-fork/.crosscheck/worktrees/swap-GET-api-websites-websiteId-annotations-annotationId-698fa681 was deleted and recreated as a checkout of the same repository; it con...
- 2026-12-22T07:24:40.893Z: `google` -> `google-2` on `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T07:24:44.762Z: `google-2` -> `claude_code` on `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T08:18:02.787Z: `google-3` -> `claude_code` on `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T08:30:10.600Z: `google` -> `google-2` on `swap:GET /api/websites/{websiteId}/sessions/{sessionId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T08:34:49.206Z: `google-2` -> `claude_code` on `swap:GET /api/websites/{websiteId}/sessions/{sessionId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (4)

- 2026-12-22T06:21:43.859Z: `swap:DELETE /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/teams.spec.ts › DELETE /api/teams/{teamId}/users/{userId} denies an attacker who owns the swapped-in parent team, tests/api/teams.spec.ts › DELETE /api/teams/{teamId}/users/{userId} rejects a parent swap and keeps the owner team member
- 2026-12-22T06:30:21.246Z: `swap:GET /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/teams.spec.ts › GET /api/teams/{teamId}/users/{userId} rejects a parent swap from an attacker who owns the parent team and keeps the owner team member
- 2026-12-22T06:39:27.656Z: `swap:POST /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/teams.spec.ts › POST /api/teams/{teamId}/users/{userId} rejects a parent swap from an attacker who owns the parent team and keeps the owner team member
- 2026-12-22T07:54:04.828Z: `swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/websites.spec.ts › Websites › GET /api/websites/{websiteId}/goals/{goalId}/breakdown denies a hostile user swapping in another parent website

## Slept through cooldowns (0)

None.

## Lessons learned (24)

- swap:GET /api/websites/{websiteId}/sessions/{sessionId}/replays (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/sessions.spec.ts; new test in tests/api/sessions.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:GET /api/websites/{websiteId}/sessions/{sessionId}/properties (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/sessions.spec.ts; new test in tests/api/sessions.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:GET /api/websites/{websiteId}/sessions/{sessionId}/activity (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/sessions.spec.ts; new test in tests/api/sessions.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:GET /api/websites/{websiteId}/sessions/{sessionId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/sessions.spec.ts; new test in tests/api/sessions.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:DELETE /api/websites/{websiteId}/sessions/{sessionId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/sessions.spec.ts; new test in tests/api/sessions.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- swap:POST /api/websites/{websiteId}/segments/{segmentId} (test) failed TEST_RUN: no_test_added. (injected into 0 prompt(s))
- swap:GET /api/websites/{websiteId}/goals/{goalId}/stats (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 9 prompt(s))
- swap:GET /api/websites/{websiteId}/goals/{goalId}/chart (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 9 prompt(s))
- swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- swap:POST /api/websites/{websiteId}/goals/{goalId} (test) failed: exit 1: warning: ~/Desktop/Night Shift/umami-fork/.crosscheck/worktrees/swap-POST-api-websites-websiteId-goals-goalId-26a51abb was deleted and recreated as a checkout of the same repository; it conti…. (injected into 0 prompt(s))
- swap:GET /api/websites/{websiteId}/goals/{goalId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- swap:DELETE /api/websites/{websiteId}/goals/{goalId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- swap:GET /api/websites/{websiteId}/funnels/{funnelId}/times (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- swap:GET /api/websites/{websiteId}/funnels/{funnelId}/stats (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- swap:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- swap:POST /api/websites/{websiteId}/funnels/{funnelId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- swap:GET /api/websites/{websiteId}/funnels/{funnelId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- swap:GET /api/websites/{websiteId}/event-data/{eventId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/event-data.spec.ts; new test in tests/api/event-data.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- swap:POST /api/websites/{websiteId}/annotations/{annotationId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/annotations.spec.ts; new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))

Prompts that received lessons: 29
Prompts that received a failure lesson: 26

## Needs you

Nothing needs you.

## Chain verification

OK: 644 events, hash chain intact
