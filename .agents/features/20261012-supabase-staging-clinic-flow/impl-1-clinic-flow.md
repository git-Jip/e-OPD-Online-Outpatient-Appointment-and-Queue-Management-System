---
artifact: implementation
schema: 1
feature: 20261012-supabase-staging-clinic-flow
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Supabase staging clinic flow

- Plan: `plan-1-clinic-flow.md`
- Part: complete Stage 1 trial, awaiting independent review
- Date: 2026-10-12
- Spec revision: 1

## Current state

The approved fictional Doctor and assigned Doctor Secretary records were created and linked to the two exact preverified disposable Clerk identities without invitations. Both role dashboards and protected profiles opened. The Doctor created one appointment-only window for October 15, 2026, 10:00-10:30; the existing fictional staging Patient submitted one request, which the assigned Secretary approved. Read-only staging queries confirmed one `CONFIRMED` `ONLINE` appointment and no queue entry for it.

OPD Staff created two distinct fictional first-time walk-ins for the staging Doctor; the assigned Secretary registered the existing staging Patient as third. Both the Secretary board and the Patient's own queue view showed position 3 with two people ahead. The single third-place SMS record was `FAILED` because the fictional contact is non-deliverable; it has no send attempt or provider message, and the outbox has zero pending or processing SMS. The temporary local app was stopped after the trial. The intentional fictional staging fixtures remain for later tests.

## Files changed

| File | Change |
| --- | --- |
| `impl-1-clinic-flow.md` | Records the completed trial, exact checks, limits, and retained fixtures. |
| `.agents/state/tasks.md` | Tracks the independent review handoff. |

The feature spec, design, plan, checklist, and prompts were prepared during the approved planning step. Existing unrelated Supabase documentation edits were preserved. No product code, schema, migration, `.env`, or tracked secret was changed.

## Preflight and identity evidence

- The fixed Supabase staging reference was `cvztirltawmexeaymcht`. A downloaded Supabase Root 2021 certificate matched the previously recorded SHA-256 fingerprint `700723581420DD1AC98FD7E9AC529F0EF210EADCAF87FC868A3AD7D114C2F3B7`. The PostgreSQL socket was encrypted, certificate-authorized, and hostname-matched; the runtime PrismaPg adapter also read the expected user count.
- Read-only staging baseline: 42 migrations, 5 roles, 11 permissions, 3 Users, 1 Patient, 1 Administrator, 1 OPD Staff, 0 Doctors, 0 Secretaries, 0 schedules, 0 appointments, 0 queue entries, 0 payments, 0 SMS notifications, and 0 pending SMS. The staging Patient contact was classified non-deliverable.
- Local source baseline: 41 Users, 19 Patients, 46 Appointments, 293 Notifications, 8 Doctors, and 6 Doctor Secretaries. Both intended personnel had exact local Clerk ID and verified email matches, current Clerk legal acceptance, and authenticator enrollment. The user separately reviewed and authorized recording current Terms and Privacy acceptance on both shared development Clerk identities; readback confirmed it before hosted writes. No local e-OPD row was copied.
- The launcher passed only the fixed staging database target and selected Clerk development keys. PhilSMS, SMTP, PayMongo, and Supabase service-role credentials were absent; document Storage was local. API `/api/health` returned `ok`; client `/login` returned HTTP 200.

## Hosted actions and manual observations

1. Administrator User Management created one fictional active Doctor with a non-deliverable contact and staging-only license. Its success message said the personnel account was linked to an existing Clerk account. The active Doctor row appeared once; no invitation result was reported.
2. Administrator User Management created one fictional active Doctor Secretary with a non-deliverable contact and assigned it to the staged Doctor. The same linked-account success message appeared and the Secretary row appeared once.
3. The user privately signed in as Doctor. `/doctor/dashboard` and protected `/doctor/profile` loaded the staged profile; it showed accepting appointments. The Doctor created one active Thursday appointment-only window effective only on October 15, 2026, from 10:00 to 10:30. The schedule page showed the saved window.
4. The user privately signed in as Doctor Secretary. `/secretary/dashboard` and protected `/secretary/profile` loaded; the profile named the staged Doctor as assigned. The dashboard initially showed zero appointment requests and an idle queue.
5. The user privately signed in as the existing staging Patient. The Doctor directory showed the staged Doctor as accepting appointments. The October 15 10:00 slot became selectable. One request with an explicitly fictional reason was submitted. `/patient/appointments` showed exactly one active request, status PENDING, for 10:00-10:30. `/patient/dashboard` showed the future request and “You are not in a live queue.”
6. The user privately signed in again as the assigned Doctor Secretary. The appointment request appeared once. The Secretary approved it once; the app said the Patient must check in before receiving a queue number. The pending list became empty. A read-only staging query showed the sole appointment as `CONFIRMED`, source `ONLINE`, October 15, 10:00-10:30. Aggregate readback showed 1 appointment, 0 queue entries, 0 SMS rows, 0 pending SMS, and 0 processing SMS.
7. The user privately signed in as OPD Staff. The first sign-in reached a generic app connection error; one retry succeeded and opened `/staff/dashboard`. Staff registered `Demo QueueOne` and `Demo QueueTwo` as distinct first-time fictional Patients with separate non-deliverable contacts, no invitation email, no priority claim, and same-day walk-in slots. The registration screens issued queue numbers 1 and 2. `/staff/appointments` displayed both as `IN QUEUE`, waiting, with the expected Doctor and slot times. The optional new-record account handoff was unavailable; the visits and queue entries persisted, and no invitation was requested.
8. The assigned Secretary signed in privately again. Before the third registration, the Secretary queue board showed positions 1 and 2, both waiting, and a read-only staging query showed 3 appointments, 2 queue entries, and zero SMS rows. The Secretary searched for and selected the existing `Demo Staging Patient` record, whose contact ended in `0000`, and submitted one same-day walk-in with no priority claim. The registration screen issued queue number 3. The refreshed Secretary board showed the three fictional Patients in positions 1, 2, and 3, all waiting; the future by-appointment request remained outside this board.
9. The staging Patient signed in privately again. `/patient/dashboard` showed queue number 3 and two people ahead; `/patient/queue` showed the same position, waiting status, two people ahead, and the staged Doctor. The Patient signed out afterward.

