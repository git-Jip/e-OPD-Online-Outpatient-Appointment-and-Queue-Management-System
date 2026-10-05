# Design: Payment checkout integrity

- Feature: `.agents/features/20261003-payment-checkout-integrity/spec.md`
- Spec revision: 2
- Risk lane: high-risk (money, external gateway, schema migration)

## Existing contract and authoritative rule

`PaymentRecord` stores one mutable PayMongo checkout reference and the posted
bill's `amountDue`, while the hosted payload currently sends undiscounted local
line items (`server/prisma/schema.prisma:741-785`,
`server/src/services/paymentService.js:926-1045`). The project payment rule in
`docs/proposed-project.md:146` must be revised before implementation to require
an exact hosted checkout amount and PHP currency. The separate QR Ph lifecycle
and verification rules remain unchanged.

## Local persistence

Add a `PaymentCheckoutSession` history row for each attempted hosted checkout.
The row records its immutable payment-record id, expected centavos and currency,
bill revision, local create idempotency key, gateway session id and URL when
known, lifecycle, gateway payment/event ids, paid centavos/currency/time,
reconciliation reason, and reviewed note/actor/time. Unique gateway session and
payment identifiers prevent duplicate attribution. Keep existing current-session
fields on `PaymentRecord` temporarily for compatibility; history is the source
of truth for new hosted payments. Add a monotonic bill revision and one durable
per-bill gateway-operation token/kind/start time so a process interruption does
not let another request unknowingly start a conflicting operation.

The additive migration backfills every existing non-null checkout session id
into history. Its original expected amount, currency, and bill revision are
unknown unless independently proven. A paid legacy session therefore enters
reconciliation and never automatically credits the current bill. Add
`FULL_DISCOUNT` to `PaymentMethod`; PHP 0 received is preserved as zero, not
relabeled as Cash or Online. Provide a down-path that first exports or preserves
history and `FULL_DISCOUNT` rows and refuses a destructive enum rollback while
either remains in use. A simple code revert must keep reading existing records.

## Hosted checkout and conflicting changes

For a positive posted `amountDue`, send one positive PHP net item whose integer
centavos equal the bill amount. Keep the detailed subtotal and discount in the
local bill and receipt. A positive-subtotal bill fully offset by discount is
settled locally as `VERIFIED`, `FULL_DISCOUNT`, PHP 0 paid and audited; no
gateway request is made.

Before any checkout create, replacement, cash choice, bill edit, or clinic
receipt, claim the payment's operation token in a short database transaction
after checking its bill revision and existing gateway/QR state. Never keep a
database transaction open across a PayMongo HTTP request. Persist a history
row and random idempotency key before a create request. Send the same key and
unchanged request body on safe retries within PayMongo's 24-hour retention
window; put the history id in string-valued checkout metadata. Beyond that
window, an uncertain create remains blocked pending evidence or reconciliation.

An existing active hosted session must be expired through PayMongo before a
conflicting local change. A 400 expiry response can mean already expired,
paid, or payment ongoing, so retrieve the session and inspect its payment or
payment-intent evidence. A paid or ongoing session blocks the change. A paid
exception must be reviewed with a note by the assigned secretary before a
later otherwise eligible change. A network error, ambiguous gateway state, or
local failure after a remote action leaves the operation unresolved and
withholds any new payment URL or bill change. A retry reconciles the stored
operation and history before proceeding.

After a remote action, a short local transaction locks and rechecks the token,
bill revision, status, QR state, and pending exception. It updates history,
current bill fields, and required audit rows together. The token is released
only after a confirmed local outcome. Concurrent requests see the token and
cannot create two usable active sessions.

PayMongo documents `POST /v1/checkout_sessions/{id}/expire` and its ambiguous
400 cases, `GET /v1/checkout_sessions/{id}`, and idempotency-key retention:

- https://docs.paymongo.com/reference/create_checkout_sessions_id_expire
- https://docs.paymongo.com/reference/get_checkout_sessions
- https://docs.paymongo.com/reference/idempotent-requests
- https://docs.paymongo.com/reference/checkout-session-resource

## Gateway evidence and reconciliation

A signed webhook or authenticated status lookup first resolves the exact
history row by gateway session id or trusted history metadata. A
`payment_record_id` alone is insufficient for hosted credit. Confirm the
gateway payment id, status, exact expected centavos and PHP currency, and the
unchanged current bill revision and eligibility under a row lock. Apply a
matching payment once, with its audit and patient notification. A stale,
legacy-unproven, mismatched, already clinic-paid, or otherwise ineligible paid
session is retained as a pending exception without altering the current bill.
Unique identifiers and locked history rows deduplicate webhook and polling
retries. QR events continue through their existing matching path.

The assigned doctor's secretary sees bounded pending exceptions in Payments
and may close one only with a required note after handling the money outside
the app. Closure, actor, time, note, and audit commit together. Closure does
not refund, credit, write off, or change the current bill; it only removes the
exception block from a later otherwise eligible action. Other doctors'
exceptions and gateway secrets are not exposed.

## Verification and rollback

Use a gateway stub for discounted payloads, full discount, expiry outcomes,
uncertain remote/local failures, concurrent creates/edits, stale and duplicate
paid events, audit failures, legacy backfill, and secretary scope. Review the
real migration SQL and exercise it against a disposable local database. A
PayMongo test-mode run remains required before production reliance on expiry
and payment-in-progress behavior; no production gateway call is part of this
feature's implementation or review.
