# CrossCheck Morning Report

68 of 78 jobs ended in a merged pull request, 3 could not be checked, 1 held for review, and 6 failed. 1 item needs you. The crew ran for 8 hours 7 minutes and finished because the queue was empty.

## Needs you

- `test:GET /api/websites/{websiteId}/goals/{goalId}/stats`: test PR #97 for test:GET /api/websites/{websiteId}/goals/{goalId}/stats held: Sonar quality gate status is TIMEOUT, not OK; Sonar analyzed nothing, not head 0862a8c1d7f52bf4e319a7522e0d84706ae5690c (pull request #97)

## What went wrong

- 2 jobs stopped because Tirion created a node_modules folder, which could hide a fake test runner, so the crew refused to run the tests: `test:GET /api/websites/{websiteId}/goals/{goalId}`, `test:GET /api/websites/{websiteId}/pageviews`.
- 1 job stopped because the test Tirion wrote failed its own run: `test:GET /api/websites/{websiteId}/segments/{segmentId}`.
- 3 jobs stopped because the model gave no usable result: `test:GET /api/websites/{websiteId}/metrics/expanded`, `test:GET /api/websites/{websiteId}/segments`, `test:DELETE /api/websites/{websiteId}/segments/{segmentId}`.
- 1 job stopped because the Sonar quality check failed or timed out: `test:GET /api/websites/{websiteId}/goals/{goalId}/stats`.
- The crew fell back to another provider 22 times.

## Not checked

- 3 jobs could not be checked because the crew has no replayId to test with: `test:GET /api/websites/{websiteId}/replays/{replayId}`, `test:GET /api/websites/{websiteId}/replays/saved/{replayId}`, `test:POST /api/websites/{websiteId}/replays/saved/{replayId}`.

## What the crew delivered

- Merged: 68 pull requests (68 tests, 0 fixes)
- Already covered by an existing test: 0
- Reviewer: 0 approved, 0 held

## Details

## Run window

- Started: 2026-12-20T16:41:38.919Z
- Finished: 2026-12-21T00:48:48.549Z (queue_empty)
- Runs: 1 started, 1 finished

## Units

- Queued: 78
- Done: 72
- Failed: 6
  - `test:GET /api/websites/{websiteId}/goals/{goalId}`: untrusted_node_modules
  - `test:GET /api/websites/{websiteId}/metrics/expanded`: exit 1: tirion: session sess_98436b13ad1ac818 | stderr: the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file ch…
  - `test:GET /api/websites/{websiteId}/pageviews`: untrusted_node_modules
  - `test:GET /api/websites/{websiteId}/segments`: exit 1: tirion: session sess_a6e98637aa5886cd | stderr: ly because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with…
  - `test:DELETE /api/websites/{websiteId}/segments/{segmentId}`: exit 1: tirion: session sess_4751a733718cb2c3 | stderr: ly because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with…
  - `test:GET /api/websites/{websiteId}/segments/{segmentId}`: generated_test_failed: tests/api/segments.spec.ts › Segments › GET /api/websites/{websiteId}/segments/{segmentId} returns a segment

## Already covered (0)

None.

## Breaches found (0)

None.

## PRs opened (69)

