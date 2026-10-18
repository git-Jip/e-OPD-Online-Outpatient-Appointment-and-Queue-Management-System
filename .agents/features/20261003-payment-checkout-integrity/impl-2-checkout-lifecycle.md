---
artifact: implementation
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: Checkout lifecycle

- Plan: `plan-2-checkout-lifecycle.md`
- Part: Review 1 fixes; the original Plan 2 implementation was already in HEAD
- Date: 2026-10-14
- Spec revision: 2

## Summary

The existing code creates an exact PHP net checkout with retained history and expires conflicting sessions. This fix round adds an atomic audit for patient cash choice and checks payment and payment-intent evidence before accepting an expired gateway session. Focused tests now cover local audit failures after remote expiry or checkout creation, retry behavior, and clinic-received payment with an active or processing checkout.

## Files changed in this fix round

| File | Change |
| --- | --- |
| `server/src/services/paymentService.js` | Cash-choice audit in the local transaction; fail-closed checkout expiry evidence check. |
| `server/tests/integration/secretary-payment-qr-flow.test.js` | Forced audit failures, paid/processing expiry cases, active-checkout clinic receipt and blocking regression. |

## Deviations and limits

- The original Plan 2 implementation predates this report; its original check history and isolated diff cannot be reconstructed.
- Gateway behavior is simulated by the local deterministic stub. No live PayMongo, non-local database, or production financial action was used.
- Plan 4 still owns the separately observed reviewed-exception token unblocking case (AC20).

## Checks actually run on 2026-10-14

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed. New cash-audit and expired-with-paid-evidence cases failed before their code fixes, then passed; the final expanded suite passed. |
| `npm run lint` | Passed. |
| `npm run build` | Passed with the existing >500 kB chunk warning. |
| `npm run db:validate` | Passed. |
| `npm run test` | Passed, 25-suite chain. |
| `npm run test:e2e` | Passed, 33 tests. Development Clerk fetch warnings did not fail the suite. |
| `git diff --check` | Passed; Git emitted line-ending warnings only. |

## Reviewer notes

- Forced `PAYMONGO_CHECKOUT_EXPIRED` audit failure leaves the remote session expired and the local operation token recoverable. A retry confirms expiry and completes the local transition.
- Forced `PAYMONGO_CHECKOUT_CREATED` audit failure withholds the URL while retaining the preparing history and idempotency key; retry reuses the gateway session without a second create.
- Forced cash-choice audit failure rolls back method, bill revision, checkout reference, and notification. A later valid retry succeeds.
- An authenticated checkout response with status `expired` is still blocked when it contains paid payment or processing intent evidence. Complete paid evidence is applied to the matching bill once.
- Expert skills applied: `sdd-implement`, `migration`, `surgical-patch`.
