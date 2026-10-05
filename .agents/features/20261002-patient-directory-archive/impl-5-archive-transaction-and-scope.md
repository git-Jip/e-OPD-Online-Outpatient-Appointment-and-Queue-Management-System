---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 5: Archive transaction, audit, and secretary scope

- Plan: `plan-5-archive-transaction-and-scope.md`
- Part: all
- Date: 2026-10-03
- Spec revision: 5
- Plan approval: user, 2026-10-03

## Summary

Patient archive and manual restore now take the patient's User row lock and put the required audit insert inside the archive transaction. Archive also makes a value-preserving User update to invalidate an older serializable visit snapshot. Doctor secretary archive and restore now require a completed appointment under the assigned doctor; OPD staff remain hospital-wide. Administrator USER archive and restore audits now commit with their account/archive changes.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/patientArchiveService.js` | Shared patient lock, archive marker, scoped secretary check, transaction-owned archive/restore audits. |
| `server/src/controllers/doctorModuleController.js` | Pass server-selected secretary scope for archive and restore. |
| `server/src/services/adminService.js` | Move USER archive/restore audit writes into their existing transactions. |
| `server/tests/integration/patient-directory-atomicity-flow.test.js` | New audit-failure rollback, account-preservation, in/out-of-doctor scope, staff access, and REJECTED bill cases. |
| `server/package.json`, `package.json` | Include the focused suite in the full local test chain. |

## Deviations from the plan

- None. The archive's other activity/posting callers remain for plans 6-7, and the two-order concurrency proof remains for plan 8. This plan alone does not claim the archive race is closed.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm --prefix server run test:directory-archive` | Passed after code changes. |
| `npm --prefix server run test:directory-atomic` | Passed after the cross-doctor fixture addition; failed audit writes rolled back all four state changes. |
| `npm run check` | Passed, exit 0 before the final cross-doctor test fixture addition: lint, build, Prisma validation, all server suites, and 8/8 browser smoke tests. Build emitted the existing >500 kB chunk warning; Clerk logged a transient fetch error without test failure. |
| `npm run lint` | Passed again after the final fixture addition. |
| `git -c core.autocrlf=false diff --check -- ...` | Passed for touched tracked files. |

Review 5 round 1 requested a committed-state preservation assertion (F1). I added a complete before/after comparison of the User (including `updatedAt`), Patient, appointment, queue, and posted REJECTED payment rows around a successful archive. The separate failed-audit rollback comparison remains. After that test-only fix, `npm --prefix server run test:directory-atomic` and `npm run lint` both passed. The independent reviewer also ran the full `npm run check` before this fix and reported exit 0, including 8/8 browser smoke tests. The full chain has not been rerun after the test-only fix.

The first sandboxed archive test attempt failed with database `EACCES` before assertions. Retrying against the configured local test database with approved access passed; this was an environment access issue, not an application test result.

## Manual checks

- Done: none beyond the automated HTTP and browser smoke checks.
- Not done: signed-in archive UI and real Clerk reverification, which require a configured interactive session; see `manual-verification.md`.

## Notes for the reviewer

- Verify the value-preserving raw `User` update actually creates the required row version on this PostgreSQL configuration and leaves every account field unchanged. Plan 8 will force the stale-snapshot interleaving.
- The test forces audit failure with an IP address longer than the database column permits, leaving production validation unchanged.
- Current `git diff` includes earlier uncommitted work; compare Plan 5 changes with this report and the pre-existing staged/unstaged state rather than attributing the entire service file to this plan.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 1 changes-requested; focused F1 test fix ready for re-review.
- Automated acceptance coverage: AC12, AC17, AC19-AC21 and AC1 account preservation; AC16 belongs to plan 8.
- Escaped defects: unknown pending independent review.
