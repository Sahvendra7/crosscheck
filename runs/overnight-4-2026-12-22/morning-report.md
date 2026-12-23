# CrossCheck Morning Report

98 of 131 jobs ended in a merged pull request, 2 failed, and 31 not finished. Nothing needs you. The crew ran for 10 hours 3 minutes and finished.

## Needs you

Nothing needs you.

## What went wrong

- 1 job stopped because the test Tirion wrote failed its own run: `ex-member:GET /api/websites/{websiteId}/segments/{segmentId}`.
- 1 job stopped because the model gave no usable result: `ex-member:POST /api/websites/{websiteId}/segments`.
- The crew fell back to another provider 3 times.
- 1 run started but never finished, so the crew probably crashed or was stopped.

## What the crew delivered

- Merged: 98 pull requests (98 tests, 0 fixes)
- Already covered by an existing test: 0
- Reviewer: 98 approved, 0 held

## Details

## Run window

- Started: 2026-12-22T19:22:27.424Z
- Finished: 2026-12-23T05:25:29.812Z (stop_at)
- Runs: 2 started, 1 finished

## Units

- Queued: 131
- Done: 98
- Failed: 2
  - `ex-member:POST /api/websites/{websiteId}/segments`: exit 1: tirion: session sess_dae619b976f84f79 | stderr: l did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed si…
  - `ex-member:GET /api/websites/{websiteId}/segments/{segmentId}`: generated_test_failed: tests/api/segments.spec.ts › Segments › GET /api/websites/{websiteId}/segments/{segmentId} denies a user removed from the team and keeps the segment, tests/api/segments.spec.ts…

## Already covered (0)

None.

## Breaches found (0)

None.

## PRs opened (98)

