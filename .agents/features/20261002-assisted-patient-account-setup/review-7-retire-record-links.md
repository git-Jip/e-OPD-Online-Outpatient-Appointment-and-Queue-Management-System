---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: pass
risk: high-risk
---

# Review 7: Retire the separate Record links module

- Plan: `plan-7-retire-record-links.md`, revision 3.
- Spec: `spec.md`, approved revision 6; `design.md`, revision 6; accepted ADR 0002.
- Reviewer: independent reviewer agent, 2026-10-08. Independent from implementation: yes.
- Baseline: committed HEAD `bc3456be441cc511d60070bcd91fbfe75de78639`. A Phase 0-only Git baseline is unavailable because Plans 3-6 and Phase 0 are uncommitted in the same worktree. I reviewed the targeted working-tree hunks and current untracked component contents, not the entire feature diff as if it belonged to Phase 0.
- Diff scope: `server/src/routes/staffRoutes.js`, `server/src/routes/patientRoutes.js`, `server/tests/integration/auth-flow.test.js`, `client/src/pages/opd-staff/StaffRecordClaimsPage.jsx`, and current `client/src/components/patient/{NewRegistrationAccountHandoff,StaffAccountConnection,PatientCounterConnection}.jsx`. Earlier-plan service and test files were read as safeguard evidence only.
- Expert skills: `sdd-review` (review procedure); `migration` (confirm the compatibility and data-preservation boundary). `document-module` does not apply to this prompt-only phase.

## Round 1 (2026-10-08)

- Scope reviewed: Plan 7 revision 3, Phase 0 only.
- Verdict: **pass for Phase 0 only**. This does not approve Record links retirement, live handoff evidence, or Plan 7 shipping.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `npm.cmd run lint` | Passed, exit 0. |
| `npm.cmd run build` | Passed, exit 0; existing >500 kB chunk warning. |
| `npm.cmd run db:validate` | Passed, exit 0. |
| `npm.cmd run test` | Passed, exit 0, against the separately confirmed disposable local `localhost:5433/eopd_assisted_test_r6_20261008_1` database. The live handoff database was not used. Includes auth, record-claim, pairing, account-connection, and automatic-transfer suites. |
| `git diff --check -- server/src/routes/staffRoutes.js server/src/routes/patientRoutes.js server/tests/integration/auth-flow.test.js client/src/pages/opd-staff/StaffRecordClaimsPage.jsx` | Passed, exit 0; Git printed line-ending conversion warnings only. |
| `npm.cmd run test:e2e` | Not run. It requires the configured Clerk/browser development instance and may collide with the active live handoff server. Signed-in Clerk behavior is a Phase 1 release gate. |

### Acceptance and traceability

| Criterion/task | Phase 0 result | Evidence |
| --- | --- | --- |
| AC7, T7.0: authorized staff issue or reissue without a second prompt while retaining MFA and permission | Met in route/UI policy and local checks; live Clerk observation pending Phase 1 | `server/src/routes/staffRoutes.js:42-69`; `server/src/middleware/auth.js:71-123`; `client/src/components/patient/NewRegistrationAccountHandoff.jsx:74-109`; `server/tests/integration/auth-flow.test.js:318-367,400-426`. |
| AC8, T7.0: eligible signed-in patient binds without another email-code prompt; code and account checks remain | Met in route/UI policy and local checks; live Clerk observation pending Phase 1 | `server/src/routes/patientRoutes.js:55-82`; `server/src/controllers/patientAccountPairingController.js:55-70`; `server/src/services/patientAccountRedemptionService.js:74-108`; `client/src/components/patient/PatientCounterConnection.jsx:80-115`; `server/tests/integration/patient-account-automatic-flow.test.js:123-156`. |
| AC14, T7.0: missing staff sign-in MFA, role, permission or older-record ID proof denies | Met by retained guards and tests; Clerk runtime still needs Phase 1 observation | `server/src/middleware/auth.js:20-29,112,166-199`; `server/src/routes/staffRoutes.js:42-45,64-95`; `server/src/services/patientAccountConnectionService.js:30-32,92-105`; `server/tests/integration/auth-flow.test.js:318-367`; `server/tests/integration/patient-account-pairing-api-flow.test.js:170-174,412-420`; `server/tests/integration/patient-account-connection-flow.test.js:156-188`. |
| AC26, T7.0: named staff decisions and patient bind have no extra challenge; unrelated prompts remain | Met in current API and UI policy | `server/src/routes/staffRoutes.js:47-60,92-121`; `server/src/routes/patientRoutes.js:61-82,111-115`; `client/src/components/patient/StaffAccountConnection.jsx:153-255`; `client/src/pages/opd-staff/StaffRecordClaimsPage.jsx:97-125`; `server/tests/integration/auth-flow.test.js:372-426`. Source inspection also found unchanged reverification wrappers on patient profile, patient-directory archive/restore and administrator screens. |
| AC15 and AC19 | Deferred by the approved plan; not a Phase 0 pass claim | The old staff page/navigation and patient POST `/record-claims` remain. Plan 7 Phases 1-3 are gated on live replacement checks. |

