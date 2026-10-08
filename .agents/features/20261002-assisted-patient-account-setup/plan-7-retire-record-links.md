---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: plan-approved
risk: high-risk
---

# Plan 7: Retire the separate Record links module

- Feature: .agents/features/20261002-assisted-patient-account-setup/spec.md
- Spec revision: 6
- Design: .agents/features/20261002-assisted-patient-account-setup/design.md, revision 6
- Implements decisions: D6-D8, D10; particularly revised D7 and AC7, AC14, AC26
- Depends on: independently reviewed Plans 2-6 and live Clerk, affected Patients and pending-request checks
- Status: plan-approved; user approved revision 3 on 2026-10-08.
- Gate note: retirement gate has not passed.
- Estimate: three reviewable parts, each under about 400 changed lines: narrow prompt exception and checks; API compatibility cutoff; then page/nav removal and docs. Independently review the prompt exception before live replacement testing.
- Release gate: do not retire the existing page until both new-record automatic and older-record ID-checked paths are verified

## Goal

Authorized OPD staff can issue and decide patient account connections using their authenticator-backed personnel session without a second Clerk prompt. Eligible signed-in patients can redeem the counter code without another email-code prompt. The Record links sidebar item and page disappear only after both replacement paths pass live checks. An old staff URL opens the affected OPD Patients connection surface. Old clients cannot create new asynchronous review requests. Every earlier pending row and its evidence remain retrievable, completable through the ID-checked counter path, refusible with reason or withdrawable by its owner. Recent possible-duplicate warnings remain read-only in Patients.

## Evidence checked in this worktree

- client/src/components/navigation/dashboardNavigation.js:44-46 contains the separate Record links item.
- client/src/App.jsx:134 mounts the old /staff/record-claims route inside the OPD workspace.
- client/src/pages/opd-staff/StaffRecordClaimsPage.jsx is the old broad worklist and decisions page; StaffPatientsPage.jsx contains directory and possible-duplicate views but still needs target-selected connection from Plan 6.
- server/src/routes/patientRoutes.js:70-77 exposes old GET/POST/DELETE record-claim APIs. POST still creates a new PENDING request.
- server/src/routes/staffRoutes.js:109-122 exposes old broad worklist and decision endpoints. A stale note-only approval must not bypass the new proof.
- server/src/services/patientRecordClaimService.js holds historical claim data and transfer behavior; deleting requests is not necessary to retire the UI.
- docs/modules/opd-staff/modules.md and docs/modules/patient/modules.md describe role surfaces and need alignment only after behavior is implemented.
- server/src/middleware/auth.js enforces personnel sign-in MFA on protected API access and separately implements the additional `requireReverification` gate. Keep the former unchanged.
- server/src/routes/staffRoutes.js:64-125 applies `requireReverification` to pairing issuance, older pairing completion, pending-request refusal and legacy approve/reject. Keep `PATIENT_RECORD_CLAIM_REVIEW`, rate limits and downstream ownership checks.
- client/src/components/patient/NewRegistrationAccountHandoff.jsx and StaffAccountConnection.jsx, plus legacy StaffRecordClaimsPage.jsx, use `useReverifiedAction` for those staff mutations. PatientCounterConnection.jsx has a patient-side wrapper that is inside this exception. server/src/routes/patientRoutes.js:78-84 also applies `requireReverification` to code redemption; patient profile and document actions remain outside it.
- server/tests/integration/auth-flow.test.js checks the general personnel reverification contract; preserve it for unrelated actions. Account pairing/connection and record-claim suites cover the target routes.

## Phases

### Phase 0: Remove only the extra account-connection prompts and review that slice

- Remove `requireReverification` only from OPD staff account-pairing issue, older pairing completion, pending-request refusal and legacy record-claim approve/reject routes. Preserve router authentication, personnel MFA at sign-in, OPD role, separate permission, rate limits, physical-ID and exact-account proof, conflict checks and audit. Keep staff profile and archive/restore reverification.
- Remove `requireReverification` only from the patient code-bind route. Keep patient authentication, rate limits, verified-email/consent checks, code expiry, single-use, session-binding and ownership checks. Leave profile, document and other sensitive patient routes unchanged.
- Remove `useReverifiedAction` only from matching staff UI actions and patient counter-code bind. Use the existing service calls and preserve loading, errors, cancellation and one-time code handling. Do not change the shared reverification hook.
- Add focused route/UI regression checks that a fully authenticated, authorized staff session and eligible signed-in patient bind proceed without an additional challenge; missing sign-in MFA, role or permission still denies staff actions; unverified or ineligible patient, invalid code and older-record missing ID/account checks still deny; unrelated protected staff and patient actions still challenge. Review this slice independently against spec revision 6 before resuming the live handoff.

### Phase 1: Prove replacement before changing entry points

