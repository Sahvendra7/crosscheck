The repository is Umami (Next.js + Prisma). API tests live in `tests/api/*.spec.ts`.
Use `tests/api/fixtures.ts`, `tests/api/client.ts` and `tests/api/paths.ts` and the existing identities the way the neighbouring spec files do: `admin`; `user`, who owns a website and is a team member; `viewer`, who owns nothing.
Umami answers a denied signed-in user with 401.

Policy for POST /api/websites/{websiteId} (resource website, action update): owner allow, collaborator allow, hostile deny.
Policy roles: owner owns the resource, collaborator is a team member, hostile is an unrelated signed-in user (`viewer` in the tests).
Before-probe evidence: hostile: HTTP 401 (expected deny, pass); view-only: HTTP 200 (expected deny, breach: view_only_allowed); collaborator: HTTP 200 (expected allow, pass); owner: HTTP 200 (expected allow, pass).
`view-only` is a user with a manager role in the team whose GLOBAL role is `view-only`: neither a team role nor ownership may grant that user a write.

Task: a cross-user authorization gap was proven for POST /api/websites/{websiteId}. Fix it with a minimal change.
Edit only the route file src/app/api/websites/[websiteId]/route.ts, its sibling unit test src/app/api/websites/[websiteId]/route.test.ts and, if needed, the permission file src/permissions/website.ts.
If your change adds 20 or more lines under src/, also add or update the Vitest unit test next to the route file (`route.test.ts` in the same folder), written like the existing `src/app/api/**/route.test.ts` files (same mocking of `@/queries/prisma`, `@/permissions` and `parseRequest`), so the new lines are covered. Do not run it.
Do not edit any other test, policy.json or any locked file.

Never install packages, never use the network, and never run the Umami test suite (the worktree has no dependencies).
Do not run commands whose effect cannot be bounded statically: no `node -e`, no `$(...)`, no `eval`.
Finish with a one-paragraph summary.