---
artifact: implementation
schema: 1
feature: 20261012-staging-access-reliability
plan: 5
status: cancelled
---

# Bounded sign-in recovery

`clerkSyncHandler.js` retries local account sync once after a Prisma `P1001` connection error in sign-in mode. Clerk lookup, sign-up, other errors, role mapping, and MFA are unchanged. A second failure keeps the existing error response.

Focused tests passed, including recovered and repeated `P1001`, unrelated errors, and sign-up without retry. The auth integration suite passed against a uniquely named local database after 42 migrations; its Doctor test preserved account ID, role, MFA state, and one account row. The temporary database was dropped and verified absent. A separate 20-request local sign-in concurrency probe passed 20/20 with one account row, then its temporary database was removed.

Lint, build, schema validation, skill sync, SDD doctor, and diff check passed. Build emitted its existing chunk-size advisory. No migration is needed. No staging sign-in, nonlocal database write, commit, push, or deployment occurred. The earlier staging HTTP 500 remains unattributed; this change addresses only the observed `P1001` failure class.