- Record real configured development evidence for one agreed-email invitation, verified password or Google signup and consent, authenticator-backed personnel sign-in with no second prompt at code issuance, same-registration redemption without another patient email-code prompt and immediate access, and selected/pre-existing ID plus exact-account staff connection.
- Check affected OPD Patients Active/Archived selection, bounded conflict details, older PENDING completion/refusal/withdrawal without a visit, recent duplicate warnings, secretary absence, expired/cancelled code and no care rollback.
- Inventory historical PENDING and terminal rows in the disposable local database without exposing patient identifiers in reports. If any path is missing or a gate fails, leave old navigation/page and request creation intact while fixing the owning earlier plan. A mock-only check is insufficient.

### Phase 2: Stop new asynchronous requests with compatibility

- Change POST /patient/record-claims to a safe HTTP 410 COUNTER_CONNECTION_REQUIRED response for cached clients; it creates no row and exposes no patient existence. Preserve own GET and DELETE for older request status and withdrawal.
- Keep exact-target staff pending/refusal/completion APIs. Remove or proof-gate old note-only staff approval; an old cached bundle cannot transfer Patient ownership without applicable code, ID and exact-account checks.
- Preserve historical claim evidence/status and audit. Check row counts before/after. No destructive migration, backfill or automatic merge.

### Phase 3: Remove module and align documentation

- Remove the separate nav item and page. Redirect old /staff/record-claims to /staff/patients, where target-selected older-record connection and conflicts are available. Avoid a redirect loop or exposing the directory to an unauthorized role.
- Remove obsolete broad client API calls/components only after no live route uses them. Keep possible duplicates in OPD Patients with its stated time/cap limits.
- Update only affected OPD staff and patient module descriptions to reflect implemented invitation, new code and older ID-check paths. Verify any documentation skill prerequisites before that docs-only phase; do not present planned behavior as already implemented.
- Rollback restores the last safe compatible app surface while keeping data and proof gates. Never restore a note-only ownership bypass or reverse completed transfers by code rollback.

## Tasks and traceability

| Task | Depends on | Files/area | Primary AC | Test or manual evidence |
| --- | --- | --- | --- | --- |
| T7.0 | Plans 2-6 | narrow staff and patient bind route guards, matching UI wrappers, focused checks | AC7-8, AC14, AC26 | authorized staff action and patient redemption have no second prompt; missing sign-in MFA/permission, invalid patient/code or older ID denied; unrelated prompts preserved |
| T7.1 | T7.0 independently reviewed and live Phase 1 gate | staff navigation, route and Patients | AC15 | signed-in old URL redirects to working affected Patients surface; no Record links item/page |
| T7.2 | T7.1 | old patient/staff APIs and claim history | AC19 | new POST creates no PENDING; existing GET/DELETE and exact-target resolution still work; no old approval bypass |
| T7.3 | T7.2 | role module docs | supporting AC15/AC19 | docs match implemented UI and permissions, no obsolete worklist |

## Tests

- API integration: stale patient POST creates no request; existing PENDING evidence/status survives; own GET/DELETE and staff exact-target completion/refusal still work; old note-only approval cannot transfer ownership.
- Prompt exception regression: inspect both API middleware order and staff/patient UI calls; exercise authenticated staff, missing MFA, missing permission, eligible and ineligible patient redemption, older missing ID/account proof and unrelated sensitive staff/patient actions. A client-only change is insufficient because the API could still challenge.
- Signed-in browser/manual: no Record links nav/page, old direct URL redirects, Patients target-selection with Active/Archived state, new and older counter flows, pending/refusal/withdrawal, duplicate warnings and permission denial.
- Compare local pre/post request status counts and Patient ownership. Do not test on a shared or production database.

## Out of scope

- Staff-created passwords; phone/SMS or email-free access; binding by invitation/email/demographics; merging populated Patient histories; changing pending-account portal gates; removing the patient counter code, older ID, separate permission, personnel sign-in MFA or audit; a replacement async review worklist; doctor-secretary authority. Extra prompts on unrelated protected staff and patient actions remain.
- Production data cleanup and deletion of historical requests, pairing provenance or audit.

## Acceptance

- Primary spec criteria: AC7-8, AC14-15, AC19 and AC26.
- The retirement gate has actual signed-in/live Clerk and personnel sign-in MFA evidence without an extra account-connection prompt, not just mocks. Cached clients cannot open a new request or bypass proof; older requests remain actionable. No data-deleting migration.

## Verification

- Commands after implementation: npm run lint; npm run build; npm run db:validate; npm --prefix server run test:record-claim; npm --prefix server run test:account-connection; npm run test. Run npm run test:e2e only with configured Clerk and browser dependencies.
- Manual: configured development instance with invitation, signup, code, new transfer, older ID/account check, affected Patients and old URL.
- Independently review the prompt exception before live replacement testing, then review the final retirement diff and local row-preservation evidence against spec revision 6 before any ship/push request.

## Expert skills to apply

- migration: map old and new request readers/writers, enforce compatibility and preserve history during route contraction.
- document-module applies only to the docs/modules phase if its required repository rule files are present. They are absent in the current worktree, so this planning step does not claim its verification.

## Risks and stop points

- If the prompt exception fails its focused checks or independent review, do not resume live testing. If a live gate or affected Patients path fails, do not remove the old module. Repair and re-review the owning plan first.
- No commit, push, production migration or deployment is authorized by this plan.
