---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 5
status: plan-approved
risk: high-risk
---

# Plan 2: Request invitations from Walk-in Patient information

- Feature: .agents/features/20261002-assisted-patient-account-setup/spec.md
- Spec revision: 5
- Design: .agents/features/20261002-assisted-patient-account-setup/design.md, revision 5
- Implements decisions: D1-D3, D9
- Depends on: committed historical Plan 1 server invitation work (8b947ba)
- Status: plan-approved
- Approval note: user directed "finish the Plan 2's UI first" on 2026-10-08. This approves revision-5 UI implementation; live invitation sending remains a separate external-message boundary.
- Estimate: about 120-220 changed lines from the current local UI, plus focused test updates; split after UI changes if the reviewable diff approaches 400 lines

## Goal

An OPD staff member enters a patient-agreed email directly in Patient information. Saving an eligible walk-in automatically requests a Clerk invitation after care is committed. Empty or ineligible email does not. The patient chooses password or verified Google signup privately; normal verified-email and consent gates remain. A failed invitation never loses the visit or queue.

## Evidence checked in this worktree

- client/src/pages/common/WalkInPatientInformation.jsx:378-410 hides email behind an opt-in checkbox. This is the stale revision-4 local implementation.
- client/src/pages/common/WalkInRegistrationPage.jsx:37-38 and :238-245 stores invitePatient and sends it only when checked. The page is already near the 500-line hard limit.
- server/src/common/validators/staffSchemas.js:21-26 accepts invitePatient and conditional inviteEmail; the existing server can receive a Boolean derived from an eligible nonempty email.
- server/src/services/walkInService.js:287-295 returns patientSource and invitationEligible; :325-348 calls invitation only after visit commit.
- client/src/pages/opd-staff/StaffWalkInPage.jsx supplies invitation capability to the shared form. The secretary wrapper does not.
- impl-2-walk-in-invitation-ui.md records the earlier local work; no independent revision-5 review or completed live Clerk activation is recorded.

## Phases

### Phase 1: Make email the single invitation choice

- Remove the separate opt-in checkbox and invitePatient UI state. Show an optional labelled Patient email field only for a new walk-in or selected active, unlinked counter-created record when OPD invitation capability is present.
- Explain that entering a patient-agreed email sends an invitation when the visit is registered. A blank field means no invitation. Do not show a password field or echo the address after registration.
- On submit, trim email and derive the existing server's invitePatient Boolean from eligibility and nonempty email. Preserve server validation and eligibility as authority. Clear stale email on selecting an ineligible or online Patient, changing registration mode, and starting another registration.
- Keep new/existing search, duplicate handling, visit details, queue creation and secretary behavior intact. Extract the email control into a small child if needed to keep both files below 500 lines.

### Phase 2: Verify the existing server boundary and live signup

- Recheck the committed Plan 1 path for no-email, eligible, ineligible, already-used address and invitation-provider failure. It must not create a second usable patient identity, link by email or roll back the saved visit/queue.
- Confirm response wording says Clerk accepted a request, not that the message reached the inbox. Confirm no invitation address is written to counter User/Patient, local invitation records, audit or logs; only the patient's later verified online User may store email.
- In a configured development instance, follow one consented invitation through patient-owned password signup and one verified Google path if available. Record actual verified-email, legal-consent and account activation outcomes. A screenshot of the signup page alone is not completion evidence.

## Tasks and traceability

| Task | Depends on | Files/area | Primary AC | Test or manual evidence |
| --- | --- | --- | --- | --- |
| T2.1 | Plan 1 | Patient information and shared form | AC1 | OPD new/eligible/ineligible selections, no checkbox, field label and keyboard check |
| T2.2 | T2.1 | shared form and invitation response | AC2, AC3 | no-email and agreed-email integration/browser cases; queue persists and feedback says request accepted |
| T2.3 | T2.2 | Clerk signup boundary | AC4, AC5 | real development signup and consent; provider failure/already-used/expired cases preserve care and no ownership |
| T2.4 | T2.2 | invitation privacy | AC17 | inspect local writes and safe audit/log tests; online User email appears only after verified signup |

## Tests

- Extend existing walk-in invitation integration tests for empty/eligible/ineligible email, provider outcomes and care preservation. Do not add a client test library for this placement alone.
- Use signed-in OPD and secretary browser/manual checks for visibility, reset, keyboard labels and response text.
- Record a real Clerk development result, including any failure. Mocks do not establish email delivery, Google verification or consent.

## Out of scope

- Staff-created passwords; phone or SMS sign-in; email-free portal access; ownership by email, phone, invitation or demographics; changing pending-request portal gates; merging two history-bearing Patients; doctor-secretary invitation authority.
- Counter code, transfer, older-record ID check, request resolution and Record links retirement belong to Plans 3-7. Invitation resend/revocation is a separate decision.

## Acceptance

- Primary spec criteria: AC1-AC5 and AC17. The previous Plan 1 commit supplies part of their server behavior, but the revision-5 end-to-end check belongs here.
- No invitation email, token or credential appears in an invitation-time local record or log. No file exceeds 500 lines.

## Verification

- Commands after implementation: npm run lint; npm run build; npm run db:validate; npm --prefix server run test:walk-in-invitation. Run mutating tests only on the confirmed disposable local database.
- Manual: OPD and secretary paths, new/eligible/ineligible record, empty/accepted/failure feedback, live Clerk activation with verified email and consent.
- Independent reviewer checks the real worktree diff and evidence against spec revision 5. Prior partial implementation is not a pass.

## Expert skills to apply

- No matching project expert skill for this invitation form step; use sdd-implement and independent sdd-review.

## Risks and stop points

- A missing or failed live Clerk check blocks a Plan 2 acceptance pass; report it rather than inferring success from a request response.
- The patient-question feature plans also target shared form/router files. Implement this feature first and revalidate that feature afterward; do not work on shared files in parallel.
- This plan does not authorize sending another real invitation, committing or pushing. Follow the user's existing test-email authorization and project external-message boundary when implementation reaches live verification.
