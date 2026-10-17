---
artifact: plan
schema: 1
feature: 20261012-staging-access-reliability
revision: 1
status: cancelled
---

# Plan 5: bounded sign-in recovery for Prisma P1001

Cancelled after independent review: P1001 was not correlated to the staging 500. The speculative retry and its tests were removed; Plan 3 remains the active sign-in investigation.

The staging trial recorded Prisma P1001 but did not correlate it to the HTTP 500. The user requested a code fix. This plan addresses that observed failure class without claiming it caused the earlier 500.

- In Clerk sync, retry `syncClerkUser` once only for a `P1001` failure in `sign-in` mode. Keep Clerk validation, account role, MFA checks, and the final error contract unchanged. Do not retry sign-up, Clerk lookup, or other errors.
- Add focused tests for one recovered P1001, a second P1001, non-P1001 failure, and sign-up. Confirm an existing Doctor keeps the same account and MFA result.
- Run focused tests, lint, build, schema validation, and independent review. No hosted request, database migration, commit, push, or deployment in this plan. The historical staging 500 remains open until a correlated recurrence is captured.
