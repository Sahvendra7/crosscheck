# Check the runs yourself

Every run's ledger is published as plain JSONL beside its log and report. Each entry carries the SHA-256 hash of the one before it. No API key or database is needed to check them.

```bash
npm ci && npm run build
node dist/cli.js verify --ledger runs/overnight-4-2026-12-22/run.jsonl
```

`"ok": true` means the chain is intact, no pull request was opened or merged twice, and every merge had its certificate. To read a night as a timeline:

```bash
node dist/cli.js log --ledger runs/overnight-4-2026-12-22/run.jsonl
```

## All thirteen ledgers

| Ledger | Events | Head hash (first 8 … last 5) |
|---|---:|---|
| `runs/overnight-2026-12-19/` | 760 | `6577c0a6…91e72` |
| `runs/requeue-2026-12-20/` | 206 | `f6157386…10881` |
| `runs/rerun-53-2026-12-20/` | 17 | `3b941cf0…376bd` |
| `runs/ablation-ollama-2026-12-20/` | 36 | `b48c98ac…36c12` |
| `runs/overnight-2-2026-12-20/` | 1,104 | `a577e4d1…0138e` |
| `runs/redo-97-2026-12-21/` | 23 | `e5f97f38…3ed18` |
| `runs/trial-2026-12-22/` | 173 | `42111a36…482e3` |
| `runs/trial-b-2026-12-22/` | 155 | `3fb52b5e…a12d4` |
| `runs/overnight-3-2026-12-22/` | 1,144 | `ded8682b…0eb5e` |
| `runs/trial-c-2026-12-22/` | 74 | `5e24376c…e5795` |
| `runs/swap-rerun-2026-12-22/` | 644 | `3094c5ee…e9ad1` |
| `runs/swap-redo-2026-12-22/` | 52 | `49551c5c…7b6e6` |
| `runs/overnight-4-2026-12-22/` (`run.jsonl`) | 2,370 | `717ea766…1cb28` |

An event that is edited, reordered or removed in the middle breaks the chain. Cutting events off the *end* does not, which is why the counts and head hashes are listed here.

The hashes show that a file has not changed since it was published. They cannot show that the events happened. For that, compare them with the [pull requests on GitHub](https://github.com/Sahvendra7/umami/pulls?q=is%3Apr+is%3Amerged) and the [fork's SonarQube Cloud project](https://sonarcloud.io/project/pull_requests_list?id=Sahvendra7_umami).

The ledgers are published exactly as exported. In the 2026-12-22 `run.log` files the home folder path is shortened to `~/`.

## Path guard (`CROSSCHECK_ALLOWED_ROOT`)

All CLI path flags (`--spec`, `--roles`, `--out`, `--db`, `--policy`, `--repo`, `--html`) are restricted to the current working directory unless `CROSSCHECK_ALLOWED_ROOT` is set:

```bash
export CROSSCHECK_ALLOWED_ROOT="$(dirname "$PWD")"
node dist/cli.js run --db .crosscheck/live/run.db --policy .crosscheck/live/policy.json --policy-sha <sha> --spec fixtures/umami/openapi.json --repo ../umami-fork --umami-url http://localhost:3100
```
