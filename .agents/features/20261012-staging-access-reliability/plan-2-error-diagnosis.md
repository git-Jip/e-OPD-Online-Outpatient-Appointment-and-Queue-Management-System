---
artifact: plan
schema: 1
feature: 20261012-staging-access-reliability
revision: 3
status: plan-approved
risk: high-risk
---

# Plan 2: Diagnose intermittent sign-in and upload feedback

- Feature: `.agents/features/20261012-staging-access-reliability/spec.md`
- Spec: AC5, AC6, AC7, AC8
- Implements decisions: D3, D4, D5, D6
- Spec revision: 3
- Depends on: existing Doctor A follow-up DEMO request remains unreleased and unpaid; hosted Plan 1 proof may remain pending
- Status: plan-approved
- Approved by: user, 2026-10-12; completed diagnosis revalidated under spec revision 3 with no additional diagnostic work
- Estimate: one DEMO PDF replacement and sanitized diagnostic report; no product fix in this plan. Split point: stop if a failed-looking upload has a successful persisted write.

## Goal

Capture the failing boundary for sign-in and document upload without guessing from a generic toast, then leave the staging fixture safe and either prepare a cause-specific fix plan or record the symptoms unresolved.

## Evidence (checked in the repository)

- `client/src/contexts/AuthContext.jsx:40,84-190`: session synchronization is cached per session/mode/retry and exposes a retry after an error.
- `server/src/controllers/authController.js:44`: the sync endpoint verifies Clerk auth, fetches Clerk user, then calls the app's sync service.
- `server/src/services/authService.js:317`: app sync resolves identity/email and updates the local account in a transaction.
- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx:184-255`: upload action and follow-up refresh are inside the same `try` block; errors become a user-facing toast.
- `client/src/services/doctorModuleService.js:99-139`: multipart upload has a 120-second timeout and progress callback.
- `server/src/services/medicalRequestService.js:580-717`: upload writes a private object and transactional request/payment/notification state before returning the serialized request.
- `.agents/features/20261012-supabase-staging-medical-documents/impl-1-document-trial.md:47`: one saved first upload showed an error toast; neither HTTP outcome nor root cause was retained.

## Phases

### Phase 1: guarded diagnostic setup

- Preflight exact staging project, TLS/hostname, private bucket, unreleased Doctor A DEMO request, current object, inactive exact PHP 1 DEMO price rule, zero pending/processing SMS, disabled PhilSMS/SMTP/PayMongo. Start the local trial app only with private loopback credential entry; no tracked secret, client key, or full URL output.
- Collect sanitized status/stage/timing for each disposable role sign-in during bounded account switches. Correlate local client result with API status and redacted server error category. Do not log raw token, email, phone, password, PDF, full request/response body, or connection string. If a sign-in fails, inspect the exact failure before clicking retry. Verify resulting role before any protected action.

### Phase 2: one DEMO replacement upload

- Activate only the exact DEMO medical-certificate price rule through Administrator UI and read it back. Sign in as original Doctor A with authenticator MFA. Select one new tiny DEMO-only PDF and perform exactly one replacement upload to the existing unreleased and unpaid follow-up request through the normal reverification path.
- Capture HTTP status/error class, elapsed time, client feedback, request state and storage path, and exact private-object inventory. If client reports an error while the backend committed, do not retry. If the action truly failed before a write, preserve the previous valid object and record why; any retry requires a deliberate state-based decision rather than a blind second click.

### Phase 3: cleanup, diagnosis and review

- Deactivate the exact DEMO price rule through Administrator UI; read back inactive state and audit. Verify request still unreleased/unpaid, exactly one expected private object, bucket private, pending/processing SMS zero. Remove local probe/logs containing sensitive data, sign out, stop only trial listeners, and confirm no product-source/config/secret diff.
- Write `impl-2-error-diagnosis.md` with the evidence-ranked mechanism for each reproduced symptom. If one does not recur or its cause stays unknown, explicitly leave it unresolved. Do not edit product code in this plan. A root-cause product fix requires a separately approved plan and regression test, followed by independent review.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | existing Doctor A and exact staging fixture | staging/local trial config | AC1, AC5 | Fixed-target preflight and sanitized sign-in outcomes, exact resulting role, classification or unresolved result. |
| T2.2 | T2.1 | Doctor upload and private Storage | AC6 | One HTTP outcome, request/object readback, no blind retry. |
| T2.3 | T2.2 | diagnosis/report/cleanup | AC7, AC8 | Cause-specific follow-up or unresolved status; inactive rule, private bucket, zero pending SMS, no probe/secrets. |

## Tests

- No broad fixture-writing suite against Supabase staging. A product fix later needs a focused regression on a disposable local test database or safe unit harness, plus authenticated staging confirmation if the failure depended on Clerk/Storage.
- For this diagnostic plan, use real protected requests, local API result and read-only database/Storage state. Do not count a successful retry as proof of a fix.

## Out of scope

- Real patient/clinical content, production, payments, live messages/invitations, schema or auth-policy changes.
- Speculative retry loops, silent success on an unknown HTTP outcome, and permanent product code edits before cause-specific plan approval.
- Commit or push.

## Acceptance

- Spec criteria above may end in an explicitly unresolved symptom if it does not reproduce or no credible mechanism emerges; no product fix is claimed.
- Technical: one bounded upload attempt, correct final object/metadata, inactive DEMO rule, zero pending SMS, no local diagnostic artifacts or secrets in Git.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate` with dummy URL, `scripts/sync-skills.ps1 -CheckOnly`, `scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate`. Record actual exit codes.
- Manual: disposable role sign-ins and one Doctor upload; exact HTTP/state checks; audit and cleanup.

## Expert skills to apply

- `investigate-first`: identify the failing boundary and rank hypotheses before proposing code.
- `verify-and-stop`: one upload and clear stop condition; no repeat after persisted success.
- `migration`: fixed hosted target, preservation, and explicit cleanup/readback.

## Risks and stop points

- An account opens under the wrong role: sign it out and verify exact identity; do not use it for protected evidence.
- Client error after committed upload: inspect exact state and preserve one valid object; no blind retry.
- Credentials or personal data appear in a diagnostic trace: delete that trace, stop, and redesign redaction before continuing.
