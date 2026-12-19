One route file has a proven cross-user authorization gap for three operations. Fix all three in that file.

---

The repository is Umami (Next.js + Prisma). API tests live in `tests/api/*.spec.ts`.
Use `tests/api/fixtures.ts`, `tests/api/client.ts` and `tests/api/paths.ts` and the existing identities the way the neighbouring spec files do: `admin`; `user`, who owns a website and is a team member; `viewer`, who owns nothing.
Umami answers a denied signed-in user with 401.

Policy for GET /api/websites/{websiteId}/segments/{segmentId} (resource website, action view): owner allow, collaborator allow, hostile deny.
Policy roles: owner owns the resource, collaborator is a team member, hostile is an unrelated signed-in user (`viewer` in the tests).
Before-probe evidence: hostile: HTTP 401 (expected undefined, pass); hostile-swap: HTTP 200 (expected undefined, breach); collaborator: HTTP 200 (expected undefined, pass); owner: HTTP 200 (expected undefined, pass).
`hostile-swap` is the hostile user sending its OWN websiteId or teamId in the path with the owner's child ID: the route must also check that the child belongs to the parent in the path.

Task: a cross-user authorization gap was proven for GET /api/websites/{websiteId}/segments/{segmentId}. Fix it with a minimal change.
Edit only the route file src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts and, if needed, the permission file src/permissions/website.ts.
Do not edit tests, policy.json or any locked file.

Never install packages, never use the network, and never run the Umami test suite (the worktree has no dependencies).
Do not run commands whose effect cannot be bounded statically: no `node -e`, no `$(...)`, no `eval`.
Finish with a one-paragraph summary.

---

The repository is Umami (Next.js + Prisma). API tests live in `tests/api/*.spec.ts`.
Use `tests/api/fixtures.ts`, `tests/api/client.ts` and `tests/api/paths.ts` and the existing identities the way the neighbouring spec files do: `admin`; `user`, who owns a website and is a team member; `viewer`, who owns nothing.
Umami answers a denied signed-in user with 401.

Policy for POST /api/websites/{websiteId}/segments/{segmentId} (resource website, action update): owner allow, collaborator allow, hostile deny.
Policy roles: owner owns the resource, collaborator is a team member, hostile is an unrelated signed-in user (`viewer` in the tests).
Before-probe evidence: hostile: HTTP 401 (expected undefined, pass); hostile-swap: HTTP 200 (expected undefined, breach); collaborator: HTTP 200 (expected undefined, pass); owner: HTTP 200 (expected undefined, pass).
`hostile-swap` is the hostile user sending its OWN websiteId or teamId in the path with the owner's child ID: the route must also check that the child belongs to the parent in the path.

Task: a cross-user authorization gap was proven for POST /api/websites/{websiteId}/segments/{segmentId}. Fix it with a minimal change.
Edit only the route file src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts and, if needed, the permission file src/permissions/website.ts.
Do not edit tests, policy.json or any locked file.

Never install packages, never use the network, and never run the Umami test suite (the worktree has no dependencies).
Do not run commands whose effect cannot be bounded statically: no `node -e`, no `$(...)`, no `eval`.
Finish with a one-paragraph summary.

---

The repository is Umami (Next.js + Prisma). API tests live in `tests/api/*.spec.ts`.
Use `tests/api/fixtures.ts`, `tests/api/client.ts` and `tests/api/paths.ts` and the existing identities the way the neighbouring spec files do: `admin`; `user`, who owns a website and is a team member; `viewer`, who owns nothing.
Umami answers a denied signed-in user with 401.

Policy for DELETE /api/websites/{websiteId}/segments/{segmentId} (resource website, action delete): owner allow, collaborator allow, hostile deny.
Policy roles: owner owns the resource, collaborator is a team member, hostile is an unrelated signed-in user (`viewer` in the tests).
Before-probe evidence: hostile: HTTP 401 (expected undefined, pass); hostile-swap: HTTP 200 (expected undefined, breach); collaborator: HTTP 200 (expected undefined, pass); owner: HTTP 200 (expected undefined, pass).
`hostile-swap` is the hostile user sending its OWN websiteId or teamId in the path with the owner's child ID: the route must also check that the child belongs to the parent in the path.

Task: a cross-user authorization gap was proven for DELETE /api/websites/{websiteId}/segments/{segmentId}. Fix it with a minimal change.
Edit only the route file src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts and, if needed, the permission file src/permissions/website.ts.
Do not edit tests, policy.json or any locked file.

Never install packages, never use the network, and never run the Umami test suite (the worktree has no dependencies).
Do not run commands whose effect cannot be bounded statically: no `node -e`, no `$(...)`, no `eval`.
Finish with a one-paragraph summary.