- #212 for `ex-member:GET /api/boards/{boardId}` at `0aac3f5ec29c2c742710aa0cbe109f3fc85a1c99`, gate OK
- #213 for `ex-member:GET /api/boards/{boardId}/shares` at `4a542167b60a3edc207a0fc8bba4fadf11b16b1d`, gate OK
- #214 for `ex-member:GET /api/links/{linkId}` at `533d6760bb56b0a1bc45f8b27e6f7652fbf8c902`, gate OK
- #215 for `ex-member:GET /api/links/{linkId}/shares` at `81a9a83f308b8ad1c81bcfa954737eed813fd0b0`, gate OK
- #216 for `ex-member:GET /api/pixels/{pixelId}` at `130eaf2652b98ac760aaa025b2aeefda453d3880`, gate OK
- #217 for `ex-member:GET /api/pixels/{pixelId}/shares` at `a26211412a8cd7a283aad78f90b22a2c42207b91`, gate OK
- #218 for `ex-member:GET /api/realtime/{websiteId}` at `c581e5035d694df86c26d7f0276cf1c51889c8f3`, gate OK
- #219 for `ex-member:DELETE /api/share/id/{shareId}` at `864ba75f3620e93f967df251750ad6d93322a674`, gate OK
- #220 for `ex-member:GET /api/share/id/{shareId}` at `cf5b8aa93c856557a0713ba8d052b5e92cdefe44`, gate OK
- #221 for `ex-member:POST /api/share/id/{shareId}` at `0c1303b4d85cadc63225b939715554aed4a1b38f`, gate OK
- #222 for `ex-member:DELETE /api/teams/{teamId}` at `e172c9ca61f504cbdb0b44f8466ed6ff30f154ac`, gate OK
- #223 for `ex-member:GET /api/teams/{teamId}` at `109ddb79fc53641654f243624c8e9f88996b1d6a`, gate OK
- #224 for `ex-member:POST /api/teams/{teamId}` at `1b0539535715148b2bfbe82a03cacdaff5150544`, gate OK
- #225 for `ex-member:GET /api/teams/{teamId}/boards` at `fc888628cad0209e57613f4b0a51aba44977908c`, gate OK
- #226 for `ex-member:GET /api/teams/{teamId}/links` at `7dfed2b57e52c4a973c6849f6761a5748c54a630`, gate OK
- #227 for `ex-member:GET /api/teams/{teamId}/pixels` at `6c9d72a6c58117b8ea7e115a2e0a4b88accb61cf`, gate OK
- #228 for `ex-member:GET /api/teams/{teamId}/users` at `1e4cd1f42010aa6f5dbb97570af42089bdf9ef23`, gate OK
- #229 for `ex-member:POST /api/teams/{teamId}/users` at `67e07822a5d332ecdfd86a758f8deda8d82ed309`, gate OK
- #230 for `ex-member:GET /api/teams/{teamId}/users/{userId}` at `557e01a217be18132d3bcf08d8c70a21a53131ef`, gate OK
- #231 for `ex-member:POST /api/teams/{teamId}/users/{userId}` at `f8fb0343e5f22e84596d0ef065a67c2e6f1e0747`, gate OK
- #232 for `ex-member:GET /api/teams/{teamId}/websites` at `72fceca6eec4b90c6f0357e8a4afab007709228c`, gate OK
- #233 for `ex-member:DELETE /api/websites/{websiteId}` at `9dcf077103ff782d0801983bad9edb7b75cabac5`, gate OK
- #234 for `ex-member:GET /api/websites/{websiteId}` at `ecea90f0442a131c7f419e798f07cb47d7e47445`, gate OK
- #235 for `ex-member:POST /api/websites/{websiteId}` at `081a81011c40e6957d28e4280d05cca0514e96a6`, gate OK
- #236 for `ex-member:GET /api/websites/{websiteId}/active` at `3b386ebc2bb26c6dc533f8cb0651fb26303d5d8d`, gate OK
- #237 for `ex-member:GET /api/websites/{websiteId}/annotations` at `ad321fa42e040ade7cfbbdc2d93a4e429fbab4a6`, gate OK
- #238 for `ex-member:POST /api/websites/{websiteId}/annotations` at `466137d4dcc8b6f019a511479e33f2c2c60a0854`, gate OK
- #239 for `ex-member:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `dee2b244205fab7e32c037f7e24d15e9acbf5eb9`, gate OK
- #240 for `ex-member:GET /api/websites/{websiteId}/annotations/{annotationId}` at `d640ddd65d17e960ffe95f4ca76fea91c1eb497b`, gate OK
- #241 for `ex-member:POST /api/websites/{websiteId}/annotations/{annotationId}` at `29b1612bdd6afb390e745428e4afddea0196e36f`, gate OK
- #242 for `ex-member:GET /api/websites/{websiteId}/attribution` at `48c7d6852ef0ebcc44a3c63e3abf8892a4bb3abe`, gate OK
- #243 for `ex-member:GET /api/websites/{websiteId}/breakdown` at `6aeb89875d9868371933473a8ea2a88f7d735f88`, gate OK
- #244 for `ex-member:GET /api/websites/{websiteId}/daterange` at `4db8cb65bb4b79c18ce051ed239c290eb42d40bc`, gate OK
- #245 for `ex-member:GET /api/websites/{websiteId}/errors` at `38c0e3d52fc66ea419b98c8eba8e1857fb21f8e8`, gate OK
- #246 for `ex-member:GET /api/websites/{websiteId}/errors/stats` at `2a5263afccc5a5f176a9a5e63b60b0138175a3d8`, gate OK
- #247 for `ex-member:GET /api/websites/{websiteId}/errors/values` at `fc39e38121975e95d0baa6be3d626d450945ef0c`, gate OK
- #248 for `ex-member:GET /api/websites/{websiteId}/event-data` at `8a0d48aa40ef37a0216771052ec82f9b6988f452`, gate OK
- #249 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot` at `c14a79ccbff8f4c66fc9bf8c3540f3f03abbe5fa`, gate OK
- #250 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/array-series` at `c917b1bb27200bf7dc2c8a927ca545314d734d3a`, gate OK
- #251 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/date-series` at `2626f397617f81e18eeff99712e248d7dd51498e`, gate OK
- #252 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/numeric-series` at `652cbcf25003884f62778305a423f2a5bb5373d1`, gate OK
- #253 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/numeric-stats` at `f04a10d541847553f8076d65615dd3f962497072`, gate OK
- #254 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/property-series` at `e52afe292d59c3c227b2dcb5fabc1cdb2fa06995`, gate OK
- #255 for `ex-member:GET /api/websites/{websiteId}/event-data/{eventId}` at `bf096692a332a6c08ee726fae04cbef47b7fecf2`, gate OK
- #256 for `ex-member:GET /api/websites/{websiteId}/event-data/events` at `c5ec396cc6af76c9af3a37d82c1f59c3afd03a1c`, gate OK
- #257 for `ex-member:GET /api/websites/{websiteId}/event-data/fields` at `68575f83eee27704f6934b3097b11c9adfddfc93`, gate OK
- #258 for `ex-member:GET /api/websites/{websiteId}/event-data/properties` at `95dea3b9f71073daf3c4dc6ecadfa630b035dbe8`, gate OK
- #259 for `ex-member:GET /api/websites/{websiteId}/event-data/stats` at `4eef13df0fc985150ef0c417ac1e67df373f138b`, gate OK
- #260 for `ex-member:GET /api/websites/{websiteId}/event-data/values` at `03db3838c36a4e3740f5ac2cac3e7a2df3109da4`, gate OK
- #261 for `ex-member:GET /api/websites/{websiteId}/events` at `6ff3b4b9fdc950b8dc9527b0a3d6704cf0b6c364`, gate OK
- #262 for `ex-member:GET /api/websites/{websiteId}/events/series` at `0fa00180bcd17210fae8ac6c3f899bc554179495`, gate OK
- #263 for `ex-member:GET /api/websites/{websiteId}/events/stats` at `e977d193351fc985647a77f049f4b71d84b7ff05`, gate OK
- #264 for `ex-member:GET /api/websites/{websiteId}/export` at `9756612425520dd5699816485608fd0ac89cb3f3`, gate OK
- #265 for `ex-member:GET /api/websites/{websiteId}/funnels` at `e5a45c376aa75725ac910d88134f26b03a1f0fd5`, gate OK
- #266 for `ex-member:POST /api/websites/{websiteId}/funnels` at `d9abe4786987929ffbe7909c31c5f01d3ca5c5c5`, gate OK
- #267 for `ex-member:DELETE /api/websites/{websiteId}/funnels/{funnelId}` at `d70fbe269a8ad4d2cde5c97e66fd49dc2cabaddb`, gate OK
- #268 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}` at `ba28f8ee19b5c217ecfc661bae0680cdf46b7917`, gate OK
- #269 for `ex-member:POST /api/websites/{websiteId}/funnels/{funnelId}` at `c0839fba82b5c2196e9d09aee26d89ad65f34dda`, gate OK
- #270 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown` at `41daeef7374223d9976eb6698f2d75e394d9a434`, gate OK
- #271 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/chart` at `10dbe3ea843e01b82657396a56cb7fdbd569a9af`, gate OK
- #272 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/stats` at `7df582dcd98da91dd06f0f893dce2aa6e2df30c6`, gate OK
- #273 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/times` at `d569daf7f1f91693d6997b0fed80a2e3c7acfb3e`, gate OK
- #274 for `ex-member:GET /api/websites/{websiteId}/funnels/stats` at `59f6f57bef90c30b7916f6599022dff791422e8b`, gate OK
- #275 for `ex-member:GET /api/websites/{websiteId}/goals` at `c1af06db05f250b2ffa5dd4cf1bc351603a4b3a2`, gate OK
- #276 for `ex-member:POST /api/websites/{websiteId}/goals` at `a59ab99a6c94cecf0aedf73dd1a222773b4730e8`, gate OK
- #277 for `ex-member:DELETE /api/websites/{websiteId}/goals/{goalId}` at `898b9db5f7f7296f3e5c16f03ba023511ee3c8c1`, gate OK
- #278 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}` at `04260a90feef91ca9584b23a5c696ce060b0761e`, gate OK
- #279 for `ex-member:POST /api/websites/{websiteId}/goals/{goalId}` at `dca7534a1763560e7f65ce52391c37035daf126f`, gate OK
- #280 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` at `8755cd788725a68b356734d49ba807893b6a0158`, gate OK
- #281 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/chart` at `f9045247d8de62db3e285b496562c2eb84477337`, gate OK
- #282 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/stats` at `882a047f70b1d8ff0739352a0cb12853881bd68b`, gate OK
- #283 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/summary` at `5472ff3794f76055b876dfb78afa9931d458aedb`, gate OK
- #284 for `ex-member:GET /api/websites/{websiteId}/goals/stats` at `6c318e3688ab6e1f0703d71d2d5da82b65d3c082`, gate OK
- #285 for `ex-member:GET /api/websites/{websiteId}/heatmaps` at `5ee5ada315f7485a0567d2cbe6a9e3d854a67dc5`, gate OK
- #286 for `ex-member:GET /api/websites/{websiteId}/journeys` at `07032e9ef0cf65ffc13e5d1efd779affcf402783`, gate OK
- #287 for `ex-member:GET /api/websites/{websiteId}/metrics` at `07ad909b584c2c6e3770ecd6206effa23f4b6ee4`, gate OK
- #288 for `ex-member:GET /api/websites/{websiteId}/metrics/expanded` at `937a62cae5f0258a7b144f2fad29fba431b282e3`, gate OK
- #289 for `ex-member:GET /api/websites/{websiteId}/pageviews` at `61574e6a735e2c8775af72dbaad4be97680a7047`, gate OK
- #290 for `ex-member:GET /api/websites/{websiteId}/performance/chart` at `7576fc029b47ffd2a5903bb14893608c4e0bbe7a`, gate OK
- #291 for `ex-member:GET /api/websites/{websiteId}/performance/metrics` at `0413afd9dfb53f4c61ea3f1897d37b005cb1c128`, gate OK
- #292 for `ex-member:GET /api/websites/{websiteId}/performance/stats` at `64fdeff3ce7ad40d41d48b9bb36055d8842682ac`, gate OK
- #293 for `ex-member:GET /api/websites/{websiteId}/replays` at `4f1d8c828a3346c4c91b15d256f1cfc9116922a7`, gate OK
- #294 for `ex-member:GET /api/websites/{websiteId}/replays/saved` at `7855b0842bcf3d5304be0f8917b5ca3c9ae6e1a4`, gate OK
- #295 for `ex-member:POST /api/websites/{websiteId}/reset` at `6b78dcb3e46adb1467e62f651b1f8434e9f6e94c`, gate OK
- #296 for `ex-member:GET /api/websites/{websiteId}/retention` at `904e15e6c2a7830537dd79dc478227d250781bac`, gate OK
- #297 for `ex-member:GET /api/websites/{websiteId}/revenue/chart` at `a070f0517f9e680e1e2af30774490963939848d4`, gate OK
- #298 for `ex-member:GET /api/websites/{websiteId}/revenue/metrics` at `59630c71b47e33984416ad7fff0b4421dc762239`, gate OK
- #299 for `ex-member:GET /api/websites/{websiteId}/revenue/sessions` at `958d2519181302c8af22b4ef2a75c12c89859ade`, gate OK
- #300 for `ex-member:GET /api/websites/{websiteId}/revenue/stats` at `298c6e68421e79a2e1f13a22a1648e13591cffdb`, gate OK
- #301 for `ex-member:GET /api/websites/{websiteId}/segments` at `b8bc25258353a7288b64b40231f44e7947feb484`, gate OK
- #302 for `ex-member:DELETE /api/websites/{websiteId}/segments/{segmentId}` at `be97623561b3e846a2df3daf147edd70d45c27f7`, gate OK
- #303 for `ex-member:POST /api/websites/{websiteId}/segments/{segmentId}` at `08cf9e6ed43272785d095ca8a372b2c64d485907`, gate OK
- #304 for `ex-member:GET /api/websites/{websiteId}/session-data-pivot` at `f0bb857a79dfdd4603460e97590d6690eb508fc4`, gate OK
- #305 for `ex-member:GET /api/websites/{websiteId}/session-data/array-series` at `5f9a74cd2d2732edd20d67a786a3cbf9ceb5b0ac`, gate OK
- #306 for `ex-member:GET /api/websites/{websiteId}/session-data/date-series` at `6baa3fd4aead7c144836cf909391af15a1a23e03`, gate OK
- #307 for `ex-member:GET /api/websites/{websiteId}/session-data/numeric-series` at `90f26d6721634b8af1c1e7004f3f2c2709fddb90`, gate OK
- #308 for `ex-member:GET /api/websites/{websiteId}/session-data/numeric-stats` at `5f0263f52a68291f051984055746b801c0bdf3e3`, gate OK
- #309 for `ex-member:GET /api/websites/{websiteId}/session-data/properties` at `121f90bfae85b3632d6422a8a436d45aca4f0bb2`, gate OK

