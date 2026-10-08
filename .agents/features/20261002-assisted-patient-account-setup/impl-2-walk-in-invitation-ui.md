---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 5
status: ready-for-review
risk: high-risk
---

# Implementation 2: Walk-in invitation form

## Revision 5 UI slice (2026-10-08)

- Plan: `plan-2-walk-in-invitation-ui.md` revision 5, Phase 1 only
- Spec and design: revision 5
- Branch: `walkinPatientAccountCreation`
- Scope requested by user: finish Plan 2's UI first; do not advance another plan

### Summary

OPD Walk-in Patient information now shows one optional Patient email field for a new patient or a selected existing counter record marked invitation eligible. There is no separate invitation checkbox. A nonempty, trimmed email automatically sets the existing server's `invitePatient` request flag when the visit is registered. An empty field omits the invitation address. The email clears on mode or patient changes and after a successful registration. Staff feedback distinguishes Clerk accepting a request from email delivery, and avoids claiming a failed or ambiguous request definitely sent nothing.

### Files changed for this slice

| File | Change |
| --- | --- |
| `client/src/pages/common/WalkInPatientInformation.jsx` | Shows the labelled optional email directly in Patient information for eligible OPD use; removes opt-in checkbox and conditional required state. |
| `client/src/pages/common/WalkInRegistrationPage.jsx` | Derives invitation request from eligibility and trimmed email; clears stale email and updates request feedback. |

### Checks run for this slice

| Check | Result |
| --- | --- |
| `npm run lint` | Pass. |
| `npm run build` | Pass; existing large-chunk warning. |
| `npm run db:validate` | Pass using a confirmed isolated localhost database URL. |
| `npm --prefix server run test:walk-in-invitation` | Pass on disposable local database `eopd_plan3_r5_20261008`; invitation validation, eligibility, privacy and outcomes passed. |
| `npm run test` | Pass across the full server test chain on the same disposable local database. |
| `npm run test:e2e` | Pass, 33 public and signed-out browser tests using this worktree's running client and server. These tests do not cover signed-in Walk-in registration. |
| One-off server-side React render | Pass: optional email for new and eligible existing OPD patient, absent for ineligible and secretary cases; no opt-in checkbox or password field. The minimal Vite harness logged a dependency-scan warning for its omitted PWA virtual plugin, but rendered and exited successfully; the full app build passed separately. |
| `git diff --check` | Exit 0; Git printed line-ending notices only. |
| Signed-in OPD browser check | Pass for new patient, eligible selected existing counter record, no checkbox, and clearing an entered synthetic email after changing mode. The user signed in; no registration was submitted. |

### Remaining work at the Phase 1 checkpoint

- Phase 2's real development Clerk invitation and patient-owned signup/consent check remain unverified. A server acceptance response does not prove delivery to the inbox.
- Signed-in secretary and selected ineligible-record checks remain unverified; static rendering and source review establish their intended visibility without a live role/account fixture.
- This slice changed no schema, migration, role, permission, account status or persisted field, so no database migration is needed.
- No real invitation was sent, and no commit or push was made. Earlier revision-4 evidence below is historical and does not establish revision-5 acceptance.

## Revision 5 Phase 2 validation (2026-10-08)

