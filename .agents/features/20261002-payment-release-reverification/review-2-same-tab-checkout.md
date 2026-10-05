---
artifact: review
schema: 1
feature: 20261002-payment-release-reverification
revision: 2
status: pass
risk: high-risk
---

# Review 2: Same-tab PayMongo checkout

- Plan: `plan-2-same-tab-checkout.md`
- Spec: `spec.md`, revision 2
- Reviewer: independent `same_tab_payment_review` agent
- Independent from implementation: yes; this agent made no application, spec, plan, or implementation-report edits.
- Baseline: `HEAD` was `f53709b8fd4d5a1c4a5c97b5c11d051a291be585`. An isolated clean Plan 2 baseline is unavailable because the checkout has broad staged and unstaged prior work. The index version of `PaymentPage.jsx` already had `window.location.assign`; the pre-Plan-2 dirty working tree had `window.open(..., "_blank")` and a second-tab fallback, as recorded by the implementing agent. The index-to-working-tree diff therefore does not alone identify Plan 2's navigation change.
- Diff scope: `git status --short`, unstaged and staged diffs of `client/src/pages/patient/PaymentPage.jsx`, `docs/proposed-project.md`, and `docs/modules/patient/modules.md`; inspection of `client/src/pages/PaymentReturnPage.jsx`, `client/src/App.jsx`, `client/src/routes/ProtectedRoute.jsx`, `client/src/contexts/AuthContext.jsx`, `client/src/services/patientService.js`, and `server/src/services/paymentService.js`. Earlier UI changes in the large payment-page diff are not attributed to Plan 2.
- Expert skills: `sdd-review` (workflow). `.agents/skills/INDEX.md` and the folder scan contained no matching expert skill.

## Round 1 (2026-10-02)

- Scope reviewed: all of Plan 2; Plan 1's D1-D6 and AC1-AC8 remain covered by the passing `review-1-remove-step-up.md` and were not changed by this plan.
- Verdict: **pass**.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `npm run check` | Passed, exit 0. Its `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test` (16 chained server suites), and `npm run test:e2e` (8 browser smoke tests) all passed. Build emitted the known >500 kB chunk warning. E2E emitted Clerk development-key and intermittent `Failed to fetch` warnings without test failures. |
| `git -c core.autocrlf=false diff --check -- client/src/pages/patient/PaymentPage.jsx docs/proposed-project.md docs/modules/patient/modules.md` | Passed, exit 0. |

### Acceptance

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC9 | Yes by code inspection; real gateway navigation unverified | `client/src/pages/patient/PaymentPage.jsx:1057-1069` creates checkout then uses `window.location.assign(checkout.checkoutUrl)`; a source search found no `window.open` or `_blank` checkout path. |
| AC10 | Yes by route and link inspection; real return unverified | `server/src/services/paymentService.js:963-968,988-1002` sends success/cancel to `/payment-return`; `client/src/App.jsx:64-66` registers that public route; `client/src/pages/PaymentReturnPage.jsx:15-28,56-83` displays the result and links to `/patient/payments` with payment ID/outcome in a no-opener same-tab return. `client/src/routes/ProtectedRoute.jsx:11-41` waits for auth restoration and guards the Payments page. |
| AC11 | Yes by status and service inspection; real gateway timing unverified | `client/src/pages/patient/PaymentPage.jsx:819-863,887-916` retries an unsettled returned bill every ten seconds while visible, calls the authenticated sync service, and says paid only for `VERIFIED`; `PENDING_VERIFICATION` says received awaiting review. `server/src/services/paymentService.js:309-340,1049-1087` verifies only gateway-reported paid events and enforces patient ownership. |
| AC12 | Yes by code inspection | `client/src/pages/patient/PaymentPage.jsx:1057-1069` navigates only after successful checkout creation; the catch displays the API error on the Payments page. |
| AC13 | Yes | `docs/proposed-project.md:140` and `docs/modules/patient/modules.md:166` describe same-tab checkout, public return, and pending gateway confirmation. |

### Traceability

| Task | Test or evidence | Result |
| --- | --- | --- |
| T2.1 | Requirements diff at `docs/proposed-project.md:140` and patient module at `docs/modules/patient/modules.md:166` | Met (AC13). |
| T2.2 | Checkout call and navigation at `PaymentPage.jsx:1057-1069`; code search for new-tab APIs; full check | Met by code (AC9, AC12); live checkout unverified. |
| T2.3 | Public result route/link, protected return route, client reconciliation, and server gateway-confirmation code; patient integration and browser smoke suites passed | Met by code (AC10, AC11); live gateway return unverified. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | minor | A permanent return-sync error, such as an invalid or non-owned payment ID, is treated as pending confirmation and retried every ten seconds. The first error is also cleared when the payment list reloads. This is limited to malformed or inaccessible return links and does not mark a bill paid. | `client/src/pages/patient/PaymentPage.jsx:905-909,827-855` | Distinguish non-retryable 4xx responses from delayed gateway or network responses; keep the error visible and stop polling for a non-retryable return. |

### Scope and remaining verification

- No Plan 2 change to server payment policy, webhook processing, schema, dependencies, or the public return-page implementation was found. The existing return URLs and route were inspected because they are required for this flow; their broad working-tree changes predate this plan.
- The browser suite covers public routing but does not authenticate as a patient or complete a PayMongo transaction. A real PayMongo test checkout in a signed-in patient session, including success, delayed confirmation, cancellation, and checkout-creation failure, remains **unverified**. In particular, the reported runtime new-tab symptom has not been reproduced against the newly built client or an installed PWA. Verify that an installed PWA has refreshed to this build before relying on the runtime result.
- No commit, push, deployment, or external payment was performed by this reviewer.

## Round 2 (2026-10-02)

- Scope reviewed: focused fix for F1 in `client/src/pages/patient/PaymentPage.jsx`.
- Verdict: **pass**; F1 is resolved. No blocker, major, or remaining minor finding attributable to Plan 2.

### Checks after the focused fix

| Command | Result |
| --- | --- |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; the known >500 kB chunk warning remained. |
| `git -c core.autocrlf=false diff --check -- client/src/pages/patient/PaymentPage.jsx` | Passed, exit 0. |

The complete `npm run check` passed earlier in Round 1 before this small client-only error-handling fix. The server and browser suites were not repeated after it because neither tests this return-error branch; the focused lint, build, and code review address the changed path.

### Resolution and acceptance

- F1 resolved: the first returned-payment sync and subsequent retries now distinguish non-retryable 4xx errors from retryable gateway, network, 408, and 429 failures at `PaymentPage.jsx:847-855,914-923`. A non-retryable response stops polling and clears the pending message; its dedicated error remains visible across payment-list refresh at `PaymentPage.jsx:780,1135-1138`. A new checkout clears that error at `PaymentPage.jsx:1072-1080`.
- AC9-AC13 remain met by the Round 1 evidence. The focused fix does not change current-tab navigation, the public return route, the authentication gate, or the gateway-confirmed paid/received branches. A real authenticated PayMongo test checkout remains unverified.
