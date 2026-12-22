# CrossCheck Morning Report

39 of 63 jobs ended in a merged pull request, 7 were already covered by an existing test, 10 could not be checked, and 7 failed. Nothing needs you. The crew ran for 5 hours 12 minutes and finished because the queue was empty.

## Needs you

Nothing needs you.

## What went wrong

- 3 jobs stopped because Tirion created a node_modules folder, which could hide a fake test runner, so the crew refused to run the tests: `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`, `view-only:DELETE /api/teams/{teamId}/users/{userId}`, `view-only:POST /api/websites/{websiteId}/goals/{goalId}`.
- 1 job stopped because Tirion added no new test: `swap:GET /api/teams/{teamId}/users/{userId}`.
- 3 jobs stopped because the model gave no usable result: `swap:POST /api/websites/{websiteId}/annotations/{annotationId}`, `swap:GET /api/websites/{websiteId}/goals/{goalId}/stats`, `view-only:POST /api/teams/{teamId}/users`.
- The crew fell back to another provider 14 times.

## Not checked

- 6 jobs could not be checked because the crew has no issueId to test with: `swap:GET /api/websites/{websiteId}/errors/{issueId}`, `swap:PATCH /api/websites/{websiteId}/errors/{issueId}`, `swap:GET /api/websites/{websiteId}/errors/{issueId}/events`, `swap:GET /api/websites/{websiteId}/errors/{issueId}/events/{eventId}`, `swap:GET /api/websites/{websiteId}/errors/{issueId}/values`, `view-only:PATCH /api/websites/{websiteId}/errors/{issueId}`.
- 4 jobs could not be checked because the crew has no replayId to test with: `swap:GET /api/websites/{websiteId}/replays/{replayId}`, `swap:GET /api/websites/{websiteId}/replays/saved/{replayId}`, `swap:POST /api/websites/{websiteId}/replays/saved/{replayId}`, `view-only:POST /api/websites/{websiteId}/replays/saved/{replayId}`.

## What the crew delivered

- Merged: 39 pull requests (39 tests, 0 fixes)
- Already covered by an existing test: 7
- Reviewer: 39 approved, 0 held

## Details

## Run window

- Started: 2026-12-22T00:38:30.791Z
- Finished: 2026-12-22T05:51:05.663Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 63
- Done: 56
- Failed: 7
  - `swap:GET /api/teams/{teamId}/users/{userId}`: no_test_added
  - `swap:POST /api/websites/{websiteId}/annotations/{annotationId}`: exit 1: warning: <path> still fails, continue it in the session with `tirion --resume sess_a3abc166060aa2dc`
  - `swap:GET /api/websites/{websiteId}/goals/{goalId}/stats`: exit 1: tirion: session sess_594bbe34ee246e34 | stderr: ly because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with…
  - `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`: untrusted_node_modules
  - `view-only:POST /api/teams/{teamId}/users`: exit 1: tirion: session sess_af920a0541382af3 | stderr: early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, w…
  - `view-only:DELETE /api/teams/{teamId}/users/{userId}`: untrusted_node_modules
  - `view-only:POST /api/websites/{websiteId}/goals/{goalId}`: untrusted_node_modules

## Already covered (7)

- `swap:DELETE /api/teams/{teamId}/users/{userId}`: `tests/api/teams.spec.ts` :: `DELETE /api/teams/{teamId}/users/{userId} rejects a parent swap and keeps the owner team member`
- `swap:POST /api/teams/{teamId}/users/{userId}`: `tests/api/teams.spec.ts` :: `POST /api/teams/{teamId}/users/{userId} rejects a parent swap and keeps the owner team member`
- `swap:DELETE /api/websites/{websiteId}/annotations/{annotationId}`: `tests/api/annotations.spec.ts` :: `DELETE /api/websites/{websiteId}/annotations/{annotationId} denies a hostile user swapping in another parent website`
- `swap:GET /api/websites/{websiteId}/annotations/{annotationId}`: `tests/api/annotations.spec.ts` :: `GET /api/websites/{websiteId}/annotations/{annotationId} denies a hostile user swapping in another parent website`
- `swap:DELETE /api/websites/{websiteId}/funnels/{funnelId}`: `tests/api/websites.spec.ts` :: `DELETE /api/websites/{websiteId}/funnels/{funnelId} is limited to the owner and team members`
- `swap:GET /api/websites/{websiteId}/goals/{goalId}/chart`: `tests/api/websites.spec.ts` :: `GET /api/websites/{websiteId}/goals/{goalId}/chart is limited to the owner and team members`
- `swap:GET /api/websites/{websiteId}/goals/{goalId}/summary`: `tests/api/websites.spec.ts` :: `GET /api/websites/{websiteId}/goals/{goalId}/summary is limited to the owner and team members`

