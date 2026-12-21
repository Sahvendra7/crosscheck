# Benchmark: Umami `f8b51b1d8` and `cd130e47c` (globally view-only users could still write)

Run on 2026-12-21, locally, on disposable Docker stacks. Nothing was pushed.

**The bugs:** Umami checked a user's team role or ownership without their global role, so a user downgraded to `view-only` could still change and delete team objects.

**The servers:** Umami `71b7be5` with both fixes reversed (`umami-fixes-reversed.patch`), today's Umami, and the reversed version plus Tirion's fix. Both bugs are in the one RED server, so its breaches are not split per bug.

| Server | Probe | pass | breach | skipped |
|---|---|---:|---:|---:|
| RED | old matrix, no view-only identity | 126 | **0 (missed)** | 21 |
| RED | with the view-only identity (session 44) | 103 | **23** | 21 |
| Umami `71b7be5` | with the view-only identity | 126 | 0 | 21 |
| RED + Tirion's fix for one rule | with the view-only identity | 115 | 11 | 21 |

- CrossCheck **missed** these bugs until the view-only identity was added, and that identity was added because of these two fixes. This shows the class is now covered; it is not a blind detection.
- Tirion got the evidence for one rule, `POST /api/websites/{websiteId}` (`prompt-fix.md`), in a copy with no git history and with Umami's tests for these fixes removed. In 32 s it added the global-role check to `canUpdateWebsite`. A similar guard still existed in another function in `src/permissions/team.ts`, so the pattern was visible in the code.
- That one fix cleared 12 of the 23 breaches. The other 11 remain (listed in `full-3105.txt`) because it changed only `canUpdateWebsite`; they would need their own fix units.
- `DELETE /api/teams/{teamId}` is a weak probe: a team manager cannot delete a team anyway.
