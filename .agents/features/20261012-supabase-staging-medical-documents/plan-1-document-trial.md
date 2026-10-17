---
artifact: plan
schema: 1
feature: 20261012-supabase-staging-medical-documents
revision: 1
status: stale
risk: high-risk
---

# Plan 1: Private document staging trial

- Feature: `.agents/features/20261012-supabase-staging-medical-documents/spec.md`
- Historical spec coverage (revision 1): AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, AC9, AC10
- Implements decisions: D1-D7
- Spec revision: 1
- Depends on: reviewed staging schema, Patient, personnel, and clinic-flow trials
- Status: stale
- History: approved and executed under spec revision 1, then superseded for the review follow-up
- Estimate: no application-code or schema diff; one operational report, task-index update, and independent review
- Design: `design.md`

## Goal

Verify the existing medical-document workflow against the isolated Supabase staging database and private Storage bucket using fictional identities, a DEMO-only PDF, and a zero-payment full discount. Record exact successes and limits without sending messages, moving money, copying local records, or changing product code.

## Evidence (checked in the repository)

- `server/src/services/medicalRequestService.js:447`: Patient request can reference an appointment owned by that Patient.
- `server/src/services/medicalRequestService.js:508`: assigned Secretary reviews the request; `:580` requires approval, an active price rule, and Doctor association before upload.
- `server/src/services/medicalRequestService.js:719`: Doctor removal resets metadata/status; `:824` requires verified settlement before release; `:886` scopes download to the owning Patient and released status.
- `server/src/services/documentStorageService.js:96`: Supabase upload uses a random private object name; `:137` deletes replaced/removed objects; `:173` creates a short-lived signed URL for API-side retrieval.
- `server/src/services/staffOperationsService.js:739`: assigned Secretary posts the medical-request bill; `:783` identifies full discount and `:793` marks it verified without received payment.
- `server/src/common/validators/adminSchemas.js:136`: service price must be positive, making PHP 1 the bounded fictional fallback.
- `server/src/middleware/upload.js:40`: one PDF/JPG/PNG file, up to 5 MB.
- `server/src/routes/doctorModuleRoutes.js:104`: upload and removal require Doctor role and reverification; `:117` is release. `server/src/routes/patientRoutes.js:111` is the protected document download.
- `.agents/features/20261012-supabase-staging-clinic-flow/impl-1-clinic-flow.md`: existing fictional appointment and Doctor/Secretary identities; new preflight must recheck their current state.

## Phases

### Phase 1: source, target, and identity preflight

- Run `git status`; preserve pre-existing edits to `docs/SUPABASE_MIGRATION_SCOPE.md` and `docs/SUPABASE_READINESS.md`.
- Read-only check the fixed staging ref `cvztirltawmexeaymcht`, certificate/hostname, 42 migrations, private bucket, relevant appointment, role/profile links, request/payment/object baseline, price rule, and SMS pending/processing count. Stop on an unexplained mismatch.
- Check the first and second disposable Patient identities without displaying their emails/IDs. Require distinct verified identities, current Terms/Privacy acceptance, and a legitimate normal registration path for the second fictional staging profile. Ask for separate consent authorization if missing; do not repair silently.
- Prepare a temporary loopback credential form and isolated local app using only the selected staging database password and Supabase service-role key. Fix the URL and bucket in code, verify the key can read the private staging bucket, and suppress all inherited PhilSMS, SMTP, and PayMongo settings. Confirm no key is exposed to the client, logs, or tracked files. Start API/client on distinct local ports.
- Generate three small PDF files with unique DEMO-only markers outside the repository. Record each file's hash and size, not its content or path with a secret.

### Phase 2: fictional request and preparation

- If the active medical-certificate price rule is absent, sign in as staged Administrator and create only the approved PHP 1 staging-labeled canonical rule. Verify its code, price, and active state once.
- Sign in as the first disposable Patient. Submit one medical-certificate request against the existing fictional appointment with only fictional purpose/details. Inspect exact request ID/state before any retry. Confirm the request appears for assigned Secretary/Doctor and that owner download before release returns unavailable.
- Sign in as assigned Secretary and approve only that request once. Verify `IN_REVIEW` and assigned Doctor association.
- Sign in as staged Doctor with authenticator MFA. Upload PDF A through the normal UI and action-time reverification, inspect matching request metadata and exactly one object. Replace with PDF B, verifying A is absent and B current. Remove B, verifying no object and reset metadata/status. Upload PDF C, verifying one current object and `READY_FOR_RELEASE`.
- Attempt one release while the bill remains unverified; require refusal and unchanged status. Do not modify payment through a hidden route.

### Phase 3: zero-payment settlement, release, and access