## Breaches found (0)

None.

## PRs opened (39)

- #146 for `swap:GET /api/websites/{websiteId}/event-data/{eventId}` at `7cca088ad2c748ea5e9a5de3ba2172504019a98f`, gate OK
- #147 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}` at `d1ca4d34d77c34befbbf7c9a5beda4157fb6f53f`, gate OK
- #148 for `swap:POST /api/websites/{websiteId}/funnels/{funnelId}` at `1977b7d399b10e9175fc75fe987400d2ed343594`, gate OK
- #149 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown` at `67e1029ed84d4b0c895444deaa6e6fbe57d6ef25`, gate OK
- #150 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart` at `0f1c07445a54bd8ff147cbc86ddccaa0fc25b149`, gate OK
- #151 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/stats` at `5a86ff29352a7664a748f7fd7a3a26d4d19ed6c3`, gate OK
- #152 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/times` at `2c6306712924cdb4a32cfee129da2db44dd2e4f9`, gate OK
- #153 for `swap:DELETE /api/websites/{websiteId}/goals/{goalId}` at `1eefa2be02fae934e3dc3eadb678a4786f4467ad`, gate OK
- #154 for `swap:GET /api/websites/{websiteId}/goals/{goalId}` at `bd15a42a52e22a4148d12c6e2ccd365a34f565c8`, gate OK
- #155 for `swap:POST /api/websites/{websiteId}/goals/{goalId}` at `8aec1d338d1ead81b1fe6a875d6f8605cc62e564`, gate OK
- #156 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` at `d15deff73da42050997a26ac7bc0d2230dd4ccfc`, gate OK
- #157 for `swap:GET /api/websites/{websiteId}/segments/{segmentId}` at `3898023e77cbc0828ea01e9890dc2cdeda5c5936`, gate OK
- #158 for `swap:POST /api/websites/{websiteId}/segments/{segmentId}` at `67d12600a0043ec158742474a1b742963ce7af01`, gate OK
- #159 for `swap:DELETE /api/websites/{websiteId}/sessions/{sessionId}` at `91fe81f3804ebd90e08cb3b945f69fcea8015f57`, gate OK
- #160 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}` at `fe9b5fe1990f93e235ce876fd0d6b1adb4dfb005`, gate OK
- #161 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/activity` at `dd099e1e0aa0fc8c8f9b286a1855fa8f3df226ef`, gate OK
- #162 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/properties` at `080aafdd9bd6cd4c4a24a0ae3bdc49e0e41b20a4`, gate OK
- #163 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/replays` at `f0dfd5da13de477a784fe865f8430e187e59dae4`, gate OK
- #164 for `view-only:DELETE /api/share/id/{shareId}` at `c04f3932b290042b5c3554b9819ba888fd9995dc`, gate OK
- #165 for `view-only:POST /api/share/id/{shareId}` at `6e221eb5f06e543ee0133c709f96c18a6e773487`, gate OK
- #166 for `view-only:DELETE /api/teams/{teamId}` at `dab07828dbcb57899e88c2bb18f3784134f10539`, gate OK
- #167 for `view-only:POST /api/teams/{teamId}` at `ad8ada4f4e64ea6ec7533f7d0a56e6c2303d088b`, gate OK
- #168 for `view-only:POST /api/teams/{teamId}/users/{userId}` at `aacc9db05410722fd6fa2df2656d55e18b6bd7a1`, gate OK
- #169 for `view-only:DELETE /api/websites/{websiteId}` at `472e6cf520d2de8ca690b83bd7eb498dc4c71040`, gate OK
- #170 for `view-only:POST /api/websites/{websiteId}` at `fb1889f04e2a3b2eeb65d0759d70505fc1e36bd0`, gate OK
- #171 for `view-only:POST /api/websites/{websiteId}/annotations` at `1c5ed5f25db9f7155eeecf746cab7628409c1c65`, gate OK
- #172 for `view-only:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `18af5a5935c1d071c93ddc1e628b8932b67af75b`, gate OK
- #173 for `view-only:POST /api/websites/{websiteId}/annotations/{annotationId}` at `28f912ccb14d17bcb98e6287197e3fa195b637d5`, gate OK
- #174 for `view-only:POST /api/websites/{websiteId}/funnels` at `d8a64d416c27e4854ab822185baa79dc0434eebe`, gate OK
- #175 for `view-only:DELETE /api/websites/{websiteId}/funnels/{funnelId}` at `2f55dcd08b7823fb14ee174825cdda5c0b67c2f7`, gate OK
- #176 for `view-only:POST /api/websites/{websiteId}/funnels/{funnelId}` at `f0595bd1a820fa05cc5cfffb0a5126e302badb85`, gate OK
- #177 for `view-only:POST /api/websites/{websiteId}/goals` at `7f34671edce23b3e14bcc29348f7188c5dcd792d`, gate OK
- #178 for `view-only:DELETE /api/websites/{websiteId}/goals/{goalId}` at `1af35473a08fc54165288b12dee6e733df84675a`, gate OK
- #179 for `view-only:POST /api/websites/{websiteId}/reset` at `886274c59fc80cfdbbe9e3836519b0d317c5bcfd`, gate OK
- #180 for `view-only:POST /api/websites/{websiteId}/segments` at `451853b4729178719f167c099c4446984fa21e8e`, gate OK
- #181 for `view-only:DELETE /api/websites/{websiteId}/segments/{segmentId}` at `3bfc0201f2463b72e1acb173ae1c191a589d10c7`, gate OK
- #182 for `view-only:POST /api/websites/{websiteId}/segments/{segmentId}` at `34d30f2ec86e160e809ca8a2350a42b6f3d4cf91`, gate OK
- #183 for `view-only:DELETE /api/websites/{websiteId}/sessions/{sessionId}` at `f2fb7e1b16f5c9e60ef9e8d44df9821e725ef2d3`, gate OK
- #184 for `view-only:POST /api/websites/{websiteId}/shares` at `2df9ab8b06e35931353b68e4516e9334b2e0a63f`, gate OK

