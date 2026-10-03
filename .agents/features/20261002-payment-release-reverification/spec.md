---
artifact: spec
schema: 1
feature: 20261002-payment-release-reverification
revision: 2
status: spec-approved
risk: high-risk
---

# Remove extra verification from release and payments

- Feature id: 20261002-payment-release-reverification
- Revision: 2
- Status: spec-approved
- Risk lane: high-risk (authentication and payments)
- Approved by: user, 2026-10-02 (confirmed the scope after the existing-work warning)
- Related decisions: `.agents/decisions/0001-payment-release-reverification-exceptions.md` (accepted)

## Problem

The user wants doctors to release prepared medical-request documents, and patients and doctor secretaries to perform payment actions, without an additional Clerk reverification dialog. The normal signed-in session, role access, personnel MFA at sign-in, payment confirmation, and paid-before-release rules still apply. The authoritative scope in `docs/proposed-project.md` was updated to reflect the user-approved exception before this spec. After Plan 1 passed review, the user reported that patient PayMongo checkout opens a new tab and requested that checkout stay in the current tab.

Facts found in the code:

- `server/src/routes/doctorModuleRoutes.js:94-99` requires reverification for doctor document release, and lines 110-132 do the same for four secretary payment endpoints.
- `server/src/routes/patientRoutes.js:77-90` requires reverification for hosted checkout and pay-onsite selection.
- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx:80`, `client/src/pages/patient/PaymentPage.jsx:776-777`, and `client/src/pages/common/PaymentWorkspacePage.jsx:861-870` wrap those actions in Clerk reverification.
- `server/src/routes/doctorModuleRoutes.js:49-55` and `server/src/routes/patientRoutes.js:46-52` enforce authentication, role and local permission on the whole route groups. `server/src/middleware/auth.js` enforces personnel MFA during authentication.
- `docs/proposed-project.md:131-148` requires payment posting, received-money recording, and gateway confirmation rules; `docs/proposed-project.md:89-91` requires verified payment before document release.
- `client/src/pages/patient/PaymentPage.jsx:1073-1105` starts checkout with `window.open(..., "_blank")`, stores a second-tab fallback link, and polls the original tab. `client/src/pages/PaymentReturnPage.jsx:15-83` already provides a public same-tab return screen with a link back to Payments; `server/src/services/paymentService.js:966-968` sends PayMongo success/cancel returns there.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Which doctor action loses the extra challenge? | Medical-request document release only. Upload, replace and delete retain it. | The user singled out release. |
| D2 | Which patient payment actions lose the extra challenge? | Starting hosted checkout, requesting cash payment onsite, and changing that payment choice. | All are actions on the patient payment page. |
| D3 | Which secretary payment actions lose the extra challenge? | Posting or changing a bill, recording clinic-received payment, generating a payment QR, and reviewing an exceptional payment. | The user said payment transactions for secretaries, including the exceptional review workflow; the payment decision itself remains. |
| D4 | What security stays? | Normal session authentication, role and permission checks, personnel MFA at sign-in, and reverification on all other protected actions. | The user requested removal of the second prompt on named workflows, not broader access. |
| D5 | What financial and release rules stay? | Preserve posted-bill and amount rules, gateway confirmation for online or QR payments, secretary-only manual review, and verified payment before document release. | Eliminates extra authentication friction without allowing unpaid releases or unconfirmed payments. |
| D6 | What should users see? | Named actions complete through their existing success or error flows without a Clerk reverification dialog. | The extra dialog is the reported problem. |
| D7 | Where should PayMongo checkout open? | Navigate the current tab to the secure PayMongo hosted checkout URL; do not open a second tab or show a new-tab fallback. | The user explicitly requested one-tab checkout. |
| D8 | What happens when PayMongo returns? | Use the existing public checkout result screen in the same tab, with its Back to my payments link. The Payments page then reconciles the specific bill. | The public route already handles a cold return without exposing patient data before the Clerk session restores. |
| D9 | What if gateway confirmation is delayed? | Show a pending-confirmation message and retry the existing authenticated status check while the Payments page remains open; mark paid only after gateway confirmation. | A successful browser redirect is not proof that the payment has settled. |

## Out of scope

- Removing the secretary's exceptional Verify or Reject payment decision: the request concerns the extra Clerk challenge, not the payment-state decision.
- Disabling personnel sign-in MFA or changing account security, profile, upload/delete, patient document-download, admin, backup, or record-claim reverification: unrelated security controls.
- Changing payment amounts, statuses, gateway integration, webhooks, QR lifecycle, or medical-request release eligibility: unrelated business rules.
- Schema changes, new dependencies, and UI redesign: unnecessary for this behavior change.
- Embedded PayMongo checkout or a payment modal: the secure hosted checkout can use the current browser tab.

## Acceptance criteria

- AC1: WHEN an authorized doctor releases a prepared medical-request document with verified payment, THE SYSTEM SHALL complete the release without a Clerk reverification challenge.
- AC2: IF a doctor tries to release a request without a verified payment or without permission, THEN THE SYSTEM SHALL reject the release under the existing rules.
- AC3: WHEN an authorized patient chooses cash onsite, changes the payment choice, or starts hosted checkout for an eligible bill, THE SYSTEM SHALL perform the action without a Clerk reverification challenge.
- AC4: WHEN an authorized doctor secretary posts or edits a bill, records clinic-received payment, generates a payment QR, or reviews an exceptional payment, THE SYSTEM SHALL perform the action without a Clerk reverification challenge.
- AC5: IF a payment action violates its posted-bill, amount, gateway-confirmation, patient-ownership, assigned-doctor, or other existing eligibility rule, THEN THE SYSTEM SHALL reject it or keep the payment unverified as that rule requires.
- AC6: THE SYSTEM SHALL continue requiring authenticated role and permission access, including personnel MFA at sign-in, for these routes.
- AC7: THE SYSTEM SHALL keep Clerk reverification on doctor document upload and delete and on unrelated protected actions.
- AC8: THE SYSTEM SHALL describe the new exception consistently in the project requirements, role module documentation, security setup, and project rule summary.
- AC9: WHEN an eligible patient chooses online checkout and PayMongo returns a checkout URL, THE SYSTEM SHALL navigate the current tab to that URL without opening a new tab.
- AC10: WHEN PayMongo returns to e-OPD after success or cancellation, THE SYSTEM SHALL show the existing public result screen in the same tab and provide a path back to the patient's Payments page.
- AC11: IF PayMongo has not confirmed payment when the patient returns, THEN THE SYSTEM SHALL show that confirmation is pending, retry status reconciliation while the Payments page remains open, and avoid claiming the bill is paid or received.
- AC12: IF creating the checkout session fails, THEN THE SYSTEM SHALL stay on the Payments page and show the existing error without navigating away.
- AC13: THE SYSTEM SHALL describe the same-tab PayMongo checkout and return path in the project and patient module requirements.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Remove step-up only at the named route boundaries and corresponding client calls; keep all group auth and authorization middleware. | Route inspection and targeted integration tests. |
| Privacy | Patient payment and document data remain limited to the signed-in record and assigned clinical role. | Existing ownership checks plus focused route tests. |
| Accessibility | No new controls are added; existing action feedback remains. | Manual page review. |
| Performance | Plan 1 adds no network round trip. The same-tab return uses the existing sync endpoint and bounded interval cadence while confirmation is pending. | Code review and focused browser check. |
| Observability | Existing payment and release audit/notification paths remain intact. | Service diff review and existing integration checks. |
| Rollback | Restore the named route middleware and client wrappers for Plan 1, or the prior checkout tab navigation for Plan 2, and restore the matching requirement wording. No data migration is involved. | File-scoped revert plan. |

## Follow-ups

- Confirm in a real Clerk session that none of the named actions opens a second verification dialog; integration fixtures bypass step-up by design.
- Confirm the same-tab checkout and return with a real PayMongo test checkout; the current Playwright smoke tests do not make a gateway payment.
- The project-wide decision was accepted during plan approval.

## Change log

- 2026-10-02: Revision 1 approved by user after confirming the exact exception scope.
- 2026-10-02: Revision 2 adds D7-D9 and AC9-AC13 after the user requested same-tab PayMongo checkout. D1-D6 and AC1-AC8 are unchanged; Plan 1 implementation and review remain valid after revalidation. Plan 2 is required for the new behavior.
