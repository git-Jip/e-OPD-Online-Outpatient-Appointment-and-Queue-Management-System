# Design: assisted patient account setup and counter connection

- Feature: .agents/features/20261002-assisted-patient-account-setup/spec.md
- Spec revision: 6; design revision: 6 (2026-10-08)
- Status: aligned to approved spec revision 6; revised Plan 7 still requires approval
- Risk: high (identity, patient-record ownership and health-data access)

## Decision boundary

An agreed email entered in OPD Walk-in Patient information requests a Clerk invitation after the visit and queue commit. No separate opt-in checkbox or staff review is required to send it. The email alone, invitation link, demographics and phone never confer counter-record ownership. A patient signs up privately by password or verified Google and accepts legal terms. Normal signup stores the verified email on the separate online User; the invitation address is absent from the counter shell, local invitation records, audit and logs.

The connection has two distinct paths:

| Path | Target | Authority before transfer |
| --- | --- | --- |
| Same-registration new record | Exactly the single counter Patient created by this successful OPD walk-in registration, with no earlier visits | Authorized OPD staff with PATIENT_RECORD_CLAIM_REVIEW and an authenticator-backed personnel session issue a five-minute code without another Clerk prompt from that registration success state; an eligible authenticated patient redeems it without a second email-code prompt within 15 minutes of registration; no physical-ID attestation or later staff approval |
| Pre-existing counter record | Selected active unlinked STAFF_REGISTERED record, including older pending requests and a new record after its 15-minute window | Staff check physical ID and the exact authenticated receiving account; a bound code presents that account; staff with permission and an authenticator-backed personnel session approve the transfer without another Clerk prompt |
| Existing online Patient | Already owned online Patient selected for a walk-in | Reuse its Patient ID; no invitation, new Patient or ownership transfer |

No path merges two Patient records. An online User that already owns a Patient cannot receive a second one. Conflicting pending requests stop automatic connection. The visit and queue survive all invitation, code, Clerk and ownership failures.

## Checked repository facts and current mismatch

- server/src/services/walkInService.js:234-295 branches on existingPatientId and returns appointmentId, patientId and patientSource NEW or EXISTING. Its post-commit invitation call is at :325-348. The response has no registration proof.
- server/src/common/validators/staffSchemas.js:21-26 accepts invitePatient plus conditional inviteEmail. The client can derive invitePatient from a nonempty eligible email; the server remains authoritative.
- client/src/pages/common/WalkInPatientInformation.jsx:378-410 currently hides inviteEmail behind a checkbox; WalkInRegistrationPage.jsx:238-245 sends an invitation only when checked. These are revision-4 local work, not approved revision-5 behavior.
- server/prisma/schema.prisma:516-556 has Appointment patientId, bookedById, source and createdAt; :674-698 has PatientAccountPairing with codeHash, target, claimant and expiry, but no registration provenance.
- server/src/services/patientAccountPairingService.js:48-162 issues five-minute codes; :164-293 binds them to the authenticated account without transferring ownership.
- server/src/services/patientAccountConnectionService.js:19-209 currently makes staff complete every pairing with physicalIdChecked true. That remains valid only for pre-existing records.
- server/src/routes/staffRoutes.js protects pairing issuance and older-record completion with role, separate permission and additional strict reverification. Approved revision 6 removes that action-level middleware only for account connection, while server/src/middleware/auth.js continues to enforce personnel MFA on protected API access.
- server/src/routes/patientRoutes.js:79-88 exposes patient binding before profile completion. The patient session and verified-account gates must remain. The bind route at :82 and PatientCounterConnection.jsx both currently request another Clerk verification; revision 6 removes only that second action prompt.
- client/src/pages/common/WalkInRegistrationSuccess.jsx:35-44 reuses the older-record staff connection component for a new registration. The patient component currently says to wait for staff after every code.
- client/src/components/navigation/dashboardNavigation.js:44-46 and client/src/App.jsx:134 still expose the separate Record links module. The retirement gate has not passed.
- Plans 2-6 have independent review evidence, but their revision-5 checks do not authorize the new revision-6 exception. Plan 7 live testing reached invitation signup; the extra staff prompt delayed code issuance until the handoff expired. No code was issued or redeemed in that attempt.

## Registration and invitation

The server commits a walk-in record, appointment and queue entry first. For an eligible new or selected counter record, a nonempty patient-agreed email in Patient information sets the existing invitation request fields. Empty or ineligible input never requests Clerk. Provider acceptance is reported as request accepted, never as guaranteed inbox delivery. Provider failure does not roll back care. No email or invitation token is logged, stored on the shell or used as an ownership selector. Doctor-secretary registration exposes no invitation or code control.

The new-record handoff is possible only after a successful OPD staff registration response with patientSource NEW. The server creates a purpose-separated, signed, short-lived registration proof from its own transaction result only for the authorized OPD route. The proof contains the appointment, Patient and staff actor IDs and registration timestamp; it contains no patient email, code or medical content. The client keeps it only in the success view's memory, never URL, storage or logs. Losing that view means the no-ID path cannot be reopened. A secretary response, selected patient, resumed visit or later page load receives no new-record proof. The proof is a proposal for implementation, not current behavior.

