---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 17: Offline qualification, operational evidence and release control

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D1-D22 as integrated qualification; D20 and D21 control release/rollback boundaries.
- Spec revision: 1
- Depends on: all plans 1-16 independently reviewed; use the built-preview harness introduced in plan 7.
- Status: planned
- Estimate: about 850-1,100 changed lines of focused fixtures/tests/guidance, in three independently reviewed parts of about 280-380 lines: integrated browser faults, workflow/online regression proof, then documentation and release/rollback evidence. Split at every phase boundary and again if any part exceeds 400 lines.

## Goal

Demonstrate the installed offline workflow on the generated service worker and a physical supported device, including failures and later reconciliation. Publish evidence that distinguishes passed, failed, unavailable and manual checks. Keep operational capture disabled until required design, migrations, workflow and qualification checks pass. Disabling capture or rolling back a release must preserve unlock/recovery and safe draining of existing clinical/cash work. This plan prepares release evidence; it does not deploy or authorize production actions.

## Evidence (checked in the repository)

- `client/vite.config.js:109` configures Workbox precaching; `:112` supplies the navigation fallback; `:114` excludes API navigations; `:126` provides a preview server at 4173 with the API proxy. Qualify the generated worker through this built output.
- `playwright.config.js:8` selects the development origin; `:22` starts Vite development; `:18` and `:24` reuse existing processes. These defaults cannot prove controlled offline boot and can accidentally test an unrelated local API/database.
- `package.json:9` offers `pwa:tunnel`, which starts an external tunnel. It is not an automatic qualification prerequisite and must not be launched by this plan without separate authorization.
- `package.json:16` aggregates lint/build/schema/server/browser checks; `:26` requires Node >=24. Extend explicit offline scripts rather than claiming the current aggregate covers new offline cases.
- `server/tests/run-integration-test.js:13` sets test mode only. `server/src/config/env.js:1` loads environment values; `server/src/config/prisma.js:5` uses the configured database. Existing test mode does not provide database isolation.
- `server/tests/support/application-mfa-browser-fixture.js:20` guards loopback PostgreSQL and `:95` creates a temporary database, but `:107` connects to a source and copies accounts. Reuse the safety pattern, never source-account copying or real clinic data.
- `docs/proposed-project.md:91` describes current shell-only behavior; affected role documentation exists at `docs/modules/opd-staff/modules.md`, `docs/modules/doctor-secretary/modules.md`, and `docs/modules/doctor/modules.md`. Update delivered behavior only after inspecting actual implementation/evidence.

## Phases

### Phase 1: qualify the built worker and failure matrix

- Extend plan 7's proposed `playwright.offline.config.js` and isolated harness; do not introduce a second competing offline configuration. It builds the client, launches a controlled preview at an explicit origin, starts a dedicated local API against a synthetic disposable database, and refuses stray reused servers/ports.
- The fixture database name must match a narrow generated allowlist and resolve to loopback PostgreSQL. Reject production/remote targets before any migration or cleanup. Use synthetic personnel/patients/rates, fake/test-only service boundaries and no source account/clinic copying. Scope cleanup to the generated database/artifacts, and keep credentials out of output.
- Use normal online authentication/MFA through a reviewed test-only fixture or genuine test identity integration already approved in Phase 1. Any local identity fixture is unavailable in production; passing legacy-password server tests alone does not prove live Clerk/MFA preparation.
- Wait for service-worker activation/control and preparation/storage commit before disconnecting. Exercise navigation fallback, cache exclusions, cold opening in a new browser context using the same persisted device profile, app relaunch and subsequent online resume.
- Add proposed `tests/e2e/offline-qualification.spec.js` as a focused cross-role journey, extending individual plan tests rather than duplicating every unit assertion.
- Fault matrix must cover: storage denied/quota/commit failure; cryptography unavailable; wrong phrase; same-account recovery interruption; sign-out/account switch; expired/12-hour/day-boundary access; clock rollback/forward anomaly; incompatible grant/vault/action versions; app update with pending data; duplicate tabs/lease loss; crash/lost response; API unreachable despite browser online; expired auth/MFA; rate/role/assignment/archive changes; missing cross-device diagnosis and both sync orders; existing payment/QR/checkout and financial conflict; migration/rollback while unresolved work exists.
- Assert captured amount/time/reference and diagnoses remain recoverable; received staging never shows a true Synced/officially paid state. Distinguish capture expiry from later authenticated replay of previously valid capture.
- Part A ends with actual browser fault results. Failed proof is not a request to broaden product behavior; repairs return to the owning implementation plan.

### Phase 2: clinic workflow and online regression evidence

