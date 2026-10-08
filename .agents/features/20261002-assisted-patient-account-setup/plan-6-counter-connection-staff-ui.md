---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 6: Staff handoff and older-record connection

- Feature: .agents/features/20261002-assisted-patient-account-setup/spec.md
- Spec revision: 5
- Design: .agents/features/20261002-assisted-patient-account-setup/design.md, revision 5
- Implements decisions: D1, D4-D8, D10-D11
- Depends on: Plans 2-5 server and patient contracts
- Status: plan-approved; user approved revision 2 on 2026-10-08.
- Approval note: the revision-4 independent review does not approve this different handoff. Fresh implementation evidence and independent review are required.
- Estimate: about 250-400 changed lines from current local staff UI; split the Patients directory action/duplicate view from success-state handoff if the revision-5 diff exceeds 400 lines

## Goal

OPD staff see a new-record code handoff only in the success state of the walk-in they just registered. That code needs no physical-ID checkbox or later staff completion. Staff can still connect a selected pre-existing counter record from the affected Patients context after checking ID and the exact signed-in account, or resolve an older pending request without creating a visit. Online-first Patients are reused, and possible-duplicate warnings remain read-only.

## Evidence checked in this worktree

- client/src/pages/common/WalkInRegistrationPage.jsx:248 and :327-334 stores lastRegistered and renders the success view. It currently holds patientId but not signed new-registration proof.
- client/src/pages/common/WalkInRegistrationSuccess.jsx:35-44 mounts StaffAccountConnection for any eligible response; that component assumes an older-record ID check.
- client/src/pages/common/WalkInPatientInformation.jsx:413-414 mounts StaffAccountConnection when an existing eligible Patient is selected. Keep this as the older path.
- client/src/components/patient/StaffAccountConnection.jsx:18 and :249 onward owns pairing, exact-account preview, ID attestation and final staff completion.
- client/src/pages/opd-staff/StaffPatientsPage.jsx currently offers directory and possible-duplicate views, but no target-selected connection panel. PatientDirectoryPage is the existing directory surface.
- client/src/pages/opd-staff/StaffWalkInPage.jsx supplies invitation/connection capability. Doctor-secretary wrapper does not.
- client/src/pages/opd-staff/StaffPossibleDuplicates.jsx and server/src/services/patientMatchService.js expose a recent, bounded audit-derived flag view, not a complete reconciliation queue.

## Phases

### Phase 1: New registration success handoff

- Carry the Plan 3 signed registration proof in success-view component memory only when the response says NEW. Render a small dedicated new-record handoff component under Patient information in the success card. Never transform it into a selected existing-patient action or persist it across route reload, browser storage or URL.
- Only staff with review permission and current strict MFA can issue. Explain the code is for this patient's private signup/sign-in at the counter, valid five minutes and capped by 15 minutes from registration. Do not render a physical-ID checkbox or staff Complete button for this path.
- Show raw code once. Poll safe status to distinguish issued, connected, expired or cancelled, and show connected only after server-confirmed transfer. Reissue only inside the server window; a changed/expired context fails closed. Never send code in invitation email, log, audit or printable output.
- Provide an explicit Patient left/cancel action. Before dismissing success or following Open the queue/Register another walk-in, cancel any unused code and clear the proof. If cancellation cannot be confirmed, say the code may remain active until its server expiry. Browser closure cannot be guaranteed; the hard deadline remains.
- Keep the queue number visible and the Open the queue link working. Registration success does not require account activation to preserve the appointment/queue.

### Phase 2: Selected record and pending requests

- Keep the selected pre-existing counter record in Patient information and add a target-selected action in the affected OPD Patients view, so earlier PENDING requests can be handled without a new visit. Reuse the existing exact-target API; do not rebuild a broad Record links worklist.
- Staff check physical ID before older-record code issuance, inspect the server-derived exact receiving account after bind, then complete with strict MFA. Missing ID/account match denies transfer. For older PENDING requests show frozen submitted evidence separately from current verified account email; refusal requires a reason and shows notification/status.
- Staff without review permission retain directory access but cannot issue, preview, connect, refuse or fetch protected duplicates. A permission failure in the optional panel must not break directory search.
- Keep selected online Patients for a new visit using their existing Patient ID, with no invitation or second Patient. Possible duplicates stay read-only, labelled as recent capped flags with time and result limits; no automatic history merge.
- Use labelled buttons, focus order and text statuses. Doctor secretaries must see no invitation or code controls in DOM or API.

## Tasks and traceability

| Task | Depends on | Files/area | Primary AC | Test or manual evidence |
| --- | --- | --- | --- | --- |
| T6.1 | Plans 2-5 | online Patient selection | AC9 | online record reused; no new Patient/invitation; User-only account uses applicable code path |
| T6.2 | T6.1 | success view and affected Patients/selection | AC10 | new handoff only from NEW success; older target ID/account path; secretary controls absent |
| T6.3 | T6.2 | bounded duplicate view | AC16 | permission-scoped recent flags, stated limits, read-only and no merge |
| T6.4 | T6.2 | cancellation and care display | AC18 | expired/cancelled/unfinished code leaves visit and queue; later access requires older-record check |

## Tests

- Signed-in OPD and secretary browser checks for new vs selected vs online Patient, strict MFA at issue, exact account and ID for older records, pending completion/refusal without visit, cancellation before navigation and code expiry. Inspect keyboard labels and status text.
- Confirm affected Patients Active/Archived selection and duplicate warning paths; the separate archive feature's unrelated role cases remain outside this feature.
- Integration tests in Plans 3-4 prove issuance, transfer and care preservation. UI does not claim a server result before it is confirmed.

## Out of scope

- Staff-generated passwords, phone/SMS or email-free portal access; matching details as ownership proof; merging two populated Patients; removing older ID, review permission, strict MFA or audit; changing pending portal gates; a new async worklist; doctor-secretary invitation/connection authority.
- Navigation/page/API retirement belongs to Plan 7. The server cannot prove physical presence or cancel after a browser has closed.

## Acceptance

- Primary spec criteria: AC9, AC10, AC16 and AC18.
- The no-ID handoff cannot reopen from selected record, reload or old visit. Older pending resolution is accessible from affected OPD Patients without a new visit. Queue remains available after cancellation/failure. No file exceeds 500 lines.

## Verification

- Commands after implementation: npm run lint; npm run build; npm run db:validate; npm --prefix server run test:staff; npm --prefix server run test:account-pairing-api; npm --prefix server run test:account-connection. Use signed-in manual/browser checks for the described UI.
- Independent reviewer checks actual diff, role gating and new-vs-old messaging. Live Clerk issuance and strict MFA remain necessary before Plan 7.

## Expert skills to apply

- No matching project expert skill for this UI step; use sdd-implement and independent sdd-review.

## Risks and stop points

- If dismiss/navigation cannot confirm cancellation, do not claim it occurred. Surface expiry and preserve queue.
- Patient-question plans target overlapping shared files; implement this feature first, then revalidate those plans.
- If the affected Patients view cannot select the exact target without a broad worklist, stop and revise this plan before expanding scope.
