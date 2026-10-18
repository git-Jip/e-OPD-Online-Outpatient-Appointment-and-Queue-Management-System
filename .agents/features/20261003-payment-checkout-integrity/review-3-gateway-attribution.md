---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 3: Gateway evidence attribution

- Plan: `plan-3-gateway-evidence.md`; approved spec revision 2.
- Date: 2026-10-14.
- Verdict: **changes requested for Plan 3**. Plan 4 and the feature-level release hold remain separate.
- Independence: fresh reviewer; I changed no application code or tests.
- Baseline: HEAD `48b0cc7`. The original Plan 3 implementation is in an earlier recovery snapshot, so an isolated original Plan 3 diff is unavailable. I inspected the current working-tree diff, relevant service/UI paths, focused tests, implementation report, and both earlier review rounds.
- Expert skill: `migration` (history identity, idempotent retries, and partial-failure preservation). The repository expert-skill scan listed only SDD workflow skills.

## Checks

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0. The forced audit failures and simulated lost gateway response were expected test fixtures. |
| `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test`, `npm run test:e2e` | Not rerun by this reviewer. The implementer reported these as passing after the F6 fix; this review does not claim independent results for them. |

## Findings and acceptance

| Scope | Verdict | Evidence |
| --- | --- | --- |
| Review 2 F6 / AC7 and AC9 | Fixed. A missing-ID pending exception can be upgraded by later complete status or signed webhook evidence. Successful application clears the pending reason, status, and review fields in the same transaction; repeated evidence does not create a second economic result. | `server/src/services/paymentService.js:744-765,825-909`; `server/tests/integration/secretary-payment-qr-flow.test.js:1255-1316,1344-1390`. |
| Reviewed uncertain checkout | Fixed. Later distinct paid evidence reopens a pending exception rather than being discarded as a reviewed duplicate. | `server/src/services/paymentService.js:752-765,790-822`; `server/tests/integration/secretary-payment-qr-flow.test.js:1751-1845`. |
| Review 1 F1-F5 / AC7-AC9 | Remain resolved. Retained-history lookup, conflicting-identifier rejection, missing payment-ID failure, historical-session status sync, mismatched amount/currency, concurrent webhook/poll deduplication, and paid-audit rollback are in code and the focused suite. | `server/src/services/paymentService.js:729-739,769-789,2054-2112,2306-2367`; `server/tests/integration/secretary-payment-qr-flow.test.js:972-1082,1215-1417`. |

## Finding

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F7 | Major | `syncPatientOnlinePayment` reports `reconciliationRequired` when **any** history row on the bill is pending. If an older checkout is pending but the requested current checkout verifies the bill, the patient page can still say the bill did not change. The monetary result and staff item are correct, but the patient-facing result is false. | `server/src/services/paymentService.js:2104-2112`; `client/src/pages/patient/PaymentPage.jsx:914-920` | Scope the returned reconciliation flag to the requested checkout history, or distinguish bill verification from other pending histories in the client; add a focused test for a paid current checkout with an older pending exception. |

No live PayMongo, non-local database, or production payment was used. PayMongo test-mode payload and return behavior remain unverified operational checks. Plan 4 remains unreviewed, so the feature must not ship from this verdict alone.
