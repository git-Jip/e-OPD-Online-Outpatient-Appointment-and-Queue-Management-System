---
artifact: plan
schema: 1
feature: 20261011-supabase-staging-patient-smoke
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Patient profile trial on Supabase staging

- Feature: `.agents/features/20261011-supabase-staging-patient-smoke/spec.md`
- Implements decisions: D1-D6
- Spec revision: 1
- Depends on: completed isolated staging rehearsal
- Status: plan-approved
- Estimate: no application-code diff; one operational report and an independently reviewed result
- Design: `design.md`

## Goal

Prove that the local e-OPD branch app can register the approved disposable Clerk Patient identity and save and read one fictional Patient profile on `e-opd-staging`, with verified database TLS, isolated settings, and no local-data copy or external delivery.

## Evidence (checked in the repository)

- `docs/SUPABASE_MIGRATION_SCOPE.md:71-76`: reviewed staging schema, role seed, empty operational pre-state, and the migration-CLI TLS limit.
- `server/src/config/prisma.js:5`: runtime Prisma uses `env.DATABASE_URL` through `PrismaPg`.
- `server/src/config/env.js:26-84`: server settings for database, Clerk, storage, payments, and PhilSMS.
- `server/src/config/env.js:172-200`: external-service activation depends on supplied credentials.
- `server/src/server.js:14-19`: startup runs role maintenance, expiry/queue work, and the SMS dispatcher before listening.
- `server/src/services/smsService.js:367-375`: SMS dispatch does not start when PhilSMS is unconfigured.
- `server/src/app.js:65-67`: API health endpoint.
- `server/src/services/authService.js:317-414`: existing identity without a staging user cannot sign in; registration mode creates a Patient user after verified email and legal consent.
- `client/src/contexts/AuthContext.jsx:28-39,107-125`: the route selects registration or sign-in sync mode.
- `client/src/pages/patient/PatientProfilePage.jsx:41,143-155`: profile save uses Clerk reverification.
- `server/src/common/validators/patientSchemas.js:13-39`: required fictional profile fields and contact-number shape.
- `server/src/services/patientService.js:73-113,145-232`: blank profile before creation and transactional Patient profile save.
- [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) and [node-postgres SSL guide](https://node-postgres.com/features/ssl): use certificate and hostname verification; validate the effective driver configuration.

## Phases

### Phase 1: preflight and isolated configuration

- Run `git status` and stop if a required file has unrelated changes. Do not edit product code.
- Recheck the project reference, 42 completed migrations, five roles, eleven permissions, and zero application users/profiles/appointments before a write. Record only aggregate counts.
- Capture read-only aggregate local-source counts as a before snapshot. Do not use the old backup counts as current state.
- Use the staging connection password through a private local prompt, with no password in chat, command output, tracked files, or client variables. Select only the existing disposable Clerk development keys from the primary checkout; never copy its `.env` wholesale.
- Explicitly clear any inherited PhilSMS, SMTP, PayMongo, and Supabase service-role credentials in the trial process; verify their configured flags are false without printing secret values. Keep `STORAGE_DRIVER=local` and do not exercise document endpoints. Assign separate local ports and ensure the client API URL points to the trial server.
- Through the exact `PrismaPg` adapter used by the app, perform a read-only target and TLS check. Confirm certificate and hostname validation, not encryption alone. Stop before app startup if that cannot be proved.

### Phase 2: bounded Patient trial

- Start only the isolated branch server/client processes. Check startup and `/api/health`; check the client targets the trial API.
- Open the staging app registration route with the approved disposable Clerk Patient account. Confirm staging user creation. If Clerk requires account verification or reports missing legal consent, stop and let the user complete or decide that step privately.
- In the Patient profile page, enter a clearly fictional name, birth date, address, and non-deliverable contact number, with `isExistingHospitalPatient=false`. The user completes any Clerk reverification in the app. Submit once.
- Reload the Patient profile and confirm the same fictional fields are returned. Do not book an appointment, create a queue entry, upload a file, or trigger a payment.

### Phase 3: proof and handoff

- Query only aggregate staging counts: exactly one Patient user and profile created by this trial, no appointments, no medical documents, and no SMS delivery attempts. Record expected audit effects separately.
- Recheck local aggregate counts and the absence of a local database target in the trial process; report any concurrent local change instead of assuming it came from this trial.
- Check Git status for secrets or accidental changes. Stop trial processes, retain the clearly labeled fictional staging fixture, and write `impl-1-patient-profile-trial.md` with commands, exit codes, UI observations, and limits.
- Obtain independent review of the spec, plan, real branch diff, and staging evidence. Record the verdict in `review-1-patient-profile-trial.md`.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Staging and local baselines; isolated process settings | AC1, AC6 | Target, verified TLS adapter query, environment inventory, pre-state counts. |
| T1.2 | T1.1 | Local branch server/client | AC2 | Startup output, health response, API target, disabled-service configuration. |
| T1.3 | T1.2 | Clerk registration and staging user | AC3 | UI result and aggregate `User`/Patient role counts. |
| T1.4 | T1.3 | Patient profile UI and database | AC4 | Reverification, single save, reload/readback. |
| T1.5 | T1.4 | Staging/local after-state and report | AC5 | Aggregate before/after counts, empty bucket, no delivery attempts, Git status. |

## Tests

- Verified staging target and TLS -> read-only Prisma adapter query before any app startup.
- Disabled integrations -> environment inventory without values and SMS dispatcher startup message.
- Patient registration -> signed-in app result plus aggregate staging row checks.
- Patient save/readback -> UI submit and reload, then aggregate database check.
- Local source preservation -> read-only aggregate comparison plus process target inspection.
- Do not run the repository's integration suite against the hosted staging database; it creates broad fixtures and exceeds this one-profile trial.

## Out of scope

- Local row or file transfer, staff accounts, walk-ins, queue operation, SMS, email, payments, and document upload/download.
- Cloud deployment, production traffic, real hospital data, schema changes, dependencies, commits, and pushes.
- Fixing product-code defects found during verification; record and plan them separately.

## Acceptance

- Spec: AC1-AC6 are covered by T1.1-T1.5 and the stated proof.
- Technical: zero tracked secrets, zero app-code changes unless a separate approved fix is needed, no broad test suite against staging, one intentional Patient profile submission.

## Verification

- Commands: `git status --short`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate`, and focused read-only/aggregate staging queries. Report exact exit codes; do not claim a command passed if it was not run.
- Manual: disposable Clerk registration, Patient profile save after reverification, reload/readback, and account sign-out if required to end the trial.
- Review: independent reviewer repeats safe checks and reads the recorded hosted evidence; any repeat hosted query must be read-only.

## Expert skills to apply

- `verify-and-stop`: use the smallest proof set and stop when AC1-AC6 have evidence; distinguish pass, fail, unavailable, and blocked.

## Risks and stop points

- Wrong database or unverified runtime TLS -> stop before the app's startup writes.
- Existing Clerk account lacks verified email or legal acceptance -> stop without inventing a bypass.
- Any live PhilSMS, SMTP, PayMongo, or Supabase service-role credential is present in the trial process -> stop before startup.
- Unexpected staging pre-state or row counts -> stop writes, preserve evidence, and review before retry.
- User cannot complete Clerk reverification -> leave the profile unsaved and record the blocker.