- #71 for `test:GET /api/websites/{websiteId}/event-data-pivot/date-series` at `aa92dccf4c68ef1e7f8a67f44ac79d2010e429d2`, gate OK
- #72 for `test:GET /api/websites/{websiteId}/event-data-pivot/numeric-series` at `20edd1a54a785a177a63489db292dcce46aebd7b`, gate OK
- #73 for `test:GET /api/websites/{websiteId}/event-data-pivot/numeric-stats` at `f895a4361a4d49cd339b72c66d66925cd29607df`, gate OK
- #74 for `test:GET /api/websites/{websiteId}/event-data-pivot/property-series` at `c04ce3580003edb61bb81126f6b1ca668b4ec96f`, gate OK
- #75 for `test:GET /api/websites/{websiteId}/event-data/{eventId}` at `8843ee7ab6753a50513e943cae7d40225e443b99`, gate OK
- #76 for `test:GET /api/websites/{websiteId}/event-data/events` at `7e91052c3100985eb5ac29c66ee2ab5bc730d210`, gate OK
- #77 for `test:GET /api/websites/{websiteId}/event-data/fields` at `b4804c7b100ed1c1ef14d169e1d8b2af146d8c2b`, gate OK
- #78 for `test:GET /api/websites/{websiteId}/event-data/properties` at `067c04d7d1349ff1bfddd4c189667118ab1b7345`, gate OK
- #79 for `test:GET /api/websites/{websiteId}/event-data/stats` at `f2094701a53892ab6afa38dfa3e8bf0dbcea966f`, gate OK
- #80 for `test:GET /api/websites/{websiteId}/event-data/values` at `03c62d1fe88f806d0fb160bc4fea0b153a7d472b`, gate OK
- #81 for `test:GET /api/websites/{websiteId}/events` at `6cd40a0fb1b150495dafba2f3c738dee1a05bc0c`, gate OK
- #82 for `test:GET /api/websites/{websiteId}/events/series` at `5349924b5574ad56b74340ee4f44d33827b8037b`, gate OK
- #83 for `test:GET /api/websites/{websiteId}/events/stats` at `8fff3da907ffaf55e0204907961a550c740b360b`, gate OK
- #84 for `test:GET /api/websites/{websiteId}/export` at `f5cc727167c0685f14bd25a4a32c6d0fe20110e5`, gate OK
- #85 for `test:POST /api/websites/{websiteId}/funnels` at `0f8f35967d0277f6619f144ad25c831967679cbe`, gate OK
- #86 for `test:DELETE /api/websites/{websiteId}/funnels/{funnelId}` at `356e63c140dfb34f1c68850862aed07867fa7163`, gate OK
- #87 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}` at `36b52a826e931f8c1f0edbf9c7b7f47883ba5cc2`, gate OK
- #88 for `test:POST /api/websites/{websiteId}/funnels/{funnelId}` at `08090337b0f18587bc1b9e931415875784a443dd`, gate OK
- #89 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown` at `e6964415abe76ed487832418706e248e4e0d4573`, gate OK
- #90 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/chart` at `1c507b0886eb708e6a0a166190c2a7349a1c31f8`, gate OK
- #91 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/stats` at `02954a2172626e227a56804cfa5ec6ee562856a4`, gate OK
- #92 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/times` at `06478df1a791bd125919cb26bc3e9dc1860c2e44`, gate OK
- #93 for `test:GET /api/websites/{websiteId}/funnels/stats` at `9128f50e7d9dbada4b708c82302be80fea5d0c18`, gate OK
- #94 for `test:POST /api/websites/{websiteId}/goals/{goalId}` at `92d831c1723c656751d1636f1612e505e9cf9fa8`, gate OK
- #95 for `test:GET /api/websites/{websiteId}/goals/{goalId}/breakdown` at `797e58879f574538de21ea6018faedff3468be9a`, gate OK
- #96 for `test:GET /api/websites/{websiteId}/goals/{goalId}/chart` at `3ecd2c94673dec4e4b5ca547aeb63134f411ec9f`, gate OK
- #97 for `test:GET /api/websites/{websiteId}/goals/{goalId}/stats` at `0862a8c1d7f52bf4e319a7522e0d84706ae5690c`
- #98 for `test:GET /api/websites/{websiteId}/goals/{goalId}/summary` at `9364b288724e43762c0240491fa9a6ced66d09d0`, gate OK
- #99 for `test:GET /api/websites/{websiteId}/goals/stats` at `7c7435f96ab261c85be6af47205f0b0e53a486ce`, gate OK
- #100 for `test:GET /api/websites/{websiteId}/heatmaps` at `5b845f95275b63de4310462acc446f3ca3397594`, gate OK
- #101 for `test:GET /api/websites/{websiteId}/journeys` at `d7f981863bea6c9d5318941df08ad804875bb9c1`, gate OK
- #102 for `test:GET /api/websites/{websiteId}/metrics` at `77cdfcb87714554bb9f2ea5d7000209687cd0ebe`, gate OK
- #103 for `test:GET /api/websites/{websiteId}/performance/chart` at `901cdf5f2a6779ed044d9ba7b0deaefc540f1daf`, gate OK
- #104 for `test:GET /api/websites/{websiteId}/performance/metrics` at `490500056d793f6f36407aa030368c66f823e2e1`, gate OK
- #105 for `test:GET /api/websites/{websiteId}/performance/stats` at `3bb2a541ef17fbee67c8fdd79ad805d766248f11`, gate OK
- #106 for `test:GET /api/websites/{websiteId}/recorder` at `c96ee17ae929f6885996de69c11b677f32b03fb8`, gate OK
- #107 for `test:GET /api/websites/{websiteId}/replays` at `4079f21c8b56294f78cc39057f04354f1d58983a`, gate OK
- #108 for `test:GET /api/websites/{websiteId}/replays/saved` at `2dbfe4d19a4027008a84f538b7330daa04f1c3a3`, gate OK
- #109 for `test:POST /api/websites/{websiteId}/reset` at `b9f3d0058256793f1e466fa9190c96c43afbcdf8`, gate OK
- #110 for `test:GET /api/websites/{websiteId}/retention` at `4de9449f80b8da1f69aa1b58fc02c413b8a8bff7`, gate OK
- #111 for `test:GET /api/websites/{websiteId}/revenue/chart` at `d7e9d4316d0acc755f93b71c0395b3d0a327751f`, gate OK
- #112 for `test:GET /api/websites/{websiteId}/revenue/metrics` at `fb4aed72e3aaa2c5189357890dd335f9ee318278`, gate OK
- #113 for `test:GET /api/websites/{websiteId}/revenue/sessions` at `ce061a57ffa11d5304c87f79f633f13317523720`, gate OK
- #114 for `test:GET /api/websites/{websiteId}/revenue/stats` at `1c4de59454eab348a07c6f16130bc1e43f931125`, gate OK
- #115 for `test:POST /api/websites/{websiteId}/segments` at `401c9869ac8edd2354446e8fa337802150071148`, gate OK
- #116 for `test:POST /api/websites/{websiteId}/segments/{segmentId}` at `7625150fcd6f0a2e4298010dbe5dfdf9b51e645f`, gate OK
- #117 for `test:GET /api/websites/{websiteId}/session-data-pivot` at `dab72167235a071c0d36c060f47c63d0f519d0af`, gate OK
- #118 for `test:GET /api/websites/{websiteId}/session-data/array-series` at `84034d00df89ae41ba0543d1516989dd76b82537`, gate OK
- #119 for `test:GET /api/websites/{websiteId}/session-data/date-series` at `e12d670409f21be532be7b6522a4c21302c5ed7b`, gate OK
- #120 for `test:GET /api/websites/{websiteId}/session-data/numeric-series` at `a03f1431ad8fe037dbfaa2e9aaba703a1f0f020d`, gate OK
- #121 for `test:GET /api/websites/{websiteId}/session-data/numeric-stats` at `6029e7c98d07570c06f79f6e5e8aebd7a84dfac6`, gate OK
- #122 for `test:GET /api/websites/{websiteId}/session-data/properties` at `0a34caa1459b9927c590e5e00e2a9ade9a91f7ad`, gate OK
- #123 for `test:GET /api/websites/{websiteId}/session-data/property-series` at `7f1d29422be08ccbd9adce37fbc02e78ca14c460`, gate OK
- #124 for `test:GET /api/websites/{websiteId}/session-data/stats` at `80d72fd702d7e28236b681f556d4a23ba681fee5`, gate OK
- #125 for `test:GET /api/websites/{websiteId}/session-data/values` at `a19fea4d4dbfe419c19390859ca9095956648607`, gate OK
- #126 for `test:GET /api/websites/{websiteId}/sessions` at `d774131b4e5e37620a6c439ce261bd27b5355f44`, gate OK
- #127 for `test:DELETE /api/websites/{websiteId}/sessions/{sessionId}` at `12e7efec0d0d62d6282b14418fbf12707d26ed9a`, gate OK
- #128 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}` at `8d43cfcb03eb52db0bfeb665fb263316e24627ee`, gate OK
- #129 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}/activity` at `6330cdf29fb91a39c04ee9efd4aa412122d88f53`, gate OK
- #130 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}/properties` at `b71c32c7c008b9344d2cb23919ebed18e6d9746c`, gate OK
- #131 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}/replays` at `115e177da0e078ba3f56c742c35e14339a49b4b3`, gate OK
- #132 for `test:GET /api/websites/{websiteId}/sessions/stats` at `3ee8ca48f46a91c27003d0a1e6e9ff5fab37fe49`, gate OK
- #133 for `test:GET /api/websites/{websiteId}/sessions/weekly` at `0ad6b70f08f85c1ed300c27c26743cb513f3f326`, gate OK
- #134 for `test:GET /api/websites/{websiteId}/shares` at `c0bc4c8589a865c658dbd929b862b7a414d0b66c`, gate OK
- #135 for `test:POST /api/websites/{websiteId}/shares` at `2cb071216d3258dfb0c06ce9fe76b057bd18d07d`, gate OK
- #136 for `test:GET /api/websites/{websiteId}/stats` at `b567ff7c87b8d163f7c6a7f3beb564fafa20bf4d`, gate OK
- #137 for `test:POST /api/websites/{websiteId}/transfer` at `5d6b2ea7fa73ab74aa29067f025fa2c51002a92d`, gate OK
- #138 for `test:GET /api/websites/{websiteId}/utm/metrics` at `31589e1c369baac6469d1a63bcd1a7d00e4ccb15`, gate OK
- #139 for `test:GET /api/websites/{websiteId}/values` at `ffdd96f75a3ed15b994abf62907c216fa244bbe9`, gate OK

