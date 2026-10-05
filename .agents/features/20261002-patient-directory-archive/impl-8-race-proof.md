---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: approved
risk: high-risk
---

# Implementation 8: Archive race proof

- Plan: `plan-8-race-proof.md`
- Part: all phases; final full check and independent review passed
- Date: 2026-10-05
- Spec revision: 5
- Plan approval: user, 2026-10-03

## Summary

A new local PostgreSQL integration suite forces both commit orders for archive versus check-in, queue assignment, walk-in queue entry, and posting an unpaid bill. It uses explicit locks and barriers, then verifies the activity-first archive conflict or the archive-first automatic restore, the audit count, and the final active-work invariant. The existing active-visit suite separately forces a stale Serializable check-in snapshot and asserts a retry.

## Files changed

| File | Change |
| --- | --- |
| `server/tests/integration/patient-directory-race-flow.test.js` | Eight lock-interleaving cases with state and audit assertions. |
| `server/tests/integration/staff-flow.test.js` | Keep one legitimate waiting queue entry during the PAUSED assertion, then remove it, so clinic-end auto-closure cannot depend on wall-clock time. |
| `server/package.json` | Add `test:directory-race`. |
| `package.json` | Include the race suite in the standard test chain. |

## Deviations from the plan

- No production code change was required by the eight new cases.
- No behavior deviation. The plan's PAUSED fixture repair is test-only; it leaves production queue-closing logic unchanged.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `node --check server/tests/integration/patient-directory-race-flow.test.js` | Passed. |
| `npx eslint server/tests/integration/patient-directory-race-flow.test.js` | Passed, exit 0. |
| `npx eslint server/tests/integration/staff-flow.test.js server/tests/integration/patient-directory-race-flow.test.js` | Passed, exit 0 after the fixture repair. |
| `npx tsx tests/run-integration-test.js tests/integration/patient-directory-race-flow.test.js` (from `server`) | Passed, exit 0; all eight cases. |
| `npm --prefix server run test:directory-race` | Passed, exit 0; all eight cases. |
| `npm --prefix server run test:staff` | Passed, exit 0 after the PAUSED fixture repair. |
| `git -c core.autocrlf=false diff --check -- package.json server/package.json server/tests/integration/staff-flow.test.js` | Passed, exit 0. |
| Final `npm run check` chain | Coordinating agent ran it on 2026-10-05 after the fixture repair and backup-download fix; exit 0 for lint, build, db:validate, all server suites, and Playwright 8 passed. |

The integration runner emitted a `pg` client-query deprecation warning; it did not fail the test.

## Manual checks

- Done: none; interleaving proof is automated against the configured local PostgreSQL database.
- Not done: protected archive UI and Clerk reverification, which require an interactive signed-in session.

## Notes for the reviewer

- Activity-first cases hold the patient User row lock until the competing archive is observed waiting on it. Archive-first cases hold a pre-existing restored Archive row, wait until the archiver owns the User row lock, then start activity before releasing the Archive row. This forces both orders without relying on timing sleeps for the winning order.
- The new cases call the shared restore/check-in/queue functions and use direct database writes for the walk-in appointment and bill after taking the same production restore lock. Existing `patient-directory-active-visit-flow.test.js` exercises the real walk-in and bill endpoints sequentially and the stale Serializable retry.
- The test-only change needs no Prisma schema or migration because it adds no persisted field or status.
- Expert skills: none beyond the SDD workflow; the feature's plan lists no additional skill.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: one independent pass in `review-8-race-proof.md`.
- Automated acceptance coverage: AC16, both commit orders for four transition types; stale snapshot covered by the existing active-visit suite pending full-chain rerun.
- Escaped defects: none identified in local review; protected UI and Clerk MFA remain unverified.
