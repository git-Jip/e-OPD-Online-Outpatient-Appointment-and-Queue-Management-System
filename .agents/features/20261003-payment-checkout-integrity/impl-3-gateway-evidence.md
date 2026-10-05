---
artifact: implementation
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: approved
risk: high-risk
---

# Implementation 3: Bind paid evidence to checkout history

- Plan: `plan-3-gateway-evidence.md`
- Part: implementation complete; independent review and full check passed
- Date: 2026-10-05
- Spec revision: 2
- Plan approval: user, 2026-10-03

## Summary

Signed webhooks and authenticated status checks resolve a hosted payment to a retained checkout session, not payment-record metadata alone. Exact expected amount, PHP currency, bill revision, and current eligibility determine automatic settlement. Late, legacy, already-settled, or mismatched paid evidence is retained as a pending reconciliation item without changing the current bill, and repeated evidence is handled idempotently.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/paymentService.js` | History-bound paid evidence, exact settlement, exception persistence, and replay handling under transaction. |
| `server/prisma/schema.prisma`, `server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/migration.sql` | Immutable expected values, unique gateway identifiers, lifecycle, and reconciliation fields. |
| `server/tests/integration/secretary-payment-qr-flow.test.js`, `server/tests/integration/patient-flow.test.js` | Gateway-stub cases for legacy, late, mismatch, repeated callback/status, and patient checkout sync. |

## Deviations from the plan

- No decision change. Legacy checkout rows retain unknown amount/currency and cannot be automatically credited.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0, on 2026-10-05. |
| `npm run lint` | Passed, exit 0, on 2026-10-05. |
| `npm run build`, `npm run db:validate`, `npm run test:e2e` | Coordinating agent reported exit 0, exit 0, and 8 passed respectively in this branch on 2026-10-05. |
| `npm run check` | Passed, exit 0 in the coordinating task on 2026-10-05 after lower-amount, foreign-currency, signed-webhook, and concurrency cases; lint, build, db:validate, all server suites, and Playwright 8 passed. |

No prior-commit failure proof was performed.

## Manual checks

- Done: inspected history matching and the focused signed-event, amount, currency, and duplicate assertions.
- Not done: live PayMongo late webhook, currency mismatch, and payment-in-progress behavior; the gateway stub is the current evidence.

## Notes for the reviewer

- Confirm no hosted credit path accepts only `payment_record_id` metadata and that webhook/status races produce one economic result and one notification.
- Expert skills: `migration` from the plan; legacy rows remain fail closed.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: none observed in this branch.
- Review rounds: one independent pass recorded in `review-3-gateway-evidence.md`.
- Automated acceptance coverage: focused cases exercise AC7–AC9 and atomic history writes under AC13.
- Escaped defects: none identified in the independent local review; live PayMongo payload behavior remains unverified.
