---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: approved
risk: high-risk
---

# Implementation 6: Restore patients when visits become active

- Plan: `plan-6-active-visit-restoration.md`
- Part: implemented; final full check and independent review passed
- Date: 2026-10-05
- Spec revision: 5
- Plan approval: user, 2026-10-03

## Summary

Appointment booking, walk-in registration, check-in, and queue transitions use the shared patient lock and transaction-owned automatic restore. An archived patient becomes visible again when new active work starts, with one restore audit in the same transaction. Serializable visit paths retry a stale snapshot after archive changes.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/appointmentService.js`, `server/src/services/walkInService.js` | Restore under the shared lock during booking and walk-in creation. |
| `server/src/services/appointmentCheckInService.js` | Shared check-in transition restores before active status writes. |
| `server/src/services/doctorModuleService.js`, `server/src/services/staffService.js` | Cover doctor, secretary, OPD staff, and bulk queue transitions. |
| `server/tests/integration/patient-directory-active-visit-flow.test.js`, `server/tests/unit/appointment-check-in-service.test.js` | Exercise bulk queue, recall, stale-snapshot check-in, and transaction-owned restore. |

## Deviations from the plan

- None identified in the inspected active-transition paths. Plan 8 separately owns the full two-order archive race proof.

## Checks (actually run)

| Command | Result |
| --- | --- |
| Final `npm run check` chain | Coordinating agent ran it on 2026-10-05 after the backup-download fix; exit 0 for lint, build, db:validate, all server suites, and Playwright 8 passed. |
| `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test:e2e` | Coordinating agent reported exit 0 for the first three and 8 browser smoke tests passed in this branch on 2026-10-05. |

No previous-commit failure was proved. No schema migration is needed for this plan: it uses the existing Patient, Archive, User, appointment, and queue fields.

## Manual checks

- Done: inspected active-transition callers and focused archive assertions.
- Not done: signed-in directory and Clerk MFA interaction; see `manual-verification.md`.

## Notes for the reviewer

- Check lock order and the absence of automatic restore on terminal-only transitions. `queueService.js` was inspected but did not need a direct edit. The focused test covers a stale serializable check-in after archive commits; Plan 8 supplies the full interleaving matrix.
- Expert skills: none beyond the SDD workflow specified by this plan.

## Outcome metrics

- Lead time: not measured. Spec changes after implementation began: none observed. Review rounds: one independent pass in `review-6-active-visit-restoration.md`. Automated acceptance: AC10 has focused integration coverage. Escaped defects: none identified in local review; protected UI remains unverified.