- Run a synthetic outage across independent staff/secretary/doctor device profiles. Staff draft stays outside the secretary's electronic queue; secretary queues prepared existing patients, advances local turns, creates NEW bills and records cash; doctor records only prepared eligible visits.
- Demonstrate a secretary-created visit needing manual notes and post-sync doctor documentation. Synchronize devices in both orders; show dependency progress, no head-of-line blocking, one official completion/payment and immutable captured money evidence.
- Include cold-offline boot followed by lazy real same-user online authentication, expired-grant drain-only unlock, crash after durable receipt before application, and cash-first/diagnosis-last automatic reevaluation. Earlier compatible history revisions must resolve when their applied descendant does; no stale pending row or falsely Synced row is accepted.
- Resume unfinished/called/serving local work using plan 16 owner confirmation and canonical compare-and-set. A concurrent online serving patient remains protected. Historical completion sends no obsolete queue notifications/SMS and does not move the live serving pointer.
- Also resolve a finished pre-outage serving row through explicit FINISHED_SAME_POINTER confirmation, atomically completing it and clearing only its unchanged pointer; prove a changed/different serving pointer is never overwritten and dependent cash can then progress.
- Run existing online auth/MFA/role/queue/order/appointment/doctor-price-ownership/payment regressions against the exact qualified build/baseline and isolated fixtures. Record actual failures and their verified provenance; do not silently skip a failing aggregate or label it passed.
- Physical-device qualification must include installation, preparation, ordinary close/reopen while disconnected, passphrase entry, at least one local save, later reconnect/sync, expiry lock and same-account recovery. Record device model/OS/browser/build, supported installation path, measured bounded dataset/save timings, storage readiness and keyboard/touch/320px access evidence.
- Use localhost/USB/local trusted test access where suitable. A public tunnel is not automatically authorized; if physical-device access requires an external URL, complete all local evidence first and obtain the required separate authorization.
- Part B ends with the workflow, regression and physical-device evidence. Mark any unavailable genuine Clerk/MFA or device test explicitly; the release gate stays closed for a required unproven path.

### Phase 3: truthful documentation and safe release/rollback gates

- Write proposed `docs/OFFLINE_CLINIC_OPERATIONS.md` and feature-local `qualification.md` with supported devices, preparation, limited access window, passphrase/recovery, pending/review meanings, manual handoffs, clinic-end cash count/paper-receipt reconciliation, incident ownership and storage-loss limits.
- Inspect the delivered routes/controls and revise the three affected role module documents. Update the source-of-truth implementation-alignment paragraph to distinguish verified delivery from remaining manual/release conditions. Do not describe untested OS background sync, cross-device sharing or offline MFA recovery.
- Validate the Phase 1-reviewed capture-release switch on server and client: default disabled; missing required design/migration/workflow/evidence leaves preparation/new capture unavailable; safe read/recovery/drain support for existing compatible work remains available. Do not introduce an unreviewed general role or auth bypass.
- Exercise capture-disable with pending registration, diagnosis and cash. Existing valid captures still unlock/recover and reach safe authenticated receipt/application/review; new captures stop. Rollback rehearsal refuses to drop unresolved/dependent records, readers, keys or deduplication identities.
- Keep mixed-version drain/read support for the accepted compatibility window. Rehearse additive database upgrade and non-destructive rollback on disposable localhost fixtures only; do not run destructive down migrations or production operations automatically.
- Final evidence names each plan/review/build, commands/results, unresolved items, rollback preservation and the exact gated release recommendation. Changing the production release setting, committing, pushing, deploying or opening a public tunnel requires its own authorization.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T17.1 | plans 1-16 | Extend built-preview offline configuration and integrated journey | AC59 | Generated SW controls app; cold restart/navigation/API exclusion tests; development results explicitly separate. |
| T17.2 | T17.1 | Installation/preparation/recovery runbook and physical-device record | AC60 | Named supported device/build with actual install/offline relaunch/unlock/reconnect/recovery evidence. |
| T17.3 | T17.1 | Fault matrix and preservation evidence | AC61 | Documented storage/auth/time/version/concurrency/dependency/payment failures retain exact pending work. |
| T17.4 | T17.3 | Online regression qualification | AC62 | Existing online auth/MFA/role/order/price/booking/gateway behavior checked; provider-unavailable paths disclosed. |
| T17.5 | T17.2, T17.4 | Documentation and default-disabled release-gate checks | AC63 | Capture stays disabled until gates pass; implementation docs distinguish delivered/planned/qualification-pending. |
| T17.6 | T17.5 | Capture-disable and non-destructive rollback rehearsal | AC64 | Recovery/drain survive disable; unresolved data/readers/dedupe retained; destructive rollback refused. |

