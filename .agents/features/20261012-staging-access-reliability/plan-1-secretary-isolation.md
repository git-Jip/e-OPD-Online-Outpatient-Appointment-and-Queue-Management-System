---
artifact: plan
schema: 1
feature: 20261012-staging-access-reliability
revision: 3
status: plan-approved
risk: high-risk
---

# Plan 1: Prove Secretary assignment isolation in staging

- Feature: `.agents/features/20261012-staging-access-reliability/spec.md`
- Spec: AC1, AC2, AC3, AC4, AC9, AC10
- Implements decisions: D1, D2, D5, D6
- Spec revision: 3
- Depends on: approved medical-document review 2; no new product-code dependency
- Status: plan-approved
- Approved by: user, 2026-10-12; one exact Doctor invitation approved after spec revision 3
- Estimate: one fictional Doctor, future schedule/appointment/request, and a sanitized report; no permanent product diff. Split point: stop before direct review if the list boundary fails.

## Goal

Directly prove that the existing Secretary cannot see or change a fictional medical request tied to a different Doctor in the isolated Supabase staging project.

## Evidence (checked in the repository)

- `server/src/services/medicalRequestService.js:393`: Secretary list filters by `appointment.doctorId = secretary.assignedDoctorId`.
- `server/src/services/medicalRequestService.js:508`: Secretary review looks up the request under that same assignment and returns 404 when absent.
- `server/src/services/medicalRequestService.js:447`: Patient medical requests can link an appointment owned by that Patient.
- `server/src/services/adminService.js:341-478`: personnel creation links an exact verified existing Clerk account or sends a seven-day invitation if absent; a failed call attempts to remove the new staging user.
- `docs/CLERK_SECURITY_SETUP.md:76-78`: invited personnel set their own password and enroll authenticator MFA.
- `server/tests/integration/secretary-medical-requests-flow.test.js:324,536-565`: isolated local test fixture and assertions for a foreign Doctor's request; this test was inspected, not run in this planning step.
- `.agents/features/20261012-supabase-staging-medical-documents/review-2-protected-boundary-proof.md:85`: hosted cross-assignment proof remains pending.

## Phases

### Phase 1: fixed-target and identity preflight

- Run `git status` before touching any file; preserve both unrelated dirty Supabase docs and the preceding trial's uncommitted artifacts. Verify exact project ref `cvztirltawmexeaymcht`, certificate and hostname, migrations, private bucket, original Doctor/Secretary/Patient assignment and request IDs, zero pending/processing SMS, and no PhilSMS/SMTP/PayMongo credentials in the local trial process. Keep secrets in a temporary loopback-only form and server memory.
- Check the user-designated address against the development Clerk application for an exact existing user and pending invitation, and against staging for any existing role. The prior candidate was already a staging Patient and must not be converted. The designated address currently has no Clerk user or invitation; repeat this read-only check at action time. Keep the address out of repository artifacts. If it is linked, invited, unverified, or the target differs, stop before personnel creation.
- Confirm the staging local app is reachable at the intended loopback origin before creating the account, because the seven-day Clerk invitation redirects to that app's `/signup` URL. The recipient must open the emailed link on this computer while the staging app is running. Do not issue an invitation with an ephemeral or wrong redirect URL.

### Phase 2: one foreign fixture and direct denial

- Through the staging Administrator UI, create exactly one clearly fictional Doctor using the designated address. The normal path sends one Clerk invitation; request browser action-time confirmation for this new Doctor access and outbound email before clicking Create. Read back the exact staging profile, audit outcome, and Clerk invitation status before any retry. The recipient opens the invitation privately, chooses their password, verifies email, accepts current legal terms, enrolls authenticator MFA, and signs in on the staging app. Verify Clerk's `legalAcceptedAt` is on or after the current Terms effective date; the staging user row's `termsAcceptedAt` is prepopulated by Admin creation and is not proof of consent. Stop before protected access if any of these are missing. The signup-to-sign-in handoff can report an intermediate existing-account result; verify the final linked Doctor role before treating it as failure or retrying an invitation.
- Have the invited Doctor add one future test schedule window. Use the existing staging Patient to book one future appointment and submit one DEMO medical request tied to it. Query exact IDs/status before any retry. No Secretary B or document upload is needed.
- Sign in as the original assigned Secretary. Confirm an own-Doctor request remains visible while the new foreign request is absent from `GET /doctor/medical-requests`. Use a temporary local-only protected probe or equivalent same-session API call to `PATCH` the exact foreign request once, with an otherwise valid review payload. Require a signed-in 404 (or proven assignment-specific refusal), no changed request status, and no new notification or audit mutation. A 401 or MFA-only 403 is inconclusive.

