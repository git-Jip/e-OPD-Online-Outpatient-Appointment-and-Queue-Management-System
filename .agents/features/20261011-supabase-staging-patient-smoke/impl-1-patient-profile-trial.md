---
artifact: implementation
schema: 1
feature: 20261011-supabase-staging-patient-smoke
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Patient profile trial on Supabase staging

- Plan: `plan-1-patient-profile-trial.md`
- Part: all
- Date: 2026-10-11
- Spec revision: 1

## Summary

The isolated branch app connected to `e-opd-staging` with an authorized certificate and matching hostname. The approved disposable Clerk Patient identity registered one staging user; a single fictional profile was saved and read back after page reload. The staging fixture is retained for later controlled tests. No application code, schema, or migration was changed.

## Files changed

| File | Change |
| --- | --- |
| `impl-1-patient-profile-trial.md` | Recorded this trial and its limits. |
| `.agents/state/tasks.md` | Marked this feature ready for independent review. |

The spec, plan, design, checklist, and prompts for this feature were created during the approved planning step and remain uncommitted. Changes to the separate staging-rehearsal feature and readiness documents were already present and were preserved.

## Deviations and interruption

- The first sign-in returned HTTP 403 because the existing Clerk account had no `legalAcceptedAt`; staging still had zero application users. The local source record had a July 2026 consent timestamp, which predates the current legal documents' September 17, 2026 effective date. That older timestamp was **not** copied.
- The user chose to repair consent on the existing disposable account, reviewed the current Terms and Privacy Notice, and explicitly accepted and authorized recording the current acceptance time. A read-only match found exactly one recently signed-in Clerk Patient identity linked to an active local Patient user with the same verified email. Clerk `updateUser` recorded the new time on 2026-10-11, and `getUser` readback matched it. This Clerk development identity is shared by the local and staging apps. Registration then succeeded.
- The fresh Clerk sign-in satisfied the server's `strict` reverification check for the protected profile PUT. No separate interactive challenge appeared; one PUT succeeded. The challenge UI itself was not exercised in this trial.

## Checks actually run

| Check | Result |
| --- | --- |
| `git status --short --branch` before and after | Branch `SupabaseMigration`; only the expected uncommitted feature/rehearsal documentation and readiness changes. No `.env` or application-code diff. |
| Verified target and TLS preflight | Pass: PostgreSQL TLS socket encrypted and authorized, `checkServerIdentity` matched `aws-0-ap-southeast-1.pooler.supabase.com`, database `postgres`; the app's `PrismaPg` adapter queried the same URL and returned zero users before startup. |
| Staging pre-state read-only counts | 42 completed migrations, 5 roles, 11 permissions, 0 users, 0 Patient profiles, 0 appointments, 0 notifications. |
| API health | HTTP 200, `{"status":"ok","service":"e-OPD API"}` on port 4001. Client was served on port 5175 and used the trial API URL. |
| Disabled external services | Trial process inherited no `PHILSMS_*`, `SMTP_*`, `PAYMONGO_*`, or `SUPABASE_*` values; `STORAGE_DRIVER=local`. API logged that PhilSMS delivery was disabled. No document endpoint, payment, or email action was exercised. |
| Patient registration | After consent repair, the app opened `/patient/profile`; SQL Editor showed 1 user, 0 profiles, 0 appointments. |
| One fictional profile save and reload | UI showed “Profile updated successfully.” After reload it returned Demo Staging Patient, fictional address and date of birth, and non-deliverable `0000000000` contact. No second save was made. |
| Staging final read-only counts | 1 user, 1 Patient profile, 0 appointments, 0 medical requests, 0 SMS notifications, 0 objects in `e-opd-medical-requests`, 0 audit rows. |
| Local source aggregate counts | Before and after: 41 users, 19 Patient profiles, 46 appointments, 292 notifications. The trial process targeted staging; these aggregate checks found no local change. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing large-chunk warning. |
| `npm run db:validate` | Initial exit 1 because the worktree has no `DATABASE_URL`. Re-run with a non-connecting dummy URL passed, exit 0: Prisma schema valid. |
| `git diff --check` | Pass, exit 0; Git reported LF-to-CRLF warnings for the existing modified docs. |
| Trial shutdown | API and client ports 4001/5175 closed; one-time helper and public CA certificate were removed from Temp. |

`npm run test`, `npm run test:e2e`, and `npm run check` were not run: the repository integration and browser suites create broader fixtures or start their own app instances, beyond this one-profile hosted trial. No failure was claimed as pre-existing. No Prisma migration was needed because the trial used the already installed schema and changed no persisted field definition.

