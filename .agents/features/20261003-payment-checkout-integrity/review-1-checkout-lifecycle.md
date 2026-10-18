---
artifact: review
schema: 1
feature: 20261003-payment-checkout-integrity
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Checkout lifecycle

- Plan: `plan-2-checkout-lifecycle.md`; approved spec revision 2.
- Date: 2026-10-14.
- Verdict: **changes-requested**.
- Reviewer independence: I implemented none of this payment code and changed no application code, tests, configuration, spec, or plan during this review.
- Baseline: HEAD `48b0cc7`. Plan 2's payment service and tests are already in HEAD, so an isolated implementation diff is unavailable. `git diff --name-only` contains unrelated auth, config, fixture, and documentation work, but no Plan 2 payment-service change. I reviewed the current tree against the approved plan and spec. No `impl-2-checkout-lifecycle.md` exists.
- Expert skill: `migration` (review of durable history, safe retries, partial failure, and rollback compatibility).

## Checks run by this reviewer

| Command | Result |
| --- | --- |
| `npm --prefix server run test:payment-qr` | Passed. The forced review-audit failure and lost-checkout-response log lines are intentional fixtures; exit 0. |
| `npm --prefix server run test:patient` | Passed. |
| `npm --prefix server run test:secretary` | Passed. |
| `npm run lint` | Passed. |
| `npm run build` | Passed with the existing large-chunk warning. |
| `npm run db:validate` | Passed. |
| `npm run test` | Passed, exit 0; the 25-suite chain ended with the administrator suite passing. |
| `npm run test:e2e` | Passed: 33 tests. Development Clerk fetch warnings appeared but did not fail the suite. |

## Acceptance and traceability

| Task / criterion | Review result | Evidence |
| --- | --- | --- |
| T2.1 / AC1 | Met in local stub. | `server/src/services/paymentService.js:106-112,1562-1581,1685-1697`; `server/tests/integration/secretary-payment-qr-flow.test.js:745-765` checks a PHP 150.00 discounted charge from a PHP 200.00 subtotal. |
| T2.1 / AC3 | Met for new sessions. | `paymentService.js:1685-1711,1862-1884,1912-1951` retains expected amount, PHP currency, revision, idempotency key, gateway ID, lifecycle, and audits. |
| T2.2 / AC5 | Partly met. | `paymentService.js:460-552,1732-1767,2114-2119`; `staffOperationsService.js:558-573,784-799`; expiry evidence handling has Finding 2. |
| T2.2 / AC6 | Partly met. | `paymentService.js:278-322,460-552` blocks paid/ongoing/unknown by status, but ignores paid payment evidence when the session status is `expired` (Finding 2). |
| T2.2 / AC10 | Met for concurrent checkout retries in local stub. | `paymentService.js:1598-1722,1887-1996`; `secretary-payment-qr-flow.test.js:1041-1091` checks one gateway create with concurrent replay. |
| T2.3 / AC14 | Partly met. | `paymentService.js:1813-1885,1953-1991` retains a token after uncertain creation or failed local attach. The plan-required remote-success/local-audit-failure proof is absent (Finding 3). |
| T2.3 / AC15 | Met in focused regression to the extent tested. | `paymentService.js:1478-1496,1552-1561`, `allowedOrigin.js:1-45`; the QR/checkout conflict, patient ownership, and secretary scope paths pass. Live gateway return behavior remains unverified. |

## Findings

### F1 — Major: cash choice changes the bill without a required audit entry

`server/src/services/paymentService.js:2122-2192` changes the method to `CASH`, clears checkout fields, increments `billRevision`, and creates a notification, but never writes `auditTrail` in that transaction. The corresponding `ONLINE` choice does write one at `:2091-2099`. Plan 2 Phase 2 requires the revision and audit to commit together, and spec D7 requires local financial changes to roll back if their required audit fails. Add a cash-choice audit in the same transaction and a forced-audit-failure test proving method/revision and checkout state roll back.

### F2 — Blocker: an `expired` status can override paid evidence

`server/src/services/paymentService.js:278-322` inspects `session.attributes.payments` only when `session.attributes.status === "paid"`; `status === "expired"` is then accepted without inspecting paid payments or an in-progress payment intent. After a rejected/ambiguous expiry, a GET response that says `expired` but carries paid evidence would permit cash choice or bill edit. Plan 2 expressly requires inspecting both the session and payment evidence and blocking paid or uncertain outcomes. Require an absence of paid/in-progress evidence before accepting expiry, and add a gateway-stub case where expiry returns 400 and GET reports `expired` with paid evidence. No real PayMongo response with this combination was observed; this is a fail-closed contract gap, not a claim that it has occurred in production.

### F3 — Major: Plan 2's failure evidence is incomplete

`server/tests/integration/secretary-payment-qr-flow.test.js:745-1391` tests discounted checkout, replacement, cash choice, bill edit, paid race, retry, and uncertain expiry. Its only forced audit failure is `PAYMONGO_CHECKOUT_EXCEPTION_REVIEWED` at `:895`, which is Plan 4. No test forces a checkout-created/attached/expired audit failure after a successful remote action, and no test exercises a positive clinic-received settlement while a checkout is active. Plan 2 Phase 3 explicitly lists both. Add deterministic stub cases asserting the new URL or clinic action is withheld, the operation remains recoverable, and no un-audited local change commits.

### F4 — Major: no Plan 2 implementation report

`.agents/features/20261003-payment-checkout-integrity/` has no `impl-2-checkout-lifecycle.md`. The repository workflow requires a factual report per approved plan, including checks and deviations. The current implementation is already in HEAD, so its original isolated diff and original check history cannot be reconstructed. Write a short report identifying the existing code, the fix-round changes, and checks actually run; do not invent earlier results.

## Cross-plan handoff and limits

- Plan 4 owns AC20. During replacement, if the old checkout is paid while its expiry is attempted, reviewing that old exception leaves a `CHECKOUT` token because `staffOperationsService.js:421-441` clears it only when the current checkout ID differs from the reviewed item. `paymentService.js:473-475` then blocks a cash choice or bill edit. The existing test reviews the old session and retries checkout (`secretary-payment-qr-flow.test.js:1132-1159`), but does not test cash or edit after review. Plan 4 must prove its approved unblocking behavior without allowing an uncertain new checkout to bypass review.
- The local tests use a gateway stub. No PayMongo test-mode expiry, payment-in-progress race, hosted return, production gateway, or non-local database was exercised.
- The feature tracker is already modified by another active task, so this review did not edit `.agents/state/tasks.md`. The parent task can record this `changes-requested` verdict without overwriting unrelated work.

Next step: an implementer fixes F1–F3, writes the factual Plan 2 report (F4), and requests an independent Plan 2 re-review. Plans 3–4 remain separate reviews; this plan cannot ship yet.
