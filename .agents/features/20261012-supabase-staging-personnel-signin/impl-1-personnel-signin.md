---
artifact: implementation
schema: 1
feature: 20261012-supabase-staging-personnel-signin
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Administrator and OPD Staff staging sign-in

- Plan: `plan-1-personnel-signin.md`
- Part: all
- Date: 2026-10-12
- Spec revision: 1

## Summary

The local branch app connected to the isolated `e-opd-staging` project through a certificate- and hostname-validated PostgreSQL connection. One fictional Administrator and one fictional OPD Staff profile were created there and linked to the two approved existing disposable Clerk development identities. Both workspaces and protected profile or User Management reads opened. The retained fictional Patient remains in staging. No application code, schema, or migration changed.

## Files changed

| File | Change |
| --- | --- |
| `impl-1-personnel-signin.md` | Records this bounded hosted trial and its limits. |
| `.agents/state/tasks.md` | Marks this plan ready for independent review. |

The feature spec, plan, design, checklist, analysis, and prompts were prepared during the approved planning step. Other uncommitted Supabase readiness and feature documents were already in the worktree and were preserved. No `.env`, credential, or product-code file was changed.

## Deviations and interruptions

- Both selected Clerk development identities lacked current `legalAcceptedAt` before the trial. The user reviewed the September 17, 2026 Terms and Privacy Notice, expressly accepted them for both accounts, and authorized recording the current acceptance time. A readback confirmed both updates. These Clerk accounts are shared by the primary local and staging apps; no local e-OPD row was copied or changed by the consent repair.
- The first temporary preflight query used Prisma model names `Queue` and `PaymentRecord` instead of their mapped table names `QueueEntry` and `Payment`. It stopped before startup or write. The temporary query was corrected and syntax-checked; no tracked code changed.
- One renewed preflight returned an uninformative helper error. Its stage and exact cause were not captured. The temporary helper was changed to return safe diagnostic codes, then the verified preflight passed. No staging write occurred during either failed preflight.
- The API first became healthy after the temporary launcher's 20-second startup window. That launcher reported a timeout even though the API subsequently returned HTTP 200. The trial processes were stopped and restarted with a 90-second window; both API and client then returned HTTP 200.
- The first OPD Staff sign-in attempt selected a different Google account. Its first sync showed a generic unexpected error; one retry gave the specific 403 no-linked-account message. The generic error's cause is unverified. The unrelated session was signed out, the approved Staff Google account was explicitly selected, the user completed authenticator verification privately, and the Staff dashboard/profile then opened. No duplicate personnel creation was attempted.
- The Supabase SQL Editor did not load its query surface in the in-app browser. Final counts were therefore read from Supabase Table Editor and Storage UI, with the initial counts from the verified SQL preflight.

## Checks actually run

| Check | Result |
| --- | --- |
| Git status before writing | `SupabaseMigration` branch with the already present uncommitted feature/readiness documents; no product-code or `.env` modification. |
| Fixed-target TLS and adapter preflight | Pass: project reference `cvztirltawmexeaymcht`, database `postgres`, encrypted authorized socket, matching pooler hostname certificate, and application `PrismaPg` adapter user count 1. URL used `sslmode=verify-full` with Supabase Root 2021 CA SHA-256 `700723581420DD1AC98FD7E9AC529F0EF210EADCAF87FC868A3AD7D114C2F3B7`. |
| Staging pre-state | 42 completed migrations, 5 roles, 11 permissions, 1 User, 1 Patient profile, 0 Administrator, 0 Staff profile, 0 appointments, 0 queue entries, 0 payments, 0 SMS notifications, 1 private medical-request bucket, 0 bucket objects. |
| Clerk identity and consent | Exactly one active local Administrator identity and the user-confirmed October 10 OPD Staff identity matched their respective verified Clerk email and ID. Both had current legal acceptance and authenticator enrollment on readback. Only those two existing identities were used. |
| Isolated app configuration | API on port 4001 and client on 5175; both returned HTTP 200. Selected environment values only, with no PhilSMS, SMTP, PayMongo, or Supabase service-role credentials; `STORAGE_DRIVER=local`. |
| Administrator creation | First-admin command exited 0 and reported an existing Clerk user linked. `invitationSent=false` follows from that mutually exclusive linked code branch; the console did not print the boolean. One fictional Administrator record appeared in protected User Management. |
| Administrator access | User signed in privately. `/admin/dashboard` and loaded `/admin/users` opened; the latter is a protected API-backed read. |
| OPD Staff creation | One User Management submission returned “Personnel account created and linked to the user's existing Clerk account.” The active fictional Staff row appeared once. |
| OPD Staff access | After explicit selection of the approved Google account, the app showed its authenticator challenge. The user entered the code privately; `/staff/dashboard` loaded and `/staff/profile` returned the fictional profile fields. |
| Staging after-state | Supabase Table Editor showed 3 Users, 1 Patient profile, 1 Administrator, 1 Staff profile, 0 Appointments, 0 QueueEntry, 0 Payment, 0 Notification, and 2 AuditLog rows. The private `e-opd-medical-requests` bucket showed no files. |
| Local source aggregates | Before and after: 41 Users, 19 Patient profiles, 1 Administrator, 8 Staff profiles, 46 Appointments, 293 Notifications. These are aggregate checks, not a database-wide mutation audit. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; existing large-chunk warning. |
| `npm run db:validate` | Pass, exit 0 with a non-connecting dummy `DATABASE_URL`; Prisma schema valid. |
| `git diff --check` | Pass, exit 0; Git printed LF-to-CRLF warnings for existing modified docs. |
| Original trial shutdown | User signed out; ports 4001 and 5175 closed. Temporary loopback helper, generated preflight code, and public CA file were removed from Temp. |

