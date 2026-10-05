---
artifact: implementation
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: approved
risk: high-risk
---

# Implementation 2: Exact checkout charge and conflict handling

- Plan: `plan-2-checkout-lifecycle.md`
- Part: implementation complete; independent review and full check passed
- Date: 2026-10-05
- Spec revision: 2
- Plan approval: user, 2026-10-03

## Summary

Hosted checkout sends one positive PHP item equal to the posted discounted amount due. A durable operation token and saved history/request body support recovery and prevent conflicting bill changes. Cash choice, bill edits, clinic-received payment, and replacement checkout confirm gateway expiry or block; uncertain external outcomes stay traceable and fail closed.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/paymentService.js` | Net amount payload, durable checkout claim and replay, expiry checks, row-locked attach, and concurrent attach retry/idempotence. |
| `server/src/services/staffOperationsService.js` | Expire active hosted checkout before bill edit or clinic-received payment; recheck operation and revision before commit. |
| `server/src/services/medicalRequestService.js` | Protect medical-request cancellation from unresolved checkout activity. |
| `server/tests/integration/secretary-payment-qr-flow.test.js` | Stub expiry, uncertain response, same-key replay, simultaneous requests, QR coexistence, and paid-during-expiry cases. |

## Deviations from the plan

- The persisted exact gateway request body required a second additive migration after the history migration.
- A full-suite run exposed a Prisma `P2034` conflict during simultaneous checkout attach. The attach transaction now retries serialization conflicts, recognizes an already-attached session, and returns a retryable conflict without expiring a session another request may be attaching.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0, after the `P2034` fix; both concurrent requests returned the same active session in the gateway stub. |
| `npm run lint` | Passed, exit 0, after the `P2034` fix. |
| `git -c core.safecrlf=false diff --check -- server/src/services/paymentService.js server/tests/integration/secretary-payment-qr-flow.test.js` | Passed, exit 0. |
| `npm run build`, `npm run db:validate`, `npm run test:e2e` | Coordinating agent reported exit 0, exit 0, and 8 passed respectively in this branch on 2026-10-05. |
| `npm run check` | Passed, exit 0 in the coordinating task on 2026-10-05 after the final timeout and pagination cases; lint, build, db:validate, all server suites, and Playwright 8 passed. |

No prior-commit failure proof was performed.

## Manual checks

- Done: read checkout claim, expiry, attach, and conflict paths plus the gateway stub assertions.
- Not done: live PayMongo test-mode expiry, payment-in-progress, same-tab return, and manual patient browser interaction. A stub cannot prove those gateway behaviors.

## Notes for the reviewer

- Review the external-action/local-commit boundary and retained operation token when PayMongo succeeds but a local write fails. A `P2034` retry must not create or expire a second usable session.
- Expert skills: `migration` from the plan; the request-body column is additive and migration compatibility needs independent review.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: none observed in this branch.
- Review rounds: one independent pass recorded in `review-2-checkout-lifecycle.md`.
- Automated acceptance coverage: focused gateway-stub cases exercise AC1, AC3, AC5, AC6, AC10, AC14, and AC15; live gateway behavior remains unverified.
- Escaped defects: none identified in the independent local review; live PayMongo behavior remains unverified.