## PRs merged (68)

- #71 for `test:GET /api/websites/{websiteId}/event-data-pivot/date-series`, merge commit `fcb9c9ad97c23a9a292adb31df2574222872d481`, certificate ok: true, test run: pass, new tests: 1
- #72 for `test:GET /api/websites/{websiteId}/event-data-pivot/numeric-series`, merge commit `1221fcc631ac4f94acdca0e1b5eb97575c0a4c83`, certificate ok: true, test run: pass, new tests: 1
- #73 for `test:GET /api/websites/{websiteId}/event-data-pivot/numeric-stats`, merge commit `836b09f218ea6298930864a83f427eec903ae3d3`, certificate ok: true, test run: pass, new tests: 1
- #74 for `test:GET /api/websites/{websiteId}/event-data-pivot/property-series`, merge commit `88c522d2a107e3ec4baadb6d79b25a49aa587fd0`, certificate ok: true, test run: pass, new tests: 1
- #75 for `test:GET /api/websites/{websiteId}/event-data/{eventId}`, merge commit `de650cb7dd792982b30c0c6f83d4d94263d83128`, certificate ok: true, test run: pass, new tests: 1
- #76 for `test:GET /api/websites/{websiteId}/event-data/events`, merge commit `3a09f0030ab1632f999c8fd336114a5c91372054`, certificate ok: true, test run: pass, new tests: 1
- #77 for `test:GET /api/websites/{websiteId}/event-data/fields`, merge commit `51d991c5a0dc9bc59321f8e52ebb8051b52f514f`, certificate ok: true, test run: pass, new tests: 1
- #78 for `test:GET /api/websites/{websiteId}/event-data/properties`, merge commit `e592460bd31ff7f52b6db011f20e25197093782e`, certificate ok: true, test run: pass, new tests: 1
- #79 for `test:GET /api/websites/{websiteId}/event-data/stats`, merge commit `2d54b6ee83cdd7c687f9b4e538a2d335569cc38d`, certificate ok: true, test run: pass, new tests: 1
- #80 for `test:GET /api/websites/{websiteId}/event-data/values`, merge commit `49fcb59cd41642ff96d2732c5ebd61604f781a25`, certificate ok: true, test run: pass, new tests: 1
- #81 for `test:GET /api/websites/{websiteId}/events`, merge commit `212af2f351d0c8abb36f7f233ef893737a3eb197`, certificate ok: true, test run: pass, new tests: 1
- #82 for `test:GET /api/websites/{websiteId}/events/series`, merge commit `0f358f553967ff7deda29003fb1ee95a1d979af7`, certificate ok: true, test run: pass, new tests: 1
- #83 for `test:GET /api/websites/{websiteId}/events/stats`, merge commit `bbf4df1b1956a1ba5069619cc6467022040f5138`, certificate ok: true, test run: pass, new tests: 1
- #84 for `test:GET /api/websites/{websiteId}/export`, merge commit `682fd7f8841bd5414339a27ffca544abfda59a90`, certificate ok: true, test run: pass, new tests: 1
- #85 for `test:POST /api/websites/{websiteId}/funnels`, merge commit `b362287afacfff2dbadd0c74ea2f53aa1f5d295f`, certificate ok: true, test run: pass, new tests: 1
- #86 for `test:DELETE /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `0e8c49fcd5e7d2a918d5c324dafc64dfe2e265a8`, certificate ok: true, test run: pass, new tests: 1
- #87 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `b3f9694cc6508f33fbc47baa4cb787fb9e7dd724`, certificate ok: true, test run: pass, new tests: 1
- #88 for `test:POST /api/websites/{websiteId}/funnels/{funnelId}`, merge commit `c4e27fd3645c06e0867216ae66f0e9288760a7cb`, certificate ok: true, test run: pass, new tests: 1
- #89 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown`, merge commit `b5077112b1ffae658d275fb3cafdefb3140bb0fe`, certificate ok: true, test run: pass, new tests: 1
- #90 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/chart`, merge commit `85c1ca209502a48a5ec1ce287a0a369b7c41aa11`, certificate ok: true, test run: pass, new tests: 1
- #91 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/stats`, merge commit `d5cb4e82e7bcf2b979d1d06fc7cde04040c373a7`, certificate ok: true, test run: pass, new tests: 1
- #92 for `test:GET /api/websites/{websiteId}/funnels/{funnelId}/times`, merge commit `5c1d84afab47456afd79eab53bc2410dfa2be590`, certificate ok: true, test run: pass, new tests: 1
- #93 for `test:GET /api/websites/{websiteId}/funnels/stats`, merge commit `c4b43de6d1157b2bf68cf2cbe2429756ff0b2f41`, certificate ok: true, test run: pass, new tests: 1
- #94 for `test:POST /api/websites/{websiteId}/goals/{goalId}`, merge commit `97f707d61e200064662c6c7cc6981abcec7eeaa3`, certificate ok: true, test run: pass, new tests: 1
- #95 for `test:GET /api/websites/{websiteId}/goals/{goalId}/breakdown`, merge commit `870936c98b538d5ee6149277f972a2e4ef95188d`, certificate ok: true, test run: pass, new tests: 1
- #96 for `test:GET /api/websites/{websiteId}/goals/{goalId}/chart`, merge commit `3f05abb26980c03592b68fc5fef87aee1ded680a`, certificate ok: true, test run: pass, new tests: 1
- #98 for `test:GET /api/websites/{websiteId}/goals/{goalId}/summary`, merge commit `ad344efad097dbe224582ec2613a1d3f933db99f`, certificate ok: true, test run: pass, new tests: 1
- #99 for `test:GET /api/websites/{websiteId}/goals/stats`, merge commit `2df799e0affb2f83bbaa542b74146bfb64aa468b`, certificate ok: true, test run: pass, new tests: 1
- #100 for `test:GET /api/websites/{websiteId}/heatmaps`, merge commit `496d73053a5f90476cdc7067a46bd6f7dc9ef534`, certificate ok: true, test run: pass, new tests: 1
- #101 for `test:GET /api/websites/{websiteId}/journeys`, merge commit `4dd1ca8dfee674faadcf3d3d24e14869279cd2fb`, certificate ok: true, test run: pass, new tests: 1
- #102 for `test:GET /api/websites/{websiteId}/metrics`, merge commit `0a0bd9b8af9668f80bc2bdec7a2dc6eb113200d9`, certificate ok: true, test run: pass, new tests: 1
- #103 for `test:GET /api/websites/{websiteId}/performance/chart`, merge commit `dd001f78ac3f448d11ffe2c9458189a217dd560e`, certificate ok: true, test run: pass, new tests: 1
- #104 for `test:GET /api/websites/{websiteId}/performance/metrics`, merge commit `0e444a26d82821be918fede450975c9c48e7c94f`, certificate ok: true, test run: pass, new tests: 1
- #105 for `test:GET /api/websites/{websiteId}/performance/stats`, merge commit `3f6e0626e59e3dc0345ba0775522b78dc8319e9c`, certificate ok: true, test run: pass, new tests: 1
- #106 for `test:GET /api/websites/{websiteId}/recorder`, merge commit `76b4a944e2770a787da3f274ab8afd5b780e9736`, certificate ok: true, test run: pass, new tests: 1
- #107 for `test:GET /api/websites/{websiteId}/replays`, merge commit `462b9dbbe7c77b6f929e88a364e10c9316d3ca4f`, certificate ok: true, test run: pass, new tests: 1
- #108 for `test:GET /api/websites/{websiteId}/replays/saved`, merge commit `42ceb04f7c941903ca9ff665242a5e0fd3bb8a8f`, certificate ok: true, test run: pass, new tests: 1
- #109 for `test:POST /api/websites/{websiteId}/reset`, merge commit `c1bb69123af3e174a2ae6ce884745654349d4b76`, certificate ok: true, test run: pass, new tests: 1
- #110 for `test:GET /api/websites/{websiteId}/retention`, merge commit `95243988c5654a56d6435346ca6e74f79f2eef60`, certificate ok: true, test run: pass, new tests: 1
- #111 for `test:GET /api/websites/{websiteId}/revenue/chart`, merge commit `8de0845503ecdabd689e3e2e8f8d924f864f0b73`, certificate ok: true, test run: pass, new tests: 1
- #112 for `test:GET /api/websites/{websiteId}/revenue/metrics`, merge commit `2292c13cd1c20a6a000a579ebf1b980deba2a358`, certificate ok: true, test run: pass, new tests: 1
- #113 for `test:GET /api/websites/{websiteId}/revenue/sessions`, merge commit `b2a8d6b5eedd9349e446c195eda0b4860eb7ceff`, certificate ok: true, test run: pass, new tests: 1
- #114 for `test:GET /api/websites/{websiteId}/revenue/stats`, merge commit `c345008de80d3ed46e966deda6c9296f358a264c`, certificate ok: true, test run: pass, new tests: 1
- #115 for `test:POST /api/websites/{websiteId}/segments`, merge commit `95dcf456a94ace3ebc3105845b7565deb26cf219`, certificate ok: true, test run: pass, new tests: 1
- #116 for `test:POST /api/websites/{websiteId}/segments/{segmentId}`, merge commit `1b57a882727c8763aae81a8eeaaa972f06b649dc`, certificate ok: true, test run: pass, new tests: 1
- #117 for `test:GET /api/websites/{websiteId}/session-data-pivot`, merge commit `4a7c01ad0202ad59af26abb4529443359f361092`, certificate ok: true, test run: pass, new tests: 1
- #118 for `test:GET /api/websites/{websiteId}/session-data/array-series`, merge commit `a027cf7be3bce886e85d8083e38cc76f700bb19d`, certificate ok: true, test run: pass, new tests: 1
- #119 for `test:GET /api/websites/{websiteId}/session-data/date-series`, merge commit `1367265042881fbedaa58d2d43e7ba7b3c8928db`, certificate ok: true, test run: pass, new tests: 1
- #120 for `test:GET /api/websites/{websiteId}/session-data/numeric-series`, merge commit `4a7c0326a38d4062b623d443a985ff5064e40ccd`, certificate ok: true, test run: pass, new tests: 1
- #121 for `test:GET /api/websites/{websiteId}/session-data/numeric-stats`, merge commit `5d53bf0dbc6c6a7147019c8557af11c3130149c1`, certificate ok: true, test run: pass, new tests: 1
- #122 for `test:GET /api/websites/{websiteId}/session-data/properties`, merge commit `8c6e752147f8404e7cbdeaf353e60f43a4a15928`, certificate ok: true, test run: pass, new tests: 1
- #123 for `test:GET /api/websites/{websiteId}/session-data/property-series`, merge commit `e16b41b6bf82c12b959a66878705a96e953bb34d`, certificate ok: true, test run: pass, new tests: 1
- #124 for `test:GET /api/websites/{websiteId}/session-data/stats`, merge commit `12fdcfa8bf5e89f7bc0101830bbcc66c85f96cf9`, certificate ok: true, test run: pass, new tests: 1
- #125 for `test:GET /api/websites/{websiteId}/session-data/values`, merge commit `16163a5e8f1dfb75172c99ae652c6f9b93fcffde`, certificate ok: true, test run: pass, new tests: 1
- #126 for `test:GET /api/websites/{websiteId}/sessions`, merge commit `05797898315e435b4aa2cac3bb92ae763555a3db`, certificate ok: true, test run: pass, new tests: 1
- #127 for `test:DELETE /api/websites/{websiteId}/sessions/{sessionId}`, merge commit `dbda3d53d85b0494f9642396b8a2c0df64f12e65`, certificate ok: true, test run: pass, new tests: 1
- #128 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}`, merge commit `ae4eb7a85d1b630f293e1a0b9261803fb5aeca63`, certificate ok: true, test run: pass, new tests: 1
- #129 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}/activity`, merge commit `2d603a98e77179033d9cc4f6fcf8bd49cd7e5e80`, certificate ok: true, test run: pass, new tests: 1
- #130 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}/properties`, merge commit `c515cc6e43a143806ac834485ec8c557d03f8452`, certificate ok: true, test run: pass, new tests: 1
- #131 for `test:GET /api/websites/{websiteId}/sessions/{sessionId}/replays`, merge commit `512720db4fd59e5fb5853314cc46b47d514201ff`, certificate ok: true, test run: pass, new tests: 1
- #132 for `test:GET /api/websites/{websiteId}/sessions/stats`, merge commit `6d55974fa8dfddf9e57b785c80dcf33a0b937905`, certificate ok: true, test run: pass, new tests: 1
- #133 for `test:GET /api/websites/{websiteId}/sessions/weekly`, merge commit `72c75504e134b2b366d645305fa90b54432ef31f`, certificate ok: true, test run: pass, new tests: 1
- #134 for `test:GET /api/websites/{websiteId}/shares`, merge commit `f1a649211fb01f3017d1630415d54c713ec01e95`, certificate ok: true, test run: pass, new tests: 1
- #135 for `test:POST /api/websites/{websiteId}/shares`, merge commit `5ba1437633a4b8df6191b11b0008897990b3cd9b`, certificate ok: true, test run: pass, new tests: 1
- #136 for `test:GET /api/websites/{websiteId}/stats`, merge commit `94690efc63b42cd544762b05bb8de985ad6460a3`, certificate ok: true, test run: pass, new tests: 1
- #137 for `test:POST /api/websites/{websiteId}/transfer`, merge commit `6fe72329441ae048e60801076fedce4b48d92229`, certificate ok: true, test run: pass, new tests: 1
- #138 for `test:GET /api/websites/{websiteId}/utm/metrics`, merge commit `220a018a91c60e1226d1956ddee31594da420495`, certificate ok: true, test run: pass, new tests: 1
- #139 for `test:GET /api/websites/{websiteId}/values`, merge commit `1b87e887f55ec594f44e8d09bad9b3c198625d3a`, certificate ok: true, test run: pass, new tests: 1

