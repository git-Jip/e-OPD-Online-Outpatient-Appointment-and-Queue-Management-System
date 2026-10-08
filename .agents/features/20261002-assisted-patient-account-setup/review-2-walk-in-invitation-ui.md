---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: pass
risk: high-risk
---

# Review 2: Walk-in invitation UI

- Plan: `plan-2-walk-in-invitation-ui.md`, approved revision 5
- Spec and design: revision 5
- Implementation: `impl-2-walk-in-invitation-ui.md`, revision 5
- Reviewer: independent agent `/root/plan2_ui_review`; I did not implement or edit the application code
- Baseline: `8b947baf2bfd5de597f6b2b20b70a3708cc89780` (HEAD). Prior Plan 2 and other feature work is uncommitted, so a clean revision-4 UI baseline is unavailable.
- Diff scope: current tracked `client/src/pages/common/WalkInRegistrationPage.jsx` and `client/src/pages/opd-staff/StaffWalkInPage.jsx`, plus complete untracked `client/src/pages/common/WalkInPatientInformation.jsx`, `WalkInRegistrationSuccess.jsx`, and `WalkInVisitDetails.jsx`. I inspected the actual source and tracked diff, not only the implementation report. Other dirty assisted-account and patient-question files were not assigned to this UI slice.
- Expert skills: `sdd-review` workflow. The indexed and folder-scanned `document-module` skill does not apply to this form review; no project expert skill matched.

## Round 1 (2026-10-08)

- Scope reviewed: **Part A / Phase 1 UI slice only** — optional Patient email placement, eligibility, request payload, reset, response wording, OPD versus secretary visibility, and preserved visit/queue presentation.
- **Part A verdict: pass.** No blocker or major UI finding.
- **Full Plan 2 verdict: pending.** Phase 2 requires a real development Clerk invitation and patient-owned activation with verified email and legal consent. This review is not a pass for those outcomes and does not authorize shipping or proceeding to the next plan.

### Checks run by this reviewer

| Command or check | Actual result |
| --- | --- |
| `npm.cmd run lint` | Exit 0. |
| `npm.cmd run build` | Exit 0; expected large-chunk warning. |
| `npm.cmd run db:validate` | Exit 0 with a placeholder URL naming only the disposable localhost database; Prisma validated the schema without connecting. |
| `git diff --check -- client/src/pages/common/WalkInRegistrationPage.jsx client/src/pages/opd-staff/StaffWalkInPage.jsx` | Exit 0; Git printed line-ending notices only. Untracked components were read directly and linted/built. |

The implementer separately recorded `npm run test` passing on disposable local database `eopd_plan3_r5_20261008` and `npm run test:e2e` passing 33 public/signed-out tests. I did not run those commands myself. The E2E tests do not cover signed-in Walk-in registration. The coordinator also checked the signed-in OPD page after the user signed in: the optional field appeared for a new patient and eligible selected counter record, the checkbox was absent, and a synthetic address cleared after switching Existing to New. No registration or real invitation was submitted in that check.

### Acceptance and decisions