- Scope: recheck the existing server boundary, invitation privacy, and development Clerk activation. The signed-in patient check also exposed one narrow profile display bug, fixed below. No schema, migration, role, or permission policy was changed.
- The confirmed running worktree uses development Clerk keys and a local database at `localhost:5433`. Mutating automated tests used the separate disposable local database `eopd_plan3_r5_20261008`.
- The user requested a fresh invitation to their controlled test mailbox. One direct development Clerk resend was accepted with `notify: true`, an e-OPD signup redirect, and `ignoreExisting: true` because an older invitation was pending. This resend did not submit the revised Walk-in form or create a new visit. Clerk later marked the new invitation accepted; provider acceptance alone did not prove inbox delivery, but acceptance proves the link was used.
- Clerk reports one account with verified email, legal terms accepted, and password enabled. The matching local `User` is active, `PATIENT`, `SELF_SIGNUP`, with a verified email and stored consent. Before this signup, the local database had no `User` for the test address. The user later reported reaching the patient Profile page through Google and supplied a screenshot of that page.
- A read-only local database check found one online account, zero `PatientProfile` rows for it, zero counter pairings and record claims for it, and zero audit rows containing the invitation address. The separate online account may store its verified email; invitation alone connected no hospital record. The patient profile still needs the patient's own completion in the app.
- A separate read-only audit check found two earlier accepted and one failed invitation attempt, each associated with an existing walk-in appointment and one queue entry. The audit intentionally omits the address, so these rows cannot prove which one targeted the test mailbox. The direct resend above establishes the later Clerk activation, not a new app-form submission.
- A signed-in OPD browser check selected an ineligible online patient and confirmed the Patient email field was absent. Returning to New patient restored the optional labelled field. Keyboard Tab from Province reached that field. No visit was submitted in these checks. A full screen-reader check remains unverified.
- The isolated database initially had zero doctor-secretary accounts, so the user's Clerk sign-in reached the app's no-local-account error. With their explicit approval, a disposable `isDemo` doctor-secretary profile was added for the exact verified development Clerk account and assigned to the existing test doctor. No repository code, schema, migration, production database, or patient record was changed. My first fixture stored the raw Clerk user ID, which caused the app's correct identity-mismatch refusal; I corrected that one row to the required `clerk:<user-id>` format. A false initial comparison also suggested the Desktop identity was stale; checking the prefix proved that original identity matches. After correction, retry reached the signed-in secretary dashboard and Walk-ins page. Patient information showed only existing-patient search and no invitation email field. No secretary visit was submitted.
- The patient Profile screenshot showed “We could not open your profile” while the New/Old patient choice was visible. A direct call to the running server's profile endpoint using the patient's active development sessions returned HTTP 200 and a `needsCompletion` profile through both the API and Vite proxy. The JSX branch rendered the error whenever a loaded profile still needed the New/Old choice. I changed only that render condition in `client/src/pages/patient/PatientProfilePage.jsx`: the error now appears only when `profile` is absent. This two-line display fix skips a separate SDD cycle under the repository's obvious small-bug exception; it does not change account access or profile data. The signed-in browser then showed the New/Old choice without the false error.

| Check in this Phase 2 run | Result |
| --- | --- |
| `npm.cmd run lint` | Exit 0. |
| `npm.cmd run build` | Exit 0; existing large-chunk warning. |
| `npm.cmd run db:validate` | Exit 0 with the disposable local database URL. |
| `npm.cmd run test` | Exit 0 across the full server chain on the disposable local database, including walk-in invitation, record-claim, account-pairing, auth and patient suites. The PayMongo 503 response in the patient suite was an expected test path; the chain completed. |
| `npm.cmd run test:e2e` | Exit 0, 33/33 public and signed-out browser tests. It does not cover the signed-in OPD or secretary flows. |
| Read-only invitation privacy query | First attempt failed on the wrong SQL table name (`Patient`); Prisma maps that model to `PatientProfile`. Corrected query passed with the counts above; neither attempt changed data. |
| Signed-in secretary browser check | Pass after correcting the local test fixture. Dashboard and Walk-ins rendered; invitation email absent. The fixture was created only in `eopd_walkin_dev_20261006` with the user's approval. |
| Patient profile display fix | Reproduced in the signed-in browser. Live profile GET returned HTTP 200 with `needsCompletion`; after the two-line JSX fix, the false error disappeared while the New/Old choice stayed visible. `npm.cmd run lint` and `npm.cmd run build` both exited 0 after the edit. `git diff --check` exited 0 for that file; it is 433 lines. |

The walk-in invitation integration suite covers no email, eligible and ineligible records, provider rejection including already-used address, ambiguous and failed outcomes, secretary rejection, and care preservation. These are local test cases, not live provider failures. The app form's new optional-email-to-Clerk path has not been exercised with a fresh live visit in this phase; the direct resend isolates the provider and signup boundary.

The patient then tried Google with the same mailbox. Clerk reports a Google external account connected to the same verified user; no second Clerk or local account was created. The user reported reaching e-OPD Profile, and the signed-in browser showed the account's incomplete-profile page after the display fix. This verifies Google sign-in to the existing password-created account, not fresh invitation signup using Google. The patient profile and hospital-record connection remain for the patient and later plans; invitation alone conferred no record access.

Plan 2 is **ready for independent review**, with this limit stated plainly: the revised optional-email form was not used to create another live walk-in in this phase. Earlier app-side invitation audits show accepted and failed outcomes with preserved queues but intentionally cannot identify the mailbox, while the direct resend and patient-owned signup verify the provider/activation boundary. The reviewer must judge the combined UI, integration, and live evidence against AC1-AC5 and AC17. No commit or push was made.

