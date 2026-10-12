---
artifact: spec
schema: 1
feature: 20261012-supabase-staging-personnel-signin
revision: 1
status: spec-approved
risk: high-risk
---

# Administrator and OPD Staff sign-in on Supabase staging

- Feature id: 20261012-supabase-staging-personnel-signin
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-12, through the personnel scope confirmation
- Related decisions: none

## Problem

The isolated `e-opd-staging` database has one fictional Patient profile, but no personnel account. The next bounded trial must prove that an Administrator can enter the staging app and add an OPD Staff account, and that both existing disposable Clerk identities can enter their own protected workspaces with authenticator MFA. This trial must not copy local personnel records or send invitations, SMS, or payments.

Facts found in the code and project:

- `.agents/features/20261011-supabase-staging-patient-smoke/review-1-patient-profile-trial.md` records the approved one-Patient trial and its limits; staff and queue flows were not exercised.
- `server/scripts/create-admin.js` is the first-Administrator setup path. It creates an e-OPD user/profile and links an existing verified Clerk identity; otherwise it sends a Clerk invitation.
- `server/src/services/adminService.js` creates personnel through Administrator User Management and likewise links a verified existing Clerk identity or sends an invitation.
- `server/src/middleware/auth.js` requires authenticator-backed Clerk sessions for personnel protected APIs.
- The two creation paths set `termsAcceptedAt` on the new e-OPD record. They do not themselves prove that an existing Clerk identity accepted the current September 17, 2026 Terms and Privacy Notice; a separate preflight must establish that before either write.
- `server/src/config/prisma.js` takes the runtime database from `DATABASE_URL`; the Patient trial showed how to run an isolated local app with verified staging TLS and external delivery disabled.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What is the next staging slice? | Establish personnel sign-in before walk-ins and the queue. | The empty staging database has no personnel account to operate those workflows. |
| D2 | Which roles? | Administrator and OPD Staff only. | This proves initial setup and one staff workspace with a small number of new records. |
| D3 | Which identities? | Link the user's existing disposable, verified Clerk Administrator and OPD Staff identities to new fictional staging records. | Avoids new accounts and any local e-OPD row copy. |
| D4 | What happens to the records? | Retain the clearly fictional staging personnel records for later queue tests. | Later checks can reuse the staff access. |
| D5 | What happens if identity or consent is uncertain? | Stop before linking or changing the identity, and ask the user. Require verified matching email and current legal acceptance for each identity; do not infer consent from the account-creation timestamp. | Prevents wrong-account linkage and inaccurate consent records. |
| D6 | Which services and app target? | Use the local branch app against isolated staging with verified TLS. Keep PhilSMS, SMTP, PayMongo, and document Storage inactive; do not send Clerk invitations. | Limits this trial to personnel access and protects other recipients and systems. |

## Out of scope

- Doctor and Doctor Secretary accounts, walk-ins, queue actions, schedules, SMS delivery, email invitations, payments, and document operations.
- Copying local personnel, patients, visits, files, or other operational rows into staging.
- Changing the shared Clerk identities, including consent metadata, without a separate explicit user decision if preflight finds a gap.
- Application-code, schema, role-policy, MFA-policy, or dependency changes; a newly discovered defect returns to a separate approved spec and plan.
- Production data, cloud deployment, production cutover, commit, and push.

## Acceptance criteria

- AC1: WHEN the trial begins, THE SYSTEM SHALL verify the intended staging project through a certificate- and hostname-validated database connection.
- AC2: WHILE the local staging app runs, THE SYSTEM SHALL keep messaging, payments, and document Storage inactive.
- AC3: WHEN each existing disposable Clerk identity is considered for linking, THE SYSTEM SHALL verify its exact account email, verified status, and current Terms and Privacy acceptance before a staging write.
- AC4: WHEN the fictional Administrator record is created, THE SYSTEM SHALL link it only to the confirmed existing Clerk identity without sending an invitation.
- AC5: WHEN that Administrator signs in with authenticator MFA, THE SYSTEM SHALL open the Administrator dashboard and a protected API.
- AC6: WHEN the Administrator adds the fictional OPD Staff record, THE SYSTEM SHALL link it only to the confirmed existing Clerk identity without sending an invitation.
- AC7: WHEN that OPD Staff user signs in with authenticator MFA, THE SYSTEM SHALL open the OPD Staff dashboard and a protected API.
- AC8: WHEN the trial is checked, THE SYSTEM SHALL show one staging Administrator and one OPD Staff user with their profiles, preserve the existing fictional Patient, and show no new appointment, queue, SMS, payment, or document record from this trial.
- AC9: WHEN the trial ends successfully, THE SYSTEM SHALL retain the two fictional staging personnel records for later tests.
- AC10: WHEN the trial ends, THE SYSTEM SHALL show no local source-database change within the recorded before/after proof.
- AC11: WHEN the trial ends, THE SYSTEM SHALL stop its local processes and record outcomes without exposing identities or secrets.
- AC12: IF a target, TLS, identity, consent, MFA, count, or service-isolation check fails, THEN THE SYSTEM SHALL stop further writes and record the non-secret result for review.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Exact Clerk identity matching, personnel MFA, verified database TLS, and no active external delivery credentials. | Read-only preflight, isolated settings inventory, protected API response. |
| Privacy | Fictional personnel details; only existing disposable account email and Clerk ID may be reused. | Staging and local aggregate counts without identity values. |
| Accessibility | No UI is changed; existing sign-in and User Management paths are used. | Record any observed blocker; no new accessibility claim. |
| Performance | Two-personnel smoke only; no load claim. | Explicit trial limit in report. |
| Observability | Record creation, sign-in, MFA, protected access, audit effects, and final counts. | Implementation report and independent review. |
| Rollback | Stop on mismatch; no automatic deletion or staging reset. | Failure record and exact staging state. |

## Follow-ups

- Provision fictional Doctor and Doctor Secretary accounts, then test walk-ins and queue operation under a separate approved plan.
- Resolve full certificate verification for the Prisma migration CLI before production migration.
- Test private document authorization and delivery integrations separately before production cutover.

## Change log

- 2026-10-12: Scope approved for a retained fictional Administrator and OPD Staff staging sign-in trial.
