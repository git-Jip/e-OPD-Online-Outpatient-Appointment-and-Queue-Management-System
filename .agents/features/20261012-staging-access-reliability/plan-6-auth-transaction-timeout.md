---
artifact: plan
schema: 1
feature: 20261012-staging-access-reliability
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 6: Remove the reproduced Clerk sync transaction timeout

- Feature: `spec.md` revision 4; implements D7 and AC11.
- Approved by: user, 2026-10-13, for a code-first atomic batch transaction and local checks before another preflight.
- Depends on: reviewed Plan 3 auth-sync correlation.
- Estimate: under 100 lines of product and test diff.

## Evidence

- `server/src/services/authService.js:445-466` runs three sequential writes inside an interactive transaction on every Clerk sign-in.
- Installed Prisma runtime types give interactive transactions a default five-second timeout; a disposable in-memory reproduction returned `P2028` after about 5.5 seconds.
- The same 5.5-second delay succeeded with Prisma's array transaction, and a failed second operation rolled back the first in the disposable reproduction.
- `impl-2-error-diagnosis.md` records one hosted 500 at 5,662 ms without a correlated error code. Timing alone does not prove it was `P2028`.

## Implementation

1. Replace only the three-write interactive callback in Clerk account sync with one ordered Prisma array transaction. Keep token deletion, session deletion, account update, and `P2002` mapping unchanged.
2. Add a focused regression for the Doctor result and legacy-token/session invalidation using a disposable local database. Keep the existing error trace and MFA checks unchanged.
3. Reproduce the interactive timeout and batch success with a disposable in-memory Prisma adapter; run focused auth tests, lint, build, schema validation, and independent review. Do not start another hosted preflight in this plan.

## Acceptance and stop points

- AC11: successful Doctor sign-in retains its account ID/role, revokes legacy artifacts atomically, and no longer uses the five-second interactive callback.
- Preserve Clerk, MFA, role, and error-response contracts. No schema, dependency, or staging data change.
- If batch execution fails or atomicity cannot be proven, revert this code change and report the defect open.
- The historical hosted 500 stays unresolved pending a later correlated staging observation; no generic retry or timeout increase.

## Expert skills

- `investigate-first`: separate the reproduced local mechanism from the uncorrelated hosted error.
- `surgical-patch`: keep the auth edit narrow and prove surrounding behavior.