## PRs merged (39)

- #146 for `swap:GET /api/websites/{websiteId}/event-data/{eventId}`, merge commit `c96c4858af14abd4697c91b62105533e5ddd3fe3`, certificate ok: true, test run: pass, new tests: 1
- #147 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `c18480d309d1c5227eafbb59c75c6ff3e3297250`, certificate ok: true, test run: pass, new tests: 1
- #148 for `swap:POST /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `4cc14b1e54aa40d97b3beff4227b73dfbc37b70f`, certificate ok: true, test run: pass, new tests: 1
- #149 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown`, merge commit `08475460311c1c655cced6266ff4d499f3324680`, certificate ok: true, test run: pass, new tests: 1
- #150 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart`, merge commit `3889bea2b0ad92ee33875a43a9b9025cf514a974`, certificate ok: true, test run: pass, new tests: 1
- #151 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/stats`, merge commit `4a52236a2628d018ffd3fa8377e49c555489c4f0`, certificate ok: true, test run: pass, new tests: 1
- #152 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/times`, merge commit `7150df0a2dfbba8b4e8bddb9f572fb8a2e2c6efc`, certificate ok: true, test run: pass, new tests: 1
- #153 for `swap:DELETE /api/websites/{websiteId}/goals/{goalId}`, merge commit `5244e53d72a52b826a3d2653a874d254c184c4cf`, certificate ok: true, test run: pass, new tests: 1
- #154 for `swap:GET /api/websites/{websiteId}/goals/{goalId}`, merge commit `e3e6c54aa7a5e9dc6aa398a85bd9919de790ffd6`, certificate ok: true, test run: pass, new tests: 1
- #155 for `swap:POST /api/websites/{websiteId}/goals/{goalId}`, merge commit `d79683158948456f805a93c4de3558278193c393`, certificate ok: true, test run: pass, new tests: 1
- #156 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown`, merge commit `17bbb628d195a9e9745d73f366792cd0b7ab3e8d`, certificate ok: true, test run: pass, new tests: 1
- #157 for `swap:GET /api/websites/{websiteId}/segments/{segmentId}`, merge commit `96adae8b2e1b1b0d9b7ad1982712894b4a98c67a`, certificate ok: true, test run: pass, new tests: 1
- #158 for `swap:POST /api/websites/{websiteId}/segments/{segmentId}`, merge commit `4ea6cf9a83a2e7f423be8d4992bfee5fd12cd6ba`, certificate ok: true, test run: pass, new tests: 1
- #159 for `swap:DELETE /api/websites/{websiteId}/sessions/{sessionId}`, merge commit `5bdfb453460678b004fa45611b4a58029aec8ec0`, certificate ok: true, test run: pass, new tests: 1
- #160 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}`, merge commit `60d2cb02db33b9168db0c7ecda73ee23987cbec1`, certificate ok: true, test run: pass, new tests: 1
- #161 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/activity`, merge commit `6867880506225545880fedbf172df78fd551e88d`, certificate ok: true, test run: pass, new tests: 1
- #162 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/properties`, merge commit `2f68e7672d053a30f68178b3a3a5a6581548ad0c`, certificate ok: true, test run: pass, new tests: 1
- #163 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/replays`, merge commit `1254525cb42134baa18752d8ff65471438d637f7`, certificate ok: true, test run: pass, new tests: 1
- #164 for `view-only:DELETE /api/share/id/{shareId}`, merge commit `6e819077509948f2d0f496b450cb8cf40614a388`, certificate ok: true, test run: pass, new tests: 1
- #165 for `view-only:POST /api/share/id/{shareId}`, merge commit `2346ee8a017424154100cb274632735f3299d6a3`, certificate ok: true, test run: pass, new tests: 1
- #166 for `view-only:DELETE /api/teams/{teamId}`, merge commit `74364e173932d9077dd816b21905462212dfa6a8`, certificate ok: true, test run: pass, new tests: 1
- #167 for `view-only:POST /api/teams/{teamId}`, merge commit `63f593c8201cb737a0044d39f94847799ea2f49b`, certificate ok: true, test run: pass, new tests: 1
- #168 for `view-only:POST /api/teams/{teamId}/users/{userId}`, merge commit `d763b0c394a321eee2f3e5ec18db0dfefff835bc`, certificate ok: true, test run: pass, new tests: 1
- #169 for `view-only:DELETE /api/websites/{websiteId}`, merge commit `35364cedd18156015fd7aa46a3e7d9d545c2aefc`, certificate ok: true, test run: pass, new tests: 1
- #170 for `view-only:POST /api/websites/{websiteId}`, merge commit `e6230855b5a9f64fca8a7accd9796b4d17353636`, certificate ok: true, test run: pass, new tests: 1
- #171 for `view-only:POST /api/websites/{websiteId}/annotations`, merge commit `41e66c90e10a5a6a987bf336c0070ca247fc54be`, certificate ok: true, test run: pass, new tests: 1
- #172 for `view-only:DELETE /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `4c23830d3a2f4e7b7deb486f879e8dc54ce16cd6`, certificate ok: true, test run: pass, new tests: 1
- #173 for `view-only:POST /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `d764dc2ee4e87481e1d4fdad94924129967ca56a`, certificate ok: true, test run: pass, new tests: 1
- #174 for `view-only:POST /api/websites/{websiteId}/funnels`, merge commit `99e58c3329d0df32e44ec7b0636e6c134d11a3d4`, certificate ok: true, test run: pass, new tests: 1
- #175 for `view-only:DELETE /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `27e7b90ebfb8b7033dc4fa8a71a20f6b2df43aca`, certificate ok: true, test run: pass, new tests: 1
- #176 for `view-only:POST /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `0be949e3e2bec1da91d5f9bb1d75741c8c1c367d`, certificate ok: true, test run: pass, new tests: 1
- #177 for `view-only:POST /api/websites/{websiteId}/goals`, merge commit `a62fb1b331008dc8b348f3fe7d5bbe3e6f6d5f4e`, certificate ok: true, test run: pass, new tests: 1
- #178 for `view-only:DELETE /api/websites/{websiteId}/goals/{goalId}`, merge commit `ffe2e067e5fa90d6f14e32810dc8b1877d793f18`, certificate ok: true, test run: pass, new tests: 1
- #179 for `view-only:POST /api/websites/{websiteId}/reset`, merge commit `14bf8ddcb7c1ab56ee04112544c4af030bc3cbb7`, certificate ok: true, test run: pass, new tests: 1
- #180 for `view-only:POST /api/websites/{websiteId}/segments`, merge commit `cc2cf3a0a2974ce1f8e78742122b0b29dda76b80`, certificate ok: true, test run: pass, new tests: 1
- #181 for `view-only:DELETE /api/websites/{websiteId}/segments/{segmentId}`, merge commit `e56bfbd8da3b33c0af58493c231021aa1b27655c`, certificate ok: true, test run: pass, new tests: 1
- #182 for `view-only:POST /api/websites/{websiteId}/segments/{segmentId}`, merge commit `ecad33a910558028c6124dfaf3949182b2d82211`, certificate ok: true, test run: pass, new tests: 1
- #183 for `view-only:DELETE /api/websites/{websiteId}/sessions/{sessionId}`, merge commit `d984cb20092770f6a067c59cd4ba2a2818c4583d`, certificate ok: true, test run: pass, new tests: 1
- #184 for `view-only:POST /api/websites/{websiteId}/shares`, merge commit `230e19b6ef137fa65fa200591d0d1cb427ebd90a`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (39 approved, 0 held)

