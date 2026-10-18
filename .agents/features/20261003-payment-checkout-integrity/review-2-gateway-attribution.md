---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 2: Gateway evidence attribution

- Plan: `plan-3-gateway-evidence.md`; approved spec revision 2.
- Date: 2026-10-14.
- Verdict: **changes requested for Plan 3**. Plan 4 and feature shipping are not reviewed here.
- Independence: fresh reviewer; I changed no application code or tests.
- Baseline: HEAD `48b0cc7`. The original Plan 3 implementation was absorbed in an earlier recovery snapshot; this round inspected the current working-tree diff, service and UI paths, integration tests, and Review 1 fixes.
- Expert skill: `migration` (history identity, retry, and partial-failure preservation). The repository expert-skill scan had no additional non-workflow skills.

## Checks run

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0; forced failures in the fixture were expected. |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Passed, exit 0. |
| `npm run test` | Passed, exit 0; 25-suite chain. |
| `git diff --check` | Passed, exit 0; line-ending warnings. |
| `npm run test:e2e` | Not rerun in this review. |

## Acceptance and Review 1 fixes

| Scope | Result | Evidence |
| --- | --- | --- |
| F1 / T3.1 / AC7 history lookup | Fixed. Signed late hosted events resolve through retained history without payment-record metadata. | `paymentService.js:2287-2314`; `secretary-payment-qr-flow.test.js:972-1000`. |
| F2 / T3.2 / AC8 conflicting identifiers | Fixed. Session/history/payment-record conflicts are rejected before state mutation. Lower amount and non-PHP currency remain exceptions. | `paymentService.js:729-739,758-808`; test `:1215-1279`. |
| F3 / T3.1 / AC7 missing payment ID | Fixed for initial evidence: no gateway payment ID creates a pending exception instead of verifying the bill. | `paymentService.js:741-763`; test `:1234-1253`. |
| F4 historical return/status | Fixed. Return carries history ID; authenticated sync verifies bill ownership and fetches that exact session. | `paymentService.js:1596-1626,2035-2079`; `PaymentReturnPage.jsx:17-29`; `PaymentPage.jsx:887-945`; test `:1041-1082`. |
| F5 / T3.3 / AC9 and AC13 evidence | Fixed for the tested cases. Signed/invalid webhook, concurrent webhook/status, one notification/audit, and paid-audit rollback are covered. The implementation report exists. | `secretary-payment-qr-flow.test.js:1281-1354`; `impl-3-gateway-evidence.md`. |

## New finding

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F6 | Major | An authenticated status lookup can first receive `paid` evidence without a payment ID and correctly create a `PENDING` exception. If PayMongo later supplies the ID on the same session, the lookup reuses synthetic event ID `checkout_status:<session>`. `sameEvidence` treats the event ID alone as a duplicate and returns `exception_duplicate` before reconsidering the now-complete evidence. A later distinct webhook can verify the bill but the success update leaves `reconciliationStatus=PENDING` and the old reason on a `PAID` history row, so the patient and secretary still see an unresolved exception. This breaks recovery under AC7/AC9. | `server/src/services/paymentService.js:744-753,841-852,2073-2093` | Permit an incomplete pending exception to be upgraded when a valid new gateway payment ID arrives; preserve true duplicate behavior, and atomically clear the pending reconciliation fields when the bill is validly applied. Add a local integration test for missing-ID status followed by valid-ID status and webhook, asserting one economic result, one notification, and no stale pending item. |

No non-local database or gateway was contacted. Live PayMongo test-mode behavior and real browser return navigation remain operational checks before production reliance. The Plan 3 no-ship hold remains until F6 is fixed and independently reviewed.
