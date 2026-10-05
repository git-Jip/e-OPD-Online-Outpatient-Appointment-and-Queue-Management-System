---
artifact: plan
schema: 1
feature: 20261002-payment-release-reverification
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 2: Keep PayMongo checkout in the current tab

- Feature: `.agents/features/20261002-payment-release-reverification/spec.md`
- Design: `.agents/features/20261002-payment-release-reverification/design.md` (revision 2 section)
- Implements decisions: D7-D9
- Spec revision: 2
- Depends on: Plan 1, independently reviewed and passed; D1-D6/AC1-AC8 revalidated unchanged
- Status: plan-approved
- Estimate: about 70-110 lines of diff; split point: after navigation and return-state changes if the diff exceeds about 400 lines

## Goal

Starting patient PayMongo checkout navigates the current browser tab. The existing public checkout result page returns the patient to Payments, where the bill is synchronized without claiming success before PayMongo confirms it.

## Evidence (checked in the repository)

- `client/src/pages/patient/PaymentPage.jsx:786-790,828-920`: checkout tab state, polling, and return query handling.
- `client/src/pages/patient/PaymentPage.jsx:1073-1105,1149-1161`: `window.open(..., "_blank")`, second-tab fallback, and checkout banner.
- `client/src/pages/PaymentReturnPage.jsx:15-83`: existing public return page and Back to my payments link. It handles a no-opener same-tab return without a code change.
- `client/src/App.jsx:64-66`: return page is registered outside protected route groups.
- `server/src/services/paymentService.js:966-968,1040-1045`: PayMongo success and cancellation URLs already return to that page; the checkout API supplies the hosted URL.
- `client/src/services/patientService.js:62-72`: client services create checkout and synchronize payment status.
- `docs/proposed-project.md:139-145`: posted-bill, PayMongo confirmation, and payment-state rules remain authoritative.

## Phases

### Phase 1: Record the one-tab workflow

- Add a concise same-tab checkout and public-return requirement to `docs/proposed-project.md` and `docs/modules/patient/modules.md`.
- Preserve all unrelated pending edits in both documents.

### Phase 2: Navigate in the current tab

- In `PaymentPage.jsx`, create checkout through the existing service and then navigate the current tab to the URL. Remove `window.open`, opener manipulation, the second-tab message and fallback link, and state used only for that link.
- Keep the existing error path: if session creation fails, do not navigate and show the API error.
- Do not change server checkout creation, return URLs, payment method selection, payment amount, or gateway confirmation rules.

### Phase 3: Keep the returned status accurate

- Retain the current public result screen and its Back to my payments link.
- After returning to Payments with success, synchronize that bill. Treat `VERIFIED` as paid and `PENDING_VERIFICATION` as received awaiting review; for any still-unsettled result, show pending confirmation and use the existing ten-second retry loop while the page is open.
- On cancel, keep the existing cancellation message without marking the bill paid. Preserve the current signed-in access gate on the Payments page.

### Phase 4: Verify

- Inspect code paths to confirm no app-initiated new tab remains in patient checkout and no unsettled status is called paid or received.
- Run required project checks. Manually test a real PayMongo test checkout and return when an authenticated patient account is available; report that walkthrough as unverified if it cannot be run.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | none | Project and patient module documentation | AC13 | Documentation diff. |
| T2.2 | T2.1 | `PaymentPage.jsx` checkout start | AC9, AC12 | Navigation diff and browser test/manual checkout. |
| T2.3 | T2.2 | `PaymentPage.jsx` return handling and existing public return route | AC10, AC11 | Return-page link inspection, status-branch diff, existing payment integration tests, real gateway return when available. |

## Tests

- Existing patient and payment QR integration tests protect posted-bill eligibility and gateway confirmation behavior.
- Existing Playwright smoke checks protect public routing, but do not create a real payment session.
- A real PayMongo test checkout is the decisive manual check for the current-tab navigation and return path; record whether it ran.

## Out of scope

- Changes to Plan 1's step-up, role, permission, or personnel MFA behavior.
- Removing the secretary's exceptional payment review decision.
- Changes to amounts, payment states, webhooks, QR lifecycle, or document release eligibility.
- Embedded checkout, payment modal, schema changes, new dependencies, or broad UI redesign.

## Acceptance

- Spec: AC9-AC13 are covered by this plan; AC1-AC8 remain with Plan 1.
- Technical: no server payment policy changes, no new tab target in the patient checkout path, and no new auth bypass on the return route.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test`, `npm run test:e2e` from the repository root, plus `git diff --check` on affected files.
- Manual: patient PayMongo test checkout should stay in the current tab, return to e-OPD, and display a status that matches gateway confirmation. Check cancellation and checkout-creation error behavior if test fixtures permit.

## Expert skills to apply

- No matching expert skill in `.agents/skills/INDEX.md` or the folder scan beyond the SDD workflow skills. Follow the high-risk design and independent review gates.

## Risks and stop points

- A gateway success redirect is not proof of paid status; only the existing status sync/webhook may verify the bill.
- The original checkout tab will no longer remain open for polling. Return query handling must retry when confirmation is delayed.
- Preserve the extensive pre-existing staged and unstaged work in `PaymentPage.jsx` and the documentation. The user previously authorized editing relevant dirty files while preserving their changes.
- The user approved this written plan on 2026-10-02 before implementation.