Expert skills: `sdd-implement` for the plan, `investigate-first` for the secretary/account and profile failures, and `surgical-patch` for the two-line profile display fix. No project expert skill matched after checking the index and skill folders.

## Fix round 2: revised-form submission evidence (2026-10-08)

- Finding addressed: Round 2 review F1. No product UI or server behavior changed. Added the repeatable manual browser/API check at `server/tests/manual/plan2-form-check.js`.
- The check refuses any database URL except the isolated local `localhost` / `127.0.0.1` database `eopd_walkin_dev_20261006`. It starts the feature client on port 5174 because the Desktop checkout currently owns 5173, and starts a test-mode production API on an ephemeral local port. Headless Chrome mounts the actual `WalkInRegistrationPage` inside the app's React providers and submits through the actual `/api/staff/walk-ins` route. The harness captures the original form payload and checks the created appointment and queue in PostgreSQL.
- The API receives each actual payload in `NODE_ENV=test`, which disables external Clerk sending. For invited cases the harness replaces only the post-commit invitation outcome using the production `attemptPatientInvitation` helper with a controlled local provider result. This proves form payload, saved care, feedback, no address echo and reset for accepted, unavailable and unknown outcomes. It **does not** prove a new email was sent or received from this form; the earlier direct Clerk resend and activation evidence remains the separate live-provider check.
- Four form submissions returned HTTP 201 and each saved a visit and queue: blank email sent `invitePatient:false` and no address; agreed email was trimmed and sent with `invitePatient:true`; local accepted, failed and unknown outcomes displayed their correct, distinct feedback. The accepted text says delivery is not confirmed. The page did not echo the address or show a password field. Patient name and email inputs reset after success, and invitation audits contained no submitted address. The script removed its temporary client page, fixture users, patient records, visits and queues after execution. A read-only follow-up found zero fixture staff, proof patients and proof queues remaining.
- Two early harness attempts failed before an application request: one used port 5173 while the Desktop client occupied it; another was a temporary script syntax mistake. Both were corrected. A later run passed against the real staff API route after replacing an initial direct-service harness. These were harness errors, not application defects. The passing run emitted a `pg` concurrent-query deprecation warning; it did not fail.

| Check after F1 evidence | Actual result |
| --- | --- |
| `node tests/manual/plan2-form-check.js` from `server/` | Exit 0; four HTTP 201 submissions, four persisted queues, blank/accepted/failed/unknown UI checks, payload/privacy/reset assertions, no real email. |
| `npm.cmd run lint` | Exit 0 after the manual test script was renamed to `.js` for the repository's Node ESLint globals. Its first `.mjs` run failed on missing lint globals; corrected before this result. |
| `npm.cmd run build` | Exit 0; expected large-chunk warning. |
| `npm.cmd run db:validate` | Exit 0. |
| `npm.cmd run test` | Exit 0 across the full server chain on a newly created local database `eopd_plan2_fix_20261008_8271`; all migrations deployed first, and that database was dropped in `finally` afterward. Neither standing local database was used for this full chain. |
| `npm.cmd run test:e2e` | Not repeated in this fix round: ports 4000/5173 now belong to the Desktop checkout, and this Playwright configuration would reuse that wrong app. The independent Round 2 reviewer previously ran all 33/33 public/signed-out cases against this worktree. This fix round instead ran the focused authenticated-form component/browser check on 5174. |

F1 is ready for an independent fix-round review. The reviewer should inspect the harness's provider-substitution boundary and decide whether its combined real-form/real-API/real-queue evidence, together with the earlier live Clerk activation and server tests, meets Plan 2. No additional invitation, commit or push occurred.

## Earlier revision 4 record (historical)

- Plan: `plan-2-walk-in-invitation-ui.md` revision 4
- Part: revised placement and available checks complete; live activation and signed-in checks pending
- Date: 2026-10-06
- Branch: `walkinPatientAccountCreation`
- Spec revision: 4

## Summary

OPD staff can offer an optional online-account invitation in Walk-in Patient information when registering a new walk-in or a selected existing record that the server marks eligible. The existing opt-in, conditional email, payload and safe outcome messages are preserved. The doctor-secretary page does not receive the invitation capability. The revised placement is implemented, but Plan 2 is blocked at its required live Clerk activation and signed-in manual checks.

## Files changed