### Findings

No blocker or major finding in the Phase 0 prompt-policy slice.

The still-visible legacy Record links approval button sends only `reviewNote` (`client/src/pages/opd-staff/StaffRecordClaimsPage.jsx:110-114`), while its proof-gated API requires `pairingId` and `physicalIdChecked` (`server/src/controllers/staffController.js:180-187`; `server/src/common/validators/staffSchemas.js:133-137`). The current integration suite confirms a note-only approval is rejected with HTTP 400 (`server/tests/integration/patient-account-connection-flow.test.js:160-161`). This is safe against a note-only ownership transfer, but the legacy button cannot complete a request as displayed. It was not caused by removing the Phase 0 prompt wrapper. Verify the affected Patients ID-checked completion path with a historical pending request in Phase 1 before retiring the page; do not treat this button as evidence that the pending path works.

### Scope, compatibility and limits

- The Phase 0 route changes remove only the named `requireReverification` guards. The shared reverification middleware and personnel MFA policy are unchanged. The named UI calls now invoke the existing service methods directly; code display, error handling, cancellation and older-record ID attestations remain in their components.
- No Phase 0 database schema, migration, persisted field, role or permission change is required: this slice changes action prompts and adds an auth-policy assertion. The current worktree contains earlier-plan migrations, which are outside this review.
- No Record links route, request writer, navigation, page or historical row was retired in Phase 0. The old patient POST remains until the Phase 1 live gate and Phase 2 compatibility cutoff. No non-local database was touched.
- The integration harness uses test-only local authentication; its pass and the route-policy assertion do not prove the actual Clerk prompt sequence. Phase 1 must observe staff authenticator sign-in, no second staff prompt, patient redemption without another email prompt, both new and older transfer paths, and pending-request handling on the configured development instance before any retirement change.
- `tasks.md` was not changed: the overall Plan 7 retirement gate remains open despite this Phase 0 pass.

### Next step

Proceed to Plan 7 Phase 1 live replacement checks. Keep old entry points and request creation intact until those checks pass. Do not ship Plan 7 on this review alone.

## Round 2 (2026-10-09): final retirement

- Scope reviewed: Plan 7 revision 3 Phases 1-3, including the reported live gate, final API/UI/docs diff, and the continuing Phase 0 safeguards. Independent from implementation: yes; I changed no implementation, test, spec or plan file.
- Verdict: **pass for Plan 7 final retirement**. No blocker or major finding was found. This review does not authorize a commit, push or deployment.
- Baseline: committed HEAD `bc3456be441cc511d60070bcd91fbfe75de78639`. A separate Plan 7-only baseline is unavailable because Plans 3-7 and an unrelated patient-question feature are uncommitted together. I checked the targeted working-tree hunks and new-file contents rather than attributing every change since HEAD to Plan 7.
- Expert skills: `sdd-review` (independent review) and `migration` (old/new API and historical-data compatibility). I inspected the `document-module` skill for the role-module edits; its required `.agents/rules/module-documentation.md` and `documentation-style.md` files are absent, as Plan 7 predicted, so its full procedure could not be applied.