| Criterion | Phase 1 result | Evidence and limit |
| --- | --- | --- |
| D1, AC1 | Met for the UI slice. | `WalkInRegistrationPage.jsx:114-116` gates the field on OPD capability and a new or server-marked eligible selected record; `WalkInPatientInformation.jsx:378-398` puts an optional, labelled email directly in Patient information, explains the effect of entering it, and has no opt-in checkbox. Signed-in OPD new/eligible checks passed. An ineligible selected record was checked by static rendering and source, not a signed-in browser. |
| D3, AC2 | Met for the UI request path. | `WalkInRegistrationPage.jsx:234-245` derives false from a blank trimmed email and omits the address; the existing server commits the visit/queue before any invitation attempt (`walkInService.js:282-299,322-365`). Server integration was reported passing by the implementer. |
| D1-D2, AC3 | Met for UI initiation and feedback. | `WalkInRegistrationPage.jsx:234-245` derives the existing server flag from an eligible nonempty email. `:251-259` distinguishes Clerk accepting a request from confirmed inbox delivery and handles ambiguous outcomes without claiming an email was definitely not sent. No staff password control appears in Patient information. Actual Clerk delivery is Phase 2. |
| AC10 | Met for invitation placement and secretary capability only. | `StaffWalkInPage.jsx:10-18` opts into invitation; `SecretaryWalkInPage.jsx:27-39` does not, so the shared form defaults to false (`WalkInRegistrationPage.jsx:55-56`). The implementer's one-off render confirmed secretary absence. Signed-in secretary browser behavior remains unverified. The code handoff and Patients surfaces are later-plan scope. |
| D9, AC17 | Met for this UI slice's handling. | `WalkInRegistrationPage.jsx:234-245` sends the trimmed address only in the invitation request; `:246-271` stores only safe feedback and clears the form after success. `WalkInRegistrationSuccess.jsx:12-25` does not echo the address. Server invitation audit uses only outcome/reason codes (`patientInvitationService.js:73-96`). Later verified online-account storage remains Phase 2. |
| AC4-AC5 | Not claimed complete. | The form has no credential field, and the server tests cover provider failures without care rollback, but actual invitation link use, password or Google signup, verified email, legal consent, and already-used/expired live outcomes remain unverified. |

### Task traceability

| Task | Evidence | Phase 1 result |
| --- | --- | --- |
| T2.1 | Optional labelled field and help at `WalkInPatientInformation.jsx:378-398`; OPD capability/eligibility at `WalkInRegistrationPage.jsx:114-116`; signed-in OPD new/eligible and mode reset; static ineligible/secretary render. | Met for code and available UI checks; signed-in ineligible/secretary and keyboard check pending. |
| T2.2 | Derived trimmed flag and address at `WalkInRegistrationPage.jsx:234-245`; safe success/error wording at `:251-259`; response preserves queue number at `:246-250`; implementer-reported invitation integration pass. | UI portion met; real provider acceptance and inbox outcome pending. |
| T2.3 | No staff password field; Phase 2 Clerk activation required. | Pending live development signup and consent evidence. |
| T2.4 | No address in UI success state; server audit source holds only safe outcome codes. | Invitation-time privacy source check met; online signup storage check pending. |

### Findings

No blocker, major, or minor finding in the reviewed Phase 1 UI slice.

### Scope, safety, and remaining gate

- The source and diff are cumulative because earlier Plan 2 extraction and later assisted-account work share the same dirty checkout. This round judges only the revision-5 optional-email behavior. The separate Record links module and counter-connection work are not approved by this verdict.
- The email resets when registration mode, search or selection changes and after success (`WalkInRegistrationPage.jsx:153-184,261-271,289-303`). An ineligible or online selected record cannot submit an invitation from this UI; the server independently rechecks eligibility.
- The two main UI files are 455 and 408 lines, below the 500-line hard limit. No UI slice change affects Prisma schema, relationships, roles, permissions, statuses or persisted fields; **no migration is needed**.
- Still unverified: signed-in secretary and ineligible-selected browser views, keyboard/screen-reader use, a real consented Clerk invitation, inbox/link delivery, patient-owned password or verified Google signup, legal consent, and any live failure or already-used address. Public/signed-out E2E and mocked server tests do not prove those outcomes.
- I created only this review file. I did not edit `tasks.md`, code, spec, plan, implementation report, or unrelated dirty files. No invitation, commit, push, or deployment was performed.

### Next step

Keep Plan 2 open for Phase 2 verification and independent final acceptance review. Do not mark the full plan approved or ship it on this Part A verdict.

## Round 2 (2026-10-08): Full Plan 2

