---
artifact: plan
schema: 1
feature: 20261012-supabase-staging-personnel-signin
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Administrator and OPD Staff staging sign-in

- Feature: `.agents/features/20261012-supabase-staging-personnel-signin/spec.md`
- Spec: AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, AC9, AC10, AC11, AC12
- Implements decisions: D1-D6
- Spec revision: 1
- Depends on: approved Patient staging smoke trial
- Status: plan-approved
- Estimate: no application-code or schema diff; operational report and independent review only
- Design: `design.md`

## Goal

Prove that a local branch app connected to isolated Supabase staging can link the two approved disposable personnel identities, enter the Administrator and OPD Staff workspaces with authenticator MFA, and preserve fictional staging records without external delivery or local-data transfer.

## Evidence (checked in the repository)

- `server/scripts/create-admin.js:44-53,71-105`: first-admin command creates the record and either links an existing verified Clerk account or sends an invitation. It also rechecks system roles.
- `server/src/services/adminService.js:341-446`: User Management creates a personnel record and likewise links a verified existing Clerk account or sends an invitation; its creation path stamps `termsAcceptedAt`.
- `server/src/common/validators/adminSchemas.js:13-61`: required fictional profile fields and OPD Staff employee number.
- `server/src/middleware/auth.js:20,71-112`: a protected API resolves the linked Clerk ID and enforces personnel MFA.
- `server/src/config/prisma.js:5` and `server/src/config/env.js:28-84,174-203`: database and external-service configuration boundaries.
- `server/src/app.js:65,78-79`, `server/src/routes/adminRoutes.js:31-37`, and `server/src/routes/staffRoutes.js:42-48`: health and protected User Management and staff-profile reads.
- `server/prisma/schema.prisma:256-320,439-476`: User, OPD Staff, and Administrator persisted records.
- `.agents/features/20261011-supabase-staging-patient-smoke/impl-1-patient-profile-trial.md`: prior verified runtime TLS, staging baseline, isolation, and one retained fictional Patient fixture; recheck rather than assume counts are still current.

## Phases

### Phase 1: identity, target, and service preflight

- Run `git status`; stop if a required file has unrelated changes. Do not edit product code.
- Use read-only local and staging aggregate counts to establish the current baseline. Require exactly the previously retained fictional Patient user/profile, no personnel users, appointments, queues, SMS notifications, payments, or storage objects unless a separately explained concurrent change is reviewed.
- Check the fixed staging project reference, completed migration history, system roles/permissions, private bucket, and a database connection using the exact app adapter with certificate and hostname verification. Stop before startup or writes on mismatch.
- Identify both existing disposable Clerk accounts without copying local e-OPD rows. Verify exact matching and verified emails, confirm their current legal acceptance is on or after the September 17, 2026 Terms and Privacy Notice, and check their authenticator enrollment or ability to complete it privately. If either lacks current acceptance, stop before that account's write and seek explicit consent and update authorization. Do not use either creation path's automatic timestamp as evidence of consent.
- Prepare isolated server/client settings from selected values only. No `.env` copy from the primary checkout; no PhilSMS, SMTP, PayMongo, Supabase service-role, or client database secret. Set local document Storage and distinct local ports. Record flags, never secret values.

### Phase 2: bounded personnel trial

- Start the local branch API/client; confirm health and the correct client-to-API target. Keep the user credentials and authenticator codes in the app or private prompt, not chat.
- Run the supported first-admin command once with fictional name, employee number, and non-deliverable unique contact. Use only the preverified existing Clerk identity. Check the result says linked, not invited; if it says invited or fails, stop and inspect state without retrying.
- Have the user sign in as Administrator and complete authenticator MFA. Check the Administrator dashboard and a protected read of User Management. Do not perform unrelated administrative actions.
- Use User Management once to add the fictional OPD Staff record with the second preverified existing Clerk identity. Confirm linkage and no invitation. Sign out, then have the user sign in as OPD Staff with authenticator MFA. Check the Staff dashboard and protected profile read.