### Checks run by this reviewer

| Check | Result |
| --- | --- |
| Fresh test database and `npm.cmd exec -- prisma migrate deploy` | Created only `localhost:5433/eopd_plan7_review_20261009_1`; all 42 migrations applied, exit 0. No integration test targeted the live handoff database. |
| `npm.cmd run lint` | Passed, exit 0. |
| `npm.cmd run build` | Passed, exit 0; existing large-chunk warning only. |
| `npm.cmd run db:validate` | Passed, exit 0. |
| `npm.cmd run test` | Passed, exit 0 on the disposable database, including record-claim, pairing, account-connection, automatic-transfer, auth and the remaining server suites. The record-claim run returned identical HTTP 410 responses for a real and unknown target, and the connection run rejected a note-only legacy approval. |
| `git diff --check` on the Plan 7 route, controller, service, test, client-route, navigation, client-service and role-module paths | Passed, exit 0; Git printed line-ending conversion warnings only. |
| `npm.cmd run test:e2e` | Not run. It starts development servers and the configured Clerk instance was in use. The implementation report records signed-in replacement and old-URL checks instead. |

### Acceptance and traceability

| Criterion / task | Result and evidence |
| --- | --- |
| AC7-8, AC14, AC26 / T7.0 | Round 1 independently passed the narrow prompt exception. The Phase 1 report records authenticator-backed staff issuance without another prompt, private patient redemption without another email prompt, immediate new-record access, older-record physical-ID attestation and exact-account confirmation. The ID attestations used fictional fixtures and were simulated, not a real patient's ID check. Route, permission and service guards remain at `server/src/routes/staffRoutes.js:35-96`, `server/src/routes/patientRoutes.js:50-88`, and `server/src/services/patientAccountConnectionService.js:28-141`; the auth, pairing and account-connection suites passed here. |
| AC15 / T7.1 | The separate item is absent from `client/src/components/navigation/dashboardNavigation.js:35-43`, the old page file is deleted, and `client/src/App.jsx:124-133` redirects `/staff/record-claims` to `/staff/patients` inside the OPD-only protected layout. The Phase 1/3 report records a signed-in old-URL redirect and no old navigation link. The affected Patients surface has target selection and read-only duplicate warnings (`client/src/pages/opd-staff/StaffPatientsPage.jsx:1-34`). |
| AC19 / T7.2 | Authenticated POST returns target-independent HTTP 410 `COUNTER_CONNECTION_REQUIRED` without parsing or writing a claim (`server/src/routes/patientRoutes.js:70-76`; `server/src/controllers/patientController.js:58-63`). The same integration flow checks real and unknown IDs and unchanged row count (`server/tests/integration/patient-record-claim-flow.test.js:332-365`). Own GET/DELETE remain at `server/src/routes/patientRoutes.js:70-76`; the flow checks historical GET, withdrawal, preserved evidence and visits/queue (`patient-record-claim-flow.test.js`). Exact-target staff pending/refusal and old cached GET/reject remain at `server/src/routes/staffRoutes.js:87-125`. Old approval requires a pairing ID and physical-ID attestation, then calls the bound-session, same-claim proof gate (`server/src/common/validators/staffSchemas.js:133-137`; `server/src/controllers/staffController.js:180-192`; `server/src/services/patientAccountConnectionService.js:28-141`). Note-only approval returned HTTP 400 in the passing tests. |
| D6, D8, D10 / Phase 1 gate | The report records a new-record transfer, two older-record connections with simulated ID attestation, an earlier PENDING completion, refusal and patient withdrawal, Active/Archived selection, positive read-only duplicate display, cancellation, expiry and secretary absence. The read-only live handoff inventory was APPROVED 3, REJECTED 1, DISMISSED 1, PENDING 0 before and after retirement; this reviewer did not query that live database. No schema/data migration or history deletion appears in the Phase 2-3 diff. The old request service still reads and resolves historical rows; only its runtime POST writer was retired. |
| Docs / T7.3 | `docs/modules/opd-staff/modules.md:40-78,99-107,251` and `docs/modules/patient/modules.md:296-325` describe the Patients connection/duplicate view, Walk-ins handoff, patient code entry and earlier-request status. Their diagrams and prose use the same current submodule names. |

