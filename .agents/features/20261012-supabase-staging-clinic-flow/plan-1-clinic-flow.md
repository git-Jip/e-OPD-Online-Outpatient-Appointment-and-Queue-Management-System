---
artifact: plan
schema: 1
feature: 20261012-supabase-staging-clinic-flow
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Doctor, Secretary, appointment, and queue staging trial

- Feature: `.agents/features/20261012-supabase-staging-clinic-flow/spec.md`
- Spec: AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, AC9, AC10, AC11, AC12, AC13, AC14
- Implements decisions: D1-D7
- Spec revision: 1
- Depends on: reviewed Patient and Administrator/OPD Staff staging trials
- Status: plan-approved
- Estimate: no application-code or schema diff; one operational report and independent review
- Design: design.md

## Goal

Prove one isolated, fictional clinic flow on Supabase staging: Doctor and Secretary sign-in with MFA, a future Patient appointment approved by that Secretary, and three same-day walk-ins with the existing staging Patient third. No external delivery or local-data transfer occurs.

## Evidence (checked in the repository)

- server/src/services/adminService.js:341-478: User Management creates personnel, requires an active assigned Doctor for Secretary, and either links a verified Clerk account or sends an invitation.
- server/src/common/validators/adminSchemas.js:26-75: required Doctor and Secretary profile fields and contact format.
- server/src/middleware/auth.js:71-112: protected personnel access requires the linked Clerk identity and MFA.
- server/src/common/validators/doctorModuleSchemas.js:57-84: Doctor schedule requires day, time window, APPOINTMENT booking method, slot duration, capacity, and effective dates.
- server/src/services/doctorModuleService.js:462-478: Doctor schedule creation; 938-1020: Secretary review changes a PENDING request; 2030-2059: Secretary walk-in requires an existing Patient and uses the assigned Doctor.
- server/src/routes/doctorModuleRoutes.js:62-63, 201-220: schedule, Secretary walk-in, and appointment review routes.
- server/src/services/appointmentService.js:127-167, 218-355: future Patient booking needs an active accepting Doctor and full slot; APPOINTMENT booking is initially PENDING with no queue entry.
- server/src/services/walkInService.js:213-292: today's walk-in transaction creates checked-in appointment and queue entry; dispatch is triggered after the transaction.
- server/src/common/validators/walkInSchemas.js:25-82: first-time contact format and visit fields; distinct non-deliverable numbers can satisfy the form.
- server/src/services/smsService.js:75-103, 152-180, 273-375: third-place SMS uses board order and a unique key; invalid contact creates FAILED, while disabled delivery leaves PENDING records untouched.
- .agents/features/20261012-supabase-staging-personnel-signin/review-1-personnel-signin.md: prior hosted personnel proof and known limits; current counts must be rechecked.

## Phases

### Phase 1: target, identity, and delivery preflight

- Run git status and inspect only task files. Preserve existing unrelated documentation edits. No product-code edit is planned.
- Read-only recheck the exact Supabase project reference, 42-migration state, roles, private bucket, and aggregate staging/local counts. Use the app's strict-TLS adapter and known CA/hostname checks. Stop if state differs from the expected one Patient, one Administrator, one OPD Staff, and no Doctor, Secretary, appointment, queue, payment, or pending SMS without an explained change.
- Verify the two disposable Clerk accounts privately by exact email/ID, verified email, current Terms and Privacy acceptance, and authenticator readiness. Compare with any candidate local role only to identify it; copy no local e-OPD row. If consent is missing, seek separate explicit acceptance and authorization before updating Clerk metadata.
- Prepare local branch server/client settings from selected values only. Use distinct ports; keep PhilSMS token/sender, SMTP, PayMongo, and Supabase service-role absent; use local document Storage. Confirm no secret reaches the client or tracked files.
- Preflight every staging Patient contact used in the clinic flow as non-deliverable and SMS pending count as zero. The staging Patient's contact remains separate from the user's port 5174 local profile edit.

### Phase 2: fictional Doctor and Secretary access

- Start the local branch app against verified staging; check health, API target, and disabled-service flags. Keep credentials, codes, and database password in the app or a private local prompt, never chat.
- Sign in as the already staged Administrator with MFA. In User Management, create one clearly fictional Doctor with unique license/contact data using the preverified existing Clerk identity. Confirm the result is linked, not invited. Check one Doctor row/profile and active accepting status before proceeding.
- Create one clearly fictional Secretary assigned to that Doctor with unique employee/contact data using the other preverified existing identity. Confirm linked, not invited, and exact Doctor association.
- Have the user sign in privately as Doctor and Secretary, complete authenticator MFA, and verify each dashboard plus one protected profile read. Stop on a role, MFA, or scope mismatch.

### Phase 3: future appointment approval

- Sign in as Doctor and create only one fictional future APPOINTMENT booking window that offers a complete slot. Choose a date/day and effective range that match the Doctor's schedule. Verify the window appears before booking.
- Sign in as the existing staging Patient and submit the future appointment once. Verify source/booking path, PENDING state, and no queue entry. Do not use a real reason for visit.
- Sign in as the assigned Secretary and approve only that request once. Verify CONFIRMED state, reviewer scope, and still no queue entry. In-app notifications may be created; SMS must not.

