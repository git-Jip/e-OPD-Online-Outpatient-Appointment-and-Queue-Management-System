---
artifact: plan
schema: 1
feature: 20261012-supabase-staging-medical-documents
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 2: Protected document boundary proof

- Feature: `.agents/features/20261012-supabase-staging-medical-documents/spec.md`
- Spec: AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, AC9, AC10
- Implements decisions: D1-D8
- Spec revision: 2
- Depends on: Plan 1's released DEMO request and independent review round 1
- Status: plan-approved
- Approved by: user, 2026-10-12; authorized continuation after the saved plan and its approval request
- Estimate: one additional fictional staging request and one DEMO PDF; no permanent product-code or schema diff; split point: stop after read-only second-Patient denial if the local probe cannot make an authenticated request

## Goal

Close review findings F1-F4 with direct protected-request outcomes. Retain the first released fixture, add only one bounded follow-up request for pre-release checks, and leave staging with its DEMO price rule inactive, its bucket private, and no pending SMS. Treat the upload error toast (F5) as a separately tracked product defect; do not fix product behavior in this verification plan.

## Evidence (checked in the repository)

- `server/src/routes/patientRoutes.js:111`: document GET requires Patient role, a complete profile, and Clerk reverification.
- `server/src/services/medicalRequestService.js:886`: download lookup includes the owning `patientId` and `RELEASED` status; no match returns 404.
- `server/src/services/medicalRequestService.js:447`: a Patient can create another request for an owned appointment; the service does not prohibit a second request on that appointment.
- `server/src/services/medicalRequestService.js:824`: Doctor release requires `READY_FOR_RELEASE` and a verified payment record; otherwise 409.
- `server/src/routes/doctorModuleRoutes.js:117`: Doctor release route is authenticated and role limited. Accepted ADR 0001 removes only extra reverification, not MFA, role, or verified-payment checks.
- `client/src/services/api.js:18`: the normal client API attaches the current Clerk token without displaying it.
- `client/src/hooks/useReverifiedAction.js:30`: the existing Patient download wrapper handles a Clerk reverification hint.
- `client/src/services/patientService.js:103` and `client/src/services/doctorModuleService.js:143`: existing client functions call the protected download and release endpoints.
- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx:361`: the normal Release control is hidden until payment is verified, so a bounded test-only control is needed to exercise the server's unpaid refusal.
- `review-1-document-trial.md`: F1-F4 identify the missing direct observations and audit gap; `impl-1-document-trial.md` records the released first fixture, final object, and inactive temporary rule.

## Phases

### Phase 1: isolation and safe request mechanism

- Run `git status` before editing; preserve unrelated Supabase documentation edits. Read-only recheck fixed project ref `cvztirltawmexeaymcht`, verified TLS/hostname, private bucket, first released request and object, distinct Patient identity/profile, the exact inactive `DEMO staging medical certificate` PHP 1 rule, role links, and zero pending/processing SMS. Confirm inherited PhilSMS, SMTP, and PayMongo secrets are absent from the trial process.
- Restart only the temporary local staging app through a private loopback credential form; no password or service-role key enters tracked files, shell output, `VITE_` variables, or chat. If the former credentials are unavailable, ask the user to enter them in the form.
- Before any new hosted write, use a temporary, visibly DEMO-labeled local-only probe for the two protected actions the product UI hides: a Patient document GET by supplied fictional request ID and a Doctor release PATCH by supplied fictional request ID. Reuse the app's authenticated API functions and Patient reverification hook. Display only HTTP status and whether bytes/Storage URL were returned; do not display, download, log, or persist tokens or response bodies. Guard the probe by dev mode, exact loopback port, and an explicit local-only environment flag. Review its source and confirm the controls render on the expected roles before enabling the PHP 1 rule or creating a request. Remove the probe after evidence is captured and verify no product-source diff remains.
- Sign in as the distinct second disposable Patient. Through that session and the normal reverification prompt, send one direct GET for the first released DEMO document. Require a denial attributable to ownership, with no bytes or signed URL. A 401 or reverification-only 403 is inconclusive; resolve sign-in/reverification before interpreting access. Stop on any successful document response.

### Phase 2: one new pre-release fixture

- With the staged Administrator, reactivate only the exact DEMO PHP 1 medical-certificate rule through the app and read it back. If the UI cannot safely activate that exact rule, stop and request an approved alternative; do not silently use direct SQL again.
- Sign in as the original disposable Patient. Create one new clearly labeled medical-certificate request on the existing fictional appointment. Inspect exact ID/status and draft bill before any retry. Use the local probe to make one authenticated owner document GET while the request is unreleased; require no bytes or signed URL, distinguishing ownership/reverification failures from the expected unavailable-document result.
- Sign in as the assigned Secretary and approve only this request. Sign in as the staged Doctor with authenticator MFA; upload one small DEMO-only PDF through the ordinary form and reverification. Read back `READY_FOR_RELEASE`, one matching private object, and an unverified bill. If the upload shows an error, inspect server/Storage state before retrying; do not repeat a completed upload.
- With the Doctor still signed in, click the local-only probe once to request release while the bill is unpaid. Require the payment-gate refusal and unchanged `READY_FOR_RELEASE` state. If release succeeds, stop and record a product defect; do not create a payment or hide the result.

### Phase 3: cleanup and review

- Deactivate the exact DEMO PHP 1 rule through the Administrator UI and read back `isActive=false`. Inspect the audit trail for the follow-up UI changes and state plainly that Plan 1's direct SQL deactivation had no app-generated audit event if that is what the readback shows. Do not fabricate a missing event.
- Confirm the first request remains released and owner-downloadable, the new request remains labeled and unreleased with exactly one expected private PDF, the bucket is private, and zero SMS are pending/processing. Compare the local data-source aggregate baseline without copying records. No real payment, SMS, email, or gateway activity is allowed.
- Remove the temporary probe and local-only flag; verify there is no product-code diff or tracked secret. Sign out roles, stop only the trial API/client/helper listeners, and record exact results and limitations in `impl-2-protected-boundary-proof.md`.
- Run focused safe checks, then ask a fresh independent reviewer to inspect the real diff and the recorded staging outcomes without repeating hosted writes. The review is not a substitute for the three direct outcomes.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | Plan 1 | Staging, Clerk, Storage, local trial config | AC1, AC3, AC4, AC6, AC7 | Read-only first-trial evidence and fresh fixed-target/private-bucket/fixture preflight; do not repeat successful uploads, billing, or release. |
| T2.2 | T2.1 | Second Patient and protected download | AC8 | Direct authenticated GET for first released request; ownership denial, no bytes or signed URL. |
| T2.3 | T2.2 | New Patient request, Secretary review, Doctor upload | AC2, AC5 | Direct unreleased owner GET; one Doctor unpaid-release attempt; read-only unchanged state and object check. |
| T2.4 | T2.3 | Isolation, rule, audit, cleanup, report | AC9, AC10 | UI rule inactive, audit readback, private object counts, zero pending SMS, no product diff/secrets, stopped listeners, independent review. |

## Tests

- Protected download: the same test-only Patient control makes both the pre-release owner GET and other-Patient GET through current-session client auth and normal reverification. Record HTTP status/shape and verify no bytes or URL.
- Release gate: one test-only Doctor control calls the existing release endpoint while the new bill is `UNPAID`; require the server's refusal and unchanged request status.
- Isolation: fixed target/TLS, server-only key, no provider credentials, private bucket, exact rule and object readbacks, zero pending SMS, local aggregate comparison.
- No broad integration/E2E suite against hosted staging. Run local unit/integration checks only if a separate disposable local database is available; never point fixture-writing tests at staging.

## Out of scope

- Cross-assignment Secretary denial without a second Doctor/Secretary pair.
- Real patient/clinical content, payment, PayMongo, live SMS/email, production, deployment, or local-data copy.
- Permanent product-code/schema/auth/Storage-policy changes and repair of the false upload error toast.
- Commit or push.

## Acceptance

- AC1-AC10 are covered by the Plan 1 results plus the direct outcomes and cleanup in this follow-up. In particular, AC2, AC5, and AC8 require actual protected responses, not UI absence or code inspection.
- Only the exact approved new DEMO request/PDF and temporary rule state may be written in staging. The rule must end inactive, and no temporary probe or secret may remain in product files.
- Stop on a wrong target, missing signed-in identity/reverification, inconclusive 401/403, successful unauthorized access, unexpected unpaid release, object mismatch, pending SMS, or a provider credential inherited by the trial process.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate` with a nonconnecting dummy URL, `scripts/sync-skills.ps1 -CheckOnly`, and `scripts/sdd-doctor.ps1 -Feature 20261012-supabase-staging-medical-documents -AllowProjectTemplate`. Record exit codes and known global artifact-validator failures separately.
- Manual: two Patient sign-ins, assigned Secretary, staged Doctor and Administrator; direct protected outcomes; private Storage/rule/audit readback; helper shutdown.

## Expert skills to apply

- `verify-and-stop`: require direct proof and stop when the three gaps are closed.
- `migration`: fixed target, preserved first fixture, explicit state checks before/after writes, and inactive final rule.
- `investigate-first`: inspect any false success/failure toast or sign-in problem before retrying.

## Risks and stop points

- A second request might be created twice after a timeout. Query the exact request list and ID before deciding to retry.
- A temporary probe could leak into a build. Guard it locally, remove it before review, then inspect the entire product diff and build again.
- A denial caused solely by missing authentication/reverification does not prove ownership or release-state boundaries. Complete normal authentication and record the actual response cause.
- A real document response to the second Patient or a successful unpaid release is a serious defect. Stop the trial, preserve evidence privately, and request a separately approved fix.