### Findings and limits

- **Minor, earlier-plan display issue:** After a successful older-record transfer, the open staff directory/modal can retain the old **Not yet linked** label until manual Refresh, as recorded in `impl-7-retire-record-links.md` Phase 1. Ownership, portal access and visit/queue persistence were already confirmed. In the owning Patients directory work, refresh or invalidate the selected record after a successful connection (`client/src/pages/common/PatientDirectoryPage.jsx:61-120`; `client/src/components/patient/StaffAccountConnection.jsx:213-229`). This is not a Plan 7 proof or data failure.
- **Minor documentation follow-up:** `docs/proposed-project.md:87` still says implementation is incomplete and the Record links page remains in use. After Plan 7 is accepted, update that status sentence to reflect the verified retirement while preserving the approved scope and gate language. This source-of-truth page was outside Plan 7's instruction to edit only affected role-module descriptions.
- The signed-in Clerk observations and live row counts are reported in `impl-7-retire-record-links.md`; I reviewed their sequence against code and tests but did not repeat the browser actions or access the live handoff database. No production ID verification is claimed. The report notes no new secretary login in the final continuation; current client/server role wiring and an earlier signed-in secretary check support absence of the controls.
- The full test suite uses a test-only local auth harness, so it does not prove Clerk's real sign-in MFA or second-prompt behavior. Phase 1 supplies the configured-development observation. The skipped E2E suite remains an unverified automated browser check.

### Scope and next step

- The final retirement edits are confined to the retired patient writer, compatibility routes and tests, deleted staff page/client helpers, protected redirect, navigation, and affected role documentation. Earlier-plan pairing services, migrations and UI are in the mixed worktree; the unrelated patient-question feature was not reviewed or changed. No Plan 7 database migration is needed because this phase changes routes, client entry points and prose, not persisted schema or fields.
- `tasks.md` was already modified before this review, so I did not edit its feature line under the repository's pre-existing-change rule. The independent verdict is **pass**; the feature status can be set to `approved (Plan 7)` by the coordinating owner. The user's no-commit/no-push instruction remains in force, so do not run `/sdd-ship` unless later requested.

## Round 3 (2026-10-09): post-Plan-7 minor follow-ups

- Scope reviewed: the selected-record refresh after an older-record connection (owning Plan 6 UI), and the source-of-truth status correction after Plan 7 retirement. This is a fresh independent review; I made no application, test, spec, plan, design, implementation-report or documentation changes.
- Verdict: **pass for these two follow-ups**. No blocker or major finding. The earlier Plan 7 retirement verdict remains in force; this round does not authorize a commit, push or deployment.
- Baseline: committed HEAD `bc3456be441cc511d60070bcd91fbfe75de78639`. A follow-up-only Git baseline is unavailable because Plans 3-7 and unrelated work remain uncommitted in one worktree. I inspected the tracked diffs for `PatientDirectoryPage.jsx`, `StaffPatientsPage.jsx` and `docs/proposed-project.md`, the full untracked `StaffAccountConnection.jsx`, and the latest Plan 6/7 reports. I attributed only the reported follow-up hunks to this round.
- Expert skills: `sdd-review` for independent review. The `document-module` skill concerns `docs/modules/`, while this correction is in `docs/proposed-project.md`, so its module-documentation workflow does not apply. No schema or data migration is involved.