- Scope reviewed: **all of Plan 2 revision 5**, including Phase 1, the recorded Phase 2 live checks, invitation privacy and the two-line patient-profile display fix.
- **Full Plan 2 verdict: changes-requested.** One major acceptance-evidence finding remains. No blocker or major implementation defect was found in the scoped invitation code or display fix.
- Reviewer: independent agent `/root/plan2_final_review`; I did not implement or change application code. A separate read-only agent `/root/plan2_final_review/plan2_static_boundary` also checked the form, server boundary and profile conditional.
- Baseline: unchanged HEAD `8b947baf2bfd5de597f6b2b20b70a3708cc89780`. This dirty checkout contains cumulative Plan 2 extraction and other assisted-account work. A clean revision-4 UI baseline is unavailable. I inspected the tracked diff and complete untracked form components.
- Exact Plan 2 source scope: `client/src/pages/common/WalkInRegistrationPage.jsx`, `WalkInPatientInformation.jsx`, `WalkInVisitDetails.jsx`, `WalkInRegistrationSuccess.jsx`, and `client/src/pages/opd-staff/StaffWalkInPage.jsx`. I also reviewed the existing invitation/registration/auth server boundaries and only the two-line conditional at `client/src/pages/patient/PatientProfilePage.jsx:406,422`. Broader patient-counter and staff-connection changes remain later-plan scope.
- Rules/artifacts read: current AGENTS, constitution, project/workflow/communication/writing/discovery rules, accepted ADR, spec/design revision 5, Plan 2 revision 5, implementation revision 5 and Round 1. Expert skills: `sdd-review`; indexed and folder-scanned project expert skills did not match this review (`document-module` concerns module documentation).

### Checks run independently in this round

| Command or check | Actual result |
| --- | --- |
| `npm.cmd run lint` | Exit 0. |
| `npm.cmd run build` | Exit 0; existing large-chunk warning. |
| `npm.cmd run db:validate` | Exit 0 against the reviewer disposable localhost URL. |
| `npm.cmd --prefix server run test:walk-in-invitation` | Exit 0 on fresh disposable local PostgreSQL `localhost:5433/eopd_plan2_review_20261008_0952`; validation, eligibility, privacy and outcomes passed. |
| `npm.cmd run test` | Exit 0 across the complete current server chain on that disposable database. |
| `npm.cmd run test:e2e` | Exit 0, **33/33** public and signed-out browser tests against the confirmed running worktree app. These tests do not submit authenticated Walk-in forms. |
| Existing migrations deployed for the test database | Exit 0; 42 migrations applied to a newly created empty reviewer database. All reviewer databases were removed afterward. No live development schema or non-local database was changed. |
| `git diff --check` | Exit 0; line-ending notices only. |
| Read-only development Clerk and local database check | Exit 0. One accepted development invitation, one verified/consented Clerk patient user with password and Google enabled, and one matching online local account; details below. Queries used a read-only transaction. |
| File-size check | Shared form 455, Patient information 408, success 47, visit details 81, patient profile 433 lines; all below 500. |

Two reviewer-environment attempts failed before the final passing run and are not hidden: the first set optional credentials to invalid empty strings, so schema parsing stopped before any tests. The second used a nonconfigured but nonempty PayMongo sentinel; `patient-flow.test.js:1133` treats any nonempty key as configured, so its sync expectation failed with 503. I removed payment settings absent from the source environment and reran on a new database. Both failed-attempt databases were dropped. These were introduced harness settings, not changes to the application. `npm run check` was not repeated because its constituent checks ran independently above.

### Live evidence and its limits

**Confirmed independently:** read-only development Clerk queries found exactly one matching user, a verified primary email, recorded legal acceptance, password enabled, and one Google external account. The latest invitation created at `2026-10-08T07:11:44.111Z` is accepted; the older invitation remains pending. The local development database has exactly one corresponding active `PATIENT` / `SELF_SIGNUP` User, the correct `clerk:` identity, verified-email and consent fields, terms version `1.0`, and no local password hash. That User owns zero Patient profiles, has zero claimant pairings and record claims, and the invitation address occurs in zero local audit rows. This confirms activation of a separate online account without record connection. It does not by itself inspect every historical application log.

