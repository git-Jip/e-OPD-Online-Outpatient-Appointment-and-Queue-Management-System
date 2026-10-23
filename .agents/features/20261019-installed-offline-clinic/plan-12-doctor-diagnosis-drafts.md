---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 12: Doctor diagnosis drafts and identified post-sync notes

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D2, D6, D10, D11, D18, D19, D20, D21
- Spec revision: 1
- Depends on: plans 8, 9 and 7; plan 1 reviewed design
- Status: planned
- Estimate: about 550-700 implementation diff lines in two required reviewed parts: 12A prepared-appointment local drafts, about 250-350; 12B exact server matching/post-sync note entry, about 300-350. Split either part again if it exceeds 400.

## Goal

Preserve the doctor's authored draft for an exact eligible prepared appointment, and provide the assigned doctor with a separate authenticated post-sync documentation path for visits first captured on a disconnected secretary device. Official completion stays in plan 13.

## Evidence (checked in the repository)

- `server/src/services/doctorModuleService.js:1026`: current diagnosis service resolves the authenticated doctor's exact appointment; `:1043` requires IN_CONSULTATION and SERVING.
- `server/src/common/validators/doctorModuleSchemas.js:202`: existing diagnosis text is trimmed, minimum 3 and maximum 1000 characters. Offline drafting retains these bounds.
- `server/src/routes/doctorModuleRoutes.js:78`: the ordinary diagnosis endpoint is explicitly Doctor-only.
- `client/src/services/doctorModuleService.js:310`: current client saves immediately to the live diagnosis endpoint.
- `client/src/pages/doctor/DoctorAppointmentsPage.jsx:919`: current form belongs to the network-dependent live appointment page; offline drafts need the separate local workspace rather than another live-route retry.
- `server/prisma/schema.prisma:579`: canonical diagnosis is stored on Appointment, so changing it must be version checked rather than a last-write-wins draft upsert.

## Phases

### Part 12A: Prepared appointment drafts

- T12.1 Add NEW `client/src/offline/DoctorDiagnosisWorkspace.jsx` and a small offline diagnosis validator/helper. Mount from plan 7's Doctor workspace. Show only exact appointment/patient/doctor facts authorized in the prepared dataset, the preparation time and local/pending state; do not import a full historical patient record page.
- Permit diagnosis drafting only against an eligible prepared appointment owned by this doctor under the valid unlocked grant. Save text, canonical appointment ID, preparation/base diagnosis version or hash, author/device/grant and device-asserted recording time through plans 6/9's atomic encrypted save. Show saved Pending sync only after commit.
- A prepared appointment need not already be SERVING at preparation. The doctor identifies the exact visit and confirms actually seeing the patient using the clinic's manual handoff during the outage; the draft is still staged evidence. Do not require a disconnected secretary-device update or let this confirmation bypass server validation for official completion.
- Preserve the author's original submitted capture. Editing a still-local draft must use the reviewed vault/version rules; once submitted, a changed note is a new attributable version/action rather than changing a prior action's content. Storage failure, logout, expiry or app restart never auto-deletes it.
- A doctor cannot select a secretary-only provisional label as an appointment. Explain the manual-note/post-sync path for a visit absent from this device; do not create a fake patient/appointment or guess a name/date match.

### Part 12B: Exact staging and post-sync documentation

