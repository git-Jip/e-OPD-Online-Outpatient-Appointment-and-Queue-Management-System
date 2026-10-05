---
artifact: implementation
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: approved
risk: high-risk
---

# Implementation 7: Restore patients when bills become payable

- Plan: `plan-7-bill-restoration.md`
- Part: implemented; final full check and independent review passed
- Date: 2026-10-05
- Spec revision: 5
- Plan approval: user, 2026-10-03

## Summary

The bill writers that create a posted `UNPAID` payment take the shared patient lock and restore an archived patient in the same transaction. This includes secretary consultation and medical-request posting, a posted `REJECTED` bill becoming `UNPAID`, and reachable checkout, QR, and cash-choice transitions. Draft `UNPAID` and still-`REJECTED` bills do not themselves trigger restoration.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/staffOperationsService.js` | Restore before posted-unpaid consultation and medical-request writes. |
| `server/src/services/paymentService.js` | Restore for QR, hosted-checkout, and cash transitions that set a posted bill to `UNPAID`. |
| `server/tests/integration/patient-directory-active-visit-flow.test.js`, `server/tests/integration/patient-directory-restore-flow.test.js` | Cover posted bills, rejected-to-unpaid transitions, one automatic audit, and failed-audit rollback. |

## Deviations from the plan

- The related payment feature changed checkout and payment writers after this archive plan; the archive restoration hooks were retained in those final paths. Plan 8 owns the concurrent archive/posting matrix.

## Checks (actually run)

| Command | Result |
| --- | --- |
| Final `npm run check` chain | Coordinating agent ran it on 2026-10-05 after the backup-download fix; exit 0 for lint, build, db:validate, all server suites, and Playwright 8 passed. |
| `npm --prefix server run test:payment-qr` | Passed, exit 0, observed separately after the concurrent checkout fix. |
| `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test:e2e` | Coordinating agent reported exit 0 for the first three and 8 browser smoke tests passed in this branch on 2026-10-05. |

No previous-commit failure was proved. No migration is needed for this archive plan; the separate payment feature owns its checkout-history migration.

## Manual checks

- Done: inspected posted/unposted bill writers and focused archive assertions.
- Not done: signed-in secretary/patient directory interaction and real gateway payment; protected UI and PayMongo remain unverified.

## Notes for the reviewer

- Verify every path producing `isPosted: true` and `status: "UNPAID"` keeps restore, bill write, and audit atomic. `consultationBillingService.js` and the medical-request draft writers were inspected; their `UNPAID` records are unposted. The focused test injects a restore-audit failure and checks that posting rolls back.
- Expert skills: none beyond the SDD workflow specified by this plan.

## Outcome metrics

- Lead time: not measured. Spec changes after implementation began: none observed. Review rounds: one independent pass in `review-7-bill-restoration.md`. Automated acceptance: AC15 has focused integration coverage. Escaped defects: none identified in local review; protected UI and live gateway remain unverified.