**Recorded coordinator/user evidence:** the user controlled the test mailbox, authorized the resend and privately completed password signup. The user then reported reaching the patient page through Google and supplied the patient Profile screenshot. The coordinator checked the signed-in incomplete-profile page and the HTTP 200 profile response, then verified the false error disappeared after the conditional fix. I did not repeat these authenticated browser actions. Current Clerk and local data corroborate the verified account and Google method; they cannot reconstruct every private signup click.

The resend was a direct Clerk request with `ignoreExisting: true`. It bypassed `WalkInRegistrationPage`, the registration API and queue creation. The application sender does not set `ignoreExisting` (`patientInvitationService.js:28-33`). The recorded earlier accepted/failed app audit rows lack the address by design, so they cannot identify this mailbox or establish a revision-5 form submission. Acceptance of this link supports activation; it is not proof of how or when a message arrived in the inbox.

The Google check was sign-in to the **same existing password-created account**, not fresh invitation signup using Google. That is a verified Google path and shows no second account, but fresh Google-first invitation signup remains unverified. No live expired, declined, already-used or provider-failure case was run by this reviewer.

**Secretary fixture:** independent local and Clerk reads confirm one `isDemo` `DOCTOR_SECRETARY` fixture assigned to a doctor, with the correct prefixed Clerk identity. The coordinator recorded explicit user authorization, an initial wrong raw ID, its correction, and subsequent dashboard/Walk-ins visibility with no invitation field. This supports role-screen visibility in that fixture; it does not validate ordinary personnel provisioning. No production account or patient data was changed in this review.

### Decisions and acceptance

| Criterion | Result | Evidence and practical limit |
| --- | --- | --- |
| D1 / AC1 | Met for source and recorded visibility checks. | Optional email and help are at `WalkInPatientInformation.jsx:378-398`; capability/eligibility at `WalkInRegistrationPage.jsx:114-116`. Recorded signed-in OPD checks cover new, eligible and ineligible records, mode reset and Tab access. Full screen-reader use is unverified. |
| D3 / AC2 | Server behavior confirmed; revised form submission pending. | Blank trimmed email derives false and omits the address at `WalkInRegistrationPage.jsx:234-245`. The independent invitation integration suite proves no-email registration and queue creation, with no usable shell identity. The current browser form was not submitted with a blank email. |
| D1-D2 / AC3 | Code and server/provider boundaries confirmed; complete revised form acceptance **not met**. | Form request/feedback/reset at `WalkInRegistrationPage.jsx:234-271`; care commits before invitation at `walkInService.js:236-299,352-365`; request acceptance and failures are independently tested. Direct Clerk resend does not exercise this combined app flow. F1 remains. |
| D2 / AC4 | Activation boundary met with stated Google limit. | `authService.js:56-94,397-417` checks verified primary email and legal consent before creating the online account. Live read-only evidence confirms verified/consented password activation and Google sign-in on one user. No staff credential field exists. Fresh Google-first signup is unverified. |
| AC5 | Local failure/ownership boundary confirmed; live negative outcomes unverified. | Independent `test:walk-in-invitation` covers unconfigured service, ineligible records, provider rejection/already-used-shaped error, unknown timeout, safe audit and care retention. Provider rejection is tested at the sender/helper boundary; it is not a live Clerk expired/declined test. Existing ownership/auth gates and zero live profile/pairing/claim counts corroborate no invitation-only transfer. |
| D9 / AC17 | Met for inspected local invitation writes and signup boundary. | Shell writes use a synthetic email (`walkInService.js:136-163`); invitation sender/audit contains only provider input and outcome/reason (`patientInvitationService.js:28-41,73-96`). Tests assert no invitation address in response/audit. Current live audit address count is zero; only the verified online User stores its email. |
| AC6 / AC10, limited supporting scope | Invitation-only access and secretary exclusion confirmed within Plan 2. | Independent record-claim tests refuse appointments, queue, payments and documents before ownership. Secretary wrapper omits invitation capability and the server rejects invitation fields. Code handoff, physical-ID connection and replacement Patients surfaces are not approved by this review. |