## PRs merged (98)

- #212 for `ex-member:GET /api/boards/{boardId}`, merge commit `3e278d3df72046776c5be654eaca9c562e033ee2`, certificate ok: true, test run: pass, new tests: 1
- #213 for `ex-member:GET /api/boards/{boardId}/shares`, merge commit `a9bac976edbd20ad968261736e7d06768a15b4f7`, certificate ok: true, test run: pass, new tests: 1
- #214 for `ex-member:GET /api/links/{linkId}`, merge commit `6ef68c449430d22f6d5e88d3e8462b1153235f02`, certificate ok: true, test run: pass, new tests: 1
- #215 for `ex-member:GET /api/links/{linkId}/shares`, merge commit `5997fc6ca57e1236387427f9e889969200b21136`, certificate ok: true, test run: pass, new tests: 1
- #216 for `ex-member:GET /api/pixels/{pixelId}`, merge commit `202cc1df53541792659a60b612788197bb81c385`, certificate ok: true, test run: pass, new tests: 1
- #217 for `ex-member:GET /api/pixels/{pixelId}/shares`, merge commit `77e02d78a4bf6c91f3ee5567e5144810cd6c81a8`, certificate ok: true, test run: pass, new tests: 1
- #218 for `ex-member:GET /api/realtime/{websiteId}`, merge commit `8cd6e48e6adf61f774e086b17edf77878bf49203`, certificate ok: true, test run: pass, new tests: 1
- #219 for `ex-member:DELETE /api/share/id/{shareId}`, merge commit `af73157f868a60b99c79c7b0935558ae6701dbe4`, certificate ok: true, test run: pass, new tests: 1
- #220 for `ex-member:GET /api/share/id/{shareId}`, merge commit `cab40863ce3297346c1aa98065f2c35b7cbf2c7f`, certificate ok: true, test run: pass, new tests: 1
- #221 for `ex-member:POST /api/share/id/{shareId}`, merge commit `d0cd7050c6156eaa3f379bc56c202ca24d8b258d`, certificate ok: true, test run: pass, new tests: 1
- #222 for `ex-member:DELETE /api/teams/{teamId}`, merge commit `d6284a0faf90def9cf20a639adb7e1648e86c5aa`, certificate ok: true, test run: pass, new tests: 1
- #223 for `ex-member:GET /api/teams/{teamId}`, merge commit `0701dcf2dcf1a2c9f90692a9237789401fd72cc3`, certificate ok: true, test run: pass, new tests: 1
- #224 for `ex-member:POST /api/teams/{teamId}`, merge commit `90ecc1e2ba441bc61b3387c85ca00dafcbc261de`, certificate ok: true, test run: pass, new tests: 1
- #225 for `ex-member:GET /api/teams/{teamId}/boards`, merge commit `4e040d8e92fcdd15f584dc29b4de87412fa29377`, certificate ok: true, test run: pass, new tests: 1
- #226 for `ex-member:GET /api/teams/{teamId}/links`, merge commit `2be9e663234b57f559847d7247d2c210de09855c`, certificate ok: true, test run: pass, new tests: 1
- #227 for `ex-member:GET /api/teams/{teamId}/pixels`, merge commit `56d3dbcff10b5c1a0dbced6f5f3acdc896553da0`, certificate ok: true, test run: pass, new tests: 1
- #228 for `ex-member:GET /api/teams/{teamId}/users`, merge commit `edb8a9c58f2deb3b08a284325c640cff9e87df4b`, certificate ok: true, test run: pass, new tests: 1
- #229 for `ex-member:POST /api/teams/{teamId}/users`, merge commit `454c9a811a692489dd7e8e848939bf6edda24fe0`, certificate ok: true, test run: pass, new tests: 1
- #230 for `ex-member:GET /api/teams/{teamId}/users/{userId}`, merge commit `7fe696120f4c585e62b771f7ab10f9613dc1c7c1`, certificate ok: true, test run: pass, new tests: 1
- #231 for `ex-member:POST /api/teams/{teamId}/users/{userId}`, merge commit `a1712a6acded8fe2bdedd83ce464b0ff75313c4e`, certificate ok: true, test run: pass, new tests: 1
- #232 for `ex-member:GET /api/teams/{teamId}/websites`, merge commit `2885a7fdc1a8d97c2ad52cac8b2348f3e753d896`, certificate ok: true, test run: pass, new tests: 1
- #233 for `ex-member:DELETE /api/websites/{websiteId}`, merge commit `cbba575fd11be81acab43421dcd90b3853212c13`, certificate ok: true, test run: pass, new tests: 1
- #234 for `ex-member:GET /api/websites/{websiteId}`, merge commit `1fc91b58c3dd0a89c203f6821448cc58efd526a7`, certificate ok: true, test run: pass, new tests: 1
- #235 for `ex-member:POST /api/websites/{websiteId}`, merge commit `91864199979a96bcfdf5c370c4662cfb7f0df9bb`, certificate ok: true, test run: pass, new tests: 1
- #236 for `ex-member:GET /api/websites/{websiteId}/active`, merge commit `fb285cd2ce8af27a4bd6527fa4fbbd8c3ec859e4`, certificate ok: true, test run: pass, new tests: 1
- #237 for `ex-member:GET /api/websites/{websiteId}/annotations`, merge commit `f968872b3983422da5bf67a213c6cc12354ae235`, certificate ok: true, test run: pass, new tests: 1
- #238 for `ex-member:POST /api/websites/{websiteId}/annotations`, merge commit `504a2201fc6df964a57d252de22e3402795403d1`, certificate ok: true, test run: pass, new tests: 1
- #239 for `ex-member:DELETE /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `9bb32c72b3328a1c88072e7870ed44d0a813ae19`, certificate ok: true, test run: pass, new tests: 1
- #240 for `ex-member:GET /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `7feabf8e56e2815128374c65d81d550a9608125f`, certificate ok: true, test run: pass, new tests: 1
- #241 for `ex-member:POST /api/websites/{websiteId}/annotations/{annotationId}`, merge commit `6c5f667dff0f55fc4e706b31659e7be8eeaafe61`, certificate ok: true, test run: pass, new tests: 1
- #242 for `ex-member:GET /api/websites/{websiteId}/attribution`, merge commit `12afa21519eed43bdaef817cdffcd194d43aae1d`, certificate ok: true, test run: pass, new tests: 1
- #243 for `ex-member:GET /api/websites/{websiteId}/breakdown`, merge commit `7969a71f04e7f36879c9e139677332c6b7eef2c2`, certificate ok: true, test run: pass, new tests: 1
- #244 for `ex-member:GET /api/websites/{websiteId}/daterange`, merge commit `656b3de699687e705fe2d6c03427b281538fb62c`, certificate ok: true, test run: pass, new tests: 1
- #245 for `ex-member:GET /api/websites/{websiteId}/errors`, merge commit `6db02205cba601fbc31c9ccef448e3dd3f0b1b7f`, certificate ok: true, test run: pass, new tests: 1
- #246 for `ex-member:GET /api/websites/{websiteId}/errors/stats`, merge commit `4bdc44d16f7c435f6805cbc57907b11f239d4d26`, certificate ok: true, test run: pass, new tests: 1
- #247 for `ex-member:GET /api/websites/{websiteId}/errors/values`, merge commit `d69001c0681139ef50c930f9c8e2d7354742814c`, certificate ok: true, test run: pass, new tests: 1
- #248 for `ex-member:GET /api/websites/{websiteId}/event-data`, merge commit `8662d074af67874f3a1cec068fcb14555f29057e`, certificate ok: true, test run: pass, new tests: 1
- #249 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot`, merge commit `f6366aec89ec7d534fda70b9c43b8c547bdc8059`, certificate ok: true, test run: pass, new tests: 1
- #250 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/array-series`, merge commit `da44f5cf02a509866edaa28efb4e319a8539f9f8`, certificate ok: true, test run: pass, new tests: 1
- #251 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/date-series`, merge commit `c3e324618934bef1ab20505646ea2b7fa7683946`, certificate ok: true, test run: pass, new tests: 1
- #252 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/numeric-series`, merge commit `7d209d0e208ab8bd46fb6f5887c6b3111f16f9fd`, certificate ok: true, test run: pass, new tests: 1
- #253 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/numeric-stats`, merge commit `66bb1307c79915366ada8182940e22f565754d7e`, certificate ok: true, test run: pass, new tests: 1
- #254 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/property-series`, merge commit `7f880557c71611820635207a726180be7d17cbd4`, certificate ok: true, test run: pass, new tests: 1
- #255 for `ex-member:GET /api/websites/{websiteId}/event-data/{eventId}`, merge commit `ffb317d16e8e356de99b7e84fd6f7bed7b56d7ad`, certificate ok: true, test run: pass, new tests: 1
- #256 for `ex-member:GET /api/websites/{websiteId}/event-data/events`, merge commit `3546f25bf2f03cd0321d73bc0c74a531c40618af`, certificate ok: true, test run: pass, new tests: 1
- #257 for `ex-member:GET /api/websites/{websiteId}/event-data/fields`, merge commit `4e73c15891797ba37572205d809c9d606524cda5`, certificate ok: true, test run: pass, new tests: 1
- #258 for `ex-member:GET /api/websites/{websiteId}/event-data/properties`, merge commit `c871f15410bb0b3c6e06476b44305f75853c0be0`, certificate ok: true, test run: pass, new tests: 1
- #259 for `ex-member:GET /api/websites/{websiteId}/event-data/stats`, merge commit `c85b7d7d2d60f7fc3db30243d3e46331539736c8`, certificate ok: true, test run: pass, new tests: 1
- #260 for `ex-member:GET /api/websites/{websiteId}/event-data/values`, merge commit `32ee3c922a08a08c74a9b9f9bbef94c2c1d20fa5`, certificate ok: true, test run: pass, new tests: 1
- #261 for `ex-member:GET /api/websites/{websiteId}/events`, merge commit `62302753fc6e8fb17e88f0ded91f4b3fecf05984`, certificate ok: true, test run: pass, new tests: 1
- #262 for `ex-member:GET /api/websites/{websiteId}/events/series`, merge commit `2adeb94a3e54912bbcd98f13752bef38035ddae5`, certificate ok: true, test run: pass, new tests: 1
- #263 for `ex-member:GET /api/websites/{websiteId}/events/stats`, merge commit `3ddf6a218e1ebf42c71ba7d28c692e5e40fb70e6`, certificate ok: true, test run: pass, new tests: 1
- #264 for `ex-member:GET /api/websites/{websiteId}/export`, merge commit `b8efe5ecee1bb49fde3c76b408ac969de8846fbf`, certificate ok: true, test run: pass, new tests: 1
- #265 for `ex-member:GET /api/websites/{websiteId}/funnels`, merge commit `60f58d9b7ff35b2bbfdb40a6d9940c5902934ca9`, certificate ok: true, test run: pass, new tests: 1
- #266 for `ex-member:POST /api/websites/{websiteId}/funnels`, merge commit `c982af82fecd3ed729a46810f5f1b63ee439cfe1`, certificate ok: true, test run: pass, new tests: 1
- #267 for `ex-member:DELETE /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `3291b9e1b7287b8065f7a238b077534e4b040e0b`, certificate ok: true, test run: pass, new tests: 1
- #268 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `31554a5213d133c0e0259fbaf106440cd1d11a32`, certificate ok: true, test run: pass, new tests: 1
- #269 for `ex-member:POST /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `4769af4d8b514f33b119ffa9650ede1fea3240c7`, certificate ok: true, test run: pass, new tests: 1
- #270 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown`, merge commit `f0ba6c558fc0ea7ecd159538d69c306d44ebf5bf`, certificate ok: true, test run: pass, new tests: 1
- #271 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/chart`, merge commit `6089783a04f217a75346305f51921056e02027ff`, certificate ok: true, test run: pass, new tests: 1
- #272 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/stats`, merge commit `a198c1f18da52d7649b0b37a1d711df36aa7d2e6`, certificate ok: true, test run: pass, new tests: 1
- #273 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/times`, merge commit `0ee76765c116f7e0f88edfa4805de002b24d4b4f`, certificate ok: true, test run: pass, new tests: 1
- #274 for `ex-member:GET /api/websites/{websiteId}/funnels/stats`, merge commit `b6c9a0dd72ada510a87711dee8197e4b4eb83bc6`, certificate ok: true, test run: pass, new tests: 1
- #275 for `ex-member:GET /api/websites/{websiteId}/goals`, merge commit `caba374269fa33370eda54fc56eafafabd9ffe8a`, certificate ok: true, test run: pass, new tests: 1
- #276 for `ex-member:POST /api/websites/{websiteId}/goals`, merge commit `65cda5daf2db394781affd9c4c39e9f171b4c65f`, certificate ok: true, test run: pass, new tests: 1
- #277 for `ex-member:DELETE /api/websites/{websiteId}/goals/{goalId}`, merge commit `b3de180b052c1335280613b88b62369c2ffd82ad`, certificate ok: true, test run: pass, new tests: 1
- #278 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}`, merge commit `3ace9323f2ded05212d0859b58f23bb045331c01`, certificate ok: true, test run: pass, new tests: 1
- #279 for `ex-member:POST /api/websites/{websiteId}/goals/{goalId}`, merge commit `cef67f45e243ee51cbfd4b23300dd23519b11de9`, certificate ok: true, test run: pass, new tests: 1
- #280 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/breakdown`, merge commit `778236662e87a5b98e4da3a5953d62f682762f4d`, certificate ok: true, test run: pass, new tests: 1
- #281 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/chart`, merge commit `2a9ddea3ddccde7d58d6bc71d077c23fb4763453`, certificate ok: true, test run: pass, new tests: 1
- #282 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/stats`, merge commit `2cc28bbc4b4831390178f0c5a8f54cc6f8f88b71`, certificate ok: true, test run: pass, new tests: 1
- #283 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/summary`, merge commit `beb0860d3989e8d423963853fe58324da8dbc79d`, certificate ok: true, test run: pass, new tests: 1
- #284 for `ex-member:GET /api/websites/{websiteId}/goals/stats`, merge commit `f5f3b964c75f9dbcfc48cadcc99e7e5abef5f3bd`, certificate ok: true, test run: pass, new tests: 1
- #285 for `ex-member:GET /api/websites/{websiteId}/heatmaps`, merge commit `9abd8480a1c7b364c0ac820a76ca2ff586c036b8`, certificate ok: true, test run: pass, new tests: 1
- #286 for `ex-member:GET /api/websites/{websiteId}/journeys`, merge commit `09398454c4911388da8dd70ea847f535eb26b469`, certificate ok: true, test run: pass, new tests: 1
- #287 for `ex-member:GET /api/websites/{websiteId}/metrics`, merge commit `d0084e966caf95028504b6d2180b441868a11eb3`, certificate ok: true, test run: pass, new tests: 1
- #288 for `ex-member:GET /api/websites/{websiteId}/metrics/expanded`, merge commit `d3355c1d075e640d8a4aed1ee21303c88909a56d`, certificate ok: true, test run: pass, new tests: 1
- #289 for `ex-member:GET /api/websites/{websiteId}/pageviews`, merge commit `88f442600f7822b9e6a46283729433ca530d951e`, certificate ok: true, test run: pass, new tests: 1
- #290 for `ex-member:GET /api/websites/{websiteId}/performance/chart`, merge commit `c8ad4748dd7ff9876825cde68815c946a5cd3644`, certificate ok: true, test run: pass, new tests: 1
- #291 for `ex-member:GET /api/websites/{websiteId}/performance/metrics`, merge commit `c6755a9522b7505ae9c042bed29641a19def22b0`, certificate ok: true, test run: pass, new tests: 1
- #292 for `ex-member:GET /api/websites/{websiteId}/performance/stats`, merge commit `7231ed84c11aaf6f2c4d0afc9041c0744ad365e8`, certificate ok: true, test run: pass, new tests: 1
- #293 for `ex-member:GET /api/websites/{websiteId}/replays`, merge commit `dac89406038c1088cf42518d1e89e1c1812ffcf6`, certificate ok: true, test run: pass, new tests: 1
- #294 for `ex-member:GET /api/websites/{websiteId}/replays/saved`, merge commit `184a188ce78b2f39e49b51dad3571964d664f303`, certificate ok: true, test run: pass, new tests: 1
- #295 for `ex-member:POST /api/websites/{websiteId}/reset`, merge commit `25b09da11d9e2a3f3ad5ed882f6115989c57e0c6`, certificate ok: true, test run: pass, new tests: 1
- #296 for `ex-member:GET /api/websites/{websiteId}/retention`, merge commit `1aaa5d70e50de2ca0d196bf6d17b6ce1071ea334`, certificate ok: true, test run: pass, new tests: 1
- #297 for `ex-member:GET /api/websites/{websiteId}/revenue/chart`, merge commit `2d7baa92abc3e254bd1df42fea9f6d025727fc53`, certificate ok: true, test run: pass, new tests: 1
- #298 for `ex-member:GET /api/websites/{websiteId}/revenue/metrics`, merge commit `d15c35ab1515c625b7333b15477b1eb754ef82fd`, certificate ok: true, test run: pass, new tests: 1
- #299 for `ex-member:GET /api/websites/{websiteId}/revenue/sessions`, merge commit `2b0cb01736dc1b5b0579c2df218a948e878771a5`, certificate ok: true, test run: pass, new tests: 1
- #300 for `ex-member:GET /api/websites/{websiteId}/revenue/stats`, merge commit `7bc5bed230bbb3443fa61bcd6940136c2990dc4d`, certificate ok: true, test run: pass, new tests: 1
- #301 for `ex-member:GET /api/websites/{websiteId}/segments`, merge commit `5480b908139822d8e0daa9e2335795c368386bef`, certificate ok: true, test run: pass, new tests: 1
- #302 for `ex-member:DELETE /api/websites/{websiteId}/segments/{segmentId}`, merge commit `84edd5be06cd170ce3b612fe7c129fb4beb897e6`, certificate ok: true, test run: pass, new tests: 1
- #303 for `ex-member:POST /api/websites/{websiteId}/segments/{segmentId}`, merge commit `34d4a3fe2f06f961148f84bbeb60763c18cde2b8`, certificate ok: true, test run: pass, new tests: 1
- #304 for `ex-member:GET /api/websites/{websiteId}/session-data-pivot`, merge commit `4f4dd8b1b13ba2f80842ff9bbb5a2e0331c06bc5`, certificate ok: true, test run: pass, new tests: 1
- #305 for `ex-member:GET /api/websites/{websiteId}/session-data/array-series`, merge commit `3afa8baa8e4e8bc5608656140cce9d9a071f82b0`, certificate ok: true, test run: pass, new tests: 1
- #306 for `ex-member:GET /api/websites/{websiteId}/session-data/date-series`, merge commit `79dae34a116b86733920dbe149c4c0324d2201cc`, certificate ok: true, test run: pass, new tests: 1
- #307 for `ex-member:GET /api/websites/{websiteId}/session-data/numeric-series`, merge commit `0b3197cef7a750ecbc720b48edcfa7711543e087`, certificate ok: true, test run: pass, new tests: 1
- #308 for `ex-member:GET /api/websites/{websiteId}/session-data/numeric-stats`, merge commit `c68db465eb38eb13248594e80c97fbff8d0e9116`, certificate ok: true, test run: pass, new tests: 1
- #309 for `ex-member:GET /api/websites/{websiteId}/session-data/properties`, merge commit `c52c6e0babf52d8559f77791ac84a303049ac1ee`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (98 approved, 0 held)