### Follow-up mapping and findings

| Item | Independent result | Evidence |
| --- | --- | --- |
| Earlier Plan 6 selected Patients label, AC10/AC13 and T6.2 | **Closed for a successful directory reload.** `connect()` calls the new callback only after `completeStaffAccountPairing` resolves, then refreshes the pairing and pending-claim state. The callback reloads the current Patients query and replaces the selected record by ID; the server directory response obtains `email` and eligibility from the linked `User`. The modal reads the replaced record's email and the older-record control disappears when eligibility ends. Failed completion does not invoke the callback. Other Walk-ins uses omit the optional callback. | `client/src/components/patient/StaffAccountConnection.jsx:212-234`; `client/src/pages/common/PatientDirectoryPage.jsx:61-89,463-468`; `client/src/pages/opd-staff/StaffPatientsPage.jsx:30-33`; `server/src/services/staffService.js:301-310`; `client/src/components/patient/PatientRecordModal.jsx:191-199`. |
| Selection and request ordering | **Preserved.** The same reload retains the current `view` and submitted search. The request counter and mounted guard prevent an older directory response from replacing a later one. If the connected record no longer matches the current result, selection closes rather than displaying an old record. Active/Archived gating still withholds the connection control for archived and already linked records. | `PatientDirectoryPage.jsx:57-82,120-162,463-468`; `StaffPatientsPage.jsx:30-33`. |
| Plan 7 source-of-truth status, D6/AC15/AC19 and T7.3 | **Closed.** The OPD Staff scope now says the separate page was retired after replacement checks, and Current Implementation Alignment names spec revision 6, the signed-in development checks, old-URL redirect, historical request preservation and the fact that the feature is not deployed. The remaining conditional language in Detailed Scope states a rule for when removal is allowed, rather than claiming the old page still exists. The actual navigation, route redirect and retired request writer match this status. | `docs/proposed-project.md:57,85-87,233,287`; `client/src/components/navigation/dashboardNavigation.js:35-43`; `client/src/App.jsx:124-133`; `server/src/controllers/patientController.js:58-63`. |

**Minor limit, no new fix required for this verdict:** if the post-connection directory fetch itself fails, the server connection has succeeded but the open modal can still show its prior email label. The directory exposes a fetch error and a Refresh control; the success notice reflects the committed connection, not the refresh. A later refresh resolves the display. A signed-in completion with this new callback and a forced fetch failure was not exercised in this review.

### Checks run by this reviewer

| Check | Actual result |
| --- | --- |
| `npm.cmd run lint` | Passed, exit 0. |
| `npm.cmd run build` | Passed, exit 0; existing >500 kB chunk warning only. |
| `npm.cmd run db:validate` | Passed, exit 0. |
| Fresh local database plus `npm.cmd exec -- prisma migrate deploy` | Created only `localhost:5433/eopd_followup_review_20261009020950_8137`; all 42 migrations applied, exit 0. The live handoff database was not used. |
| `npm.cmd run test` | Passed, exit 0 through `test:admin-utils` on that disposable database, including account-connection and directory suites. These server tests do not exercise the React callback. |
| `git diff --check -- client/src/pages/common/PatientDirectoryPage.jsx client/src/pages/opd-staff/StaffPatientsPage.jsx docs/proposed-project.md` | Passed, exit 0; Git emitted Windows line-ending notices only. The untracked staff component was read in full and included in lint/build. |
| `npm.cmd run test:e2e` and signed-in browser connection | Not run in this follow-up review. E2E starts development servers that could collide with the active configured instance; the earlier Plan 7 live connection evidence was reviewed but not repeated. |

No schema, role, permission, status, enum, relationship or persisted field changed in these follow-ups, so no new migration is needed. `.agents/state/tasks.md` was already modified before this review; I did not edit its feature row. The coordinating owner may mark the two follow-ups approved, then use `/sdd-ship` only if the user explicitly asks to commit. Existing unrelated work stays out of this verdict.
