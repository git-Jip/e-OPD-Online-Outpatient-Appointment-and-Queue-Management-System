---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 10: Staff new-patient registration drafts

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D2, D8, D9, D18, D19, D20, D21
- Spec revision: 1
- Depends on: plans 8, 9 and 7; plan 1 reviewed design
- Status: planned
- Estimate: about 500-650 implementation diff lines in two required reviewed parts: 10A local staff form/save, about 200-300; 10B patient-only application and concurrency proof, about 300-350. Stop and split either part again if it exceeds 400.

## Goal

Let prepared OPD Staff retain first-time patient details offline, then create one patient-only hospital record or a staff duplicate-review item when the original authorized user reconnects. This never implies a queue place, visit, portal account or patient invitation.

## Evidence (checked in the repository)

- `client/src/pages/opd-staff/StaffWalkInPage.jsx:8`: the staff online wrapper uses shared registration with account invitation/connection options; those options do not belong in the offline form.
- `client/src/pages/common/WalkInRegistrationPage.jsx:18`: existing demographics and visit state are mixed; `:41` exposes the online visit workflow. Do not copy its network effects into offline bootstrap.
- `client/src/pages/common/WalkInPatientInformation.jsx:340`: patient-demographic labels/inputs can inform a narrow pure field component.
- `server/src/common/validators/walkInSchemas.js:21`: `newWalkInPatientSchema` is already separate from visit validation.
- `server/src/services/walkInService.js:102`: `createWalkInPatient` accepts a transaction; `:123` checks duplicate candidates, while `:307` and `:332` show why the full walk-in service must not be reused for patient-only sync.
- `server/src/services/walkInService.js:115`: shared contact numbers are deliberately not unique, so action UUIDs alone cannot prevent two different drafts creating a person twice.
- `server/src/common/utils/transaction.js:17`: bounded serializable-transaction retries are available.

## Phases

### Part 10A: Local draft only

- T10.1 Add NEW `client/src/offline/StaffRegistrationWorkspace.jsx`, mounted by the role workspace from plan 7. Reuse the existing demographic field definitions/validation boundary where practical; a pure NEW `client/src/components/patient/PatientDemographicFields.jsx` extraction is permitted only if it avoids importing online account-connection or invitation behavior. Keep the online walk-in page behavior unchanged.
- Collect the fields required by `newWalkInPatientSchema`, plus the immutable capture identity/provenance supplied by the vault. Local validation uses the prepared clinic-date context; the server remains authoritative at replay. Do not require doctor/time/visit fields for a patient-only draft.
- Save a patient.registration event through plans 6/9's encrypted transaction, show Pending registration only after commit, and keep entered fields/error focus if save fails. List the user's saved drafts after restart/unlock. No official hospital number, queue label, visit or successful account registration is displayed offline.
- The form must explain that the Secretary cannot electronically queue this first-time draft before official registration sync. Manual clinic handling remains outside electronic queue automation. No invitation, account link/code or duplicate override checkbox is available offline.

### Part 10B: Patient-only application and duplicates

- T10.2 Add NEW `server/src/common/validators/offlineRegistrationSchemas.js` and `server/src/services/offlineRegistrationService.js` as the patient.registration adapter for plan 8. Accept only demographics and reviewed envelope fields, never caller-supplied patient/account/role identity or a visit. Reuse `newWalkInPatientSchema` and call `createWalkInPatient` in the receipt's transaction, not `registerWalkInVisit`.
- Recheck current OPD Staff account/permission and original grant ownership. Run patient creation with current duplicate checks. With no candidates, create the non-sign-in STAFF_REGISTERED hospital record, then atomically record canonical patient ID, receipt APPLIED and audit. No Appointment, Queue, invitation, Clerk operation or linking handoff is created.
- Convert duplicate candidates into NEEDS_REVIEW with a minimized staff-only projection and preserve original demographics; do not auto-select by name/phone or merge. The online decision UI belongs to plan 16. Expose only a transaction-safe application/resolution seam that plan 16 can call after its explicit authorized existing-record/different-person decision.
- T10.3 Serialize/retry creation against both receipt identity and the duplicate-candidate predicate. Reuse bounded serializable transactions and prove competing same-details drafts cannot both pass an empty candidate check. Do not add a unique phone/demographics constraint that would forbid separate people sharing a phone. Another action for matching details goes to review, not an automatic merge or a second unreviewed record.
- Preserve the action's original hash/content when reviewed; resolution is an attributable separate decision, not modification of the original capture under its old identity. Same-key delivery, lost response, duplicate decision and retried canonical application return the same official patient/outcome. Plan 16 owns resolution policy and UI; this plan owns its safe underlying patient-only adapter.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T10.1 | plans 7, 9 | NEW StaffRegistrationWorkspace, optional pure demographic fields, offline save tests | AC31 | Offline draft survives restart, quota failure reports unsaved, no official number/queue/visit |
| T10.2 | T10.1 + plan 8 | NEW registration validator/service and integration test | AC32 | Patient-only creation or minimized duplicate-review result, no visit/link/invitation |
| T10.3 | T10.2 | Transaction/dedup seam and concurrency tests | AC33 | Same-key, same-person different-key race, lost-response retry and repeated review decision |