### Non-secret operational command detail

- The temporary, loopback-only helper invoked a child in `server/` as `node --import tsx --input-type=module -e <read-only preflight code>`. It built the database URL from fixed, reviewed components: pooler username `postgres.cvztirltawmexeaymcht`, host `aws-0-ap-southeast-1.pooler.supabase.com`, port 5432, and database `postgres`; the private form supplied **only the password**. The project reference therefore could not be changed by form input. Its app-specific settings supplied that URL, Clerk development keys, local ports, and a generated JWT secret; it removed inherited messaging, payment, Supabase service-role, and PostgreSQL override variables. The URL used `sslmode=verify-full` and Supabase Root 2021 CA (SHA-256 `700723581420DD1AC98FD7E9AC529F0EF210EADCAF87FC868A3AD7D114C2F3B7`). The child connected with `pg.Client`, asserted `socket.encrypted`, `socket.authorized`, and `checkServerIdentity(host, peerCertificate)`, then queried `prisma.user.count()` through the application's `PrismaPg` adapter. The helper would not enter `ready` unless this child exited 0 and all target/count assertions passed. Its observed `ready` result was `tlsAuthorized=true`, `hostnameMatched=true`, host `aws-0-ap-southeast-1.pooler.supabase.com`, database `postgres`, migrations 42, roles 5, permissions 11, users/profiles/appointments 0, and adapter users 0. No password or connection URL was printed or saved.
- Preflight SQL: `SELECT current_database() AS database, (SELECT count(*)::int FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL) AS migrations, (SELECT count(*)::int FROM public."Role") AS roles, (SELECT count(*)::int FROM public."Permission") AS permissions, (SELECT count(*)::int FROM public."User") AS users, (SELECT count(*)::int FROM public."PatientProfile") AS profiles, (SELECT count(*)::int FROM public."Appointment") AS appointments, (SELECT count(*)::int FROM public."Notification") AS notifications`.
- Supabase SQL Editor final read-only query (Run returned one row, no error): `SELECT (SELECT count(*) FROM public."User") AS users, (SELECT count(*) FROM public."PatientProfile") AS profiles, (SELECT count(*) FROM public."Appointment") AS appointments, (SELECT count(*) FROM public."MedicalRequest") AS medical_requests, (SELECT count(*) FROM public."Notification" WHERE channel = 'SMS') AS sms_notifications, (SELECT count(*) FROM storage.objects WHERE bucket_id = 'e-opd-medical-requests') AS stored_documents, (SELECT count(*) FROM public."AuditLog") AS audit_rows`. The result was `1, 1, 0, 0, 0, 0, 0`. An earlier run of a three-count version returned `0, 0, 0` before registration and `1, 0, 0` after registration.
- The local source query was run through `node --input-type=module -` in the primary checkout's `server/` directory with its existing local `.env` read only in memory. It queried `public."User"`, `public."PatientProfile"`, `public."Appointment"`, and `public."Notification"` using four `count(*)::int` subqueries. Both runs exited 0 with `41, 19, 46, 292`; no local mutation statement was executed.
- `Invoke-WebRequest` to `http://127.0.0.1:4001/api/health` returned HTTP 200; the local helper's `/start` and `/stop` each returned HTTP 200. The consent-repair Node command exited 0 with one matched account and Clerk readback verified. All three trial listener ports were absent after shutdown. The exact helper source and its public CA download were deleted from Temp after the trial, so a separate reviewer cannot replay its password-dependent check without another private credential handoff.

## Manual checks

- Done: exact staging target and verified TLS before write; isolated app startup; existing-account sign-in failure and consent repair; staging registration; one fictional profile save; reload/readback; hosted/local aggregate after-state; process and temporary-file cleanup.
- Not done: interactive Clerk reverification dialog (the fresh sign-in already satisfied the server gate); staff, queue, documents, SMS, payments, cloud deployment, or production cutover, all outside this plan.

## Notes for the reviewer

- Review the consent interruption carefully. The original local consent timestamp was older than the current legal documents; only the user's fresh acceptance was written to Clerk. Do not repeat the Clerk update or profile save during review.
- The local source count match is supporting evidence, not a database-wide mutation audit. Process isolation and the verified staging URL are the stronger boundary evidence.
- The trial did not prove production Prisma CLI certificate validation, load behavior, or cross-role workflows. The staging-rehearsal report retains the migration-CLI TLS limitation.
- Expert skill: `verify-and-stop` (bounded acceptance proof, no product-code expansion).

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0 pending.
- Automated acceptance coverage: not measured; this was a bounded manual hosted smoke test.
- Escaped defects: unknown.