Personnel protected reads are backed by the app's required MFA middleware, and both identities had authenticator enrollment. The private authenticator challenge itself was not recorded in this report.

The Secretary dashboard briefly labeled queue number 2 as “Next up” while the contemporaneous Secretary queue board correctly labeled number 1 as “Next up.” The dashboard finds the first waiting item in its appointment list, while the board uses queue order. This is a separate operational UI defect; no application code was changed under this trial's approved scope.

## Final read-only data checks

| Area | Initial staging | Final staging | Evidence |
| --- | ---: | ---: | --- |
| Users | 3 | 7 | Two linked personnel and two fictional first-time Patients. |
| Patients | 1 | 3 | Existing staging Patient plus `Demo QueueOne` and `Demo QueueTwo`. |
| Doctors / Doctor Secretaries | 0 / 0 | 1 / 1 | The fictional assigned pair. |
| Doctor schedules | 0 | 1 | October 15 appointment-only window. |
| Appointments / queue entries | 0 / 0 | 4 / 3 | One future `ONLINE CONFIRMED`; three same-day `WALK_IN IN_QUEUE`. |
| Payments | 0 | 0 | No payment flow used. |
| SMS rows | 0 | 1 | One `QUEUE_UPDATE` for queue number 3, `FAILED`, attempt count 0, no send time or provider message. |
| Pending or processing SMS | 0 | 0 | No later delivery candidate. |

The SMS outbox has one row and one distinct event key; it is a queue-near key for queue number 3. All three staged Patient contacts were classified non-deliverable by a read-only format check. In-app notifications ended at 5 sent rows; the SMS row was the sole failed row. Aggregate audit readback showed two OPD Staff walk-in registration records and one Secretary walk-in registration record. The personnel screens reported linked existing Clerk accounts, and both OPD Staff invitation email fields were blank; independent Clerk email-delivery evidence was not collected.

Local source counts before and after the trial were identical: 41 Users, 19 Patients, 46 Appointments, 293 Notifications, 8 Doctors, and 6 Doctor Secretaries. Aggregate equality does not prove every local row remained byte-for-byte unchanged, but this trial made no local app write.

## Checks actually run

| Check | Result |
| --- | --- |
| `git status --short --branch` before edits | `SupabaseMigration`; only expected feature/state edits plus pre-existing Supabase docs. |
| Fixed-target TLS, hostname, adapter, and baseline preflight | Pass; no hosted write before all checks passed. |
| `npm run lint` | Pass, exit 0. |
| `npm run build` | Pass, exit 0; large-chunk warning. |
| `npm run db:validate` with a non-connecting dummy URL | Pass, exit 0. |
| `npm --prefix server run test:queue-order` | Pass, exit 0. |
| `npm --prefix server run test:appointment-intervals` | Pass, exit 0. |
| First `test:sms-unit` attempt | Fail, exit 1: required `DATABASE_URL` and `JWT_SECRET` absent from the shell; no database write. |
| `test:sms-unit` with dummy URL and test-only JWT secret | Pass, exit 0. |
| Staging read-only SQL after the trial | Pass: final counts, appointment states, SMS status/key uniqueness, and non-deliverable Patient contacts as above. |
| Local source read-only aggregate replay | Pass: six checked counts matched the preflight baseline. |
| Temporary local process shutdown | Pass: ports 4001, 5175, and 64003 no longer accepted connections. |
| `git diff --check` | Pass, exit 0; Git printed LF/CRLF conversion warnings for the task index and pre-existing Supabase docs. |
| `scripts/sdd-doctor.ps1 -Feature 20261012-supabase-staging-clinic-flow -AllowProjectTemplate` | Pass, exit 0; 0 failures, 0 warnings. |
| `scripts/sync-skills.ps1 -CheckOnly` | Pass, exit 0; skill index matched. |
| Feature and task-index secret-pattern scan | No credential or account value found; only generic environment variable names in prose. |

Broad integration and browser suites were not run because they create unrelated fixtures and must not target hosted staging.

## Review handoff and limits

- The local trial processes and temporary helper files were stopped and removed. The browser is signed out. A command-line deletion attempt was automatically rejected; the exact known temporary files were then removed using file patches. No staging fixture was deleted.
- The independent reviewer verdict remains to complete the review gate.
- The Secretary dashboard “Next up” mismatch and the one-time OPD Staff sign-in error need separate diagnosis before a production trial. The optional new-record account handoff was unavailable under the isolated configuration.
- No live message, invitation, payment, document delivery, production data transfer, commit, or push was performed. Do not repeat any hosted mutation without checking the retained records first.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0, pending independent review.
- Automated acceptance coverage: not measured.
- Escaped defects: unknown.
