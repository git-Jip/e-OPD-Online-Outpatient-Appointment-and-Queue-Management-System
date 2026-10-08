---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: plan-approved
risk: high-risk
---

# Plan 5: Patient code entry and profile choices

- Feature: .agents/features/20261002-assisted-patient-account-setup/spec.md
- Spec revision: 5
- Design: .agents/features/20261002-assisted-patient-account-setup/design.md, revision 5
- Implements decisions: D2, D4-D5, D10-D11
- Depends on: independently reviewed Plan 4 server contract; existing revision-4 patient UI is local and must be revalidated
- Status: plan-approved; user approved revision 3 on 2026-10-08.
- Approval note: revision-4 independent review does not approve revision 5; fresh implementation evidence and independent review are required.
- Estimate: about 120-250 new changed lines on top of local revision-4 UI; split patient code status from profile guidance if the reviewable revision-5 delta approaches 400 lines

## Goal

A patient signs up or signs in privately, enters a staff code and sees the actual outcome. A same-registration code that the server has consumed and transferred grants access immediately after refresh. An older-record code clearly waits for staff's ID and account check. Profile match choices keep the draft and direct the patient to the counter without opening a new asynchronous request or second Patient record.

## Evidence checked in this worktree

- client/src/components/patient/PatientCounterConnection.jsx:149 currently tells every code recipient to show ID and wait for staff. This is wrong for revision-5 automatic new-record redemption.
- client/src/pages/patient/PatientRecordLinkPage.jsx hosts code entry and earlier request status/withdrawal; the route is already available before profile completion in client/src/App.jsx:89.
- client/src/pages/patient/PatientProfilePage.jsx handles masked record-match conflicts and draft preservation; client/src/components/patient/ExistingRecordMatchDialog.jsx offers counter or not-mine choices.
- client/src/contexts/AuthContext.jsx refreshUser reads authoritative account ownership; client/src/services/patientService.js owns pairing/claim requests.
- server/src/routes/patientRoutes.js:70-88 keeps own claim read/withdraw and pairing bind/current/cancel above the complete-profile gate.
- The existing review-5 file covers revision-4 UI and account-switch safeguards, not the new automatic transfer response.

## Phases

### Phase 1: Render server-confirmed outcome

- Use the Plan 4 bind response and fresh /auth/me state. For automatic new-record transfer, show connected only after the server reports committed ownership; refresh User/profile and then navigate to the existing patient area. Do not infer ownership from invitation, a successful code format check or a stale client cache.
- For an older-record pairing, say the code has presented the account and staff must check physical ID and the exact signed-in account. Continue to show its bounded current status and cancellation. Do not promise a second review for new-record success.
- On timeout, refresh current pairing and account state; do not replay code automatically. Wrong, expired, cancelled, conflict and no-longer-eligible states give a safe next step without exposing another patient's record.
- Keep raw code only in component memory and clear it after submission, account switch, cancellation or unmount. Preserve patient reverification using existing Clerk challenge; password or verified Google signup continues through normal Clerk flow.

### Phase 2: Preserve profile and pending-request paths

- A masked pre-existing match keeps the entered profile values and offers counter connection or not mine. Counter choice never submits a new async request and never creates another Patient.
- Earlier PENDING rows remain visible with their submitted status, refusal reason and claimant-owned withdrawal. The patient is told to return with ID for the older record. Only server-confirmed ownership changes portal access.
- Preserve the local stale-draft and account-switch protections from revision-4 work. A late response for account A cannot display account A's target or overwrite account B's profile.
- Keep accessible labels, keyboard focus and status text for code, expiry, conflict and connected states.

## Tasks and traceability

| Task | Depends on | Files/area | Primary AC | Test or manual evidence |
| --- | --- | --- | --- | --- |
| T5.1 | Plan 4 | profile match and pending page | AC20 | masked match retains draft; counter choice creates no request/Patient; not-mine and withdrawal work |
| T5.2 | T5.1 | patient code component and auth refresh | supporting AC8/AC24 | new code shows committed access; old code waits for staff; stale account response cannot confer access |

## Tests

- Focused patient UI/browser checks for new and old code responses, timeout/status refresh, account switch, wrong or expired code, legal-consent gate, pending/refusal/withdrawal and profile draft preservation.
- Server integration in Plan 4 remains authority for Patient ownership; UI tests must not treat a mocked BOUND status as transfer.
- A real configured Clerk signup/redemption check remains required before release. Do not claim it from JSX inspection or screenshots of signup alone.

## Out of scope

- Staff-generated credentials, SMS/phone or email-free access; ownership by matching details; merging two Patient histories; weaker older-record ID check, permission, MFA or audit; new async review work; changing pending-account portal eligibility; doctor-secretary authority.
- Staff issuance and confirmation: Plans 3, 4 and 6. Final Record links retirement: Plan 7.

## Acceptance

- Primary spec criterion: AC20. The patient UI also faithfully presents Plan 4's AC8/AC24 outcomes without taking ownership authority.
- A new-code success opens only server-confirmed access; older pairing remains pending for staff. Draft, claimant withdrawal and no-second-Patient safeguards survive. No file exceeds 500 lines.

## Verification

- Commands after implementation: npm run lint; npm run build; npm run db:validate; npm --prefix server run test:account-connection; npm --prefix server run test:record-claim. Run relevant browser tests or record signed-in manual evidence.
- Manual: fresh invitation signup and existing User without Patient, new code immediate connection, older code counter guidance, account switch, profile match/not-mine, pending withdrawal, keyboard.
- Independent reviewer checks revision-5 diff and full relevant patient flow, including previously reviewed local work.

## Expert skills to apply

- No matching project expert skill for this UI step; use sdd-implement and independent sdd-review.

## Risks and stop points

- A patient may own an empty Patient already. Do not delete or merge it to make transfer succeed; show the server's ineligible outcome.
- If the Plan 4 API does not distinguish committed automatic transfer from older BOUND state, stop and correct the server contract before changing copy.
