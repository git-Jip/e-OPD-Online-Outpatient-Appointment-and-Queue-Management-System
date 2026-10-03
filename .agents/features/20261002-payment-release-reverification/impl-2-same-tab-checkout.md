---
artifact: implementation
schema: 1
feature: 20261002-payment-release-reverification
revision: 2
status: ready-for-review
risk: high-risk
---

# Implementation 2: Keep PayMongo checkout in the current tab

- Plan: `plan-2-same-tab-checkout.md`
- Part: all
- Date: 2026-10-02
- Spec revision: 2

## Summary

The patient Payments page now navigates its current tab to the hosted PayMongo checkout URL. The existing public result page supplies a same-tab path back to Payments. After a success return, Payments checks that bill and keeps an unconfirmed result in a pending state with ten-second retries instead of saying payment was received before the gateway confirms it.

## Files changed

| File | Change |
| --- | --- |
| `docs/proposed-project.md` | State the same-tab hosted-checkout and return requirement. |
| `docs/modules/patient/modules.md` | Explain the patient checkout and pending-confirmation return flow. |
| `client/src/pages/patient/PaymentPage.jsx` | Replace `window.open` with current-tab navigation, remove the second-tab fallback, and correct delayed-return status handling. |

The public `PaymentReturnPage.jsx`, PayMongo URLs, API services, webhook, and payment-state services were inspected but not changed. The user had already authorized preserving and editing the existing dirty files. No prior staged/unstaged work was reset or staged.

After Review 2 found that permanent return-sync errors would be retried, the Payments page was updated to stop checking on non-retryable 4xx responses and keep the returned error visible across payment-list refreshes. A fresh online checkout clears that error. Temporary gateway and network failures still retry.

## Deviations from the plan

- None. The existing status warning style is reused while confirmation is pending so the page does not visually signal success early.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; Vite emitted the existing >500 kB chunk warning. |
| `npm run db:validate` | Passed, exit 0; Prisma schema valid. |
| `npm run test` | Passed, exit 0; all 16 chained server suites completed. |
| `npm run test:e2e` | Passed, exit 0; all 8 browser smoke tests completed. Clerk development-key and intermittent fetch warnings did not fail the tests. |
| `git diff --check -- client/src/pages/patient/PaymentPage.jsx docs/proposed-project.md docs/modules/patient/modules.md` | Passed, exit 0; Git only warned about future LF-to-CRLF normalization. |

After the review finding fix, `npm run lint` and `npm run build` passed again (exit 0); the existing Vite chunk-size warning remained. After clearing the error on a fresh checkout, `npm run lint` and the targeted `git -c core.autocrlf=false diff --check` passed again (exit 0). The reviewer will independently assess the changed code.

Pre-existing failures confirmed on the previous commit: none. A clean prior-commit comparison is unavailable because the checkout already had extensive staged and unstaged work.

## Manual checks

- Done: inspected the checkout call, return route, return URL construction, and payment-status branches; confirmed the patient checkout page has no `window.open` or `_blank` checkout target.
- Not done: a real authenticated PayMongo test payment and return. The current browser smoke suite does not sign in as a patient or complete a gateway checkout. No external transaction was initiated.

## Notes for the reviewer

- Review only Plan 2's hunks in `PaymentPage.jsx` and two documentation files; the working-tree diff contains earlier unrelated UI work.
- Confirm a success redirect with `UNPAID` status remains pending and is retried; only `VERIFIED` appears as paid and `PENDING_VERIFICATION` as received awaiting review.
- The existing public result page uses its no-opener branch for the same-tab navigation and links back to `/patient/payments` with the payment ID and checkout outcome.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 1 completed for Plan 2; focused minor finding fix awaiting Round 2 review.
- Automated acceptance coverage: existing gateway/business-rule suites passed; no authenticated browser checkout automation.
- Escaped defects: unknown.
