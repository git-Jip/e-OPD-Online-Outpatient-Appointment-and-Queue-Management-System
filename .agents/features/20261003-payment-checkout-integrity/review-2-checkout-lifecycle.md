---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: pass
risk: high-risk
---

# Review 2: Checkout lifecycle

- Plan: `plan-2-checkout-lifecycle.md`; approved spec revision 2.
- Date: 2026-10-14.
- Verdict: **pass for Plan 2 only**. Plans 3–4 remain on the feature-level no-ship hold.
- Reviewer independence: I wrote Review 1, but implemented none of the Plan 2 application or test changes. This round changed no application code, test, config, spec, plan, or implementation report.
- Baseline: HEAD `48b0cc7`. The original Plan 2 code is already in HEAD, so its original isolated diff remains unavailable. This fix round's `git diff` contains only `server/src/services/paymentService.js` and `server/tests/integration/secretary-payment-qr-flow.test.js` for Plan 2; other working-tree changes belong to separate tasks. I read `impl-2-checkout-lifecycle.md`, Review 1, the plan and approved spec.
- Expert skill: `migration` (durable retries and fail-closed partial gateway outcomes).

## Checks

| Command | Reviewer result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed, exit 0. Forced audit exceptions and lost checkout responses are intentional test fixtures. |
| `npm run lint` | Passed. |
| `npm run db:validate` | Passed. |
| `npm run build` | Passed, with the existing large-chunk warning. |
| `npm run test`, `npm run test:e2e` | Not rerun in this fix-round review. The implementer report records a passing full 25-suite chain and 33 browser tests on this fix; Review 1 independently ran both before these narrow changes. |

## Review 1 findings

| Finding | Resolution and evidence |
| --- | --- |
| F1: cash choice without audit | **Resolved.** `paymentService.js:2140-2218` writes `PATIENT_CASH_ONSITE_SELECTED` in the same transaction as the method/revision update and notification. `secretary-payment-qr-flow.test.js:807-844` forces that audit to fail and verifies method, revision, checkout reference, notification count, and audit count remain unchanged; a valid retry writes one audit row. |
| F2: expired session accepted despite paid evidence | **Resolved for the specified response shapes.** `paymentService.js:206-211,282-340` merges direct and payment-intent payment arrays and blocks expiry on paid payments, succeeded/processing intent, or unresolved payment status even if the session says `expired`. The paid-evidence case applies the matching payment and blocks cash (`secretary-payment-qr-flow.test.js:1421-1453`); a processing intent leaves the bill unchanged (`:1455-1482`). No real PayMongo response of this shape was observed; the tests are deterministic stubs. |
| F3: missing remote-success/local-failure and clinic receipt proof | **Resolved.** `secretary-payment-qr-flow.test.js:784-844` forces remote expiry followed by audit failure, retains the operation token, and completes cash selection on retry. `:849-882` forces checkout-created audit failure after remote creation, withholds the URL, and retries the same idempotency key without a second gateway create. `:884-943` proves positive clinic receipt expires the active checkout and blocks while a payment intent is processing. |
| F4: no Plan 2 implementation report | **Resolved.** `impl-2-checkout-lifecycle.md` records the existing implementation, exact fix-round files, check results, and live-gateway limits without inventing the original change history. |

## Acceptance and scope

| Task / criterion | Verdict | Evidence |
| --- | --- | --- |
| T2.1 / AC1, AC3 | Met in local stub. | Exact positive PHP net line item and retained history remain in `paymentService.js:106-112,1580-1729,1881-1969`; tested at `secretary-payment-qr-flow.test.js:745-765`. |
| T2.2 / AC5, AC6, AC10 | Met in local stub. | Expiry and paid/processing fail-closed paths at `paymentService.js:282-340,478-570`; concurrent idempotent retry at `:1616-1740`; tests at `secretary-payment-qr-flow.test.js:1191-1241,1421-1482`. |
| T2.3 / AC14, AC15 | Met in local stub. | Remote-success/local-audit-failure retries and cash/clinic/QR regressions in the focused suite. The payment route still checks patient ownership and uses allowed return origin (`paymentService.js:1496-1579`; `server/src/config/allowedOrigin.js`). |

The Plan 2 diff is confined to the cash audit, checkout evidence parsing, and targeted integration cases. No schema, dependency, gateway configuration, production data, or non-local database was changed in this review.

## Remaining feature-level limits

- Plan 4 owns AC20. The previously observed reviewed-exception token hold remains a handoff: `staffOperationsService.js:421-441` may leave a `CHECKOUT` token after the old session is paid during replacement and reviewed, preventing a later cash choice or edit. Plan 2's pass does not approve that behavior or waive Plan 4's test.
- PayMongo test-mode expiry, payment-in-progress races, and hosted return still need operational verification before real-patient reliance. The local stub does not prove the gateway's live response shapes.
- Plans 3–4 share payment files and still require independent review before the feature can ship. This review does not update `.agents/state/tasks.md`, which already has edits owned by the parent task.

Next step: proceed to independent Plan 3 review, while retaining the complete payment feature's no-ship hold until Plan 4 also passes.