## Pairing provenance and compatibility

Retain the existing pairing table and initial local migration, which may already have been applied. Plan 3 adds nullable registrationAppointmentId and automaticUntil fields in a second additive local migration, with a constraint that both are null or both populated. A populated pair marks the same-registration path. A null pair marks the older ID-checked path. Older rows remain readable and keep their existing checks. A rollback first disables new issuance/transfer code and retains the additive columns; destructive column removal would need separate authorization after preserving provenance.

Issuance of either kind requires active OPD staff, the separate review permission and a current authenticator-backed personnel session; no additional Clerk reverification prompt precedes code creation. For a same-registration code, the service validates the signed proof and its staff actor, then re-reads the appointment and confirms source WALK_IN, matching Patient and booking actor, committed creation time, no previous visit for that Patient and active unlinked shell. It derives automaticUntil from registration time plus 15 minutes, never client time. A code expires five minutes after issuance or at the 15-minute limit, whichever comes first. Reissue cancels the prior code and cannot extend automaticUntil. For an older record, staff attest a physical-ID check before issuance; final completion checks that attestation and the exact signed-in account. Existing older pairings created before this revision cannot be silently upgraded.

The raw code is shown once at the counter, not emailed, printed, stored in browser state beyond the component, put in a URL or logged. Persist only a keyed hash and safe audit metadata. Wrong, cancelled, expired or used codes give a bounded error. Staff cancel unused code when patient leaves; no server claim of detecting presence. A lost response is resolved by status lookup, not blind replay. A captured unexpired code remains a residual risk until cancellation/expiry; the new path protects only a newly created record with no earlier visits.

## Redemption and ownership

Patient binding uses the authenticated Clerk User/session, verified primary email and legal consent without another Clerk email-code or authenticator prompt. It rejects staff identities, missing or already-owned Patient profiles, wrong or stale codes, and changed account/session. No client-supplied User ID, email, target Patient ID or registration time is authority. For a same-registration code, bind and ownership transfer share one serializable transaction or an equivalent locked, single-commit operation. The server rechecks code and 15-minute deadlines at transfer time, target provenance and ownership, receiving User, session, and all pending/competing requests. It consumes once, transfers the existing Patient.userId, moves shell notifications, retires the shell, records accurate new-code audit and notifies the patient. It does not say staff checked ID. Only committed ownership opens history through existing access checks.

For older records, binding presents a candidate account only. Staff fetch live Clerk session state, compare physical ID and exact receiving account, and complete without a second Clerk challenge after their required authenticator-backed sign-in. Existing PENDING request evidence/status/history stays on its original row. A sole older request can finish at the counter without a new visit; a different-target request or another account's competing request stops the operation until staff resolves it or its owner withdraws. Refusal needs reason, notification and audit. A previous terminal request is not rewritten to fake a new approval. No note-only legacy endpoint can transfer ownership. Race, provider or audit failure leaves the Patient and visit unchanged; the patient can return with ID later.

## UI and retirement sequence

Plan 2 removes the checkbox and places the optional Patient email directly in Patient information. Plan 3 adds safe registration-scoped issuance and provenance. Plan 4 adds the automatic transfer while preserving the older staff decision. Plan 5 shows immediate ownership only after server confirmation for the new path and wait-for-staff guidance only for older records; it keeps profile drafts and withdrawal. Plan 6 exposes the new handoff only in the successful new registration state, and older ID-checked controls in affected OPD Patients/selected patient context. Existing online Patients are reused, and recent possible-duplicate flags remain bounded and read-only. Plan 7 first removes the extra staff and patient code-redemption prompts at both API and UI boundaries, then verifies live invitation, new-record and older-record flows before retiring the separate Record links navigation/page and creation of new asynchronous requests. Historical requests remain retrievable and resolvable.

The unrelated patient-question feature also names some of these routers and client pages. Implement these features sequentially; revalidate the later feature against the resulting code. Do not edit its files during this feature.

## Failure and release gates

Use only a confirmed disposable local database for migration and integration tests. Snapshot pre-existing Patients, appointments, queues, requests and notifications. Prove wrong/replayed/cancelled codes, denial without personnel sign-in MFA or the separate permission, old-record code-only denial, conflicting requests, already-owned accounts, session switch, expired 5-minute and 15-minute windows, and concurrent redemption. Confirm no care rollback or pre-transfer record access. Run project lint, build, schema validation and relevant test chain, then independent review against spec revision 6. A configured development Clerk run must show actual invitation, password or verified Google signup with consent, account-code issuance without a second staff prompt, code redemption without a second patient email prompt, and correct access. Confirm unrelated protected actions still require their existing reverification. Any failed gate blocks Plan 7 retirement and push; it does not authorize bypass or production data access.