- #146 for `swap:GET /api/websites/{websiteId}/event-data/{eventId}` at `7cca088a`: approve (The test correctly asserts the parent-swap denial using the hostile identity (viewer) with mismatched parent IDs, and checks that the resource remains unchanged.)
- #147 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}` at `d1ca4d34`: approve (The new test correctly asserts the parent-swap denial for the hostile user using viewer, checks status 401/404, verifies body does not contain the target name, and confirms the owner's object is unchanged.)
- #148 for `swap:POST /api/websites/{websiteId}/funnels/{funnelId}` at `1977b7d3`: approve (The test correctly asserts the parent-swap denial using the hostile viewer identity, checking for 401 or 404 status codes and verifying the owner's object remains unchanged.)
- #149 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown` at `67e1029e`: approve (The test correctly asserts parent-swapping denial for the hostile user (viewer), checks status codes 401 or 404, verifies the response does not contain the resource name, and checks that the owner's object remains unchanged.)
- #150 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/chart` at `0f1c0744`: approve (The test correctly asserts the parent-swap denial using the hostile identity (viewer) with invalid parent IDs, checks status 401/404, ensures the data is not leaked, and verifies the owner's object is unchanged.)
- #151 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/stats` at `5a86ff29`: approve (The test correctly asserts parent-swapping denial for the hostile user using viewer, checks for 401/404 responses, ensures no data is leaked, and verifies the owner's object remains unchanged.)
- #152 for `swap:GET /api/websites/{websiteId}/funnels/{funnelId}/times` at `2c630671`: approve (The new test correctly asserts parent-swap denial using the hostile viewer identity, checks for 401 or 404 status codes, ensures the owner's object remains unchanged, and touches no unrelated files.)
- #153 for `swap:DELETE /api/websites/{websiteId}/goals/{goalId}` at `1eefa2be`: approve (The test correctly asserts parent-swapping denial for the hostile identity using viewer, verifying 401 or 404 status and that the owner's goal remains unchanged.)
- #154 for `swap:GET /api/websites/{websiteId}/goals/{goalId}` at `bd15a42a`: approve (The test correctly asserts parent-swapping denial for the hostile user (viewer), checks status codes 401/404, ensures the name is not leaked, and verifies the owner's object remains unchanged. It uses the correct identity (`viewer`) and does not touch unrelated files.)
- #155 for `swap:POST /api/websites/{websiteId}/goals/{goalId}` at `8aec1d33`: approve (The new test correctly asserts the parent-swap denial for the hostile user (viewer), verifies the response status is 401 or 404, checks that the owner's object is unchanged, and does not touch unrelated files.)
- #156 for `swap:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` at `d15deff7`: approve (The test correctly asserts the parent-swap denial for the hostile user using viewer, checks for 401 or 404 status and confirms the owner's object remains unchanged.)
- #157 for `swap:GET /api/websites/{websiteId}/segments/{segmentId}` at `3898023e`: approve (The test correctly asserts the parent-swap denial using the hostile viewer identity, checks for 401/404 statuses, verifies no data leakage, and ensures the owner's object remains unchanged.)
- #158 for `swap:POST /api/websites/{websiteId}/segments/{segmentId}` at `67d12600`: approve (The test correctly asserts the parent-swap denial for the hostile user (viewer), checks status codes 401 or 404, ensures response body does not leak information, and verifies that the owner's object remains unchanged after the denied write.)
- #159 for `swap:DELETE /api/websites/{websiteId}/sessions/{sessionId}` at `91fe81f3`: approve (The new test correctly asserts the parent-swap denial for the hostile user using viewer, checks for 401 or 404 status codes, and verifies the owner's object remains unchanged.)
- #160 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}` at `fe9b5fe1`: approve (The test correctly checks the parent-swap denial using the hostile identity (viewer) with its own parent ID against the owner's child session, asserts 401 or 404, ensures the owner's object is unchanged, and touches no unrelated files.)
- #161 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/activity` at `dd099e1e`: approve (The test correctly asserts the parent-swap denial for the hostile user using viewer, checks status and empty/unleaked response data, and verifies the target state remains unchanged without touching unrelated files or violating any policy rules.)
- #162 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/properties` at `080aafdd`: approve (The test correctly asserts the parent-swap denial using the hostile identity (viewer) with another parent ID, checks for correct denial or empty scoping, and ensures the original data remains unchanged.)
- #163 for `swap:GET /api/websites/{websiteId}/sessions/{sessionId}/replays` at `f0dfd5da`: approve (The test properly asserts the parent-swap denial for the hostile identity using viewer, verifying that unauthorized parent IDs result in denial or empty data without leaking target info or affecting the owner's data.)
- #164 for `view-only:DELETE /api/share/id/{shareId}` at `c04f3932`: approve (The test correctly asserts the view-only denial for DELETE /api/share/id/{shareId} using the proper test identity, checks that the resource remains unchanged, and does not touch unrelated files or weaken existing tests.)
- #165 for `view-only:POST /api/share/id/{shareId}` at `6e221eb5`: approve (The new test correctly targets the view-only denial for POST /api/share/id/{shareId}, uses the correct test user (created user demoted to view-only, not admin or owner), and asserts that the resource remains unchanged upon denial.)
- #166 for `view-only:DELETE /api/teams/{teamId}` at `dab07828`: approve (The test properly asserts the view-only denial for DELETE /api/teams/{teamId} with a team manager role, verifies the team remains unchanged, and uses the correct test identity (created and demoted to view-only).)
- #167 for `view-only:POST /api/teams/{teamId}` at `ad8ada4f`: approve (The test correctly asserts that a view-only user with a team manager role is denied when attempting to update a team via POST /api/teams/{teamId}, verifying the response status and ensuring the resource remains unchanged.)
- #168 for `view-only:POST /api/teams/{teamId}/users/{userId}` at `aacc9db0`: approve (The test correctly asserts the view-only denial for POST /api/teams/{teamId}/users/{userId} using the created user demoted to view-only, verifies the response status, checks that the resource is unchanged, and does not touch unrelated files.)
- #169 for `view-only:DELETE /api/websites/{websiteId}` at `472e6cf5`: approve (The test correctly asserts the view-only denial for DELETE /api/websites/{websiteId} using the created view-only user fixture and verifies the resource is unchanged.)
- #170 for `view-only:POST /api/websites/{websiteId}` at `fb1889f0`: approve (The new test correctly asserts the view-only denial for POST /api/websites/{websiteId}, uses the correct refused identity (created user set to view-only role), checks that the resource remains unchanged, and does not touch unrelated files or weaken existing tests.)
- #171 for `view-only:POST /api/websites/{websiteId}/annotations` at `1c5ed5f2`: approve (The new test correctly asserts the view-only denial for POST /api/websites/{websiteId}/annotations by testing with a user who has a view-only global role despite having a team manager role, and verifies that the resource remains unchanged.)
- #172 for `view-only:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `18af5a59`: approve (The test correctly asserts that a user with a view-only global role is denied deletion of the annotation even with a team manager role, and verifies the resource is unchanged.)
- #173 for `view-only:POST /api/websites/{websiteId}/annotations/{annotationId}` at `28f912cc`: approve (The new test correctly asserts the view-only denial for POST /api/websites/{websiteId}/annotations/{annotationId} by using a user demoted to view-only, even with a team manager role, and verifies that the resource remains unchanged.)
- #174 for `view-only:POST /api/websites/{websiteId}/funnels` at `d8a64d41`: approve (The new test correctly asserts the view-only denial for POST /api/websites/{websiteId}/funnels by authenticating as the demoted view-only user, verifying the 401 status, and ensuring the resource remains unchanged.)
- #175 for `view-only:DELETE /api/websites/{websiteId}/funnels/{funnelId}` at `2f55dcd0`: approve (The test correctly asserts that a view-only user is denied deletion of a funnel even when assigned a team manager role, and verifies the resource remains unchanged.)
- #176 for `view-only:POST /api/websites/{websiteId}/funnels/{funnelId}` at `f0595bd1`: approve (The new test correctly asserts that a user with the global view-only role is denied POST access to the funnel endpoint even when holding a team manager role, and verifies the object remains unchanged.)
- #177 for `view-only:POST /api/websites/{websiteId}/goals` at `7f34671e`: approve (The new test correctly asserts the view-only denial for POST /api/websites/{websiteId}/goals using the created user with view-only global role and team manager role.; The test verifies the denial status (401) and checks that the resource remains unchanged, without weakening existing tests or touching unrelated files.)
- #178 for `view-only:DELETE /api/websites/{websiteId}/goals/{goalId}` at `1af35473`: approve (The new test correctly asserts that a view-only user is denied DELETE on a team website goal even with a team manager role, checks state preservation, and runs against the expected refused identity (the created user demoted to view-only).)
- #179 for `view-only:POST /api/websites/{websiteId}/reset` at `886274c5`: approve (The test correctly implements assertions for a view-only user denial on the specified route.; No unrelated files were modified and existing tests were not weakened or deleted.)
- #180 for `view-only:POST /api/websites/{websiteId}/segments` at `451853b4`: approve (The test correctly asserts that a user with a global view-only role and team manager role is denied POST requests to create segments, and verifies that the resource remains unchanged.)
- #181 for `view-only:DELETE /api/websites/{websiteId}/segments/{segmentId}` at `3bfc0201`: approve (The test properly asserts the view-only denial for DELETE on segments, verifying both the 401 status and that the resource remains unchanged.)
- #182 for `view-only:POST /api/websites/{websiteId}/segments/{segmentId}` at `34d30f2e`: approve (The test correctly asserts the view-only denial for POST on segments, checks status codes and that the resource remains unchanged, and uses the correct test user created and demoted to view-only.)
- #183 for `view-only:DELETE /api/websites/{websiteId}/sessions/{sessionId}` at `f2fb7e1b`: approve (The new test correctly asserts the view-only denial for DELETE /api/websites/{websiteId}/sessions/{sessionId}, uses the appropriate test user (created user demoted to view-only), verifies that the resource remains unchanged, and touches no unrelated files.)
- #184 for `view-only:POST /api/websites/{websiteId}/shares` at `2df9ab8b`: approve (The test properly asserts the view-only denial for POST /api/websites/{websiteId}/shares, checks that the state is unchanged, uses the correct refused identity (view-only user created dynamically), and does not touch unrelated files or weaken existing tests.)