### Phase 3: state check and review

- Read back the foreign request, assignment, audit, and notification state; bucket remains private, DEMO price rule inactive, pending/processing SMS zero. Keep the labeled fictional records for later checks. Remove any probe, sign out, stop only trial processes, and inspect the product diff for no leftover code or secrets.
- If invitation acceptance cannot finish in this trial, stop before the appointment/request fixture; read back exact user and invitation state, disable the incomplete fictional staging Doctor account and revoke a still-pending Clerk invitation, preserve the audit, and send no replacement invitation without a new decision.
- Record exact observed responses and limits in `impl-1-secretary-isolation.md`. Ask a fresh independent reviewer to inspect the spec/plan, diff, report, and safe checks without repeating hosted writes.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | staging/Clerk/private config | AC1, AC4 | Fixed-target TLS, exact address/conflict/invitation checks, disabled application providers and outbox preflight. |
| T1.2 | T1.1 | fictional Doctor/appointment/request | AC2, AC9, AC10 | One exact Clerk invitation, recipient-controlled password/email/Clerk consent/MFA or safe incomplete-account rollback; assigned Secretary own request present, foreign request absent, exact fixture IDs. |
| T1.3 | T1.2 | protected review endpoint | AC3 | Direct signed-in refusal and unchanged foreign request/notifications. |

## Tests

- Local source/integration baseline: run `npm --prefix server run test:secretary` only against a separately verified disposable local database, never the hosted staging database or shared local development database. If unavailable, record unrun.
- Hosted manual proof: original Secretary's own/foreign list comparison and one direct foreign-request review refusal with readback.

## Out of scope

- Real content, production, payments, live SMS or application SMTP, any Clerk invitation beyond the one authorized Doctor invitation, second Secretary, or role/permission/MFA policy changes.
- Sign-in or upload product fix; Plan 2 diagnoses those symptoms.
- Commit or push.

## Acceptance

- Spec criteria above require direct hosted evidence; this plan also performs safe end-of-trial cleanup.
- Technical: no schema/config/product diff or tracked secret, only the authorized Clerk invitation may leave the trial, and the exact foreign request remains unchanged after denial.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate` with a nonconnecting dummy URL, `scripts/sync-skills.ps1 -CheckOnly`, `scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate`. Record exit codes.
- Manual: Admin, extra Doctor, Patient, and original Secretary sign-ins; exact list and protected-request outcomes; fixed-target/read-only final state.

## Expert skills to apply

- `verify-and-stop`: require a direct signed-in assignment denial; do not mistake UI absence or 401 for proof.
- `migration`: fixed target, preserved fixtures, and explicit before/after hosted state.
- `investigate-first`: if any sign-in or request result is surprising, capture evidence before retrying.

## Risks and stop points

- Wrong or already-linked address, existing invitation, or wrong redirect target: stop before personnel creation; never send an additional or surprise invitation.
- Invitation submission or response is uncertain: read back the exact staging user and Clerk invitation before considering any retry; Clerk delivery cannot be inferred from a local response alone.
- Invited account lacks verified email, current Terms consent, or authenticator MFA: stop before Doctor workspace or protected API access.
- An unclaimed or failed invitation must not leave active staging Doctor access; read back, disable the fictional account, and revoke a pending invite before stopping. Preserve the audit and do not resend automatically.
- Booking or request could be duplicated after a timeout: query exact IDs before retry.
- Foreign request appears or direct review succeeds: stop and treat as a security defect requiring a new fix plan.