### Task traceability

| Task | Evidence | Result |
| --- | --- | --- |
| T2.1 | Optional field, no checkbox/credential field, eligibility and resets in source; recorded signed-in OPD/secretary/keyboard checks. | Met within the available manual scope; screen-reader check unverified. |
| T2.2 | Independent no-email/eligible/ineligible API and sender tests plus request/response source inspection. No revised authenticated form submission. | **Not fully met: F1.** |
| T2.3 | Accepted live invitation; verified, consented password account; Google sign-in to that same account; independent failure and no-ownership tests. | Met for the provider/activation boundary; fresh Google-first signup and live negative cases unverified. |
| T2.4 | Shell/audit/response source, independent privacy assertions and read-only live account/audit counts. | Met for invitation-time local writes and permitted later online-email storage. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | Required revised-form submission evidence is missing. Visibility checks, a direct provider resend and separate server tests do not demonstrate the current optional-email form submitting a visit, preserving its queue and rendering its real response/reset. This is an acceptance gap, not an identified code defect. | `impl-2-walk-in-invitation-ui.md:55,74,78`; required by `plan-2-walk-in-invitation-ui.md:54,61,71,77`; relevant implementation `WalkInRegistrationPage.jsx:234-271`. | Exercise the current form with blank email and eligible agreed email through its registration request and response. Record the actual payload, one saved visit/queue, accepted and failed/unknown feedback, no address echo and reset. A controlled local browser/API integration using a provider substitute can verify this wiring while retaining the real Clerk activation evidence already obtained; it must not be described as fresh live mail delivery. A live app-form send is another option only with existing or explicit user authorization for that message. Update the implementation report and request independent fix-round review. |

No minor or additional code findings. The full verdict stays `changes-requested` until F1 is closed or the user explicitly changes the plan's required verification.

### Profile fix, scope and next step

The two-line profile fix is correct: the form remains conditional on `profile && !needsPatientTypeChoice`, while its error fallback at `PatientProfilePage.jsx:406,422` now renders only when `profile` is absent. A successfully loaded profile awaiting the New/Old answer therefore shows its choice without a contradictory load error. Loading, populated-form and truly missing-profile branches remain distinct. Lint/build passed after this fix. The broader dirty counter-connection code in the same file is not part of this approval.

No Plan 2 schema, role, permission, status or persisted-field change is needed; **no migration is needed for this UI and display fix**. Existing migrations were applied only to isolated reviewer databases for tests. I sent no invitation and changed no application/config/test/spec/plan/implementation file, live data, commit or push.

I updated only this review and the assisted-account row in `tasks.md` to `changes-requested`, owner `implementer`. Next step: `/sdd-implement` for the Plan 2 verification fix round, then a fresh `/sdd-review`. Do not ship full Plan 2 or start Plan 3 on this verdict.

## Round 3 (2026-10-08): Full Plan 2, verification fix round

