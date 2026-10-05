---
artifact: plan
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 2: Exact checkout charge and expiry before conflicting changes

- Feature: `.agents/features/20261003-payment-checkout-integrity/spec.md`
- Design: `.agents/features/20261003-payment-checkout-integrity/design.md`
- Spec revision: 2
- Implements decisions: D1, D3, D4, D7, D8, D9
- Depends on: plan 1 implemented and reviewed
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 400 lines of service and gateway-stub tests; split checkout creation from cash/bill/receipt hooks if larger

## Goal

Hosted checkout charges the posted discounted amount, retains each session, and cannot conflict with another checkout, cash choice, bill edit, clinic receipt, or active QR.

## Evidence (checked in the repository)

- `server/src/services/paymentService.js:104-115,926-1045` sends undiscounted line items, then replaces one checkout id on the bill.
- `server/src/services/paymentService.js:1131-1155` clears that id when cash is selected without remote expiry.
- `server/src/services/staffOperationsService.js:416-445,598-627` cancels QR before changes but clears hosted checkout locally.
- PayMongo expiry can return 400 for an expired, paid, or ongoing session; GET is needed to classify it (official endpoints cited in `design.md`).

## Phases

### Phase 1: One durable gateway operation

- Add a short transactional compare-and-set claim on the bill's operation token and revision for checkout, cash, bill edit, clinic receipt, and QR start. Keep network I/O outside transactions. Persist a history row and idempotency key before POST create; reuse the same key/body only within PayMongo's supported window. If creation is uncertain, retain a blocked operation until the outcome is proven.
- Send one positive net PHP line item equal to `amountDue` in centavos. Keep the local bill breakdown unchanged. Preserve allowed-origin same-tab return behavior and ownership/posting checks.

### Phase 2: Expire or block

- Before a conflicting local change, expire every active hosted session through PayMongo. Inspect a rejected/ambiguous expiry with authenticated GET and payment evidence. Paid, payment-in-progress, unknown, or unreviewed paid-exception states block. Only confirmed expiry allows the claimed operation to finish after a locked local revision/status/QR recheck.
- Increment the bill revision on every edit that changes the posted charge or payment choice, and on clinic-received settlement, so older checkout snapshots cannot be treated as current. Keep this revision update in the same transaction as the bill change and audit.
- If PayMongo changed but local commit fails, withhold the new URL or bill change, retain traceable history/operation state, and reconcile on retry. Do not let a second request bypass the unresolved token. Preserve QR conflict/cancellation behavior.

### Phase 3: Evidence

- Gateway-stub tests cover net charge, no undiscounted item, replacement checkout, cash/edit/receipt conflicts, expiry 200/400/timeout, paid and in-progress races, simultaneous requests, idempotent create retry, remote success plus local audit failure, and active QR coexistence refusal.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | plan 1 | checkout payload/history create | AC1, AC3 | exact PHP centavos and durable session tests |
| T2.2 | T2.1 | operation token and remote expiry | AC5, AC6, AC10 | conflict/race/timeout tests |
| T2.3 | T2.2 | local failure handling and preserved rules | AC14, AC15 | gateway success/local failure and QR regression |

## Tests

- Use a deterministic PayMongo stub; no production gateway call. Preserve existing signed webhook and secretary QR tests.

## Out of scope

- Automated refund/credit/write-off, stale-payment Verify action, QR lifecycle redesign, diagnosis/release policy, production gateway/database operations. Paid-event matching and secretary exception handling are plans 3-4.

## Acceptance

- Spec: AC1, AC3, AC5, AC6, AC10, AC14, AC15. Plan 4 owns reviewed-exception unblocking AC20.
- Technical: no database transaction spans an external HTTP request; one usable active hosted checkout per bill; uncertain external outcomes fail closed.

## Verification

- Run lint, build, db validation, focused checkout/QR/patient payment suites; record actual outcomes.

## Expert skills to apply

- `migration`: keep schema and old-session compatibility during lifecycle rollout.

## Risks and stop points

- Stop if gateway test responses cannot distinguish paid, ongoing, and expired; never treat an ambiguous 400 as confirmed expiry.
