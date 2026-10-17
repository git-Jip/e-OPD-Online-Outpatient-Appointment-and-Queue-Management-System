---
artifact: implementation
schema: 1
feature: 20261012-supabase-staging-medical-documents
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Private document staging trial

- Plan: `plan-1-document-trial.md`
- Part: whole plan, verification only
- Date: 2026-10-12
- Spec revision: 1

## Summary

The existing Patient, assigned Secretary, and Doctor completed one fictional medical-certificate request in the isolated Supabase staging project. The Doctor uploaded, replaced, removed, and finally released a DEMO PDF after the Secretary posted a fully discounted PHP 1 bill with PHP 0 received. The owning Patient downloaded the final PDF; its SHA-256 matched the uploaded file. A distinct second disposable Patient account has a fictional profile and an empty mailbox. The DEMO price rule was deactivated, and the temporary trial app was stopped. Direct API denial to the second Patient and an unpaid-release refusal remain unverified.

## Files changed

| File | Change |
| --- | --- |
| `impl-1-document-trial.md` | Record factual staging trial evidence and remaining checks. |
| `.agents/state/tasks.md` | Track this plan's implementation status. |

No application code, database schema, or migration changed. The trial used only the preapproved fictional staging fixtures and temporary local helper outside the repository. A schema migration was unnecessary because the existing tables and private Storage bucket supported this verification.

## Acceptance evidence

| AC | Observed result | State |
| --- | --- | --- |
| AC1 | Fixed staging ref `cvztirltawmexeaymcht`; TLS chain and hostname verified; 42 migrations; private `e-opd-medical-requests` bucket; service key read access; fictional appointment/role links; initial 0 requests, payments, price rules, objects, and pending SMS. Local client and API used staging with PhilSMS, SMTP, and PayMongo suppressed. | Pass |
| AC2 | One fictional Oct 15 appointment request was submitted by the owning Patient, then appeared for the assigned Secretary and Doctor. It was unavailable in the Patient mailbox before release. | Pass for UI; direct pre-release download was not attempted. |
| AC3 | Assigned Secretary approved the request. The Doctor signed in with MFA and passed upload reverification. | Pass |
| AC4 | PDF A upload produced one object; PDF B replacement left B only; removal left none and reset request metadata; final PDF C upload left one matching private object. Each state was read back before another mutation. | Pass |
| AC5 | The Doctor UI did not offer Release while the bill was unpaid, and the server's 409 payment gate was inspected. No direct authenticated unpaid release attempt was made. | Unverified direct refusal |
| AC6 | Bill readback: subtotal PHP 1.00, discount PHP 1.00, due PHP 0.00, paid PHP 0.00, `FULL_DISCOUNT`, `VERIFIED`, posted; provider and gateway fields null. | Pass |
| AC7 | Doctor released once. Owning Patient mailbox showed one released DEMO PDF. App download yielded 626 bytes with SHA-256 `f719689490aa3e6768711a4f53935886653a20812a0145e5c15b7c9f9e93a153`, matching final PDF C. | Pass |
| AC8 | A distinct second disposable Clerk Patient account registered through the normal sign-up flow with recorded verified email and Terms acceptance. Its fictional profile saved, its mailbox was empty, and a read-only ownership join returned zero for the released request. A direct authenticated API denial was not obtained. | Partial; direct API denial pending |
| AC9 | Final staging readback found the private bucket, 1 released request, 1 private object, and 0 pending/processing SMS. Service key stayed in temporary server memory; no messages or gateway payments were initiated. | Pass |
| AC10 | Released DEMO request retained. The exact temporary PHP 1 rule was deactivated and read back as `isActive=false`. Administrator signed out; the temporary API, Vite app, and password-helper listeners on ports 4001, 5175, and 64004 were stopped, with zero listeners remaining. Observed limitations are recorded here. | Pass |

## Deviations and observed issues

- The first PDF upload showed an unexpected-error toast even though the backend completed the write. Read-only request and Storage checks found exactly one prepared document, so the upload was not retried.
- The temporary DEMO price rule was deactivated by a targeted staging SQL update after Administrator sign-in stalled; one matching row was returned, and a separate read-back confirmed it inactive. This bypassed the application's normal audit path. The Administrator subsequently signed in and was signed out without a second rule update.
- Doctor and Patient sign-in synchronization showed intermittent error screens; retry led to their dashboards. This is a separate reliability issue, not proof of a failed document mutation.
- The first non-deliverable number chosen for the second fictional profile matched two existing fictional counter records. The profile form blocked that value; a unique non-deliverable number was then saved without claiming either record.
- A different-Doctor Secretary denial check remains out of scope because a second Doctor/Secretary pair is unavailable, as approved in D7.
- The project source of truth already describes this role split and private document flow; no project documentation or schema revision was needed.

## Checks actually run

| Command | Result |
| --- | --- |
| `git status --short --branch` | Pass; branch `SupabaseMigration`. Pre-existing unrelated edits to two Supabase documentation files preserved. |
| `git diff --check` | Pass (exit 0); Git printed CRLF conversion warnings for existing edited files. |
| `npm run lint` | Pass (exit 0). |
| `npm run build` | Pass (exit 0); existing >500 kB bundle warning. |
| `npm run db:validate` with a nonconnecting dummy URL | Pass (exit 0); schema valid. |
| `scripts/sync-skills.ps1 -CheckOnly` | Pass (exit 0); 11 skills indexed. |
| `scripts/sdd-doctor.ps1` | Fail (exit 1): 106 failures and 33 warnings across historical features; filtered output contained no finding for this document trial. No unrelated artifacts were edited. |
| `scripts/validate-artifacts.ps1` | Fail (exit 1): 12 invalid-status findings in other historical features; no finding for this document trial. |
| Local source aggregate readback | Pass: 41 Users, 19 Patients, 46 Appointments, 293 Notifications, 8 Doctors, 6 Secretaries, matching the prior staging-trial baseline. An initial read-only query used unmapped table names and failed; the corrected query passed. |
| Final staging cleanup readback | Pass: released request 1, private object 1, bucket public false, pending SMS 0, temporary price rule active false. |
| Temporary listener check | Pass: ports 4001, 5175, and 64004 had zero listeners after shutdown. |
| Broad integration/e2e | Not run against hosted staging because they would write unrelated fixtures. Focused tests against a separate disposable local database were not available in this trial. |

## Manual checks

- Done: assigned-role request path; private PDF lifecycle; PHP 0 bill; release; owner mailbox and byte-matched download; distinct second fictional Patient registration, empty mailbox, and ownership check; final rule, bucket, object, SMS, and listener checks.
- Unverified: authenticated unpaid-release refusal and second-Patient direct API denial. Independent review is pending.

## Notes for the reviewer

- Review the real diff and this trial's evidence without repeating hosted writes or live deliveries.
- Distinguish UI-only observations from direct API proof for AC2 and AC5. AC5 and AC8 are not fully proven; AC10 cleanup is complete. Do not infer API denial from an empty mailbox or code inspection.
- Expert skills applied: `verify-and-stop` (bounded proof), `migration` (fixed target, preservation, cleanup), `investigate-first` (sign-in and upload errors).

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: not measured; this is primarily a manual staging verification.
- Escaped defects: unknown.
