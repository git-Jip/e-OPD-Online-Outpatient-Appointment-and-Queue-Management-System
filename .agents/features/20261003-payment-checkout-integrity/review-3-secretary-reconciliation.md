---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 3: Secretary reconciliation display and late evidence

- Date: 2026-10-14; Plan 4 against approved spec revision 2.
- Verdict: **changes-requested**. F2 is fixed; new F3 is major.
- Independence: fresh reviewer; I edited no application code or tests.
- Baseline: HEAD `48b0cc7`. Plan 4's original server/UI paths were included in an earlier recovery snapshot; this round inspected current working-tree changes plus the existing routes, service, schema, and tests.
- Expert skills: none beyond `sdd-review`; repository skill scan found no applicable expert skill.

## Checks

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0; intentional audit-failure fixtures returned 500 inside assertions. |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; existing large-chunk warning. |
| `npm run db:validate` | Passed, exit 0. |
| `git diff --check` | Passed, exit 0; line-ending warnings only. |
| Full chain, authenticated secretary browser, live PayMongo | Not run in this focused round. The prior full chain passed before F2; browser and live gateway remain unverified. |

## Acceptance and finding closure

F2 is fixed for T4.1/T4.3 and AC11: the response includes the checkout request time when no paid time exists, and the workspace maps all current exception reasons to plain sentences. It labels a known payment time “Paid” and an uncertain checkout time “Checkout requested” (`server/src/services/staffOperationsService.js:363-375`; `client/src/pages/doctor-secretary/SecretaryPaymentsPage.jsx:24-31,163-170`; focused integration assertion). Prior review evidence for secretary scope, required note, repeated/cross-doctor refusal, audit rollback, bill preservation, and later eligible action remains valid.

| # | Severity | Finding | Required fix |
| --- | --- | --- | --- |
| F3 | **Major** | If an uncertain checkout is first confirmed `paid` without payment details, the secretary can review its `PAID_EXCEPTION` and resume the bill. When a later signed webhook supplies the gateway payment ID and an amount or currency that differs from the immutable checkout, `applyPayMongoPayment` returns `reviewed_duplicate` **before comparing amount/currency**. The new gateway evidence is not retained or audited; the mismatch never becomes pending reconciliation. This conflicts with D4/D5 and AC8, even though the later evidence is distinct from anything the reviewed item recorded. | Distinguish a true repeat of retained gateway evidence from new complete paid evidence on a reviewed item. Persist and audit the new gateway ID/amount/currency; make a newly revealed mismatch or distinct charge a pending exception without crediting or changing the current bill. Test paid status with no details → note-based review → later signed webhook with mismatched amount/currency, plus duplicate retry and audit rollback. See `server/src/services/paymentService.js:769-814,823-850,2332-2385`; the current no-details test stops before the later webhook at `server/tests/integration/secretary-payment-qr-flow.test.js:1940-1987`. |

No non-local database, refund, credit, commit, push, or deployment was used.