- Scope reviewed: **all of Plan 2 revision 5**, including both phases, the previous live activation evidence, invitation privacy, the two-line profile display fix, and the new form submission proof. This is a full-plan verdict, not a Phase 1 or F1-only verdict.
- **Full Plan 2 verdict: pass.** Round 2 F1 is closed. No blocker, major or minor finding remains in the assigned Plan 2 scope.
- Reviewer: independent agent `/root/plan2_round3_independent_review`, with a separate read-only static review by `/root/plan2_round3_independent_review/plan2_static`. Neither agent implemented or changed application or test code.
- Baseline: unchanged HEAD `8b947baf2bfd5de597f6b2b20b70a3708cc89780` on `walkinPatientAccountCreation`. The checkout remains cumulatively dirty; a separate clean revision-4 UI baseline is unavailable. I inspected tracked diffs and the complete untracked Walk-in components and manual check.
- Exact approval scope: `client/src/pages/common/WalkInRegistrationPage.jsx`, `WalkInPatientInformation.jsx`, `WalkInVisitDetails.jsx`, `WalkInRegistrationSuccess.jsx`, the invitation capability in `client/src/pages/opd-staff/StaffWalkInPage.jsx`, `server/tests/manual/plan2-form-check.js`, and only the display conditional at `client/src/pages/patient/PatientProfilePage.jsx:406,422`. Existing registration, invitation, validation and authentication boundaries were checked as dependencies. Counter connection, registration handoff, pairing and other Plans 3-7 changes sharing these files are not approved by this verdict.
- Artifacts/rules: AGENTS, constitution, project, workflow, communication, writing and discovery rules; accepted ADR 0001; authoritative project scope; spec/design/Plan 2 revision 5; the complete implementation report including Fix round 2; and review Rounds 1-2. Expert skill: `sdd-review`. Index plus folder scan found no applicable project expert skill; `document-module` concerns module documentation.

### Checks run independently in this round

| Command or check | Actual result |
| --- | --- |
| `npm.cmd run lint` | Exit 0. |
| `npm.cmd run build` | Exit 0; existing large-chunk warning. |
| `npm.cmd run db:validate` | Exit 0. Schema validation does not connect to or modify a database. |
| `node tests/manual/plan2-form-check.js`, from `server/` | Exit 0. Four actual staff-route HTTP 201 submissions: blank, accepted, failed and unknown. All saved visits/queues and passed payload, feedback, address absence, audit privacy and reset assertions. No real invitation was sent. |
| Read-only manual-fixture cleanup check | Zero synthetic staff/doctor users, zero proof Patient profiles and zero proof appointments remained in local `eopd_walkin_dev_20261006`. Both temporary proof page files were absent and port 5174 had zero listeners after cleanup. |
| Existing migrations deployed to a new reviewer database | Exit 0; all 42 existing migrations applied to empty local `localhost:5433/eopd_plan2_round3_1791455080351`. |
| `npm.cmd --prefix server run test:walk-in-invitation` | Exit 0 on that fresh reviewer database; validation, eligibility, privacy and outcomes passed. |
| `npm.cmd run test` | Exit 0 across the complete current server chain on that reviewer database. The chain reached its last `test:admin-utils` suite. |
| Reviewer database cleanup | The disposable database was dropped successfully in `finally`. Neither standing development database was used for the full server chain. |
| `git diff --check` | Exit 0; line-ending notices only. |
| File-size check | Shared form 455, Patient information 408, visit details 81, success 47, profile 433 and manual check 313 lines; all below 500. |
| `npm.cmd run test:e2e` | Not rerun: Desktop owns ports 4000/5173 and the standard configuration would reuse that other app. Round 2 independently passed 33/33 public/signed-out cases against this worktree. This round independently ran the relevant form browser check on 5174. |

The manual check and server suites printed the `pg` concurrent-query deprecation warning. The full chain also logged deliberate lost-response and audit-failure injections in payment/directory tests; its commands and assertions passed. No application check failed in this round. One combined cleanup-inspection command returned exit 1 because PowerShell reported no listener on 5174; its preceding read-only SQL succeeded. A separate listener-count check then exited 0 and confirmed the expected zero listeners. `npm run check` was not repeated because the safe constituent checks ran above and the standard E2E target belongs to another checkout. The migration/server output was retained at `C:\Users\JeffPogi\AppData\Local\Temp\plan2-round3-review-checks.log`.

### F1 closure and provider boundary

`plan2-form-check.js:174-194` mounts the actual shared form with the app's React providers. Its callback forwards the unchanged form payload into the real `/api/staff/walk-ins` route (`:109-118`); the real validator, role authorization, registration transaction and queue assignment run in test mode. The check queries the committed queue and compares its number with the API response (`:138-150`). Each browser case verifies trimmed or omitted email, the derived Boolean, saved care, the distinct accepted/failed/unknown message, no address echo and reset (`:231-265`). Audit assertions find no submitted address (`:290-292`).

