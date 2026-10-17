---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Gateway evidence attribution

- Plan: `plan-3-gateway-evidence.md`; approved spec revision 2.
- Date: 2026-10-14.
- Verdict: **changes requested for Plan 3**. This is not a verdict on Plan 4 or the feature as a whole.
- Reviewer independence: I did not implement the Plan 3 code or tests and changed no application code in this review.
- Baseline: HEAD `48b0cc7`. The Plan 3 implementation entered HEAD in the broad `eee71211` recovery snapshot, so an isolated original Plan 3 diff is unavailable. I inspected current code and tests, the `git diff` and `git status`, the spec, design, Plan 3, accepted decision 0001, and the prior Plan 2 review. Current uncommitted payment-service and QR-test diffs are Plan 2 fixes, not Plan 3 implementation.
- Expert skill: `migration` (identity preservation, fail-closed legacy handling, idempotent retries). The repository skill index/folder scan listed only the SDD workflow skills.

## Checks run by this reviewer

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0. Expected forced-audit and lost-response errors appeared inside the integration fixtures. |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0, with the existing >500 kB chunk warning. |
| `npm run db:validate` | Passed, exit 0. |
| `npm run test`, `npm run test:e2e` | Not rerun in this changes-requested review; the focused suite passed but does not exercise the gaps below. |

## Acceptance and traceability

| Task / criterion | Result | Evidence |
| --- | --- | --- |
| T3.1 / AC7 | **Not met.** Matching payment success is covered, but hosted events can be dropped without `payment_record_id`, and a paid payload without a gateway payment ID can verify a bill. | `paymentService.js:666-700,801-839,2249-2275`; exact-current test `secretary-payment-qr-flow.test.js:1114-1151`. |
| T3.2 / AC8 | **Partial.** Legacy, late, and higher-amount exceptions are tested, but conflicting session/history identifiers can alter the wrong history row. Lower-amount and non-PHP currency assertions are absent. | `paymentService.js:682-693,760-782`; tests `secretary-payment-qr-flow.test.js:680-740,970-1000,1153-1170`. |
| T3.3 / AC9 | **Partial.** Repeated exact and exception webhooks keep one result, but a concurrent webhook/status race and paid-audit rollback are untested. | `paymentService.js:711-880`; tests `secretary-payment-qr-flow.test.js:1141-1151,1179-1182`. |
| Plan 3 patient status sync | **Not met.** The status endpoint selects only the mutable current session, so an older checkout return cannot resolve that session by retained history. | `paymentService.js:2017-2055`; `PaymentPage.jsx:876-905`. |
| AC13 / audit on Plan 3 evidence | **Code appears atomic; proof incomplete.** Paid-application and exception state plus audit are in a transaction, but no forced `PAYMONGO_WEBHOOK_PROCESSED` or `PAYMONGO_CHECKOUT_SYNCED` audit-failure assertion exists. | `paymentService.js:769-880`; test helper imported at `secretary-payment-qr-flow.test.js:4`. |

## Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | Major | A signed late checkout webhook with a retained gateway session ID (or trusted `checkout_history_id`) but no `payment_record_id` cannot find its bill. The webhook lookup searches only mutable `PaymentRecord.paymongoCheckoutSessionId`, payment intent, QR method, or `payment_record_id`; a superseded session is absent from the mutable column. Paid evidence is dropped rather than attributed to its history row. | `server/src/services/paymentService.js:2249-2275` | Resolve hosted events through `PaymentCheckoutSession` by gateway session ID or trusted history ID first, load that row's payment, retain QR matching separately, and test a signed old-session event without payment-record metadata. |
| F2 | Major | When the event session ID is unknown but metadata points at a saved history ID with a different `gatewaySessionId`, fallback chooses the saved row and writes a paid exception into it. This corrupts the identity/evidence of the saved checkout instead of rejecting the conflicting pair. | `server/src/services/paymentService.js:682-693,760-782` | Reject conflicting gateway session/history identifiers as unmatched evidence before updating either bill or history; test both matching and conflicting identifier pairs. |
| F3 | Blocker | Hosted verification requires paid status and exact amount/currency but not a nonempty gateway payment ID. A signed `checkout_session.payment.paid` payload with an exact paid amount and no payment `id` can set the bill to `VERIFIED` while `PaymentCheckoutSession.gatewayPaymentId` remains null. Plan 3 explicitly requires the paid gateway ID. | `server/src/services/paymentService.js:666-676,733-839` | Fail closed on missing hosted gateway payment ID, with no bill verification; test that omission and the valid-ID path. |
| F4 | Major | Patient status sync fetches only the current mutable checkout ID. After replacement, a return from the old checkout polls the new one, or returns 409 if the mutable ID was cleared; it cannot resolve the specific historical session. | `server/src/services/paymentService.js:2017-2048`; `client/src/pages/patient/PaymentPage.jsx:876-905` | Carry a bounded checkout/history identity through the return/status flow, authorize it against the patient's bill, then fetch and apply evidence for that exact retained session. Test an older-session return after replacement. |
| F5 | Major | The required evidence set is incomplete: no lower-amount or non-PHP currency case, concurrent webhook/poll proof, or forced paid-audit rollback. The Plan 3 implementation report is also absent, leaving no implementation-to-plan check record. | `server/tests/integration/secretary-payment-qr-flow.test.js:1114-1189`; missing `impl-3-gateway-evidence.md` | Add focused local-database assertions for these cases, document actual checks and limits in the Plan 3 implementation report, and rerun review. |

## Scope and limits

- Plan 3 payment logic exists in the broad recovery snapshot. No isolated implementation diff or `impl-3` report exists, so change attribution is limited to current code behavior.
- No production gateway or non-local database was contacted. PayMongo test-mode payload shapes and expiry/payment-in-progress behavior remain unverified operational checks before real-patient reliance.
- No schema, dependency, auth-policy, production data, or deployment changes were made in this review.
- Plan 4 owns the secretary reconciliation UI and AC20 reviewed-exception release; they are outside this verdict.

Next step: implement F1-F5 under the approved Plan 3, then request an independent fix-round review. Keep the feature-level no-ship hold in place.