- #212 for `ex-member:GET /api/boards/{boardId}` at `0aac3f5e`: approve (The new test correctly asserts a 2xx status while the user is a team manager, removes them from the team, asserts a 401 denial for the GET request, and verifies that the object remains unchanged after a write attempt.)
- #213 for `ex-member:GET /api/boards/{boardId}/shares` at `4a542167`: approve (The test properly implements the ex-member denial verification for the specified endpoint, asserts the initial 2xx status while a member, correctly removes the user, asserts the expected 401 denial status after removal, checks that the object remains unchanged, and cleans up properly.)
- #214 for `ex-member:GET /api/links/{linkId}` at `533d6760`: approve (The test correctly implements the ex-member aspect for GET /api/links/{linkId}, asserting the initial 2xx status while a member, removing the user, verifying the denial with the correct status (401), and confirming the object remains unchanged after a write attempt.)
- #215 for `ex-member:GET /api/links/{linkId}/shares` at `81a9a83f`: approve (The test correctly implements the ex-member check, asserting 200 while a team member, removing the user, asserting 401 on the GET shares endpoint, verifying the write attempt fails with 401, and checking that the object is unchanged.)
- #216 for `ex-member:GET /api/pixels/{pixelId}` at `130eaf26`: approve (The new test correctly asserts that an ex-member (a user who was a team manager and then removed) is denied GET /api/pixels/{pixelId} with status 401, verifies the object is unchanged after a write attempt, includes the required positive 2xx check while still a member, cleans up properly, and touche)
- #217 for `ex-member:GET /api/pixels/{pixelId}/shares` at `a2621141`: approve (The test properly asserts positive 200 status when the user is a team manager, removes them from the team, asserts 401 denial for the request, and verifies the object is unchanged via an admin check.)
- #218 for `ex-member:GET /api/realtime/{websiteId}` at `c581e503`: approve (The test properly verifies the ex-member denial for GET /api/realtime/{websiteId} by asserting 200 while a team member, then removing the user from the team, and asserting 401 afterwards alongside verifying the object remains unchanged.)
- #219 for `ex-member:DELETE /api/share/id/{shareId}` at `864ba75f`: approve (The new test correctly implements the requirements for checking ex-member denial, includes the initial positive assertion while a member, properly removes the user, asserts the correct 401 status for denial, and ensures the resource remains unchanged.)
- #220 for `ex-member:GET /api/share/id/{shareId}` at `cf5b8aa9`: approve (The test correctly checks the positive case (status 200) while the user is still a team member, removes the user from the team, and then asserts the expected denial status (401) for the ex-member. It also verifies that the object is unchanged after a write attempt and cleans up properly.)
- #221 for `ex-member:POST /api/share/id/{shareId}` at `0c1303b4`: approve (The test properly asserts the ex-member denial with status 401, verifies the positive case while the user is still a team member, removes the user, asserts the request is denied and the object remains unchanged, and cleans up properly.)
- #222 for `ex-member:DELETE /api/teams/{teamId}` at `e172c9ca`: approve (The test correctly implements the ex-member denial verification, asserts the correct HTTP status (401), checks that the team is unchanged, and properly follows the required order of operations including positive checks while still a member and cleanup.)
- #223 for `ex-member:GET /api/teams/{teamId}` at `109ddb79`: approve (The test correctly asserts positive 200 responses while the user is a member, removes them, and then asserts the correct 401 denial status for the ex-member aspect on GET /api/teams/{teamId}, while confirming the team object remains unchanged.)
- #224 for `ex-member:POST /api/teams/{teamId}` at `1b053953`: approve (The new test correctly asserts the ex-member denial for POST /api/teams/{teamId}, verifies the 2xx status while still a member, asserts the 401 status upon denial, and ensures the object is unchanged.)
- #225 for `ex-member:GET /api/teams/{teamId}/boards` at `fc888628`: approve (The test properly asserts positive access before removal, removal of the user, denial with status 401 after removal, and team invariance.)
- #226 for `ex-member:GET /api/teams/{teamId}/links` at `7dfed2b5`: approve (The test properly asserts positive access while a member, removes the member, asserts the correct denial status (401) for the ex-member on GET /api/teams/{teamId}/links, checks that the resource remains unchanged, and cleans up properly.)
- #227 for `ex-member:GET /api/teams/{teamId}/pixels` at `6c9d72a6`: approve (The test correctly pins the ex-member denial for GET /api/teams/{teamId}/pixels, asserts a 200 while still a member, removes the user, asserts a 401 when denied, and verifies the team remains unchanged after attempted writes.)
- #228 for `ex-member:GET /api/teams/{teamId}/users` at `1e4cd1f4`: approve (The new test correctly implements the ex-member denial check, asserts the required positive 2xx state while still a member, removes the user, asserts the correct denial status (401), and verifies that the team remains unchanged after a write attempt.)
- #229 for `ex-member:POST /api/teams/{teamId}/users` at `67e07822`: approve (The test properly asserts the positive 2xx state while the user is a team manager, removes the user, asserts the correct denial status (401) with the same token, verifies that the team remains unchanged, and cleans up properly without touching unrelated files.)
- #230 for `ex-member:GET /api/teams/{teamId}/users/{userId}` at `557e01a2`: approve (The new test correctly asserts the ex-member denial for the specified route, includes the required positive check while still a member, removes the user before the denial request, verifies the correct 401 status code, and checks that the team and member objects remain unchanged.)
- #231 for `ex-member:POST /api/teams/{teamId}/users/{userId}` at `f8fb0343`: approve (The test correctly verifies the ex-member denial for POST /api/teams/{teamId}/users/{userId} by first granting access and getting a 2xx, then removing the user from the team, asserting a 401 status on the subsequent request, and ensuring the target object remains unchanged.)
- #232 for `ex-member:GET /api/teams/{teamId}/websites` at `72fceca6`: approve (The test properly asserts positive access while a member, removes the user, asserts 401 denial for the ex-member, verifies that the team object remains unchanged, and cleans up properly.)
- #233 for `ex-member:DELETE /api/websites/{websiteId}` at `9dcf0771`: approve (The test properly asserts the ex-member denial with the expected status code (401), performs the required positive check while still a member, removes the user from the team before the denied request, and verifies that the object remains unchanged.)
- #234 for `ex-member:GET /api/websites/{websiteId}` at `ecea90f0`: approve (The test correctly verifies the ex-member denial for GET /api/websites/{websiteId}, checks the HTTP status code explicitly, ensures positive access while a member before removal, and verifies that the resource remains unchanged.)
- #235 for `ex-member:POST /api/websites/{websiteId}` at `081a8101`: approve (The test correctly implements the ex-member aspect requirement by asserting a 2xx while a member, removing the user, verifying a 401 on the denied request, and checking that the website remains unchanged.)
- #236 for `ex-member:GET /api/websites/{websiteId}/active` at `3b386ebc`: approve (The test correctly verifies the ex-member denial aspect by adding a user to a team, testing positive access with a 2xx status, removing the user, verifying subsequent denial with the correct status (401), and ensuring the object remains unchanged after an attempted write. Cleanup is properly handled)
- #237 for `ex-member:GET /api/websites/{websiteId}/annotations` at `ad321fa4`: approve (The test correctly pins the ex-member denial for the specified route, asserts the 200 status while still a member, asserts the correct 401 denial status after removal, checks that the annotations are unchanged, and properly cleans up resources.)
- #238 for `ex-member:POST /api/websites/{websiteId}/annotations` at `466137d4`: approve (The test properly asserts the ex-member denial for POST /api/websites/{websiteId}/annotations, checks the positive case first while still a team member, removes the user, asserts the correct 401 status on denial, checks that the object remains unchanged, and cleans up properly.)
- #239 for `ex-member:DELETE /api/websites/{websiteId}/annotations/{annotationId}` at `dee2b244`: approve (The test properly implements the ex-member aspect for DELETE on annotations, verifies positive access with a read while still a member, removes the user, asserts a 401 denial for the deletion, and checks that the annotation remains unchanged.)
- #240 for `ex-member:GET /api/websites/{websiteId}/annotations/{annotationId}` at `d640ddd6`: approve (The test properly asserts the ex-member denial, checks status codes, ensures positive access before removal and denial after removal, and verifies the object remains unchanged.)
- #241 for `ex-member:POST /api/websites/{websiteId}/annotations/{annotationId}` at `29b1612b`: approve (The test properly implements the ex-member denial check for the POST annotation route, confirms a successful update while a team member, removes the user, verifies the denied request returns the correct status (401), and asserts that the object remains unchanged.)
- #242 for `ex-member:GET /api/websites/{websiteId}/attribution` at `48c7d685`: approve (The test correctly asserts the ex-member denial for the specified route, includes a positive 2xx check while still a member, removes the user before the denied request, checks the correct denial status (401), and verifies the website object remains unchanged.)
- #243 for `ex-member:GET /api/websites/{websiteId}/breakdown` at `6aeb8987`: approve (The test correctly implements the ex-member aspect for the specified endpoint, asserts the 200 status while still a member, removes the user from the team, asserts the correct denial status (401), and verifies that the object remains unchanged.)
- #244 for `ex-member:GET /api/websites/{websiteId}/daterange` at `4db8cb65`: approve (The test correctly implements the ex-member denial verification, confirms the positive 2xx case while a member, ensures removal from the team before the denial request, checks the correct 401 status for the denied request, and verifies that the website remains unchanged.)
- #245 for `ex-member:GET /api/websites/{websiteId}/errors` at `38c0e3d5`: approve (The new test correctly implements the ex-member aspect: creates a user, adds it to the team as a manager, logs it in, asserts positive 200 status while a member, removes the user from the team, asserts 401 status on the denied GET request, asserts that a write is also denied, verifies the object rem)
- #246 for `ex-member:GET /api/websites/{websiteId}/errors/stats` at `2a5263af`: approve (The test correctly implements the ex-member scenario for GET /api/websites/{websiteId}/errors/stats, asserts the 2xx status while still a member, removes the user, asserts 401 on the denied request, and ensures the object is unchanged.)
- #247 for `ex-member:GET /api/websites/{websiteId}/errors/values` at `fc39e381`: approve (The test properly asserts 200 for the team member, removes the user from the team, asserts 401 for the subsequent request, and verifies the object remains unchanged.)
- #248 for `ex-member:GET /api/websites/{websiteId}/event-data` at `8a0d48aa`: approve (The test correctly adds a team manager, performs a positive 2xx check while still a member, removes the user from the team, checks for 401 denial, asserts the object remains unchanged, and cleans up properly.)
- #249 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot` at `c14a79cc`: approve (The test correctly asserts that the user is initially allowed while a team member (status 200), is subsequently removed from the team, and is then denied (status 401) after removal.; The test explicitly verifies the HTTP status of the denied request and ensures the website remains unchanged after a write attempt.)
- #250 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/array-series` at `c917b1bb`: approve (The test properly asserts the ex-member denial for GET /api/websites/{websiteId}/event-data-pivot/array-series; It tests positive access while a member and then denied access after removal; It checks the HTTP status of the denied request and ensures the object is unchanged)
- #251 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/date-series` at `2626f397`: approve (The test correctly implements the ex-member assertion by checking a 2xx response while the user is a team manager, removing them from the team, and then asserting a 401 denial along with verifying that the website object remains unchanged.)
- #252 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/numeric-series` at `652cbcf2`: approve (The test properly checks the ex-member denial aspect, asserts 2xx while a member, removes the user, asserts 401 on the denied request, and verifies the object remains unchanged.)
- #253 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/numeric-stats` at `f04a10d5`: approve (The test properly asserts the ex-member denial with status 401, verifies positive access while still a member, removes the user from the team before the denied request, and ensures the website remains unchanged after an unauthorized write attempt.)
- #254 for `ex-member:GET /api/websites/{websiteId}/event-data-pivot/property-series` at `e52afe29`: approve (The test properly implements the ex-member denial verification, asserts the correct HTTP 401 status for the denied request after removal, and includes the necessary positive check while still a member.)
- #255 for `ex-member:GET /api/websites/{websiteId}/event-data/{eventId}` at `bf096692`: approve (The test correctly implements the ex-member aspect, performing a positive check while a member, removing the user, verifying denial (401 status), ensuring the object remains unchanged, and performing proper cleanup.)
- #256 for `ex-member:GET /api/websites/{websiteId}/event-data/events` at `c5ec396c`: approve (The test properly asserts positive access before removal, removal from the team, subsequent denial with the correct status (401), and object immutability.)
- #257 for `ex-member:GET /api/websites/{websiteId}/event-data/fields` at `68575f83`: approve (The test properly asserts the ex-member denial for GET /api/websites/{websiteId}/event-data/fields by first checking 200 while a team member, removing the user, then asserting 401 on the denied request along with checking that the object is unchanged. Cleanup is handled properly in the finally block)
- #258 for `ex-member:GET /api/websites/{websiteId}/event-data/properties` at `95dea3b9`: approve (The test correctly asserts the ex-member denial, checks the status code of the denied request, performs a positive check while still a member, removes the user, and verifies the object is unchanged.)
- #259 for `ex-member:GET /api/websites/{websiteId}/event-data/stats` at `4eef13df`: approve (The test properly implements the ex-member denial check, verifies the 2xx status while a member, removes the user, verifies the 401 status after removal, asserts the object is unchanged, and includes cleanup.)
- #260 for `ex-member:GET /api/websites/{websiteId}/event-data/values` at `03db3838`: approve (The test correctly implements the ex-member denial flow, asserting a 2xx while a member, removing the user, asserting a 401 status on the denied request, and checking that the object remains unchanged.)
- #261 for `ex-member:GET /api/websites/{websiteId}/events` at `6ff3b4b9`: approve (The test correctly asserts the ex-member denial for the specified route, checks the HTTP status code (401), performs a positive check while still a member, removes the user before the denial, checks that the object remains unchanged, and cleans up properly.)
- #262 for `ex-member:GET /api/websites/{websiteId}/events/series` at `0fa00180`: approve (The test correctly implements the ex-member aspect: creates a user, adds it as a team manager, verifies a 2xx response on GET while a member, removes the user, verifies the denied request returns the target status (401), asserts that a write is also denied, verifies the resource remains unchanged, a)
- #263 for `ex-member:GET /api/websites/{websiteId}/events/stats` at `e977d193`: approve (The test correctly implements the ex-member scenario for the stats GET route, verifying the initial 2xx status while a member, removing the user from the team, and confirming the subsequent request is denied with 401. It also asserts the object remains unchanged after a write attempt.)
- #264 for `ex-member:GET /api/websites/{websiteId}/export` at `97566124`: approve (The new test correctly asserts the ex-member denial for GET /api/websites/{websiteId}/export, verifies positive access while a member, removes the user, asserts 401 status on the denied request, and ensures the website remains unchanged.)
- #265 for `ex-member:GET /api/websites/{websiteId}/funnels` at `e5a45c37`: approve (The test correctly implements the ex-member denial flow for GET /api/websites/{websiteId}/funnels, asserts the 200 status while a member, properly removes the user from the team, asserts the correct denial status (401), and verifies that the object remains unchanged.)
- #266 for `ex-member:POST /api/websites/{websiteId}/funnels` at `d9abe478`: approve (The new test correctly implements the ex-member aspect: it creates a user, adds them to the team, verifies they can successfully post a funnel (2xx response), removes them from the team, and then asserts that a subsequent post request with the same login is denied with 401. It also verifies that the)
- #267 for `ex-member:DELETE /api/websites/{websiteId}/funnels/{funnelId}` at `d70fbe26`: approve (The new test correctly implements the ex-member aspect for DELETE /api/websites/{websiteId}/funnels/{funnelId}, verifying positive access while a member, removal from the team, subsequent denial with 401, and that the object is unchanged.)
- #268 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}` at `ba28f8ee`: approve (The test correctly implements the ex-member aspect, performing the positive check as a member before removal, then removing the user, asserting a 401 status on the denied request, and checking that the object remains unchanged after a write attempt.)
- #269 for `ex-member:POST /api/websites/{websiteId}/funnels/{funnelId}` at `c0839fba`: approve (The test properly asserts the ex-member denial with status 401, verifies positive access while a member, and checks that the object is unchanged after the denied request.)
- #270 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown` at `41daeef7`: approve (The test properly asserts positive access before removal, removal from the team, and subsequent denial with the correct status code (401) along with verifying that the object remains unchanged.)
- #271 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/chart` at `10dbe3ea`: approve (The new test correctly implements the ex-member aspect, verifying allowed access while a team manager, followed by removal, subsequent denial with status 401, and verification that the object remains unchanged.)
- #272 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/stats` at `7df582dc`: approve (The test properly asserts 200 for the team member, removes the user from the team, asserts 401 for the denied request, checks that status explicitly, and verifies the object remains unchanged.)
- #273 for `ex-member:GET /api/websites/{websiteId}/funnels/{funnelId}/times` at `d569daf7`: approve (The test properly asserts the ex-member denial with status 401, verifies positive access while a member, checks object invariance, and cleans up properly.)
- #274 for `ex-member:GET /api/websites/{websiteId}/funnels/stats` at `59f6f57b`: approve (The test properly checks the positive 2xx case while the user is a team manager, removes the user from the team, checks for status 401 on the denied request, and verifies that the object remains unchanged after a write attempt.)
- #275 for `ex-member:GET /api/websites/{websiteId}/goals` at `c1af06db`: approve (The test properly implements the ex-member denial verification, checks the positive 2xx status while a member, checks the removal, asserts the correct 401 denial status, and verifies that the object remains unchanged.)
- #276 for `ex-member:POST /api/websites/{websiteId}/goals` at `a59ab99a`: approve (The test properly asserts positive 200 for the team manager while in the team, removes the user, asserts 401 denial for POST /api/websites/{websiteId}/goals, and validates that the goals are unchanged after the denied write.)
- #277 for `ex-member:DELETE /api/websites/{websiteId}/goals/{goalId}` at `898b9db5`: approve (The test correctly implements the ex-member aspect requirement, asserts status 401 on denial, ensures the object is unchanged, and checks a positive 2xx while the user is still a member.)
- #278 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}` at `04260a90`: approve (The test properly asserts the ex-member denial with status 401, verifies the positive case while still a member, removes the user, verifies the denial and that the object is unchanged, and cleans up properly.)
- #279 for `ex-member:POST /api/websites/{websiteId}/goals/{goalId}` at `dca7534a`: approve (The test properly asserts the ex-member denial with status 401, verifies the positive case while still a member with a 2xx, removes the user from the team, and checks that the goal remains unchanged after the denied write.)
- #280 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` at `8755cd78`: approve (The test properly implements the ex-member verification: logs in as a user who is added as a team manager, asserts a 200 status while still a member, removes the user from the team, asserts that subsequent requests return 401 status, checks that the object remains unchanged, and cleans up properly.)
- #281 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/chart` at `f9045247`: approve (The test properly implements the ex-member denial verification for the GET chart endpoint, includes the positive 23x/200 assertion while still a member, removes the user, asserts the correct 401 denial status, and verifies that the object is unchanged after a denied write.)
- #282 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/stats` at `882a047f`: approve (The test properly asserts positive 200 response while the user is a team manager, removes the user from the team, and then correctly asserts that subsequent GET and POST requests are denied with status 401. It also verifies that the goal remains unchanged after the denied write, and includes proper )
- #283 for `ex-member:GET /api/websites/{websiteId}/goals/{goalId}/summary` at `5472ff37`: approve (The test properly asserts the ex-member denial with status 401, verifies positive access while a member, removes the user from the team before the denied request, checks status explicitly, and ensures the object remains unchanged.)
- #284 for `ex-member:GET /api/websites/{websiteId}/goals/stats` at `6c318e36`: approve (The test properly implements the ex-member aspect, performs the positive check before removal, asserts the correct 401 status for the denied request, and verifies that the resource remains unchanged after a write attempt.)
- #285 for `ex-member:GET /api/websites/{websiteId}/heatmaps` at `5ee5ada3`: approve (The test properly asserts positive access while a member, removes the user from the team, and then correctly asserts a 401 status for the denied request while ensuring the object is unchanged.)
- #286 for `ex-member:GET /api/websites/{websiteId}/journeys` at `07032e9e`: approve (The test properly asserts positive access as a team manager, removes the user from the team, asserts denial (401) on the subsequent request, and verifies object preservation.)
- #287 for `ex-member:GET /api/websites/{websiteId}/metrics` at `07ad909b`: approve (The test properly validates the positive case for the team member, removes the user from the team, asserts the correct 401 status for the denied request using the expected identity, and checks that the website remains unchanged.)
- #288 for `ex-member:GET /api/websites/{websiteId}/metrics/expanded` at `937a62ca`: approve (The test correctly implements the ex-member denial check, verifying a 2xx response while a team member, then removing the user, confirming a 401 denial, and ensuring the website remains unchanged.)
- #289 for `ex-member:GET /api/websites/{websiteId}/pageviews` at `61574e6a`: approve (The test properly asserts 200 while the user is a team member, removes the user, asserts 401 when the removed user tries to access the pageviews, verifies that the object is unchanged after an attempted write, and cleans up properly.)
- #290 for `ex-member:GET /api/websites/{websiteId}/performance/chart` at `7576fc02`: approve (The test properly asserts the positive 200 case while a member, removes the user, asserts the correct 401 status for denial of the ex-member, and verifies that the resource remains unchanged after a write attempt.)
- #291 for `ex-member:GET /api/websites/{websiteId}/performance/metrics` at `0413afd9`: approve (The test correctly implements the ex-member denial aspect, performs the positive 23x check while a team member, removes the user from the team, checks the HTTP status of the denied request (401), and verifies that the website is unchanged.)
- #292 for `ex-member:GET /api/websites/{websiteId}/performance/stats` at `64fdeff3`: approve (The test properly checks the positive 2xx case while the user is a team manager, removes the user, asserts a 401 status on the denied request, and verifies that the website remains unchanged.)
- #293 for `ex-member:GET /api/websites/{websiteId}/replays` at `4f1d8c82`: approve (The test correctly asserts positive 200 status for the team manager while still in the team, removes them, and then asserts 401 denial along with verifying the resource is unchanged.)
- #294 for `ex-member:GET /api/websites/{websiteId}/replays/saved` at `7855b084`: approve (The test properly asserts 200 while a team member, removes the user, asserts 401 on the denied route and on the write, and checks that the object remains unchanged.)
- #295 for `ex-member:POST /api/websites/{websiteId}/reset` at `6b78dcb3`: approve (The test correctly implements all required checks for the ex-member denial aspect, including the positive check while a member, removal from the team, HTTP 401 status assertion on the denied request, and verification that the website remains unchanged after the failed write.)
- #296 for `ex-member:GET /api/websites/{websiteId}/retention` at `904e15e6`: approve (The test properly asserts 200 while a member, removes the user, asserts 401 when denied, checks that the object is unchanged, and targets the correct ex-member aspect without weakening existing code or touching unrelated files.)
- #297 for `ex-member:GET /api/websites/{websiteId}/revenue/chart` at `a070f051`: approve
- #298 for `ex-member:GET /api/websites/{websiteId}/revenue/metrics` at `59630c71`: approve (The test correctly implements the ex-member aspect for the specified endpoint, verifies 200 OK while a member, removes the user from the team, verifies 401 Unauthorized after removal, and asserts that the resource remains unchanged.)
- #299 for `ex-member:GET /api/websites/{websiteId}/revenue/sessions` at `958d2519`: approve (The new test correctly asserts a 2xx status while the user is a team member, removes the user, asserts that the subsequent GET request receives a 401 status, checks that the website remains unchanged, and properly cleans up resources.)
- #300 for `ex-member:GET /api/websites/{websiteId}/revenue/stats` at `298c6e68`: approve (The test properly asserts positive 200 status while member, removes the user, asserts 401 status for the denied read and write requests, and verifies object remains unchanged.)
- #301 for `ex-member:GET /api/websites/{websiteId}/segments` at `b8bc2525`: approve (The test correctly implements the ex-member scenario, verifies the positive case with a 23x/200 status while a member, removes the user from the team, and asserts the correct denial status (401) with unchanged object verification.)
- #302 for `ex-member:DELETE /api/websites/{websiteId}/segments/{segmentId}` at `be976235`: approve (The test correctly verifies the ex-member denial aspect for DELETE /api/websites/{websiteId}/segments/{segmentId}, asserts the correct 401 status code upon denial, checks that the object remains unchanged after the denied write, performs the positive 2xx check while still a member, and handles clean)
- #303 for `ex-member:POST /api/websites/{websiteId}/segments/{segmentId}` at `08cf9e6e`: approve (The test properly asserts the ex-member denial for POST /api/websites/{websiteId}/segments/{segmentId}, verifies the 2x positive check while a member, ensures removal from the team before the denial request, checks the 401 status for the denied request, and verifies that the object remains unchanged)
- #304 for `ex-member:GET /api/websites/{websiteId}/session-data-pivot` at `f0bb857a`: approve (The test properly asserts positive access before removal, removal of team membership, denial (401) after removal, and that the website remains unchanged after a write attempt.)
- #305 for `ex-member:GET /api/websites/{websiteId}/session-data/array-series` at `5f9a74cd`: approve (The test correctly asserts the ex-member denial for the specified route, includes the required positive check while a member, removes the user before the denial, checks status 401 as specified by the target facts, and asserts that the object remains unchanged.)
- #306 for `ex-member:GET /api/websites/{websiteId}/session-data/date-series` at `6baa3fd4`: approve (The test properly asserts 200 for the team manager while in the team, removes the user, asserts 401 for the denied request, checks the HTTP status, and verifies the object remains unchanged.)
- #307 for `ex-member:GET /api/websites/{websiteId}/session-data/numeric-series` at `90f26d67`: approve (The test properly implements the ex-member scenario with an initial 2xx check while a member, removal from the team, and subsequent denial check (401) using the same login token. It also verifies that the website remains unchanged after a denied write.)
- #308 for `ex-member:GET /api/websites/{websiteId}/session-data/numeric-stats` at `5f0263f5`: approve (The test properly asserts positive access while a member, removes the user, asserts denial with the correct status (401), checks that the object is unchanged, and cleans up properly without touching unrelated files.)
- #309 for `ex-member:GET /api/websites/{websiteId}/session-data/properties` at `121f90bf`: approve (The test properly implements the ex-member denial check, verifying positive access before removal, status code 401 after removal, and that the website object remains unchanged after an unauthorized write attempt.)

