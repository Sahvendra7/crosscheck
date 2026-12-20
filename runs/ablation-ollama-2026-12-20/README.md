# $0 local-model ablation: Ollama `qwen3.5:9b` as the only tier (2026-12-20)

**Command** (CrossCheck at `b7f17c0`, which added `--tiers`, `--no-escalate` and the 2x soak):

```bash
crosscheck run --tiers ollama:qwen3.5:9b --no-escalate --db .crosscheck/ablation-ollama-2026-12-20/run.db ... --stop-at <now + 1h>
```

**Setup:**

- 5 queued units: the `goals` routes of `Sahvendra7/umami`, queued with `survey --only`.
- The TEST_RUN sandbox, the 2x soak, the Sonar gate and the merge contract were all unchanged.
- No cloud model was called: the only tier was local, and escalation to Claude was off.

**Window:** 12:08:17Z to 13:27:00Z. `stopAt` (13:08Z) blocks new units, so the unit in progress was allowed to finish.

**Result:**

| Unit | Outcome |
|---|---|
| `test:GET /api/websites/{websiteId}/goals` | **Merged**, PR #69 ([Sahvendra7/umami#69](https://github.com/Sahvendra7/umami/pull/69)). The new Playwright test passed the 2x soak, and Sonar was OK on the exact head. The PR body has the Attack Replay Card. |
| `test:POST /api/websites/{websiteId}/goals` | **Failed**, timeout: Tirion was cancelled after 30 min, 53 tool calls, about 1.69M input tokens, $0.00. |
| `test:DELETE /api/websites/{websiteId}/goals/{goalId}` | **Failed**, `permission_fail`: under `fail-on-ask` the model asked for a permission that the headless run denies. |
| `test:GET /api/websites/{websiteId}/goals/{goalId}`, `test:POST /api/websites/{websiteId}/goals/{goalId}` | Not reached: the window ended. |

**Summary:**

- Solved cleanly: 1 of 3 attempted (33%).
- Blocked: 2. One timed out and one was a permission failure.
- No unit was blocked by TEST_RUN.
- Escalated: 0, by design (`--no-escalate`).
- `verify`: ok. The chain checked 36 events, with 0 duplicate PRs, 0 duplicate merges and 0 uncertified merges.

**Comparison with the cloud ladder.** The same kind of units on the default ladder (Copilot gpt-4.1, then Claude Sonnet) passed their first TEST_RUN in 54 of 59 recalled units (92%), at about 7.5 min per unit including the Sonar wait (52 units in 6.6 h overnight). See `docs/EVALS.md` and `runs/overnight-2026-12-19/`.

**What this shows:**

- A $0 local model can run the full pipeline end to end, through the same safety gates, and land a merged, proven PR.
- It is slow: one unit per roughly 25 to 30 minutes on this machine.
- It is not reliable enough to be the only tier.
- The gates did their job. Nothing unproven was opened or merged; both failures stopped before any PR.

Files: `verify.json`, `report.md`, `report.html`, `run.log`.