## Tests

- NEW `tests/e2e/offline-staff-registration.spec.js`: save valid demographics offline, restart/unlock, inspect pending draft, and inject failed storage without a false success.
- NEW `server/tests/integration/offline-registration-flow.test.js`: role/grant negatives, required fields, official patient-only success, zero added Appointment/Queue/invitation/link rows and duplicate candidates.
- A prepared Secretary/Doctor cannot submit patient.registration. Two concurrent staff actions with matching demographics create at most one unreviewed record; an explicit different-person review remains possible through plan 16 without a record merge.
- Existing online staff walk-in still creates its visit/queue and optional authorized invitation; Secretary still rejects first-time input.

## Out of scope

- O1: Native packaging, LAN/device networking and sync while closed.
- O2: Patient/Administrator operational offline work.
- O3: Secretary first-time records or electronic queueing of unsynced first-time drafts.
- O4: Offline gateway/non-cash/refund/full-discount actions, links/invitations, MFA changes, documents, SMS, reports/backups, schedules/price editing.
- O5: Hospital directory/history dumps, generic API caching and stored Clerk credentials as offline identity.
- O6: Automatic merges/refunds, silent amount correction and relaxed authority.
- O7: Globally current queue order, immediate disconnected revocation and broad online freezes.
- O8: Attestation, tamper-proof local time, security against a compromised unlocked app and recovery from destroyed storage.
- O9: Discovering another disconnected device's visits from the doctor app.
- Queue work belongs to plan 11; duplicate-resolution presentation/decisions belong to plan 16; final physical-device and cross-workflow qualification belongs to plan 17.

## Acceptance

- Spec: AC31, AC32, AC33.
- Technical: patient-only replay reuses existing patient rules and transaction-safe creation; no new schema expected beyond plan 3's staged payload and receipt. If additional persisted fields prove necessary, stop for an explicit additive migration rather than silently changing Patient.

## Verification

- Existing root commands: `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- NEW server test to add/run from `server/`: `npm exec -- tsx tests/run-integration-test.js tests/integration/offline-registration-flow.test.js` against a verified disposable local database.
- Existing regressions, same safe database: `npm --prefix server run test:secretary-walk-in`, `npm --prefix server run test:walk-in-invitation`.
- NEW browser test uses plan 7's built-preview harness: from the repository root, `npm exec -- playwright test --config playwright.offline.config.js tests/e2e/offline-staff-registration.spec.js`. Plan 17 expands qualification; the current development Playwright configuration is not cold-offline proof.
- Manual: keyboard entry, clear Pending registration wording and restart recovery at 320px/desktop. No planned check is reported as executed here.

## Expert skills to apply

- `lean-build`: reuse patient validation/creation without copying the full online visit/account workflow.
- `migration`: verify staging format compatibility and preserve original drafts during reviewed resolutions.

## Risks and stop points

- If safe serialization cannot prevent two unreviewed creations, keep the second item in review; do not add a demographic uniqueness constraint or auto-merge.
- Existing shared patient/online files owned by another feature require an agreed reviewed baseline before edits.
- No database migration, commit, push or production test is performed by this planning task.
