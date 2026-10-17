---
artifact: review
schema: 1
feature: 20261012-staging-access-reliability
plan: 5
status: changes-requested
---

# Review 5: Clerk sign-in P1001 retry

Independent reviewer; no product code or staging state changed. Baseline is `90802bd` with a dirty isolated worktree; `clerkSyncHandler.js` and its unit test are untracked, while `auth-flow.test.js` is modified. The Plan 5 change is evaluated against the approved revision 3 spec and Plan 3.

**Verdict: changes requested.** The retry cannot be approved under the current spec.

- **Blocker — unsupported repair:** `plan-5-auth-db-retry.md:11-13` acknowledges that the observed `P1001` was not correlated with the staging HTTP 500, but `server/src/security/clerkSyncHandler.js:41-55` retries `syncClerkUser` on that error. This conflicts with spec D3, D6, and AC7 (`spec.md:37,40,57`) and Plan 3's explicit no-speculative-retry boundary. Remove the retry and its Plan 5-specific tests, or first obtain a spec revision supported by a correlated failure and then re-plan. A passing synthetic `P1001` test cannot establish the cause of the historical 500.
- **Test limit:** `server/tests/integration/auth-flow.test.js` injects `P1001` before its database transaction. It checks account identity and count after replay, but does not reproduce a Prisma connection failure or a lost response after a committed transaction. This is useful narrow idempotency evidence, not staging-cause evidence.

Reviewer checks: focused Clerk sync unit test, lint, build, dummy-URL Prisma validation, and `git diff --check` all passed. Build emitted the existing large-chunk advisory; diff check emitted a line-ending warning. I did not rerun the fixture-writing auth integration suite or browser/staging checks. No schema change or database migration is needed. Prior Plan 3 tracing remains separately reviewable; the historical staging 500 remains open.
