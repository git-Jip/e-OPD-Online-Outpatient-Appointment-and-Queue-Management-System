---
artifact: plan
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 4: Secretary reconciliation workspace

- Feature: `.agents/features/20261003-payment-checkout-integrity/spec.md`
- Design: `.agents/features/20261003-payment-checkout-integrity/design.md`
- Spec revision: 2
- Implements decisions: D5, D6, D7, D9, D10
- Depends on: plan 3 implemented and reviewed
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 300 lines of API, UI and tests

## Goal

The assigned doctor secretary can see pending hosted-payment exceptions and mark one reviewed with a required note after outside-app handling, without changing the current bill.

## Evidence (checked in the repository)

- `server/src/services/staffOperationsService.js:280-320` scopes the secretary payment list to the assigned doctor.
- `client/src/pages/common/PaymentWorkspacePage.jsx` is the shared secretary payment surface.
- `server/src/services/paymentService.js:1208-1254` currently has no durable historical exception to show; plan 3 adds it.

## Phases

### Phase 1: Scoped server contract

- Add a bounded pending-reconciliation query joined through the bill to the assigned doctor, with patient/bill context, expected and gateway amount/currency, session/payment reference, event time, and reason. Exclude raw gateway secrets and other doctors' items.
- Add a secretary-only reviewed-with-note action. Validate a nonblank bounded note and scope, reject repeated closure, then update history and write an audit row in one transaction. Do not change current bill payment or verification. A reviewed paid exception no longer blocks a later otherwise eligible action, while verified-bill and QR/checkout rules remain in force.

### Phase 2: Workspace

- Add a pending exceptions list to Payments with plain-language reason and a keyboard-reachable Review control requiring the note. Show reviewed state and errors with text, not color alone. Leave existing payment review and QR controls intact.

### Phase 3: Evidence

- Test assigned secretary visibility/action, cross-doctor denial, blank/repeated note refusal, audit rollback, bill unchanged on closure, and allowed later action when other eligibility rules permit. Manually inspect the protected secretary page; record Clerk limitation if unavailable.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T4.1 | plan 3 | scoped list | AC11, AC12 | own/other doctor response tests |
| T4.2 | T4.1 | reviewed action | AC18, AC19, AC20 | required note, audit, bill unchanged, later action |
| T4.3 | T4.1 | Payments UI | AC11 | protected role/manual accessibility check |

## Tests

- Focused secretary payment integration cases and a protected browser/manual check; preserve existing payment/QR review behavior.

## Out of scope

- Automatic refund, credit, write-off, transfer, stale-payment Verify, QR lifecycle changes, diagnosis rules, document release changes, and production money/database operations.

## Acceptance

- Spec: AC11, AC12, AC18-AC20. Revalidate plan 1's AC13 for review closure.
- Technical: scoped list, no gateway secrets, no automatic money movement, atomic review audit.

## Verification

- Run lint, build, db validation, focused secretary payment and QR suites, then the full local test chain and browser smoke where available. Record all failures.

## Expert skills to apply

- None beyond the SDD workflow in this repository.

## Risks and stop points

- If a reviewed exception could still be mistaken for a refund/credit, revise wording before enabling the action.
