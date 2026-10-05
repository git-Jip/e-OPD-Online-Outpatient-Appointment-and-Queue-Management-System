---
artifact: plan
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 3: Attribute gateway payments to the correct checkout

- Feature: `.agents/features/20261003-payment-checkout-integrity/spec.md`
- Design: `.agents/features/20261003-payment-checkout-integrity/design.md`
- Spec revision: 2
- Implements decisions: D4, D5, D7, D8, D9
- Depends on: plan 2 implemented and reviewed
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 360 lines of service and integration tests; split webhook and polling changes if larger

## Goal

Signed webhooks and authenticated status checks credit only a current, eligible checkout with exact expected PHP amount; older or mismatched paid sessions become durable exceptions without rewriting the bill.

## Evidence (checked in the repository)

- `server/src/services/paymentService.js:309-396` applies `paidAmount >= amountDue` against mutable current bill state.
- `server/src/services/paymentService.js:1208-1254` can locate a hosted event by `metadata.payment_record_id` after the original checkout id is replaced.
- `server/prisma/schema.prisma:755-762` retains only one mutable checkout id and one webhook event id; plan 1 adds history.

## Phases

### Phase 1: Exact attribution

- Resolve hosted evidence to one history row by gateway session id or trusted history id in signed metadata; never credit a hosted payment from `payment_record_id` alone. Keep QR event matching separate.
- Under a row lock, verify paid gateway id/status, exact expected centavos and PHP, current bill revision and eligibility. Apply once with audit and notification in the same transaction. Unknown legacy expected amount or any changed/clinic-paid bill routes to pending reconciliation.

### Phase 2: Repeated and late evidence

- Deduplicate by unique gateway payment/session/event identifiers and history state across webhook and status-poll races. Persist unexpected amount/currency, superseded session, already-paid bill, and unknown legacy evidence with reason and time. Do not alter the bill's amountPaid, method, status, or verification for an exception.
- Make patient status sync resolve the specific current or historical session safely and report pending rather than treating a return URL as payment proof.

### Phase 3: Evidence

- Test signed and invalid signatures, authenticated polling, exact current paid event, duplicate/reordered callbacks, late paid old checkout, mismatched higher/lower amount and currency, legacy unknown amount, concurrent webhook/poll, and failed audit. Assert one economic result and no duplicate notification.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | plan 2 | history-bound gateway matching | AC7 | exact current checkout paid once |
| T3.2 | T3.1 | exception persistence | AC8 | stale, changed-bill, mismatch and legacy tests |
| T3.3 | T3.1 | deduplication | AC9 | repeat webhook/status and notification tests |

## Tests

- Extend focused payment integration tests with a gateway stub; keep existing QR tests green. Use an actual local database for uniqueness and concurrent-write proof.

## Out of scope

- Automated refund/credit/write-off, manual Verify of stale checkout, QR lifecycle changes, diagnosis/document policy, production gateway/database operations. Secretary exception UI is plan 4.

## Acceptance

- Spec: AC7-AC9. Revalidate plan 1's AC13 for the new history/evidence writes.
- Technical: no hosted credit from payment-record metadata alone; every paid exception remains traceable without mutating the bill.

## Verification

- Run lint, build, db validation, focused payment/QR suites and relevant patient status checks; record output.

## Expert skills to apply

- `migration`: keep legacy session behavior fail closed during rollout.

## Risks and stop points

- If a gateway payload lacks a trustworthy session/payment identity, store or report it as unmatched evidence and do not credit the bill.