The real API's invitation sender is disabled by `NODE_ENV=test`. After registration commits, the harness replaces only the invitation result fields by calling production `attemptPatientInvitation` with a local sender (`:121-136`). This is the controlled form/API proof explicitly allowed by Round 2 F1. It demonstrates the previously missing form submission, persistence and response/reset wiring. It does **not** claim fresh live mail delivery.

The harness injects a submit transport and doctor/search data. It does not exercise the OPD wrapper, Axios interceptor, Clerk browser login or personnel MFA, and it submits only new-record cases. Those wrapper/service lines were inspected; recorded signed-in OPD/secretary and eligible/ineligible visibility evidence remains in Round 2. The queue stored in PostgreSQL is asserted against the response; the displayed queue number is rendered directly from that response in source rather than separately asserted by this harness. These limits do not leave F1 open.

### Decisions, acceptance and traceability

| Criterion / task | Result | Evidence and limit |
| --- | --- | --- |
| D1 / AC1 / T2.1 | Met. | Optional labelled field and consent guidance at `WalkInPatientInformation.jsx:378-398`; OPD capability and eligibility at `WalkInRegistrationPage.jsx:114-116`. No checkbox or credential field. Recorded signed-in new/eligible/ineligible and secretary visibility, mode reset and Tab access were reviewed. Full screen-reader use remains unverified. |
| D3 / AC2 / T2.2 | Met; F1 closed for blank email. | Independent browser/API case sends `invitePatient:false`, omits `inviteEmail`, saves care/queue and shows no invitation feedback. Independent invitation tests and shell writes at `walkInService.js:136-163` prove no usable shell identity. |
| D1-D2 / AC3 / T2.2 | Met; F1 closed for agreed email and responses. | Independent browser cases submit trimmed agreed email, save care first and display accepted, failed and unknown helper outcomes without address echo. Accepted wording explicitly disclaims confirmed delivery. Production payload/response/reset at `WalkInRegistrationPage.jsx:234-271`; care-before-invitation at `walkInService.js:236-298,352-365`. No staff credential input exists. |
| D2 / AC4 / T2.3 | Met with the existing live evidence. | Verified-primary-email/legal-consent gates at `authService.js:56-94,397-417`; Round 2 independent live reads corroborated an accepted development invitation, verified/consented password activation, and Google sign-in to the same account. This round reviewed that evidence and did not repeat private signup or query Clerk. Fresh Google-first invitation signup remains unverified. |
| AC5 / T2.3 | Met at the invitation and ownership boundaries. | Independently rerun integration tests cover no-email/eligible/ineligible API paths, unconfigured provider, rejection including an already-used-address-shaped error, unknown timeout, safe audit and retained care. Full auth/record-claim suites also passed. Live expired/declined/provider-failure cases remain unverified; the harness does not claim them. Invitation creates no local usable identity or ownership transfer. |
| D9 / AC17 / T2.4 | Met. | Counter User retains a synthetic address; provider-only input and outcome-only audit at `patientInvitationService.js:28-41,73-96`. Independent browser and server privacy assertions passed. Prior independent live evidence permits the verified online User's later email storage while showing no invitation address in local audit. |
| AC6 / AC10, supporting Plan 2 scope | Preserved. | Invitation alone does not connect a record; ownership-gated suites passed. Secretary wrapper supplies no invitation capability and its validator rejects invitation fields. Code handoff, pre-existing-record identity checks and replacement Patients surfaces remain later-plan scope. |

T2.1-T2.4 are met within Plan 2's assigned scope. The earlier live-provider evidence and this round's controlled actual-form/actual-API proof establish different parts of the flow; neither is described as proof of the other's unobserved steps.

### Findings, scope and next step

