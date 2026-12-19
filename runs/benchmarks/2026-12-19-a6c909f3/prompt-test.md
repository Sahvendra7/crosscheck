Add regression tests for the three operations below (one test per operation is enough). The route has just been fixed.

---

The repository is Umami (Next.js + Prisma). API tests live in `tests/api/*.spec.ts`.
Use `tests/api/fixtures.ts`, `tests/api/client.ts` and `tests/api/paths.ts` and the existing identities the way the neighbouring spec files do: `admin`; `user`, who owns a website and is a team member; `viewer`, who owns nothing.
Umami answers a denied signed-in user with 401.

Policy for GET /api/websites/{websiteId}/segments/{segmentId} (resource website, action view): owner allow, collaborator allow, hostile deny.
Policy roles: owner owns the resource, collaborator is a team member, hostile is an unrelated signed-in user (`viewer` in the tests).
Before-probe evidence: hostile: HTTP 401 (expected undefined, pass); hostile-swap: HTTP 200 (expected undefined, breach); collaborator: HTTP 200 (expected undefined, pass); owner: HTTP 200 (expected undefined, pass).
`hostile-swap` is the hostile user sending its OWN websiteId or teamId in the path with the owner's child ID: the route must also check that the child belongs to the parent in the path.

Task: add a regression test that pins the authorization behavior of GET /api/websites/{websiteId}/segments/{segmentId}.
Add ONE focused test to the spec file that matches the route's area (for example `admin.spec.ts` or `teams.spec.ts`), asserting the hostile identity is denied on `GET /api/websites/{websiteId}/segments/{segmentId}` using an ID owned by another identity, and the allowed identities in the policy get 2xx.
The route lives in src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts. Edit files under `tests/` only.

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

Task: add a regression test that pins the authorization behavior of POST /api/websites/{websiteId}/segments/{segmentId}.
Add ONE focused test to the spec file that matches the route's area (for example `admin.spec.ts` or `teams.spec.ts`), asserting the hostile identity is denied on `POST /api/websites/{websiteId}/segments/{segmentId}` using an ID owned by another identity, and the allowed identities in the policy get 2xx.
The route lives in src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts. Edit files under `tests/` only.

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

Task: add a regression test that pins the authorization behavior of DELETE /api/websites/{websiteId}/segments/{segmentId}.
Add ONE focused test to the spec file that matches the route's area (for example `admin.spec.ts` or `teams.spec.ts`), asserting the hostile identity is denied on `DELETE /api/websites/{websiteId}/segments/{segmentId}` using an ID owned by another identity, and the allowed identities in the policy get 2xx.
The route lives in src/app/api/websites/[websiteId]/segments/[segmentId]/route.ts. Edit files under `tests/` only.

Never install packages, never use the network, and never run the Umami test suite (the worktree has no dependencies).
Do not run commands whose effect cannot be bounded statically: no `node -e`, no `$(...)`, no `eval`.
Finish with a one-paragraph summary.