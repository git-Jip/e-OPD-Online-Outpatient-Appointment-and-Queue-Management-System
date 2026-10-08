---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 3: Issue a registration-scoped counter code

- Feature: .agents/features/20261002-assisted-patient-account-setup/spec.md
- Spec revision: 5
- Design: .agents/features/20261002-assisted-patient-account-setup/design.md, revision 5
- Implements decisions: D5, D7, D11; preserves D8-D10
- Depends on: Plan 2 form contract; existing revision-4 pairing work remains local and must be revalidated
- Status: plan-approved
- Approval note: user directed "proceed to plan 3" on 2026-10-08 after receiving this plan and its explicit additive schema/migration gate. This approves only Plan 3 revision 2; prior revision-4 review remains historical.
- Estimate: about 250-400 changed lines including focused tests; split after additive migration and proof generation if the reviewable diff exceeds 400 lines
- Schema gate: explicit user approval for the proposed nullable columns, constraint and new migration is required before edits

## Goal

Only the successful registration of a brand-new walk-in can produce a temporary handoff for that exact record. An authorized, freshly reverified OPD staff member issues a five-minute one-time code from that registration's success state. The server imposes a hard 15-minute deadline. Older pairings remain distinguishable and require the older ID-checked path. This plan does not transfer Patient ownership.

## Evidence checked in this worktree

- server/src/services/walkInService.js:234-295 creates or selects the Patient and returns appointmentId, patientId and patientSource NEW/EXISTING. The current response has no registration proof.
- server/prisma/schema.prisma:516-556 stores Appointment patientId, source, bookedById and createdAt; :674-698 stores PatientAccountPairing without registration provenance.
- server/prisma/migrations/20261006060341_add_patient_account_pairing/migration.sql is the existing local pairing migration. Preserve it; it may already have been applied to the disposable database.
- server/src/services/patientAccountPairingService.js:48-162 issues five-minute keyed-hash codes and stores one active pairing; :164-293 binds a code without transfer.
- server/src/routes/staffRoutes.js:65-87 protects issue/preview/cancel/complete, but issue currently lacks strict staff reverification.
- server/src/security/patientAccountPairingCode.js contains the existing code normalization, generation and hash logic. Extend it without exposing raw codes in storage.

## Phases

### Phase 1: Add server provenance without revising the applied migration

- Obtain explicit schema approval. Add nullable registrationAppointmentId and automaticUntil to PatientAccountPairing in a new additive migration, with matching-null constraint and a foreign key/index where appropriate. Null/null means an older ID-checked pairing. Do not backfill or reinterpret existing rows. Write rollback SQL and preservation proof; never reset a shared database.
- After a successful NEW registration commit through the OPD staff route, produce a purpose-separated HMAC registration proof from the existing server-side pairing secret. Bind appointment ID, Patient ID, OPD staff actor ID and registration time; derive expiry from the committed appointment timestamp. Do not include email, raw code, patient demographics, URL parameters or browser storage. The response exposes proof only for this OPD NEW result, never a secretary result, selected EXISTING record or online Patient.
- A proof alone cannot authorize ownership. It permits only the next at-counter issuance, and only while the acting staff identity still matches and the 15-minute window is open. Loss of the success view means no no-ID reopening.

### Phase 2: Authorize issuance and preserve older path

- Require OPD staff authority, PATIENT_RECORD_CLAIM_REVIEW and recent strict staff MFA before every issue side effect, including existing-record codes. Keep ordinary walk-in registration and Patients directory usable when review permission/MFA is missing.
- For a supplied new-registration proof, verify signature and purpose, then re-read committed Appointment and Patient. Require WALK_IN source, matching patient/booking actor, active unlinked counter shell, exactly the registration appointment and no earlier visit. Derive automaticUntil only on the server. Reject selected, resumed or later visits, expired proof, wrong staff and conflicting requests.
- For a selected pre-existing record, require the existing in-person physical-ID attestation before code issuance and leave provenance fields null. A code from this path cannot gain automatic transfer later.
- Code expiry is the earlier of five minutes from issuance and automaticUntil. Reissue within the same success state cancels earlier codes and never extends the 15-minute maximum. Cancellation and error paths preserve visit/queue. Return the raw code once for handoff, with safe status/expiry only afterward; hash it at rest.
- Keep the patient bind API as a presentation step until Plan 4 adds atomic automatic transfer. Do not release the partial new path independently.

## Tasks and traceability

| Task | Depends on | Files/area | Primary AC | Test or manual evidence |
| --- | --- | --- | --- | --- |
| T3.1 | schema approval | schema and new migration | AC25 | local migration compatibility; NEW proof only, selected/resumed/earlier-visit denied, deadline fixed by committed appointment |
| T3.2 | T3.1 | staff route and issue service | AC7, AC14 | missing role/permission/MFA denies issue; valid staff gets attributable one-time code; older ID attestation required |
| T3.3 | T3.2 | code security and cancel/reissue | AC22, AC23 | wrong/expired/used/cancelled code and reissue tests; code absent from email, audit, logs, storage and URL |

## Tests

- Unit: proof purpose/signature/expiry, code normalization, one-use hash and no raw-code persistence.
- Integration on disposable local Postgres: new vs selected record, older visit, incorrect actor/source, tampered proof, no MFA/permission, 5-minute and 15-minute boundaries, reissue/cancel, conflict, failure preserving Patient/appointment/queue counts.
- Verify old pairing rows stay readable and cannot be interpreted as registration-scoped after migration. Confirm old application readers tolerate the additive columns.
- Real development Clerk staff MFA remains a release gate; local fakes alone cannot prove it.

## Out of scope

- Password creation by staff; phone/SMS or email-free portal access; ownership by email/invitation/demographics; merging populated Patients; weakening review permission, audit or older-record ID check; changing pending-account portal gates; a new request worklist; doctor-secretary authority.
- Ownership transfer and receiving-account session recheck: Plan 4. Patient/staff screens: Plans 5-6. Record links retirement: Plan 7.

## Acceptance

- Primary spec criteria: AC7, AC14, AC22, AC23 and AC25.
- Existing pairing migration is unchanged. New migration is additive, local-only, reversible at the application layer and has reviewed rollback SQL. No existing Patient, appointment, queue or claim row is rewritten.
- New-registration proof never appears for selected/online patients and is never accepted from a later visit. Code and proof never enter URL, logs, audit or browser persistence. No file exceeds 500 lines.

## Verification

- Commands after implementation: npm run lint; npm run build; npm run db:validate; npm run db:generate; npm --prefix server run test:account-pairing-code; npm --prefix server run test:account-pairing; npm --prefix server run test:account-pairing-api; npm run test. Confirm disposable local DATABASE_URL before migration or integration tests.
- Manual: staff-issued code after NEW registration, strict MFA, expiry, cancellation and no new-record action after leaving success state.
- Independent reviewer checks actual migration SQL, route guard ordering, proof validation and negative paths against spec revision 5.

## Expert skills to apply

- migration: map old/new pairing readers and writers, prove additive compatibility, and retain historical data through rollback.

## Risks and stop points

- Stop before schema or migration edits until the user explicitly approves those changes. No production or non-local database access is authorized.
- If the existing secret is unavailable, fail the handoff closed while preserving care. Do not substitute client-supplied timestamps, demographics, email or a guessed newness check.
- The server cannot detect a patient leaving. Staff must cancel unused code; its remaining lifetime is a documented risk.