## User-requested sign-in replay

After the original shutdown, the user tried to reopen the old `/sso-callback` tab and received `ERR_CONNECTION_REFUSED`. This was the expected consequence of stopping the temporary local app, not evidence that the staging account had disappeared. At the user's request, the app was restarted for a repeat OPD Staff sign-in; no creation path or migration was run again.

- A new one-time loopback form received the staging database password privately. A fresh Supabase root certificate matched the previously recorded SHA-256 fingerprint. The fixed staging target connected over an encrypted, authorized PostgreSQL socket with hostname validation. A read-only aggregate query matched the retained staging baseline: 3 Users, 1 Patient profile, 1 Administrator, 1 Staff profile, and 0 appointments, queue entries, payments, or notifications. Startup stopped on any mismatch.
- Only selected development Clerk keys and the fixed staging database URL were passed to the temporary API on port 4001; the client on port 5175 pointed to that API. PhilSMS, SMTP, PayMongo, and Supabase service-role settings were absent; document Storage was local. Both health requests returned HTTP 200, and the two ports were listening.
- The user signed in again with the approved disposable October 10 OPD Staff identity. `/staff/dashboard` loaded. The profile menu identified `Demo StagingStaff`, and the protected `/staff/profile` page loaded employee number `STAGING-STAFF-001` and position `Test OPD Staff`; no profile save was submitted. The page was returned to the Staff dashboard.
- The API and client are deliberately **still running** at this handoff so the user can continue in the staging app. The temporary launcher and public CA remain in Temp while the app runs. This later user-requested replay does not undo the recorded original trial shutdown; stop the temporary processes and remove those temporary files when the user finishes. No further hosted writes were performed for this replay.

### Replay cleanup after the user finished

The user signed out and said the review was finished. The replay launcher was stopped; read-only listener checks found no processes on ports 4001, 5175, or the temporary form port 51274. The replay launcher and public CA file were removed from Temp, and `Test-Path` returned `False` for both. The retained fictional staging records were not deleted or changed by this cleanup.

The secret staging password was entered only in temporary local browser forms, each used once for its respective session. It and the constructed database URL were not printed or saved to tracked files. Each helper used a fixed project reference and accepted only the password field. No hosted migration command ran, and no schema change was needed.

`npm run test`, `npm run test:e2e`, and `npm run check` were not run: those suites create broader fixtures or app instances and exceed this two-account hosted trial. No skipped check is claimed as passing. There were no product-code changes for a focused unit test.

## Acceptance mapping

| Criteria | Evidence and limit |
| --- | --- |
| AC1, AC2 | Fixed-target verified TLS and adapter preflight; isolated environment inventory and healthy app. |
| AC3 | Exact verified account and current consent checks before each write; user separately authorized the consent repair. |
| AC4, AC5 | One Administrator creation outcome linked without invitation; dashboard and protected User Management read. Authenticator-backed access is inferred from the enforced personnel middleware and successful protected read; the Administrator challenge UI was not separately recorded. |
| AC6, AC7 | One Staff creation outcome linked to the existing account; authenticator challenge observed, dashboard and protected profile read. |
| AC8, AC9 | Final Supabase table counts and empty private bucket; the three fictional records retained. Two audit rows are the expected trace of the two creations, but their contents were not inspected. |
| AC10 | Same local source aggregate counts before and after; process settings and fixed staging target provide the stronger isolation evidence. |
| AC11 | Original trial ports closed and temporary files removed. The later user-requested replay was also stopped and its temporary files removed after the user finished; no identities or secrets are recorded in this report. |
| AC12 | Failed preflights and wrong-account sign-in stopped before further writes; exact Staff identity was selected before completing access. The initial generic sign-in error remains unexplained. |

## Manual checks and limits

- Done: approved identity/consent preflight, verified staging target/TLS, isolated startup, one creation per role, role-specific protected reads, read-only after-state, local aggregate comparison, and shutdown.
- Not done: direct Clerk invitation-list comparison; creation outcomes are the available no-invitation evidence. No Doctor or Secretary, queue, SMS, payments, documents, production migration, public deployment, or local row transfer was tested.
- The first generic Staff sync error was not reproduced after selecting the correct account. It should be investigated if it recurs; do not treat this trial as proof of error-free sign-in or production readiness.
- Expert skills: `migration` (preservation and partial-write checks), `verify-and-stop` (bounded proof), and `investigate-first` (separating the generic sync failure from the later wrong-account response).

## Notes for the reviewer

- Inspect the real diff and this report without repeating hosted writes, consent updates, sign-in, or invitation calls. The private staging password is no longer available to the helper.
- The Supabase dashboard labels its project's main branch “PRODUCTION”; the project itself was `e-opd-staging` with reference `cvztirltawmexeaymcht`. No production e-OPD database was targeted.
- The prior staging rehearsal still records unresolved full certificate verification for the Prisma migration CLI. This trial exercised the runtime adapter, not the migration CLI.
- A future plan may provision Doctor/Secretary fixtures and test queue operations. This plan stops at personnel sign-in.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0 pending.
- Automated acceptance coverage: not measured; this was a bounded hosted manual trial.
- Escaped defects: unknown.
