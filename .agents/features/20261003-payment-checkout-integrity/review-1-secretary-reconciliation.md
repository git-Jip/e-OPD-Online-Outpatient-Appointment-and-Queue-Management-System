---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Secretary reconciliation workspace

- Plan: `plan-4-secretary-reconciliation.md`; approved spec revision 2.
- Date: 2026-10-14.
- Verdict: **changes-requested** for Plan 4.
- Independence: fresh reviewer; I changed no application code or tests.
- Baseline: HEAD `48b0cc7`. Plan 4 application paths were already in the earlier recovery snapshot; no isolated original-plan diff exists. I reviewed the current files, working-tree diff/status, routes, tests, and the accepted payment-reverification decision. No `impl-4` report existed at review start.
- Expert skills: none beyond `sdd-review`; the repository skill scan found no applicable expert skill.

## Checks run by reviewer

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0; forced audit errors are expected fixtures. |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; existing large-chunk warning. |
| `npm run db:validate` | Passed, exit 0. |
| `npm run test` | Passed, exit 0; all 25 chained suites completed. |
| `git diff --check` | Passed, exit 0; line-ending warnings only. |
| Protected secretary browser inspection / live PayMongo | Not run; no authenticated secretary browser session or live gateway was used. |

## Acceptance and traceability

| Scope | Result | Evidence |
| --- | --- | --- |
| T4.1 / AC11-AC12 | Mostly met. Scoped, bounded pending list and whitelisted patient/bill/gateway fields; other-doctor denial tested. The uncertain-checkout entry lacks a useful event/request time. | `server/src/services/staffOperationsService.js:323-376`; `server/tests/integration/secretary-payment-qr-flow.test.js:1121-1129`. |
| T4.2 / AC18-AC20; AC13 regression | Standard paid-exception note, scope, repeat refusal, audit rollback, bill preservation, and later bill change are covered. **Uncertain checkout later found paid cannot reach review closure** (F1). | `server/src/services/staffOperationsService.js:378-457`; `server/tests/integration/secretary-payment-qr-flow.test.js:1130-1195,1601-1616,1809-1847`. |
| T4.3 / AC11 | Keyboard-reachable review controls and textual success/error states exist. Reason text is still a raw enum label (F2). | `client/src/pages/doctor-secretary/SecretaryPaymentsPage.jsx:75-194`. |

## Findings

| # | Severity | Finding | Required fix |
| --- | --- | --- | --- |
| F1 | **Major** | A lost-response checkout marked `PENDING/CHECKOUT_OUTCOME_UNCERTAIN` becomes uncloseable when its exact identified PayMongo session is paid. `reviewSecretaryCheckoutException` always delegates that reason to `resolveUncertainPayMongoCheckout`; `confirmCheckoutExpired` sees paid evidence, but both `applyPayMongoPayment` and `flagPaidCheckoutForReconciliation` ignore an already-pending history, then expiry throws 409. Repeating review follows the same path. The bill retains its checkout operation token and cannot resume after outside-app handling. | On confirmed paid evidence, atomically turn the identified uncertain history into a traceable paid exception with gateway identifiers/amount and audit, preserving the bill. Then allow the scoped note-based review to close that paid exception and clear its blocking operation token when eligible. Cover both paid-session-with-payment and paid-status-without-payment-detail cases, audit rollback, and later allowed action. See `server/src/services/staffOperationsService.js:378-390`, `server/src/services/paymentService.js:245-251,294-337,365-450,749-764`. |
| F2 | Minor | The workspace prints raw uppercase reason codes and says “Received: Time unavailable” for an uncertain checkout that may not have received money. This does not provide the plan's plain-language reason or a useful timestamp for that item. | Map reason codes to plain descriptions; expose and display request/detection time when `paidAt` is absent, without implying a payment was received. See `server/src/services/staffOperationsService.js:365-374`, `client/src/pages/doctor-secretary/SecretaryPaymentsPage.jsx:138-142`. |

The Plan 4 changes in routes, service and UI are present in HEAD rather than the uncommitted diff. Other uncommitted payment changes belong to Plans 1-3, and unrelated documentation/auth changes were not evaluated as Plan 4 work. No non-local database, refund, credit, commit, push, or deployment was performed.
