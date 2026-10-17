---
artifact: implementation
schema: 1
feature: 20261012-supabase-staging-medical-documents
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: Protected document boundary proof

- Plan: `plan-2-protected-boundary-proof.md`
- Part: whole plan, follow-up to Review 1
- Date: 2026-10-12
- Spec revision: 2

## Summary

The three direct protected checks missing from Review 1 were observed in isolated Supabase staging. A distinct signed-in Patient received HTTP 404 when requesting the first Patient's released DEMO document. The owner received HTTP 404 when requesting the new DEMO document before release. The signed-in Doctor received HTTP 409 on one release attempt while the new request's bill was unpaid; a reload and final database query confirmed it remained prepared and unpaid. The temporary price rule ended inactive, and the local-only probe and trial listeners were removed.

## Files changed

| File | Change |
| --- | --- |
| `impl-2-protected-boundary-proof.md` | Record observed follow-up results, final state, and limits. |
| `.agents/state/tasks.md` | Hand Plan 2 to independent review. |

No application source, schema, migration, environment file, or secret remains changed for this plan. The temporary probe in `client/src/layouts/DashboardLayout.jsx` was limited to dev mode, the explicit local flag, and `127.0.0.1:5175`; it reused the normal authenticated client functions and Patient reverification hook. It displayed only status, content type, and whether attachment or redirect headers appeared. The probe was removed, and `git diff --exit-code -- client/src/layouts/DashboardLayout.jsx` returned 0. The DEMO PDF was a 626-byte, one-page file with no clinical content, made from the prior DEMO template with its version changed to D; its local SHA-256 was `5430C284CAB3DD6FB9013418B0350480F5233A75467D6434136D2C355B2C0893`.

## Review 1 findings and acceptance evidence

| Finding / criterion | Observed result |
| --- | --- |
| F1 / AC2 | Original signed-in `Demo Staging Patient` created exactly one follow-up medical-certificate request, `106f2906-6edb-4d1f-840e-641e3632a28d`, on the fictional 2026-10-15 appointment. Its purpose was `DEMO staging pre-release boundary check`; UI readback showed `PENDING` and PHP 1. The owner made one authenticated protected download request before approval/upload. It returned HTTP 404, JSON content type, no attachment/redirect header, and no document response. |
| F2 / AC5 | The assigned Secretary approved that request. The staged Doctor signed in with authenticator MFA and uploaded `DEMO-staging-medical-D.pdf` once. UI readback showed `READY_FOR_RELEASE`, `Document prepared`, and `UNPAID`; the ordinary Release control was unavailable. A separate authenticated protected release request was made exactly once and returned HTTP 409. Reloaded Doctor UI still showed `READY_FOR_RELEASE` and `UNPAID`. Final database readback agreed. No payment was posted. |
| F3 / AC8 | Distinct signed-in `Demo DocumentOther` requested the first Patient's already released DEMO request, `7fbf2a3b-22fd-4b8d-895c-d91e6bcbda12`, through the protected client API. It returned HTTP 404, JSON content type, no attachment/redirect header, and no document response. The account's own dashboard and profile identity were visible before the request. No 401 or reverification-only 403 was treated as ownership proof. |
| F4 / AC10 | Administrator UI reactivated only `DEMO staging medical certificate` (`REQUEST_MEDICAL_CERTIFICATE`, PHP 1) and then deactivated it. UI showed inactive at the end. Audit trail displayed both `SERVICE PRICE RULE UPDATED` events for this exact rule: inactive-to-active at 14:23:27 and active-to-inactive at 14:33:18 local time. Review of the trail showed no app-generated event for Plan 1's direct SQL deactivation; this limitation remains explicit. |
| AC1 / AC9 | Before writes, the fixed-target preflight verified project ref `cvztirltawmexeaymcht`, TLS chain and hostname, 42 migrations, private bucket, expected fictional role/profile/appointment fixtures, one existing released request/object, exact inactive rule, zero pending SMS, and private Storage read access. Trial API/client ran on ports 4001/5175 with PhilSMS, SMTP, and PayMongo credentials excluded. Final read-only SQL returned first request `RELEASED`, follow-up `READY_FOR_RELEASE`, follow-up payment `UNPAID`, rule active `false`, bucket public `false`, two Storage objects, and zero pending/processing SMS. Each stored `supabase://bucket/object` path normalized to exactly one object in the private bucket. Supabase Storage UI also showed one file in each DEMO request folder. |
| AC3, AC4, AC6, AC7 | Plan 1's assigned-Secretary path, PDF upload/replacement/removal, fully discounted PHP 0 settlement, released first document, and byte-matched owner download remain documented in `impl-1-document-trial.md`. Plan 2's final readback preserved the first request as `RELEASED` with one matching object and the second as prepared with one matching object. No Plan 1 mutation was repeated. |
| AC10 | The exact rule was inactive. Original and follow-up DEMO requests and their two private objects were retained as approved. The staged Administrator signed out. Trial listeners on 4001, 5175, and 64004 were stopped; a fresh listener check returned none. Local source counts matched the prior baseline: 41 Users, 19 Patients, 46 Appointments, 293 Notifications, 8 Doctors, and 6 Secretaries. |

