---
artifact: spec
schema: 1
feature: 20261012-supabase-staging-clinic-flow
revision: 1
status: spec-approved
risk: high-risk
---

# Doctor, Secretary, appointment, and queue trial on Supabase staging

- Feature id: 20261012-supabase-staging-clinic-flow
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-12, through the Stage 1 scope confirmation
- Related decisions: none

## Problem

The isolated Supabase staging project has a fictional Patient, Administrator, and OPD Staff, but the Doctor and Doctor Secretary workflows have not been exercised there. A bounded trial must establish their protected sign-in and prove that a future appointment follows Secretary approval while three same-day walk-ins appear in the clinic queue. The trial uses only disposable identities and fictional clinical records. It must not send messages, move local operational data, or change production.

Facts found in the code and project:

- `.agents/features/20261012-supabase-staging-personnel-signin/review-1-personnel-signin.md` records the prior Administrator and OPD Staff staging trial; Doctor, Secretary, appointment, and queue checks were deferred.
- `server/src/services/adminService.js` creates personnel through Administrator User Management. Secretary creation requires an active assigned Doctor; matching verified Clerk identities can be linked without invitations.
- `server/src/middleware/auth.js` requires authenticator-backed Clerk sessions for protected personnel APIs.
- `server/src/services/appointmentService.js` requires an active, accepting Doctor and an appointment window for a future by-appointment request. It creates a pending request outside the queue.
- `server/src/services/doctorModuleService.js` owns Doctor schedules and Secretary appointment decisions; approval confirms the request but tells the Patient to check in later for a queue number.
- `server/src/services/walkInService.js` accepts today's hospital-local date, creates a checked-in visit, and assigns a queue number in one transaction. OPD Staff can create first-time fictional Patient records; Secretary walk-ins select an existing Patient.
- `server/src/services/smsService.js` records a unique third-place SMS event in the outbox even when dispatch is disabled. An invalid Philippine mobile recipient makes that event failed rather than pending; a valid recipient can remain pending for later dispatch.
- `docs/proposed-project.md` defines the appointment approval, walk-in role boundary, queue order, and the two permitted SMS events.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What is Stage 1? | Test Doctor and Doctor Secretary sign-in, one future appointment approval, and a three-person same-day walk-in queue in isolated Supabase staging. | Covers the next operational path after Patient, Administrator, and OPD Staff sign-in. |
| D2 | Which personnel identities? | Reuse the user's disposable Doctor and Doctor Secretary Clerk accounts only after exact identity, verified email, current Terms acceptance, and authenticator MFA checks. Link them to fictional staging records without invitations. | Prevents wrong-account access, invented consent, and external email. |
| D3 | How is appointment approval checked? | Create the minimum fictional Doctor booking window needed for one future Patient request, then have the assigned Secretary approve it. The future request does not join today's queue. | Makes the approval path observable without mixing it with the walk-in queue. |
| D4 | How is the queue checked? | OPD Staff registers two distinct first-time fictional walk-ins for the staging Doctor. The assigned Secretary registers the existing staging Patient as the third walk-in. | Exercises both role boundaries and a visible three-person board. |
| D5 | What contact and delivery constraints apply? | Keep every staging Patient contact non-deliverable, disable PhilSMS, SMTP, PayMongo, and document Storage delivery, and verify zero pending SMS before ending. | A pending outbox entry could be sent later when a provider is enabled. |
| D6 | What persists? | Retain clearly labeled fictional personnel, schedule, Patient, appointment, and queue records in staging for later checks; document their purpose and counts. | Later staged checks can reuse them without importing local records. |
| D7 | Which app and data source? | Run the local branch app against the verified staging database with strict TLS. Do not copy local e-OPD rows or use production data. The user's separate local Patient contact update on port 5174 is outside this trial. | Keeps the source and staging data isolated. |

## Out of scope