Round 2 **F1: closed**. No new blocker, major or minor finding. The profile conditional at `PatientProfilePage.jsx:406,422` correctly avoids the false error for a loaded incomplete profile and preserves the actual missing-profile fallback. Its recorded signed-in reproduction/fix was reviewed; lint/build passed independently again.

No Plan 2 schema, role, permission, status or persisted-field change is needed; **no migration is needed for this UI, verification script or display fix**. Existing migrations were applied only to the new reviewer database for tests. Full-chain passing results do not approve broader dirty Plans 3-7 code, and this review did not start another plan.

I appended this round, updated the review's latest status, and changed only the assisted-account row in `tasks.md` to `approved`, owner `implementer`. The harness temporarily created and removed its own proof pages and synthetic local fixtures. I changed no application/test/config/spec/plan/implementation source, sent no external message or invitation, touched no non-local database, and made no commit, push or deployment. The three-failed-round stop rule does not apply: Round 1 passed its limited slice, Round 2 requested changes, and Round 3 passes the full plan.

Next workflow step: `/sdd-ship` for the explicitly scoped Plan 2 files **only if the user asks to commit in this session**. This verdict does not authorize committing all dirty work or proceeding to another plan.

### Staged Plan 2 snapshot addendum (2026-10-08)

The user subsequently requested **Commit Plan 2 only**. I independently audited the hand-isolated index against HEAD `8b947baf2bfd5de597f6b2b20b70a3708cc89780` using `git diff --cached`, the staged file list and staged file contents. The reviewed index has 15 paths: six UI files, the manual form check, and eight contract/implementation/review/project/task artifacts. No Plan 3-7 source, migration, dependency or artifact is staged. The patient-question feature and its task row are excluded. The approved revision-5 feature contract and target design remain documentation for the full feature; this commit implements only Plan 2.

The staged UI excludes the later connection imports, props, success controls, Patient ID/eligibility state and profile connection flow. OPD receives only `allowPatientInvitation`; the secretary retains its default exclusion. The staged profile diff contains exactly the two render-condition changes, at staged `PatientProfilePage.jsx:372,388`. The form/components preserve the reviewed invitation behavior and work with committed Plan 1's existing response. Staged file sizes are 450/399/35/81/19/399 lines for the six UI files and 313 for the manual check, all below 500.

After Round 3, the manual harness was narrowly adapted to read the saved appointment's Patient/User and derive eligibility with the already-committed `isInvitationEligibleUser` helper. It no longer relies on the unstaged Plan 3 `patientId` or `accountConnectionEligible` response fields. Its raw form payload, real registration API/transaction, persisted-queue assertion, controlled provider outcome, privacy checks and reset assertions remain intact.

I matched all seven staged UI/test blobs byte-for-byte with the exported staged snapshot at `C:\Users\JeffPogi\AppData\Local\Temp\plan2-stage-check-5bda1704c0bc424ebc02849a5d9ab269`; there were zero mismatches. I then independently reran `node tests/manual/plan2-form-check.js` against that export, injecting only the existing development publishable key into the client environment. **Exit 0:** blank, accepted, failed and unknown cases each returned HTTP 201, saved a queue, omitted/trimmed the payload correctly, displayed safe feedback, avoided address/audit leaks and reset. No real invitation was sent. The existing `pg` deprecation warning remains. The coordinator separately ran staged-export lint/build/schema successfully; I did not repeat those commands in this addendum.

`git diff --cached --check` independently exited 0. A second read-only static reviewer found no other staged code/document scope issue. The initial staged task row asserted approval of an excluded Plan 3 revision; I reported that mismatch before committing, and the ship coordinator agreed to narrow it to Plan 2's completed state and the next schema gate. This addendum must be restaged, and that narrowed task row checked, before commit. Subject to those two artifact updates, **the staged Plan 2 snapshot passes the independent commit audit**. All Round 3 live-provider, browser-authentication/MFA, Google-first and screen-reader limitations remain unchanged. I edited only this review; I did not change source, stage/unstage files or commit.
