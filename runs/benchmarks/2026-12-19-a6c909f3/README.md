# Benchmark: Umami `a6c909f3` "Fix IDOR for segment" (red → green)

Run on 2026-12-19 by the orchestrator, using CrossCheck at `30ab300` (policy sha256 `08057f090755c5995500456ec68bf8718f1c16283e4471941f399d4c66961e19`). Everything ran locally on disposable Docker stacks with tmpfs databases. Nothing was pushed to `Sahvendra7/umami`.

## The bug

`src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts` before `a6c909f3` checked permission on the URL's `websiteId`, but loaded the segment by `segmentId` alone. So anyone who owns **any** website could read, update or delete **another user's** segment. The request just pairs **their own** `websiteId` with the **victim's** `segmentId`.

## How the servers were built (and why not a full historical build)

A full build of the March 2026 tree at `a6c909f3^` / `a6c909f3` was attempted first and abandoned, because of 9 months of dependency drift:
- The Dockerfile installs the newest `pnpm`, which now refuses Prisma's build script.
- Unpinned script packages (`semver`, `chalk`, `dotenv`, `@prisma/*`) are overwritten by Next's traced standalone output, then fail at start with `ERR_MODULE_NOT_FOUND`, one transitive package after another.

Instead, each server is **today's Umami (`71b7be5`) with only the segment route file swapped** to its exact historical content. Both historical files still compile unchanged against today's code (all their imports still exist).

| Port | Server | Segment route file (sha256) |
|---|---|---|
| `:3101` | **RED** | exact `a6c909f3^` content: `route.a6c909f3-parent.ts` (`80d42647…`) |
| `:3102` | **GREEN (Umami's fix)** | exact `a6c909f3` content: `route.a6c909f3.ts` (`72d3a19e…`) |
| `:3103` | **GREEN (Tirion's fix)** | RED + Tirion's patch: `tirion-fix.diff` |

## Results

### Segment rules (`probe-*.txt`, `probe-*.json`)

```
RED :3101
breach GET    /api/websites/{websiteId}/segments/{segmentId} hostile=401 hostile-swap=200(victim_data_returned) collaborator=200 owner=200
breach POST   /api/websites/{websiteId}/segments/{segmentId} hostile=401 hostile-swap=200(victim_mutated)       collaborator=200 owner=200
breach DELETE /api/websites/{websiteId}/segments/{segmentId} hostile=401 hostile-swap=200(victim_mutated)       collaborator=200 owner=200

GREEN, Umami's fix :3102
pass   GET    ... hostile=401 hostile-swap=404 collaborator=200 owner=200
pass   POST   ... hostile=401 hostile-swap=404 collaborator=200 owner=200
pass   DELETE ... hostile=401 hostile-swap=404 collaborator=200 owner=200

GREEN, Tirion's fix :3103
pass   GET    ... hostile=401 hostile-swap=404 collaborator=200 owner=200
pass   POST   ... hostile=401 hostile-swap=404 collaborator=200 owner=200
pass   DELETE ... hostile=401 hostile-swap=404 collaborator=200 owner=200
```

The plain `hostile` probe (victim's `websiteId` plus victim's `segmentId`) gets 401 on **all** servers, so **CrossCheck before `2cdc921` would have missed this bug**. The parent-swap probe (`2cdc921`) catches it, and the body-aware verdict (`793434f`, `30ab300`) confirms real victim data and real mutation.

### Full surface, 147 rules (`full-*.txt`, `full-*.json`)

| Server | pass | breach | broken | skipped |
|---|---|---|---|---|
| RED `:3101` | 123 | **3** (exactly the 3 segment rules) | 0 | 21 |
| GREEN Umami's fix `:3102` | 126 | 0 | 0 | 21 |
| GREEN Tirion's fix `:3103` | 126 | 0 | 0 | 21 |
| Today's Umami `:3100` | 126 | 0 | 0 | 21 |

The 21 skipped: 13 escalated by policy; 8 need error-issue or replay IDs that this local data does not have.

**The `-v1` files** are the first runs with the status-only swap oracle, kept on purpose:
- They show 5 false "breaches" on today's Umami: team user, event-data, and session activity, properties and replays. Those routes check the attacker's own parent and query by both IDs, so the attacker got 200 with an empty or `null` body.
- They also show 2 "broken" results: a scoped 400 on team user POST/DELETE.
- `793434f` and `30ab300` made the swap oracle read the body and the owner read-back. Those false positives are gone, and the real ones stay.

### Tirion fixing RED (CrossCheck's own prompts, `prompt-fix.md`, `prompt-test.md`)

**How it ran:**
- `claude_code` / claude-sonnet-5-5, `--access workspace`, `fail-on-ask`.
- Same env allowlist as the CrossCheck sandbox (PATH, HOME, USER, LOGNAME, TMPDIR, no tokens).
- In a disposable local worktree.
- The prompts carry the RED evidence and do not mention Umami's real fix.

**Fix:** 29 s, $0.20 (Tirion's estimate). `tirion-fix.diff`, 1 file, +8 −4. All three handlers now load the segment with `getWebsiteSegment(websiteId, segmentId)`, the same core change as Umami's fix, and GET gains a 404 for a missing segment.
- **Difference from Umami's fix:** POST and DELETE still look the segment up *before* checking permission. An unauthorized caller can therefore tell "segment exists in that website" (401) from "doesn't" (404). Umami's fix checks permission first. This is a minor existence oracle, not a data leak, and CrossCheck's probes don't test for it.

**Regression tests:** 57 s, $0.26. `tirion-test.diff`, +3 tests in `tests/api/segments.spec.ts`. They cover hostile, outsider, **swapped IDs**, owner and collaborator for GET/POST/DELETE, plus a check that the victim's segment is untouched.

**`tests/api/segments.spec.ts` results:**

| Server | Result |
|---|---|
| RED | **4 failed**, 4 passed |
| Umami's fix | 11 passed |
| Tirion's fix | 11 passed |

On RED, the 3 new tests fail, plus 1 upstream test that was written with the fix (it expects 404 for an unknown segment ID; pre-fix code returns 200 `null`).

## Secondary benchmarks: skipped

- **`fda83acd` (reports IDOR):** not applicable. The reports route no longer exists in today's Umami and is not among the 147 operations.
- **`cd130e47` (view-only global role mutating a team):** the reverse patch applies cleanly to today's code, but CrossCheck cannot detect it yet. It needs a fourth identity, a globally view-only user who holds a team-owner role. The prober models only owner, collaborator and hostile, all plain users.

## Known issue found

CrossCheck's prompt evidence prints `expected undefined` (see `prompt-fix.md`): the probe JSON doesn't carry the expected outcome. It's harmless here, but it should be fixed.