| File | Change |
| --- | --- |
| `client/src/pages/common/WalkInRegistrationPage.jsx` | Invitation state, eligibility, safe request and feedback; preserve the search and duplicate eligibility flag; reset the email on changes and success. |
| `client/src/pages/common/WalkInPatientInformation.jsx` | Existing extracted patient fields; revision 4 moves the labelled opt-in, conditional required email, and patient-owned credential guidance here. |
| `client/src/pages/common/WalkInVisitDetails.jsx` | Existing extracted visit fields; revision 4 removes the invitation controls from this card. |
| `client/src/pages/opd-staff/StaffWalkInPage.jsx` | Pass the invitation capability only on the OPD staff route. |

## Deviations and constraints

- The original plan estimated about 150 lines of diff, but `WalkInRegistrationPage.jsx` began at 790 lines and had to be brought under the project's 500-line limit. The earlier extraction plus the revised placement leaves the shared page at 477 lines and Patient information at 413 lines. This is a presentation move, not a new workflow.
- The plan's live Clerk and browser checks cannot be completed in this worktree yet. It has no `.env`; the primary checkout has development-looking Clerk keys, and the user authorized their use and supplied a tester-controlled destination on 2026-10-06. Automatic approval review rejected the command to start this branch's server with those keys (`blocked by policy`, no further reason supplied). No live invitation was sent.
- No database schema, migration, role, permission, account status, or persisted field changed. This client-only plan needs no migration.
- Expert skills: none. The index and folder scan found only SDD workflow skills and `document-module`, which does not apply to this form.

## Earlier partial implementation checks (preserved history)

| Command or check | Result |
| --- | --- |
| `npm run lint` | Pass after final code edits. An earlier run caught an omitted `comboOpen` prop in the extracted component; fixed and reran. |
| `npm run build` | Pass after final code edits; existing large-chunk warning. |
| `npm run db:validate` | Pass with a placeholder local URL; schema validation did not connect. |
| Disposable local PostgreSQL migration | Pass, existing migrations deployed to a new database at localhost:5433. Database dropped after testing. |
| Isolated development database copy for live check | Created locally from the primary development database, then dropped after the server-start approval block. The dump file was removed; no test visit or invitation was created. |
| `test:walk-in-invitation`, `test:record-claim`, `test:secretary-walk-in`, `test:staff` | All pass on that disposable database. |
| `npm run test` | Fail at `test:patient`, `patient-flow.test.js:969`: unconfigured PayMongo checkout returns 503, then a payment change returns 409. The Plan 1 independent reviewer reproduced the same sequence on unchanged `edb00ba`; no server files changed in this plan. Later suites were not reached by the chain. |
| One-off static render of `WalkInVisitDetails` | Pass: invitation control absent without capability, visible with it, email absent until checked, then `type=email`, required and patient-owned credential text. The first one-off run failed because `tsx` used classic JSX without a global React binding; corrected the temporary harness and reran. No application change was made for that harness failure. |
| `git diff --check` | Exit 0, line-ending notices only. |
| `scripts/sdd-doctor.ps1 -Path . -Feature 20261002-assisted-patient-account-setup` | Exit 1 with 0 feature warnings and 2 pre-existing repository failures: the `project.md` template placeholder and missing `document-module` skill mirror. |
| `npm run test:e2e` | Not run: ports 4000 and 5173 are occupied by other processes, so Playwright would reuse servers outside this worktree. No authenticated OPD staff test fixture exists in `tests/e2e/`. |
| `npm run check` | Not run: it would stop at the same known `npm run test` failure before reaching E2E. Its constituent lint, build, schema and test checks were run above. |

## Traceability and manual checks