- Sign in as assigned Secretary. Post the approved 100% fictional discount with amount paid PHP 0. Verify exact subtotal/discount/due/paid, `FULL_DISCOUNT`, `VERIFIED`, no gateway reference, and no provider activity.
- Sign in as staged Doctor and release once. Confirm `RELEASED`, matching final object, and no duplicate request/object.
- Sign in as owning Patient. Confirm the one document appears in mailbox, download through the app, and compare bytes/hash against PDF C. The response must not expose a Storage URL.
- Sign in as the distinct second disposable Patient. Make a direct authenticated request for the released document ID without exposing any session token in output. Require denial with no document bytes or signed URL. Confirm the second Patient mailbox has no first Patient document.

### Phase 4: cleanup, evidence, review

- Deactivate only the PHP 1 staging rule if this trial created it. Keep the released test record/PDF C and other approved fictional fixtures. Confirm bucket private, exactly the expected current object for the request, zero pending/processing SMS, and no accidental email/payment activity.
- Compare staging/local aggregate baselines, inspect audit trail, and stop the temporary app and secret-bearing helper. Do not print, save, commit, or report credentials or personal identifiers. Investigate partial state before any retry; do not repeat a successful write.
- Run focused safe checks and write `impl-1-document-trial.md` with actual outcomes, failed/skipped checks, and the cross-Doctor Secretary limitation. Send to a separate reviewer for a read-only independent verdict in `review-1-document-trial.md`.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Staging, Clerk, Storage, local trial config | AC1, AC9 | Fixed-target TLS/private-bucket read; identities/appointment/outbox baseline; disabled-service inspection. |
| T1.2 | T1.1 | Patient/Secretary/Doctor request workflow | AC2, AC3 | One request, scoped worklists, pre-release download refusal, approval and Doctor MFA/reverification. |
| T1.3 | T1.2 | Private objects and request metadata | AC4, AC5 | A/B/C hashes, object inventory after each mutation, unpaid release refusal. |
| T1.4 | T1.3 | Secretary payment, Doctor release, Patient API | AC6, AC7, AC8 | PHP 0 full-discount readback, owner byte match, other-Patient direct denial. |
| T1.5 | T1.4 | Staging/local checks, cleanup and report | AC10 | Inactive temporary rule, private final object, zero pending SMS, local baseline, stopped processes, independent review. |

## Tests

- Authorization and download: normal signed-in role journeys plus a direct authenticated second-Patient request; record HTTP result without token or content.
- Object lifecycle: read-only bucket inventory and request metadata after every upload/replacement/removal/release; compare final PDF hash.
- Payment gate: one refused release before settlement, then read-only verified full-discount fields.
- Isolation: fixed staging target/TLS, server-only key, zero pending SMS, disabled external services, local aggregate before/after.
- Broad integration and browser suites must not target hosted staging because they write unrelated fixtures. Run only safe local/focused commands.

## Out of scope

- Cross-assignment Secretary access check; another Doctor/Secretary pair is unavailable.
- Real medical content or patient data, live message/email, real payment, PayMongo, production, deployment, or local-to-staging data copy.
- Product code/schema/auth policy/Storage policy changes; defects need separate approved work.
- Commit and push.

## Acceptance

- Historical spec acceptance: AC1-AC10 map to the original tasks and observed or read-only evidence; D1-D7 were covered in revision 1.
- Technical: no application-code/schema diff, no tracked secret, private bucket and key server-only, and no repeated successful hosted mutation.
- Operational: only the approved fictional hosted writes, retained final fixture, inactive temporary rule if created, zero pending SMS, and explicit stop on failed access/storage check.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate` with a non-connecting dummy URL, focused medical-document unit or integration tests against a disposable local test database only if available, and `scripts/sync-skills.ps1 -CheckOnly`. Record actual exit codes.
- Manual: Patient, Secretary, Doctor, Administrator if needed, and second Patient sessions; PDF lifecycle, settlement, release, owner download, direct denial, bucket inventory, and helper shutdown.
- Independent reviewer checks the real diff, spec/plan, safe command outcomes, and staging state read-only; does not repeat uploads, billing, or release.

## Expert skills to apply

- `verify-and-stop`: smallest sufficient evidence set, exact pass/fail/unavailable reporting, stop once criteria are proved.
- `migration`: verify fixed target and current/after state, preserve unrelated/local data, make partial-write recovery explicit.

## Risks and stop points

- Wrong target, unverified TLS, service key/bucket mismatch, public bucket, or inherited live-service token: stop before hosted write.
- Ambiguous second Patient identity, missing consent, or unintended account linking: stop before registration; ask for the relevant decision.
- Missing Doctor/Secretary fixture or changed appointment/request state: stop before create; inspect before retry.
- Orphaned Storage object, wrong owner access result, or unexpectedly successful unpaid release: stop and record defect; no silent cleanup or unapproved code fix.
- Billing UI cannot express the exact full discount or would record money received: stop before posting.
- Any timed-out hosted mutation: read exact record and object state before deciding whether retry is safe.