- Live SMS, email invitations, PayMongo checkout, or document uploads and downloads: each requires a separate delivery or authorization trial.
- A production database, production Clerk identities, cloud deployment, cutover, and local operational row or file copying.
- Patient appointment check-in, consultation progression, billing, doctor cancellation, priority claims, and queue reorder rules: these need separate fixtures and safety checks.
- New application code, schema, role policy, MFA policy, or dependencies. A discovered defect returns to a separate approved spec and plan.
- Changing Clerk consent metadata without the user's separate explicit acceptance and authorization if preflight finds a gap.
- Committing or pushing the branch.

## Acceptance criteria

- AC1: WHEN the trial begins, THE SYSTEM SHALL verify the intended staging project with certificate- and hostname-validated database access and record a read-only baseline.
- AC2: WHEN each disposable Doctor or Secretary identity is considered for linking, THE SYSTEM SHALL verify exact identity, verified email, current Terms acceptance, and authenticator readiness before any staging write for that identity.
- AC3: WHEN the two fictional personnel records are created, THE SYSTEM SHALL link only the confirmed existing Clerk identities without issuing invitations, and assign the Secretary to the staging Doctor.
- AC4: WHEN each personnel user signs in with authenticator MFA, THE SYSTEM SHALL open that role's dashboard and a protected read for that role.
- AC5: WHEN the Doctor prepares the fictional future booking window, THE SYSTEM SHALL offer a future by-appointment slot to the staging Patient.
- AC6: WHEN the staging Patient requests that slot, THE SYSTEM SHALL record one pending appointment without a queue entry.
- AC7: WHEN the assigned Secretary approves that request, THE SYSTEM SHALL show it confirmed and still outside today's queue.
- AC8: WHEN OPD Staff registers two distinct fictional first-time walk-ins for today's clinic, THE SYSTEM SHALL assign the first two queue positions without a Clerk invitation or deliverable contact.
- AC9: WHEN the Secretary registers the existing staging Patient as today's walk-in, THE SYSTEM SHALL show that Patient third on the Secretary board and the Patient queue view.
- AC10: WHEN the third-place event is evaluated, THE SYSTEM SHALL leave no pending SMS, shall not deliver SMS, and shall not create duplicate event keys.
- AC11: WHILE the staging app runs, THE SYSTEM SHALL keep external messaging, payments, and document Storage delivery inactive.
- AC12: WHEN the trial ends, THE SYSTEM SHALL retain only the intentional fictional staging fixtures, record aggregate before/after evidence, and show no trial-caused local source-database change within the checked counts.
- AC13: WHEN the trial ends, THE SYSTEM SHALL stop its temporary local processes and record results without exposing secrets or account identifiers.
- AC14: IF the target, TLS, identity, consent, MFA, data baseline, or delivery-isolation check fails, THEN THE SYSTEM SHALL stop further writes and record the non-secret reason before any retry.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Exact Clerk identity linkage, personnel MFA, verified database TLS, no active external delivery credentials. | Read-only preflight, app configuration inventory, protected reads. |
| Privacy | Fictional profiles and non-deliverable contacts only; no local or production clinical data copied. | Aggregate staging/local before and after counts and fixture labels. |
| Accessibility | No interface changes are planned; record any observed blocker in the existing role flows. | Manual screen walkthrough notes. |
| Performance | One Doctor, one Secretary, one future request, and three walk-ins only; no load claim. | Explicit fixture counts in trial report. |
| Observability | Record status transitions, queue order, outbox status/key count, and audit effects without sensitive values. | Trial report and independent review. |
| Rollback | Stop on mismatch and inspect partial writes before retry; retain approved fictional fixtures rather than resetting staging. | Failure state and exact aggregate counts. |

## Follow-ups

- Test appointment check-in, queue progression, priority ordering, cancellation, and billing in separate approved trials.
- Test real SMS delivery only with an approved sender, a controlled recipient, and an empty or reviewed outbox.
- Verify production migration tooling, private document authorization, and deployment before cutover.

## Change log

- 2026-10-12: Stage 1 scope approved for retained fictional Doctor, Secretary, appointment, and queue fixtures in isolated staging.