### Phase 4: today's walk-in queue and outbox

- Recheck hospital-local date, Doctor status, zero existing clinic queue entries for that Doctor/date, non-deliverable contacts, and zero pending SMS immediately before the first walk-in.
- Sign in as OPD Staff with MFA. Register two distinct, clearly fictional first-time Patients as walk-ins under the staged Doctor, each once, without an invitation email. Verify checked-in appointment and queue positions 1 and 2 after each. Do not issue connection codes.
- Sign in as the assigned Secretary with MFA. Search for and select the existing staging Patient; register one walk-in for today's date under the assigned Doctor. Verify queue position 3 on the Secretary board and the Patient's queue view.
- Read only the third-place SMS event count, unique event key, recipient validity classification, status, and all pending-SMS count. Require no send attempt, no duplicate key, and zero pending SMS. Do not enable delivery or clear records. If the event is unexpectedly PENDING, stop and record it as a failed safety check.

### Phase 5: record and independent review

- Compare final staging and local aggregate counts with baselines. Record exactly which fictional records were retained, appointment/queue status, in-app/audit effects, and any unexplained change. Confirm no invitation was sent via creation outcomes and a read-only invitation check if available.
- Stop only the temporary local trial processes, remove any transient secret-bearing helper, and check git status/diff for accidental secrets.
- Write impl-1-clinic-flow.md with actual non-secret command results, role/UI observations, failures/skips, counts, and the exact current state. Obtain an independent reviewer verdict in review-1-clinic-flow.md without repeating hosted writes.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Staging/local/Clerk preflight and isolated settings | AC1, AC2, AC11, AC14 | Strict-TLS read, aggregate baseline, exact private identity/consent/MFA check, disabled-service inventory. |
| T1.2 | T1.1 | Administrator User Management and role sign-ins | AC3, AC4 | One linked Doctor, one linked assigned Secretary, no invitation, MFA dashboards and protected reads. |
| T1.3 | T1.2 | Doctor schedule and Patient/Secretary appointment flow | AC5, AC6, AC7 | Offered future slot, PENDING then CONFIRMED appointment, no queue entry. |
| T1.4 | T1.3 | Staff/Secretary walk-ins and queue/outbox | AC8, AC9, AC10 | Three one-time registrations, board and Patient order, SMS status/key and pending count. |
| T1.5 | T1.4 | Final aggregates, process cleanup, report | AC12, AC13 | Staging/local counts, retained labels, process stop, Git diff check, independent review. |

## Tests

- Target and TLS -> read-only query with runtime adapter and certificate/hostname validation.
- Identity, consent, and MFA -> private Clerk checks and signed-in protected reads.
- Booking and queue -> existing UI and scoped API status readbacks after each mutation.
- SMS safety -> read-only outbox status/key/count plus environment inventory; no live send.
- Local preservation -> before/after aggregate counts. This cannot prove every local row is unchanged, so record that limit.
- Broad integration or browser suites must not point at hosted staging; they would create unrelated fixtures. Local safe checks may run with a dummy database URL.

## Out of scope

- Live SMS, invitation emails, payments, and remote document operations.
- Production database, cloud deployment, cutover, or local operational data copying.
- Appointment check-in, consultation, billing, cancellation, priority claims, queue reorder changes, or real-world clinical data.
- New application code, schema, role/MFA policy, dependency, or Clerk consent change without separate authorization.
- Commit and push.

## Acceptance

- Spec: AC1-AC14 each map to exactly one task and named read-only or manual proof.
- Technical: no application-code/schema change; no tracked secret; only the approved fictional hosted writes; no duplicate submission.
- Operational: all external delivery remains disabled and SMS pending count is zero at the end; failed checks stop further writes.

## Verification

- Commands: git status --short, git diff --check, npm run lint, npm run build, npm run db:validate using a non-connecting dummy URL, and focused read-only staging/local aggregate queries. Record actual exit codes; skips are not passes.
- Manual: four private role sessions as needed (Administrator, Doctor, Patient, Secretary, OPD Staff), schedule offer, approval, three walk-ins, both queue views, invitation/outbox checks.
- Review: a separate reviewer compares the spec, plan, actual diff, safe command results, and recorded hosted evidence. Hosted queries may be repeated read-only if access permits.

## Expert skills to apply

- migration: map all writers, preserve local source, inspect partial hosted writes before retries, and keep recovery explicit.
- verify-and-stop: collect only the evidence needed for AC1-AC14 and stop after the bounded trial.

## Risks and stop points

- Wrong project, unverifiable TLS, or unexpected baseline -> stop before startup or hosted write.
- Ambiguous identity, email verification, consent, or MFA -> stop before that account's write; do not infer or bypass.
- Creation would send an invitation -> stop before submit; if the result unexpectedly says invited, stop and inspect without retry.
- Deliverable staging contact, active PhilSMS, or pending SMS -> stop before queue mutation; never silently drain or delete outbox rows.
- A mutation times out or appears partial -> read exact state before retry; no duplicate submit.
- An application defect requires code/schema/policy change -> return to a separate approved spec/plan.