## Deviations and observed issues

- No product fix was made. The earlier false upload-error toast (F5) did not recur on the follow-up PDF upload, but its cause is unresolved and remains a separately tracked product defect.
- The second Patient and Administrator each briefly reached `An unexpected error occurred` during Clerk-to-app account connection; one click of the app's `Try again` control opened the correct dashboard. This intermittent sign-in behavior remains unresolved. An attempted Doctor Secretary sign-in first opened the Doctor account; it was signed out, and the distinct Secretary account was used before approval. The original Patient sign-in likewise initially reopened the second Patient and was corrected before the new request.
- The first final SQL query used Prisma model name `PaymentRecord` instead of its mapped database table `Payment` and failed with `42P01`; a corrected SELECT passed. A subsequent direct path equality check yielded zero because the database intentionally stores `supabase://e-opd-medical-requests/` before the object name. Inspecting the two values and normalizing the documented prefix yielded one exact object per request. These read-only query mistakes caused no hosted mutation.
- Supabase's SQL editor showed a generic caution before some SELECT-only queries. The editor content was compared character-for-character with the intended SELECT before execution. No UPDATE, DELETE, or DDL query ran in this follow-up.
- A different-Doctor Secretary access check remains pending by approved D7 because no second disposable Doctor/Secretary pair was available.

## Checks actually run

| Command / check | Result |
| --- | --- |
| `git status --short --branch` | Branch `SupabaseMigration`. The feature folder and this feature's task line are in scope; two pre-existing dirty Supabase documentation files were preserved. |
| `git diff --exit-code -- client/src/layouts/DashboardLayout.jsx` | Exit 0; temporary probe removed, with no remaining product-source diff. |
| `git diff --check` | Exit 0; Git printed CRLF conversion warnings for already edited files. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB bundle-size warning. |
| `npm run db:validate` with a nonconnecting dummy URL | Exit 0; Prisma schema valid. |
| `scripts/sync-skills.ps1 -CheckOnly` | Exit 0; 11 skills indexed. |
| `scripts/sdd-doctor.ps1 -Feature 20261012-supabase-staging-medical-documents -AllowProjectTemplate` | Exit 0; zero failures, zero warnings. |
| Local source aggregate readback | Pass; all six counts matched the earlier staging-trial baseline. |
| Final staging SQL and Storage UI readback | Pass; exact statuses, two matched private objects, inactive rule, zero pending SMS. |
| Trial listener check | Pass; no listeners remained on 4001, 5175, or 64004. |
| Broad integration/E2E suites | Not run. They write fixtures and a separate disposable local database was not available; they were never aimed at hosted staging. No permanent product code changed. |

## Manual checks

- Done: distinct Patient direct denial; owner pre-release direct denial; assigned Secretary approval; Doctor MFA, one DEMO upload, one unpaid-release refusal and unchanged state; UI/audit rule cleanup; private object and request readbacks; disabled-message/outbox state; local source aggregate comparison; temporary-source and listener cleanup.
- Not done: second Doctor/Secretary cross-assignment denial (approved pending); root-cause fix for intermittent sign-in or Review 1's false upload-error toast (separate product work).

## Notes for the reviewer

- Review the real diff and Plan 1 plus Plan 2 evidence. Do not repeat hosted writes, document release, or live delivery. The final staging SELECT used the exact project and returned two DEMO request rows and one matching private object for each.
- The pending follow-up has a real private DEMO PDF but **must stay unpaid and unreleased** so its protected-boundary evidence is preserved. Its PHP 1 rule is inactive, and no real payment or external message was sent.
- Expert skills: `sdd-implement` workflow; `verify-and-stop` for the three direct outcomes; `migration` for fixed-target preservation and cleanup; `investigate-first` for sign-in and path-query diagnostics. The repository's `document-module` skill did not apply because no role/module documentation was edited.

## Outcome metrics

- Lead time: not measured.
- Spec changes after Plan 2 began: 0.
- Review rounds: Plan 1 had one changes-requested review; Plan 2 is awaiting independent review.
- Automated acceptance coverage: not measured; protected outcomes were checked manually against staging.
- Escaped defects: intermittent sign-in and the earlier false upload-error toast remain unresolved.