## Crew workflows

- Handoffs: 296
- Resumed workflows: 0

## Provider ladder overrides

- `run-2026-12-22T00:38:30.787Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (14)

- 2026-12-22T00:39:25.487Z: `google` -> `google-2` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T00:39:31.154Z: `google-2` -> `google-3` on `swap:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T00:59:16.003Z: `google-3` -> `claude_code` on `swap:GET /api/websites/{websiteId}/event-data/{eventId}`: exit 1: rate or usage limit: tirion: session sess_6658248e17396224
- 2026-12-22T01:44:16.066Z: `google` -> `google-2` on `swap:DELETE /api/websites/{websiteId}/goals/{goalId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T01:44:23.263Z: `google-2` -> `claude_code` on `swap:DELETE /api/websites/{websiteId}/goals/{goalId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T02:39:56.711Z: `google-3` -> `claude_code` on `swap:DELETE /api/websites/{websiteId}/segments/{segmentId}`: exit 75: provider unreachable after retries
- 2026-12-22T02:47:07.387Z: `google` -> `google-2` on `swap:POST /api/websites/{websiteId}/segments/{segmentId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T02:47:13.062Z: `google-2` -> `claude_code` on `swap:POST /api/websites/{websiteId}/segments/{segmentId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T03:58:02.435Z: `google` -> `google-2` on `view-only:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T03:58:07.613Z: `google-2` -> `google-3` on `view-only:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T04:00:48.221Z: `google-3` -> `claude_code` on `view-only:DELETE /api/teams/{teamId}/users/{userId}`: exit 1: rate or usage limit: tirion: session sess_4680f34d29601a2e
- 2026-12-22T05:00:26.456Z: `google` -> `google-2` on `view-only:POST /api/websites/{websiteId}/goals`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T05:00:31.809Z: `google-2` -> `claude_code` on `view-only:POST /api/websites/{websiteId}/goals`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T05:16:02.993Z: `google-3` -> `claude_code` on `view-only:POST /api/websites/{websiteId}/goals/{goalId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (2)

- 2026-12-22T00:39:36.165Z: `swap:DELETE /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): no_test_added
- 2026-12-22T00:40:10.017Z: `swap:GET /api/teams/{teamId}/users/{userId}` from `google-3` (`gemini-3.5-flash-lite`): no_test_added

## Slept through cooldowns (0)

None.

## Lessons learned (46)

- view-only:POST /api/websites/{websiteId}/shares (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/shares.spec.ts; new test in tests/api/shares.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- view-only:DELETE /api/websites/{websiteId}/sessions/{sessionId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- view-only:POST /api/websites/{websiteId}/segments/{segmentId} (test) merged: unlike the failed swap:DELETE /api/websites/{websiteId}/segments/{segmentId} it used expect, test; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- view-only:DELETE /api/websites/{websiteId}/segments/{segmentId} (test) merged: unlike the failed swap:DELETE /api/websites/{websiteId}/segments/{segmentId} it used expect, test; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- view-only:POST /api/websites/{websiteId}/segments (test) merged: unlike the failed test:GET /api/websites/{websiteId}/segments it used expect, test; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- view-only:POST /api/websites/{websiteId}/reset (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 5 prompt(s))
- view-only:POST /api/websites/{websiteId}/goals/{goalId} (test) failed: untrusted_node_modules. (injected into 0 prompt(s))
- view-only:DELETE /api/websites/{websiteId}/goals/{goalId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 5 prompt(s))
- view-only:POST /api/websites/{websiteId}/goals (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- view-only:POST /api/websites/{websiteId}/funnels/{funnelId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- view-only:DELETE /api/websites/{websiteId}/funnels/{funnelId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- view-only:POST /api/websites/{websiteId}/funnels (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- view-only:POST /api/websites/{websiteId}/annotations/{annotationId} (test) merged: unlike the failed swap:POST /api/websites/{websiteId}/annotations/{annotationId} it used expect, test; new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- view-only:DELETE /api/websites/{websiteId}/annotations/{annotationId} (test) merged: unlike the failed swap:POST /api/websites/{websiteId}/annotations/{annotationId} it used expect, test; new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- view-only:POST /api/websites/{websiteId}/annotations (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/annotations.spec.ts; new test in tests/api/annotations.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- view-only:POST /api/websites/{websiteId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 5 prompt(s))
- view-only:DELETE /api/websites/{websiteId} (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 4 prompt(s))
- view-only:POST /api/teams/{teamId}/users/{userId} (test) merged: unlike the failed view-only:DELETE /api/teams/{teamId}/users/{userId} it used expect, test; new test in tests/api/teams.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- view-only:DELETE /api/teams/{teamId}/users/{userId} (test) failed: untrusted_node_modules. (injected into 1 prompt(s))
- view-only:POST /api/teams/{teamId}/users (test) failed: exit 1: tirion: session sess_af920a0541382af3 | stderr: early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, w…. (injected into 0 prompt(s))

Prompts that received lessons: 53
Prompts that received a failure lesson: 49

## Chain verification

OK: 1144 events, hash chain intact