## Tests

- Existing plan 7 built-preview unlock tests plus proposed cross-role `tests/e2e/offline-qualification.spec.js`; focused plan-specific browser tests remain independently runnable.
- Add proposed `server/tests/integration/offline-release-preservation-flow.test.js` for new-capture disabled versus existing-work receipt/application/review and non-destructive rollback constraints.
- Reuse foundation tests for grant/vault/action-version migration, durable idempotency beyond seven days, rejected modified action identity and atomic audit/application. Evidence must point to the exact qualified build/revision.
- Manual physical-device proof and clinic cashier reconciliation cannot be replaced by a passing desktop browser suite. Record `not run` until completed; do not invent timing or device results.

## Out of scope

- O1: Native/LAN implementation and guaranteed closed-app sync.
- O2: Patient or Administrator operational offline support.
- O3: Secretary new-patient registration and queueing unsynced staff drafts.
- O4: Offline gateway/non-cash/refund/full-discount settlement, linking/invitations, MFA recovery, medical files, SMS, reports/backups, scheduling and price editing.
- O5: Full directory/history caches, generic API caches and persisted Clerk credentials.
- O6: Automatic merges, silent money correction/refunds and weakened permissions/MFA.
- O7: Globally live disconnected queue facts, instant disconnected revocation and broad online freezes.
- O8: Hardware attestation, tamper-proof time, compromised unlocked-app protection and recovery after destroyed storage.
- O9: Doctor offline discovery of another device's new visit; manual notes and post-sync documentation are qualified explicitly.
- Deployment, public tunnels, production data/migrations, commits and pushes remain separate actions. Qualification may recommend a release but does not perform one.

## Acceptance

- Spec: AC59, AC60, AC61, AC62, AC63, AC64.
- Every required failure scenario has a real result or an explicit open gate; received staging is never substituted for canonical application proof.
- No product schema change is planned in this qualification slice. Database validation/rehearsal uses additive migrations from their reviewed owning plans; a newly discovered field is implemented there with its migration, not hidden in a test patch.
- Offline capture defaults closed while supporting recovery/drain of already captured work. Production flags and services remain unchanged during local qualification.

## Verification

- Existing baseline commands against the isolated fixture only: `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test`, `npm run test:e2e`, then `npm run check` after all new suites are registered. Existing known check failures require exact current evidence; never count a partial chain as pass.
- Existing focused commands include `npm --prefix server run test:queue-order`, `npm --prefix server run test:appointment-slots`, `npm --prefix server run test:doctor`, `npm --prefix server run test:secretary-walk-in`, `npm --prefix server run test:payment-foundation`, and `npm --prefix server run test:payment-qr`.
- Extend/add explicit root script `test:offline` to run the reviewed offline unit/server suites and `test:e2e:offline` to run `playwright test --config playwright.offline.config.js`. These names are NEW scripts to register, not existing commands. Add both to the final `check` chain without removing online tests.
- NEW server script `test:offline-release` runs `tsx tests/run-integration-test.js tests/integration/offline-release-preservation-flow.test.js`; run it only after registration and safe DB selection.
- Direct built-preview qualification after files exist: `npx playwright test --config playwright.offline.config.js tests/e2e/offline-unlock.spec.js tests/e2e/offline-qualification.spec.js`.
- Manual preview support already exists: `npm --prefix client run preview -- --host 127.0.0.1`, after `npm run build` and controlled isolated API startup. Do not use a Vite development server as service-worker evidence.
- These are implementation/qualification commands; none were run as part of writing this plan.

## Expert skills to apply

- `verify-and-stop`: use the smallest sufficient proof, preserve actual pass/fail/unavailable distinctions and stop after qualification evidence is complete.
- `migration`: rehearse forward/mixed-version/rollback preservation without later destructive contraction.
- `document-module`: inspect delivered role behavior and follow module documentation rules before revising role docs; describe only supported implementation.
- `lean-build`: fixes belong to their owning narrow implementation plan; qualification does not expand the offline product.

## Risks and stop points

- Default test mode is not database isolation. Reject non-loopback targets and stray servers before any fixture, migration or integration test starts; never display connection secrets.
- Genuine Clerk/MFA preparation and a physical installed-app restart may require user-mediated evidence. Keep their release gates open instead of adding a production identity bypass or presenting simulated proof as genuine.
- Browser/device storage can be deleted outside the application. Runbook disclosure and paper/cash procedure are required; do not promise recovery from absent ciphertext.
- No automatic tunnel, production release, commit or push. User approval of a plan is not proof that qualification passed or authorization to deploy.