| Task | Evidence or limit |
| --- | --- |
| T2.1, T2.2, T2.3 | The checkbox is optional, labelled and a native keyboard-operable input; no credential field exists. Email appears as a required `type=email` input only after opt-in. Static render checked the conditional DOM. Keyboard use in an authenticated browser remains unverified. |
| T2.4, T2.5 | Opt-out omits both invitation fields. Opt-in sends them; response codes map to a non-alarming line inside the successful queue confirmation. Focused server tests prove unconfigured Clerk preserves the visit, but the signed-in UI path remains unverified. |
| T2.6 | Only `StaffWalkInPage` passes `allowPatientInvitation`; doctor-secretary receives the false default, which omits the control from static-rendered DOM. Signed-in secretary browser check remains unverified. |
| T2.7 | Staff search and duplicate-candidate selections preserve server `isInvitationEligible`; new patients and eligible selected records can opt in. Switching mode, changing selection, editing search, and clearing a patient resets opt-in/email. Signed-in eligible/ineligible browser selection remains unverified. |
| T2.8 | Live development Clerk invitation, mailbox link, patient-owned username/password and consent, and pre-link account access are pending. The user supplied a controlled destination, but automatic approval review blocked starting this branch's server with the development keys. Plan 1 server tests prove pre-link denial; this plan still needs live evidence before final review can pass. |
| T2.9 | Request and confirmation never echo the email. The visit state resets to empty after success and is cleared when opt-in is unchecked or the selected record changes. Source inspection done; signed-in browser state check pending. |

## Revision 4 checks run in this implementation turn

| Command or check | Result |
| --- | --- |
| `npm run lint` | Pass after the invitation-control move. |
| `npm run build` | Pass after the move; existing large-chunk warning. |
| `npm run db:validate` | First attempt could not load `DATABASE_URL` because this worktree has no `.env`; passed on rerun with a harmless local placeholder URL. No database connection was made by validation. |
| Static render of the two cards | Initial one-off harness failed because classic JSX needed a global React binding. Corrected the harness and passed: opt-in appears in Patient information, email is required only when selected, and neither Visit details nor secretary Patient information renders the control. |
| `npm --prefix server run test:walk-in-invitation` | Pass on a newly created, migrated disposable local PostgreSQL database with a temporary test-only JWT secret. The database was removed afterward. A first attempt stopped before tests because the worktree lacked `JWT_SECRET`; that first disposable database was also removed. |
| `npm run test` | Fail at `server/tests/integration/patient-flow.test.js:969`: unconfigured PayMongo checkout returned 503, followed by a payment change rejected with 409. The chain had already passed the invitation and record-claim suites. No server files changed in this plan. This baseline failure was reported previously but was not independently reproduced on a clean commit in this turn. |
| `git diff --check` | Exit 0, with Git line-ending notices only. |
| `scripts/sdd-doctor.ps1 -Path . -Feature 20261002-assisted-patient-account-setup` | Exit 1 with zero assisted-feature warnings and two existing repository failures: the `project.md` template comment and missing `document-module` skill mirror. |
| `npm run test:e2e` | Not run: ports 4000 and 5173 are occupied by other processes and Playwright is configured to reuse them; this worktree has no authenticated OPD/secretary fixture or Clerk keys. |
| `npm run check` | Not run: it would repeat checks above and stop at the recorded full-test failure before E2E. |

Revision 4 task evidence: T2.1 placement and conditional DOM passed static rendering; T2.3 secretary absence, email clearing and safe response language were checked by static rendering and source inspection. T2.2's real invitation, patient-owned username/password and legal-consent check remains unverified. The earlier automatic approval review blocked starting this worktree with development Clerk keys; no invitation was sent and that block was not bypassed. Signed-in keyboard and eligibility switching remain manual checks.

Later gate update (2026-10-06): the separate PayMongo 503→409 defect was reproduced on clean `8b947ba` and fixed. `npm run test` now passes across the full server chain on a disposable local database, as do lint, build and schema validation. This does not change T2.2: live Clerk invitation delivery and patient-owned signup remain unverified after the automatic approval review blocked the server start.

## Notes for the reviewer

- `invitationSent: true` is described as a request accepted, not proof of inbox delivery. `outcome-unknown` tells staff to ask the patient to check before trying again; it does not trigger a resend.
- Server eligibility remains authoritative. The UI only hides a control for known ineligible records; a record changed after search is rechecked by Plan 1's server.
- The doctor-secretary schema from Plan 1 rejects invitation fields, and this plan does not modify that service or its route.
- The unrelated uncommitted patient-question row in `tasks.md` and its feature folder were preserved. The user authorized updating only this feature's row on 2026-10-06.
- No commit or push was made for Plan 2. The live check must be run in a permitted development environment that can load Clerk keys, with the patient's mailbox and signup steps performed by the person who controls that address. Do not advance this plan to independent pass until that evidence exists.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: one approved behavior revision, from revision 3 to revision 4.
- Review rounds: 0.
- Automated acceptance coverage: static revised placement/secretary DOM and relevant server invitation boundaries; full AC4 requires live activation.
- Escaped defects: unknown before independent review.