## Sonar fix-ups (red → green)

No Sonar fix-ups this run.

## Reviews (0 approved, 0 held)

None.

## Crew workflows

- Handoffs: 0
- Resumed workflows: 0

## Provider ladder overrides

- `run-2026-12-20T16:41:38.919Z`: tiers `google:gemini-3.5-flash -> google-2:gemini-3.5-flash -> google-3:gemini-3.5-flash-lite -> claude_code:claude-sonnet-5-5`, escalation to Claude on

## Provider fallbacks (22)

- 2026-12-20T16:43:52.707Z: `google` -> `google-2` on `test:GET /api/websites/{websiteId}/event-data-pivot/date-series`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T16:53:30.754Z: `google-2` -> `google-3` on `test:GET /api/websites/{websiteId}/event-data-pivot/numeric-series`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T17:03:07.729Z: `google-3` -> `claude_code` on `test:GET /api/websites/{websiteId}/event-data-pivot/property-series`: exit 1: rate or usage limit: tirion: session sess_9bcf4411fa689ecd
- 2026-12-20T17:48:40.998Z: `google` -> `claude_code` on `test:GET /api/websites/{websiteId}/events/series`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T17:53:41.353Z: `google-2` -> `claude_code` on `test:GET /api/websites/{websiteId}/events/stats`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T18:22:07.265Z: `google-3` -> `claude_code` on `test:POST /api/websites/{websiteId}/funnels`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T18:51:35.921Z: `google` -> `claude_code` on `test:GET /api/websites/{websiteId}/funnels/{funnelId}/breakdown`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T18:57:09.373Z: `google-2` -> `claude_code` on `test:GET /api/websites/{websiteId}/funnels/{funnelId}/chart`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T19:26:02.407Z: `google-3` -> `claude_code` on `test:GET /api/websites/{websiteId}/goals/{goalId}`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T20:00:40.674Z: `google` -> `google-2` on `test:GET /api/websites/{websiteId}/goals/{goalId}/summary`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T20:00:44.199Z: `google-2` -> `claude_code` on `test:GET /api/websites/{websiteId}/goals/{goalId}/summary`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T20:42:12.868Z: `google-3` -> `claude_code` on `test:GET /api/websites/{websiteId}/pageviews`: exit 1: rate or usage limit: tirion: session sess_dec93ac4db06f4c3
- 2026-12-20T21:05:16.134Z: `google` -> `google-2` on `test:GET /api/websites/{websiteId}/replays`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T21:05:20.470Z: `google-2` -> `claude_code` on `test:GET /api/websites/{websiteId}/replays`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T22:07:40.813Z: `google` -> `google-2` on `test:POST /api/websites/{websiteId}/segments`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T22:08:10.290Z: `google-2` -> `google-3` on `test:POST /api/websites/{websiteId}/segments`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T22:19:03.695Z: `google-3` -> `claude_code` on `test:GET /api/websites/{websiteId}/segments/{segmentId}`: exit 1: rate or usage limit: tirion: session sess_1272a359df33866b
- 2026-12-20T23:11:47.551Z: `google` -> `google-2` on `test:GET /api/websites/{websiteId}/session-data/values`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-20T23:11:53.401Z: `google-2` -> `claude_code` on `test:GET /api/websites/{websiteId}/session-data/values`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-21T00:06:06.740Z: `google-3` -> `claude_code` on `test:GET /api/websites/{websiteId}/sessions/stats`: exit 1: rate or usage limit: tirion: session sess_f1e5bc46a200adfb
- 2026-12-21T00:16:06.422Z: `google` -> `google-2` on `test:GET /api/websites/{websiteId}/shares`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...
- 2026-12-21T00:16:09.912Z: `google-2` -> `claude_code` on `test:GET /api/websites/{websiteId}/shares`: exit 1: rate or usage limit: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https:/...

