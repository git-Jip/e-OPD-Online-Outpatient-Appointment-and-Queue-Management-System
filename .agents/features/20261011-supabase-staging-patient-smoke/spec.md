---
artifact: spec
schema: 1
feature: 20261011-supabase-staging-patient-smoke
revision: 1
status: spec-approved
risk: high-risk
---

# Patient profile trial against Supabase staging

- Feature id: 20261011-supabase-staging-patient-smoke
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-11, through the Patient-first scope confirmation
- Related decisions: none

## Problem

The isolated Supabase staging project has the application schema and system roles, but no application account or Patient profile has been exercised against it. The next check needs to prove that the local app can register a disposable Clerk Patient identity and save and read one fictional profile without using the local database or enabling external delivery.

Facts found in the code and project:

- `docs/SUPABASE_MIGRATION_SCOPE.md` records 42 applied migrations, five roles, eleven permissions, zero users and Patient profiles, and a private empty document bucket in `e-opd-staging`.
- `server/src/config/prisma.js` makes the server use `DATABASE_URL`; `server/src/config/env.js` controls Clerk, SMS, email, payment, and Storage settings.
- `server/src/server.js` starts maintenance jobs and the SMS dispatcher at startup. `server/src/services/smsService.js` does not dispatch when PhilSMS is unconfigured.
- `server/src/services/authService.js` refuses an existing Clerk sign-in with no e-OPD user row. Registration mode creates a Patient user only when Clerk has verified email and recorded legal acceptance.
- `client/src/pages/patient/PatientProfilePage.jsx` saves through Clerk reverification. `server/src/common/validators/patientSchemas.js` requires a contact number and profile fields.
- The migration worktree has no `.env` files. The primary checkout has PhilSMS and PayMongo settings, so its environment file must not be copied wholesale into this trial.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Where does the first application trial run? | Run the branch app locally against the isolated `e-opd-staging` project. | Check the application path before cloud deployment. |
| D2 | What behavior is in the first trial? | Register one disposable Patient identity, save one clearly fictional Patient profile, and read it back. | Keeps the first write small and observable. |
| D3 | Which identity is used? | Reuse the user's existing disposable Clerk Patient account; create only its e-OPD staging user and fictional profile. | Avoids another email account without copying the local profile. |
| D4 | What happens to the fixture afterward? | Keep the clearly labeled fictional staging record for later controlled checks. | Later checks can reuse it without another registration. |
| D5 | Which external services are active? | Keep PhilSMS, SMTP, PayMongo, and Supabase document Storage inactive in this trial. | Prevents messages, payments, and files from being created while testing the database path. |
| D6 | What connection and stop rule applies? | Use isolated staging-only server settings and verified TLS; stop before a write if the target, certificate, account, or data boundary cannot be confirmed. | Avoids writing to the wrong database or using an unverified connection. |

## Out of scope

- Copying any local patients, appointments, queues, bills, audit rows, or medical files into staging.
- Staff accounts, walk-ins, queue operation, SMS delivery, email, payments, and document upload/download.
- Cloud deployment, production traffic, real hospital data, schema changes, or new dependencies.
- Committing or pushing the migration branch.

## Acceptance criteria

- AC1: THE SYSTEM SHALL use only the intended staging project through a certificate- and hostname-verified database connection, with secrets excluded from tracked files and client settings.
- AC2: WHEN the app starts with isolated staging settings, THE SYSTEM SHALL report a healthy API without configuring PhilSMS, SMTP, PayMongo, or Supabase document Storage.
- AC3: WHEN the approved disposable Clerk Patient identity completes staging registration, THE SYSTEM SHALL create one staging Patient user without copying its local e-OPD profile or other local rows.
- AC4: WHEN a clearly fictional new-patient profile is submitted after Clerk reverification, THE SYSTEM SHALL save it in staging and show the same profile after reload.
- AC5: WHEN the trial is checked, THE SYSTEM SHALL show exactly one new Patient user and profile in staging, no new appointments or documents, and no mutation of the local source database; expected audit rows may be recorded.
- AC6: IF the staging target, verified TLS, Clerk identity, legal consent, or expected row counts do not match, THEN THE SYSTEM SHALL stop before any further write and record the non-secret failure for review.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Server-only database and Clerk secrets; verified TLS; no active messaging or payment credentials. | Staging settings inventory without values, connection check, startup result. |
| Privacy | Fictional profile; no source-data copy; no real patient phone number. | Fixture description and staging/local row counts without personal details. |
| Accessibility | No UI change is planned. | Existing profile UI used; note any observed blocker. |
| Performance | One-user smoke only; no load claim. | Explicit test limit in result. |
| Observability | Record startup, registration, profile save/readback, and row-count outcomes. | Implementation report and reviewer evidence. |
| Rollback | Stop on mismatch; keep the labeled fictional fixture after success; no automatic reset or deletion. | Failure log and staging state check. |

## Follow-ups

- Test staff workflows, walk-ins and queue behavior with separately approved staging fixtures.
- Test private document upload/download and authorization with fictional records under a separate plan.
- Resolve Prisma migration CLI certificate verification before any production migration.
- Prepare a separate production cutover plan, including hosting, Clerk, payments, SMS, backups, and hospital authorization.

## Change log

- 2026-10-11: Scope approved for a local Patient-first staging trial with a retained fictional fixture.
