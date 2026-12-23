# Shift #4, 22–23 December 2026

98 pull requests merged on the fork, 2 jobs failed, 31 were still queued at the stop time.

| File | What it is |
|---|---|
| [`morning-report.md`](./morning-report.md), [`morning-report.html`](./morning-report.html) | The report the crew leaves. The HTML file needs no network and no script |
| [`run.jsonl`](./run.jsonl) | The hash-chained ledger, 2,370 events |
| [`verify.json`](./verify.json) | What `crosscheck verify` says about it |
| [`run.log`](./run.log) | The console log |
| [`run.omega-traces.json`](./run.omega-traces.json) | 7,625 Omega trace events from the unit workflows and the Reviewer |

```bash
node dist/cli.js verify --ledger runs/overnight-4-2026-12-22/run.jsonl
```

- The crew first started at 19:22:27 UTC. We stopped it 21 minutes later, before any merge, to change the model order, and restarted it at 19:43:26. It then ran 9 h 42 m without a stop. The report counts from the first start, so it says 10 h 3 m.
- The report's "1 run started but never finished" is that manual stop.
- The two failures: one test Tirion wrote failed its own run, and one job got no usable result from the model. Neither opened a pull request.