## Crew workflows

- Handoffs: 594
- Resumed workflows: 1
  - `ex-member:GET /api/boards/{boardId}`: 4 completed step(s) kept

## Provider ladder overrides

- `run-2026-12-22T19:22:27.420Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on
- `run-2026-12-22T19:43:26.711Z`: tiers `claude_code:claude-sonnet-5-5 -> github-copilot:gpt-4.1`, escalation to Claude on

## Provider fallbacks (3)

- 2026-12-22T19:22:34.382Z: `google` -> `google-2` on `ex-member:GET /api/boards/{boardId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T19:22:37.723Z: `google-2` -> `google-3` on `ex-member:GET /api/boards/{boardId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-22T19:38:55.858Z: `google-3` -> `claude_code` on `ex-member:GET /api/boards/{boardId}`: exit 1: rate or usage limit: tirion: session sess_ee0c1190c88bea83

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (0)

None.

## Slept through cooldowns (0)

None.

## Lessons learned (100)

- ex-member:GET /api/websites/{websiteId}/session-data/properties (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/session-data.spec.ts; new test in tests/api/session-data.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- ex-member:GET /api/websites/{websiteId}/session-data/numeric-stats (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- ex-member:GET /api/websites/{websiteId}/session-data/numeric-series (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:GET /api/websites/{websiteId}/session-data/date-series (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:GET /api/websites/{websiteId}/session-data/array-series (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:GET /api/websites/{websiteId}/session-data-pivot (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/session-data.spec.ts; new test in tests/api/session-data.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- ex-member:POST /api/websites/{websiteId}/segments/{segmentId} (test) merged: unlike the failed ex-member:GET /api/websites/{websiteId}/segments/{segmentId} it used the same helpers and files with other code; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- ex-member:GET /api/websites/{websiteId}/segments/{segmentId} (test) failed TEST_RUN: generated_test_failed: tests/api/segments.spec.ts › Segments › GET /api/websites/{websiteId}/segments/{segmen…; assertion: Error: expect(received).toBe(expected) // Object.is equality. (injected into 1 prompt(s))
- ex-member:DELETE /api/websites/{websiteId}/segments/{segmentId} (test) merged: unlike the failed swap:POST /api/websites/{websiteId}/segments/{segmentId} it used expect, test; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:POST /api/websites/{websiteId}/segments (test) failed: exit 1: tirion: session sess_dae619b976f84f79 | stderr: l did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed si…. (injected into 0 prompt(s))
- ex-member:GET /api/websites/{websiteId}/segments (test) merged: unlike the failed test:GET /api/websites/{websiteId}/segments it used expect, test; new test in tests/api/segments.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- ex-member:GET /api/websites/{websiteId}/revenue/stats (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 8 prompt(s))
- ex-member:GET /api/websites/{websiteId}/revenue/sessions (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 5 prompt(s))
- ex-member:GET /api/websites/{websiteId}/revenue/metrics (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:GET /api/websites/{websiteId}/revenue/chart (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:GET /api/websites/{websiteId}/retention (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:POST /api/websites/{websiteId}/reset (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:GET /api/websites/{websiteId}/replays/saved (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- ex-member:GET /api/websites/{websiteId}/replays (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it changed tests/api/replays.spec.ts; new test in tests/api/replays.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- ex-member:GET /api/websites/{websiteId}/performance/stats (test) merged: unlike the failed test:GET /api/websites/{websiteId}/goals/{goalId}/stats it used the same helpers and files with other code; new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))

Prompts that received lessons: 100
Prompts that received a failure lesson: 80

## Chain verification

OK: 2370 events, hash chain intact
