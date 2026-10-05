---
artifact: spec
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: spec-approved
risk: high-risk
---

# Assisted patient account setup and record-link review in Patients

- Feature id: 20261002-assisted-patient-account-setup
- Revision: 3
- Status: spec-approved
- Risk lane: high-risk (authentication, patient-record ownership, and health-data access)
- Approved by: user, 2026-10-02; D9 and D1 eligibility clarified by user, 2026-10-05
- Related decisions: none new. The authoritative scope was updated in `docs/proposed-project.md` before this spec.

## Problem

OPD staff can register a walk-in patient, but the resulting hospital record cannot be used to sign in. That is appropriate when a patient has no email or does not want the portal, but a patient who does want help getting online must currently sign up independently and then request an in-person record link. The separate OPD Record links page adds another place for staff to check. The approved change lets OPD staff start an optional account invitation without knowing the patient's credentials and moves link review into Patients without weakening identity checks.

Facts found in the code:

- `server/src/services/walkInService.js` creates a `STAFF_REGISTERED` user with a synthetic `walkin.*@local.eopd` email, no Clerk identity, and a Patient record; walk-in duplicate checks occur before creation.
- `server/src/services/patientMatchService.js` treats only a `STAFF_REGISTERED` user with no Clerk identity as a claimable shell; matching details open a claim, not proof of ownership.
- `server/src/services/authService.js` requires a verified primary Clerk email and legal consent for an online account, and refuses to bind a Clerk identity to a counter shell merely because emails match.
- `clerk.config.patch.json` requires email and username at sign-up and disables phone authentication. `server/prisma/schema.prisma` makes `User.email` unique but not `Patient.contactNumber`.
- `client/src/App.jsx` and `client/src/components/navigation/dashboardNavigation.js` currently expose a separate `/staff/record-claims` page and navigation item. `client/src/pages/opd-staff/StaffPatientsPage.jsx` renders the shared patient directory.
- `server/src/routes/staffRoutes.js` protects record-link review and duplicate flags with `PATIENT_RECORD_CLAIM_REVIEW`; approval and rejection also require recent staff reverification.
- Clerk documents [invitations](https://clerk.com/docs/guides/users/inviting) as an email-link signup flow. Its [backend user-creation API](https://clerk.com/docs/reference/backend/user/create-user) marks supplied emails verified by default, so the plan must not mistake backend creation for proof that the patient controls the mailbox.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | May staff offer online access during walk-in registration? | Yes, OPD staff may offer optional assisted setup for a new walk-in or a selected existing active, unlinked counter-created patient record eligible for the existing record-claim flow. The patient must opt in and supply an email for an invitation. Other selected records still receive their walk-in visit without an invitation. | Helps less technical patients without offering an account path that cannot later claim the selected record. |
| D2 | Who chooses the login credentials? | The patient chooses the username and password privately during patient-owned activation. OPD staff never set, view, print, or hand out a usable temporary password. | Staff-known credentials can be copied or reused and do not establish patient control. |
| D3 | What happens without email or when help is declined? | Keep a non-sign-in hospital record and complete normal walk-in registration and queue assignment. Portal activation waits until the patient has an email they can verify. | Current Clerk and server authentication require verified email; care must not depend on it. |
| D4 | Does staff-started setup replace patient self-signup? | No. Patients can still sign up themselves. A later self-signup may request a link to an existing counter record. | Patients who prefer self-service should not be forced through the counter. |
| D5 | Does an invitation or matching email grant record access? | No. The invitation can establish an online identity only. Linking a counter record requires an explicit OPD staff decision after checking the patient's physical ID in person; existing claim protections remain. | Mailbox control is not proof of ownership of health history. |
| D6 | What happens to the standalone Record links module? | Move link requests, identity comparison, review actions, and read-only possible-duplicate follow-up into OPD Patients; only then remove the separate page and navigation item. | Reduces navigation without stranding pending requests or removing safeguards. |
| D7 | Who can review and what checks remain? | Keep the separate `PATIENT_RECORD_CLAIM_REVIEW` permission, recent strict staff reverification for decisions, rejection note, audit trail, competing-claim handling, and patient notification. | Moving the screen must not weaken the server's ownership controls. |
| D8 | May two history-bearing records be merged automatically? | No. Continue to flag them for manual follow-up; do not auto-merge appointments, bills, requests, queue entries, or history. | The project has not decided how to reconcile two populated records. |
| D9 | Where may the invitation email be stored? | Pass it to Clerk to create the invitation. Do not persist the invitation address on the counter-created record, in an e-OPD audit row, or in another invitation-time local record or log. After the patient owns and activates a separate online account, the existing sign-up flow may store that account's verified email on its own `User` row. | Keeps the counter record unclaimable by email alone and avoids an unnecessary copy of the invitation address while preserving normal patient sign-up. |

## Out of scope

- Staff-generated default or temporary patient passwords: rejected in D2 because staff would know a usable secret.
- Phone-number sign-in, SMS authentication, or email-free portal activation: postponed; they require a separate authentication-policy decision.
- Automatic linking by email, phone, invitation token, or demographic match: rejected in D5.
- Removing record-link approval or possible-duplicate visibility: rejected in D6-D7.
- Changing whether a patient with a pending record-link request may use other portal features: not decided here; preserve the existing gate.
- Reconciling two patient records that both hold visit history: postponed in D8.
- Changing doctor-secretary authority to create first-time patient records or invite patients: not part of D1.

## Acceptance criteria

- AC1: WHEN OPD staff registers a new walk-in or selects an existing active, unlinked counter-created patient record eligible for the existing record-claim flow, THE SYSTEM SHALL offer assisted online account setup as an optional choice without requiring it for visit registration. For any other selected record, THE SYSTEM SHALL register the visit without offering an invitation.
- AC2: IF the patient declines online access or does not provide an email, THEN THE SYSTEM SHALL complete the hospital record, visit, and queue workflow without creating an online invitation or usable sign-in identity for that record.
- AC3: WHEN an opted-in patient provides an email, THE SYSTEM SHALL allow OPD staff to initiate patient-owned account activation without asking staff to choose, view, store, print, or disclose a patient password.
- AC4: WHEN the patient activates the invitation, THE SYSTEM SHALL require proof of control of the invited email, the patient's own username and password, and the patient's legal consent before online account use.
- AC5: IF an invitation fails, expires, is declined, or the email is already in use, THEN THE SYSTEM SHALL leave the hospital record and walk-in visit intact and SHALL NOT create a second usable patient identity or silently link records.
- AC6: WHILE an invitation exists or an invited account has activated but its record is unlinked, THE SYSTEM SHALL NOT expose the counter record's visits, queue, payments, documents, or notifications to that account.
- AC7: WHEN an OPD staff member links an activated or self-signed-up account to a counter record, THE SYSTEM SHALL require in-person physical-ID verification, the record-link permission, a current strict staff reverification, and an attributable approval before ownership transfers.
- AC8: IF an account's email, phone number, name, or birth date matches a counter record without an approved claim, THEN THE SYSTEM SHALL NOT link that record automatically.
- AC9: WHEN a patient self-signs up, THE SYSTEM SHALL keep the existing self-service signup and staff-verified record-claim path available.
- AC10: WHEN OPD staff open Patients, THE SYSTEM SHALL provide the existing link-request worklist, status filtering, frozen claimant-versus-counter identity comparison, approval/rejection controls, and read-only possible-duplicate follow-up there.
- AC11: IF a link request was pending before the separate page is removed, THEN THE SYSTEM SHALL keep it reviewable from OPD Patients, with its status, evidence, and history preserved.
- AC12: WHEN a link request is rejected, THE SYSTEM SHALL require a review note, notify the patient, and audit the decision.
- AC13: WHEN a link request is approved, THE SYSTEM SHALL preserve the existing competing-claim, account-transfer, notification, and audit safeguards.
- AC14: IF a caller lacks OPD staff authority or `PATIENT_RECORD_CLAIM_REVIEW`, THEN THE SYSTEM SHALL refuse record-link review even when the review interface is reached through Patients.
- AC15: WHEN the standalone Record links navigation and page are retired, THE SYSTEM SHALL keep existing links to `/staff/record-claims` from becoming a dead end by directing authorized users to the equivalent Patients view.
- AC16: IF two patient records both carry visit history, THEN THE SYSTEM SHALL flag them for manual follow-up and SHALL NOT merge them automatically.
- AC17: WHEN OPD staff initiate an account invitation, THE SYSTEM SHALL pass the supplied address to Clerk without persisting that invitation address on the counter record, in an audit entry, or in another invitation-time local record or log. WHEN the patient later completes their own online sign-up, THE SYSTEM MAY store the verified email on that separate online account as it does for ordinary sign-up.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | No staff-known patient credential, server-side email auto-verification, or automatic record binding; preserve Clerk verified-email/legal-consent gates, record-claim permission, strict staff reverification, and role checks. | Auth and record-claim integration tests for invited, self-signed-up, unauthorized, and collision paths; AC3-8, AC14. |
| Privacy | Invitation responses and public signup must not reveal whether a named person is a hospital patient. No invitation address, token, password, or full health identity is persisted in invitation-time local records or logs. The patient's verified email may be stored on their separate online account after patient-owned sign-up. | Review API payloads/logs, audit fields, and masked-match tests; AC3, AC6, AC8, AC17. |
| Accessibility | Opt-in, activation guidance, pending state, worklist filters, and review decisions have clear text labels and keyboard access; status is not color-only. | Manual keyboard and screen-reader checks; AC1, AC10-13. |
| Performance | Adding invitation status and review surfaces must not slow routine patient search or walk-in queue assignment materially. | Query review and existing walk-in/Patients checks; AC1-2, AC10. |
| Observability | Record invitation initiation, delivery outcome where available, approval/rejection actor, and failed conflicts without logging secrets or invitation links. | Audit and error-path tests; AC3, AC5, AC7, AC12-13. |
| Rollback | Account invitation failure cannot roll back care. The old review path stays functional until the Patients replacement is verified; no pending claim is discarded. | Failure-injection and pre/post-move checks; AC2, AC5, AC11, AC15. |

## Follow-ups

- Validate the exact Clerk invitation and legal-consent behavior with the configured instance during planning; do not use backend `createUser()` defaults as email verification.
- Decide separately whether patients without email should ever get portal access through another factor.
- Decide separately whether a patient may book while a record-link request is pending.
- Sequence implementation with `20261002-patient-directory-archive`; both will touch the OPD Patients surface, and the repository requires one feature at a time per file.
- Align role-specific module documentation with the implemented navigation after this feature is built.

## Change log

- 2026-10-02: spec approved. Revision 1.
- 2026-10-05: revision 2 records the user's invitation-email storage decision as D9/AC17. D1-D8 and AC1-AC16 retain their approved meaning.
- 2026-10-05: revision 3 clarifies D1/AC1 per the user's decision: existing records must be active, unlinked, counter-created and claimable; a null Clerk ID alone is insufficient. Plans require revalidation against revision 3.