## Escalations: providers exhausted (0)

None.

## Escalated to Claude (3)

- 2026-12-20T22:10:58.527Z: `test:POST /api/websites/{websiteId}/segments` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/segments.spec.ts › Segments › POST /api/websites/{websiteId}/segments allows owner and team members and denies outsiders, tests/api/segments.spec.ts › Segments › POST /api/websites/{websiteId}/segments creates a segment, tests/api/segments.spec.ts › Segments › POST /api/websites/{websiteId}/segments creates a cohort, tests/api/segments.spec.ts › Segments › POST /api/websites/{websiteId}/segments validates and requires permission, tests/api/segments.spec.ts › Segments › GET /api/websites/{websiteId}/segments lists segments by type, tests/api/segments.spec.ts › Segments › GET /api/websites/{websiteId}/segments/{segmentId} returns a segment, tests/api/segments.spec.ts › Segments › POST /api/websites/{websiteId}/segments/{segmentId} updates a segment, tests/api/segments.spec.ts › Segments › GET /api/websites/{websiteId}/stats accepts a segment filter, tests/api/segments.spec.ts › Segments › DELETE /api/websites/{websiteId}/segments/{segmentId} deletes a segment
- 2026-12-20T23:22:26.214Z: `test:DELETE /api/websites/{websiteId}/sessions/{sessionId}` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/sessions.spec.ts › Sessions › DELETE /api/websites/{websiteId}/sessions/{sessionId} › DELETE /api/websites/{websiteId}/sessions/{sessionId} deletes a session
- 2026-12-20T23:58:11.662Z: `test:GET /api/websites/{websiteId}/sessions/{sessionId}/replays` from `google-3` (`gemini-3.5-flash-lite`): generated_test_failed: tests/api/sessions.spec.ts › Sessions › GET /api/websites/{websiteId}/sessions/{sessionId}/replays is limited by authorization policy, tests/api/sessions.spec.ts › Sessions › GET /api/websites/{websiteId}/sessions/{sessionId} returns a session, tests/api/sessions.spec.ts › Sessions › GET /api/websites/{websiteId}/sessions/{sessionId}/activity returns the event log, tests/api/sessions.spec.ts › Sessions › GET /api/websites/{websiteId}/sessions/{sessionId}/properties returns session data, tests/api/sessions.spec.ts › Sessions › GET /api/websites/{websiteId}/sessions/stats returns session totals, tests/api/sessions.spec.ts › Sessions › GET /api/websites/{websiteId}/sessions/weekly returns a 7x24 grid, tests/api/sessions.spec.ts › Sessions › DELETE /api/websites/{websiteId}/sessions/{sessionId} › DELETE /api/websites/{websiteId}/sessions/{sessionId} deletes a session

