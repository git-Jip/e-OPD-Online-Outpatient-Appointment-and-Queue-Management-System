---
artifact: plan
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Payment history foundation and full-discount settlement

- Feature: `.agents/features/20261003-payment-checkout-integrity/spec.md`
- Design: `.agents/features/20261003-payment-checkout-integrity/design.md`
- Spec revision: 2
- Implements decisions: D2, D4, D7, D9
- Depends on: archive bill-transition plan 7 reviewed, because both touch payment and bill writers
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 390 lines of migration, server, docs and tests; split migration/backfill from settlement if larger

## Goal

The project rules describe exact hosted charges and exceptions, the database preserves checkout history, financial audit writes are atomic, and a positive-subtotal bill fully offset by discounts settles honestly with PHP 0 received.

## Evidence (checked in the repository)

- `docs/proposed-project.md:146` says a gateway amount need only cover the bill; spec r2 requires exact hosted amount and PHP currency.
- `server/prisma/schema.prisma:159-164,741-785` has no `FULL_DISCOUNT` method or checkout-history table and keeps one mutable session id.
- `server/src/services/staffOperationsService.js:212-257,428-535,610-720,746-791` computes discounts and commits some bill/review changes before their audit writes.
- `server/src/services/paymentService.js:334-394` shows the existing pattern for a payment state and audit in one transaction.

## Phases

### Phase 1: Requirements, then migration

- First update `docs/proposed-project.md` and affected patient/secretary payment module docs for exact positive hosted net amount and currency, zero-balance full-discount settlement, gateway expiry before conflicts, and outside-app reconciliation notes. Distinguish this hosted rule from unchanged QR Ph behavior.
- Add the history table, immutable expected amount/currency/bill revision fields, unique gateway evidence identifiers, indexed lifecycle/reconciliation fields, a monotonic bill revision and durable gateway-operation token on `PaymentRecord`, and `FULL_DISCOUNT` enum. Write an additive SQL migration and a documented data-preserving rollback sequence.
- Backfill existing checkout ids as legacy history with unknown expected amount/currency/revision. Do not infer their original charge from today's mutable bill or auto-credit their paid events.

### Phase 2: Settlement and audit atomicity

- On posting a bill with positive subtotal and full discount, set `VERIFIED`, `FULL_DISCOUNT`, and amountPaid PHP 0 with a distinct audit event in the same transaction; send no PayMongo request. Keep document release's existing verified-bill rule.
- Move existing bill posting/editing, clinic-received payment, and secretary review audit inserts inside their corresponding local transactions. Propagate audit failure so the local state rolls back. Keep external QR cancellation outside the database transaction, with fail-closed recheck before a local change.

### Phase 3: Evidence

- Test migration backfill and local rollback on a disposable local database, zero-settlement receipt/report presentation, no gateway call, verified-bill release eligibility, and forced audit insert failures. Do not write to a production or other non-local database.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | project and module requirements | AC16 | doc diff review before code |
| T1.2 | T1.1 | schema and SQL migration | AC4 | legacy-reference dry run and down-path review |
| T1.3 | T1.2 | full discount posting | AC2, AC17 | PHP 0, method, audit, no gateway call |
| T1.4 | T1.2 | local bill/review transactions | AC13 | forced audit-failure rollback |

## Tests

- Focused bill/payment integration tests and local migration dry run. Later plans must verify atomic audit for new history and reconciliation writes under AC13.

## Out of scope

- Automated refund/credit/write-off, stale-payment Verify action, QR lifecycle changes, consultation-diagnosis changes, new document release policy, production gateway/database operations. Checkout creation, expiry, matching, and secretary exception UI are plans 2-4.

## Acceptance

- Spec: AC2, AC4, AC13, AC16, AC17. Later plans revalidate AC13 for their new writes.
- Technical: additive data-preserving migration and rollback procedure; PHP 0 is never represented as received cash/online funds.

## Verification

- Run lint, build, Prisma validation/generation, migration dry run, focused payment suites, and affected medical-request tests; record output.

## Expert skills to apply

- `migration`: compatibility and rollback proof for the schema transition.

## Risks and stop points

- Stop if historical checkout amounts cannot be proven; mark them unknown as specified. Never silently assign the current bill amount to an old checkout.