### Phase 3: proof and handoff

- Query only aggregate staging counts and role/profile presence: the retained Patient plus one Administrator and one OPD Staff, with no new appointment, queue, SMS, payment, or stored-document record. Record audit effects separately. Confirm no Clerk invitation was issued by this trial using the creation outcomes and, if available, a read-only Clerk invitation check.
- Recheck local aggregate counts and trial process target; report limits of aggregate proof. Stop only the trial processes. Retain the fictional personnel records and check Git status for accidental secrets.
- Write `impl-1-personnel-signin.md` with non-secret command results, UI observations, counts, failures/skips, and exact stop points. Obtain independent review in `review-1-personnel-signin.md` without repeating hosted writes.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Staging, Clerk, and local preflight; isolated settings | AC1, AC2, AC3, AC12 | Verified-TLS adapter query, current counts, exact account and consent checks, disabled-service inventory. |
| T1.2 | T1.1 | First-admin command and Administrator login | AC4, AC5 | One creation outcome, linked identity, dashboard, MFA-backed protected read. |
| T1.3 | T1.2 | Administrator User Management and OPD Staff login | AC6, AC7 | One creation outcome, linked identity, dashboard, MFA-backed protected read. |
| T1.4 | T1.3 | Staging/local after-state and report | AC8, AC9, AC10, AC11 | Aggregate before/after counts, invitation check, process shutdown, Git status. |

## Tests

- Staging identity and TLS -> read-only Prisma adapter and certificate/hostname check before app startup.
- Identity/consent -> read-only Clerk and local-role checks without printing account data.
- Personnel MFA/authorization -> signed-in dashboard plus one protected read for each role.
- No delivery or local transfer -> environment inventory, creation outcomes, staging/local aggregate comparison.
- Do not run broad integration or browser suites against hosted staging: they create unrelated fixtures and exceed this two-account trial.

## Out of scope

- Doctor and Secretary accounts, walk-ins, queue actions, schedules, live SMS or email invitations, payments, and document operations.
- Local row/file transfer; changes to Clerk consent metadata without a separate explicit decision.
- Product-code, schema, role/MFA policy, or dependency changes; production data, deployment, commit, or push.

## Acceptance

- Spec: AC1 through AC12 map to T1.1-T1.4 and the named evidence. D1-D6 are implemented without expanding the trial.
- Technical: no tracked secrets or application-code changes; no staging reset; one intentional Administrator and one OPD Staff creation; no duplicate submission.
- Database: no schema, role definition, permission, status, enum, relationship, or persisted-field change is planned, so no Prisma migration is needed.

## Verification

- Commands: `git status --short`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate` with a non-connecting dummy URL, and focused read-only aggregate queries. Record actual exit codes; a skipped command is not a pass.
- Manual: private Clerk identity/consent verification, Administrator MFA sign-in and protected read, OPD Staff MFA sign-in and protected read, retained fixture count.
- Review: independent reviewer checks the spec, plan, real diff, safe commands, and recorded hosted evidence; repeat hosted queries read-only if access permits.

## Expert skills to apply

- `migration`: map writers and rollback, preserve the Patient fixture and local source, and inspect partial writes before retry.
- `verify-and-stop`: collect the smallest proof for AC1-AC12 and stop without unrelated product changes.

## Risks and stop points

- Wrong staging target or unverified TLS -> stop before app startup or write.
- Missing/ambiguous identity, verified email, or current legal consent -> stop before that account's write; ask the user privately rather than inferring consent.
- No authenticator-backed session -> stop that role's access check; do not weaken MFA.
- Creation selects invitation branch -> stop immediately, inspect exact outcome, and do not retry or send another invitation.
- Unexpected row counts, active delivery setting, or local-source change -> stop writes and record state for review.