## Slept through cooldowns (0)

None.

## Lessons learned (75)

- test:GET /api/websites/{websiteId}/values merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- test:GET /api/websites/{websiteId}/utm/metrics merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- test:POST /api/websites/{websiteId}/transfer merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 2 prompt(s))
- test:GET /api/websites/{websiteId}/stats merged: new test in tests/api/analytics.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- test:POST /api/websites/{websiteId}/shares merged: new test in tests/api/shares.spec.ts using expect, test from ./fixtures. (injected into 0 prompt(s))
- test:GET /api/websites/{websiteId}/shares merged: new test in tests/api/shares.spec.ts using expect, test from ./fixtures. (injected into 1 prompt(s))
- test:GET /api/websites/{websiteId}/sessions/weekly merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 6 prompt(s))
- test:GET /api/websites/{websiteId}/sessions/stats merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 6 prompt(s))
- test:GET /api/websites/{websiteId}/sessions/{sessionId}/replays merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 5 prompt(s))
- test:GET /api/websites/{websiteId}/sessions/{sessionId}/properties merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/sessions/{sessionId}/activity merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/sessions/{sessionId} merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:DELETE /api/websites/{websiteId}/sessions/{sessionId} merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/sessions merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/session-data/values merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/session-data/stats merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/session-data/property-series merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/session-data/properties merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/session-data/numeric-stats merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))
- test:GET /api/websites/{websiteId}/session-data/numeric-series merged: new test in tests/api/websites.spec.ts using expect, test from ./fixtures. (injected into 3 prompt(s))

Prompts that received lessons: 74
Prompts that received a failure lesson: 0

## Chain verification

OK: 1104 events, hash chain intact