- T12.2 Add NEW `server/src/services/offlineDiagnosisService.js`, `server/src/common/validators/offlineDiagnosisSchemas.js` and Doctor-only `server/src/controllers/offlineDiagnosisController.js`. Extend the feature offline router with bounded `GET /api/offline/histories?needsDiagnosis=true` and `POST /api/offline/histories/:historyId/diagnosis`, with exact paths finalized in plan 1's reviewed contract.
- That list exposes only the current active doctor's identified pending history candidates, minimizing demographics and separating prepared-existing appointments from newly secretary-created walk-ins. The doctor explicitly selects the candidate and documents from their manual consultation notes. Another doctor's candidate, an unknown UUID or an ambiguous/changed patient/visit is refused or reviewed.
- This is a fresh online historical note, not a fabricated offline capture under a grant that never contained the visit. Record actual server authoring time separately from the asserted consultation time and retain author/audit. Do not weaken the existing live diagnosis endpoint or pretend the patient is currently SERVING.
- T12.3 Adapt diagnosis.draft ingestion from plan 8 to retain `OfflineDiagnosisDraft` with exact appointment identity and original text. The prepared appointment ID is the join across devices for existing visits. For a new secretary-only visit, only the server history candidate ID supplied by the online post-sync path is a join; independently generated local UUIDs never imply a match.
- Stage diagnosis even if secretary history has not arrived. Stage history even if diagnosis has not arrived. Match exact doctor/patient/appointment identity, grant provenance and baseline versions; changed canonical diagnosis, conflicting draft or ambiguous history becomes NEEDS_REVIEW with both originals retained. No automatic overwrite or demographic guessing.
- Expose a transaction-aware checked draft selection seam to plan 13. Saving/staging a draft alone does not complete an appointment or create a canonical payment. Plan 13 commits the compatible clinical result and acknowledgements atomically.
- After a diagnosis receipt or post-sync note commits, request Plan 8's bounded reevaluation of the exact related history and downstream bill/cash. Repeated unchanged nonterminal action delivery can safely invoke the same attempt after a crash; merely saving a note or reading status is not sufficient to guarantee progress.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T12.1 | plans 7, 9 | NEW DoctorDiagnosisWorkspace and offline draft tests | AC38 | Only prepared own appointments; author/text retained through restart, expiry and storage failure |
| T12.2 | plan 8 + T12.1 | NEW diagnosis service/controller; offline router historical note endpoints | AC39 | Secretary-only visit visible only after sync to its doctor; manual note precedes completion |
| T12.3 | T12.2 | Exact staging/join seam and dependency-order integration tests | AC40 | Diagnosis-first/history-first converge; changed diagnosis and wrong/ambiguous identity preserved for review |

## Tests

- NEW `tests/e2e/offline-doctor-diagnosis.spec.js`: save/reopen draft, storage failure and expired grant, prepared scope only, and absence of invented secretary-created visits.
- NEW `server/tests/integration/offline-diagnosis-flow.test.js`: Doctor-only upload/note routes, foreign doctor denial, missing history, content bounds and base-version mismatch.
- Both arrival orders retain text and author without completing prematurely; two conflicting original notes are retained rather than selecting the last one. Plan 13 tests the eventual canonical completion.
- Post-sync note requires an identified candidate owned by the current doctor; source consultation time and online note authoring time remain distinct.
- Existing live endpoint still rejects diagnosis unless the appointment is IN_CONSULTATION and queue SERVING, including for authenticated doctors.

## Out of scope

- O1: Native apps, shared LAN/device networking and guaranteed closed-app synchronization.
- O2: Patient/Administrator operational offline work.
- O3: Secretary first-time patient creation or electronic queueing of unsynced registrations.
- O4: Offline payment gateway/non-cash/refund/full-discount actions, account links/invitations, MFA changes, documents, SMS, reports/backups, schedules and price editing.
- O5: Full directory/history downloads, generic API caching and stored Clerk credentials as offline identity.
- O6: Automatic record merges/refunds, silent amount correction and relaxed role/MFA rules.
- O7: Global queue freshness, immediate disconnected revocation and a broad online freeze.
- O8: Hardware/time attestation, protection against compromised unlocked apps and recovery after destroyed storage.
- O9: Offline discovery of another disconnected device's newly created visits; only identified post-sync doctor documentation is included.
- Clinical application/official completion is plan 13; review presentation and resolution are plan 16; final physical-device and cross-workflow qualification is plan 17.

## Acceptance

- Spec: AC38, AC39, AC40.
- Technical: unchanged live serving/diagnosis guards; immutable author/text provenance and exact joins; no new schema beyond plan 3's draft/history data unless separately justified and migrated.

## Verification

- Existing root commands: `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- NEW focused test to add/run from `server/`: `npm exec -- tsx tests/run-integration-test.js tests/integration/offline-diagnosis-flow.test.js`, only after verifying a dedicated disposable local database.
- Existing live regression, same safe database: `npm --prefix server run test:doctor` and the diagnosis/completion assertions in `npm --prefix server run test:staff`.
- NEW offline browser spec uses plan 7's built-preview harness: from the repository root, `npm exec -- playwright test --config playwright.offline.config.js tests/e2e/offline-doctor-diagnosis.spec.js`. Plan 17 extends qualification. Manual: keyboard/focus, bounded note input, pending author/time wording and 320px layout. No test is claimed run by the planning task.

## Expert skills to apply

- `lean-build`: a narrow prepared-appointment editor and identified online historical-note route, without expanding the medical-record product.
- `migration`: preserve draft versions and older queued payloads through app updates and safe draining.

## Risks and stop points

- No exact prepared appointment or server history candidate exists: preserve the manual-note workflow; do not guess identities or silently add a cross-device transfer protocol.
- Author assignment or canonical diagnosis changes: stop automatic application, retain originals and route to plan 16 review.
- Missing reviewed history identity contract or database isolation: do not implement unsafe joins or run integration tests. No push/commit/production migration is implied.
