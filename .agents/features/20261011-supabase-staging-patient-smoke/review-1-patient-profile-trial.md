---
artifact: review
schema: 1
feature: 20261011-supabase-staging-patient-smoke
revision: 1
status: pass
risk: high-risk
---

# Review 1: Patient profile trial on Supabase staging

- Plan: `plan-1-patient-profile-trial.md`
- Spec: `spec.md` revision 1
- Reviewer: independent reviewer agent `/root/review_patient_staging_trial`
- Independent from implementation: yes; this reviewer made no trial, Clerk, staging, local database, or implementation-report change
- Baseline: `2d71a83f94aee089e3c7f265ad014a57c1162e97`
- Diff scope: uncommitted `spec.md`, `plan-1-patient-profile-trial.md`, `design.md`, `checklist.md`, `prompts.md`, `impl-1-patient-profile-trial.md`, and this review in the Patient smoke feature; the Patient smoke line in `.agents/state/tasks.md`. The separate staging-rehearsal feature, `docs/SUPABASE_MIGRATION_SCOPE.md`, and `docs/SUPABASE_READINESS.md` were pre-existing concurrent scope, not this trial's application-code changes.
- Expert skills: `sdd-review`, `verify-and-stop`; `document-module` did not apply because no role/module documentation was created or verified.

## Round 1 (2026-10-11)

- Scope reviewed: all of Plan 1, spec decisions D1-D6, AC1-AC6, the real tracked diff and every untracked Patient smoke artifact
- Verdict: **pass**

### Checks run by the reviewer

| Command/check | Result |
| --- | --- |
| `git status --short --branch`, `git rev-parse HEAD`, `git diff`, and direct reads of untracked files | Baseline above; only SDD and documentation paths changed. No application code, Prisma schema/migration, tracked credential, or `.env` file in the trial worktree. |
| `git diff --check` | Exit 0. Git reported LF-to-CRLF warnings for the already modified `tasks.md` and readiness document. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; known >500 kB bundle warning. |
| `npm run db:validate` with a dummy, non-connecting `DATABASE_URL` | Exit 0; Prisma schema valid. The dummy URL was used because this worktree has no `.env`. |
| Focused repository and artifact review | Registration requires verified email and Clerk `legalAcceptedAt` (`server/src/services/authService.js:77-93,317-415`); the Patient profile PUT uses the role reverification gate (`server/src/routes/patientRoutes.js:55-66`, `server/src/middleware/auth.js:134-147`); runtime Prisma takes the server `DATABASE_URL` (`server/src/config/prisma.js:5`). |

`npm run test`, `npm run test:e2e`, and `npm run check` were not run. They start broader integration/browser flows or app instances and are outside this one-profile hosted trial. No hosted write, Clerk update, profile save, migration, deployment, commit, or push was repeated. A read-only browser inventory attempt timed out, so this reviewer did not independently query Supabase or Clerk.

### Acceptance

| Criterion | Result | Evidence and limit |
| --- | --- | --- |
| AC1 | Met from recorded operational evidence and repository review | The fixed pooler username contains project ref `cvztirltawmexeaymcht`; only the password came from the private form. The URL used `sslmode=verify-full` with the recorded CA fingerprint. The preflight reported encrypted and authorized TLS, hostname match, and a `PrismaPg` count through the same URL before startup (`impl-1-patient-profile-trial.md:59-60`). Worktree inspection found no `.env` file or credential-bearing diff. This reviewer did not replay the private connection. |
| AC2 | Met from recorded operational evidence and code | Health returned HTTP 200 on trial API port 4001; client used that API. The trial process cleared PhilSMS, SMTP, PayMongo, Supabase service-role, and PostgreSQL overrides, used local Storage, and logged disabled PhilSMS (`impl-1-patient-profile-trial.md:43-44,59,63`; `server/src/services/smsService.js:367-375`). Process settings were not independently recoverable after shutdown. |
| AC3 | Met from recorded operational evidence and code | Registration created one staging user and no profile; no local profile copy was part of the flow (`impl-1-patient-profile-trial.md:45,61`; `server/src/services/authService.js:396-415`). The Patient role assignment is explicit in the registration code. |
| AC4 | Met from recorded UI evidence and code | One fictional profile save succeeded and the same fields appeared after reload (`impl-1-patient-profile-trial.md:34,46`). The profile PUT has the `strict` Patient reverification gate, which the fresh sign-in satisfied (`server/src/routes/patientRoutes.js:61-65`, `server/src/middleware/auth.js:134-147`). A separate interactive challenge was not exercised. |
| AC5 | Met within the plan's aggregate-count proof | Final Supabase SQL returned 1 user, 1 profile, 0 appointments, 0 medical requests, 0 SMS notifications, 0 stored documents, and 0 audit rows (`impl-1-patient-profile-trial.md:47,61`). The local read-only query returned 41 users, 19 profiles, 46 appointments, and 292 notifications before and after, both exit 0 (`impl-1-patient-profile-trial.md:48,62`). These aggregates and process isolation support no local mutation by this trial; they are not a database-wide mutation audit. |
| AC6 | Met from the recorded stop and repair sequence | Missing Clerk consent produced HTTP 403 with zero staging users. The older local July consent was not copied. The user reviewed the September 17 documents, explicitly accepted, and authorized a fresh Clerk timestamp; `updateUser` and readback then succeeded before registration (`impl-1-patient-profile-trial.md:32-33,63`; `client/src/pages/legal/LegalPages.jsx:7`). The consent repair changed the shared disposable Clerk development identity, as disclosed in the report. |

### Traceability

| Task | Evidence | Result |
| --- | --- | --- |
| T1.1 | Fixed project ref, verified-TLS preflight, exact baseline SQL, disabled-service inventory, consent stop (`impl-1-patient-profile-trial.md:32-33,59-60`) | Met, historical preflight not replayed |
| T1.2 | Trial API health 200, client target, cleared integrations, shutdown (`impl-1-patient-profile-trial.md:43-44,63`) | Met, historical process settings not replayed |
| T1.3 | Registration UI and staged 0-to-1 user count (`impl-1-patient-profile-trial.md:45,61`) | Met, hosted count not replayed |
| T1.4 | One protected PUT, success toast, reload/readback (`impl-1-patient-profile-trial.md:34,46`) | Met, interactive challenge unverified |
| T1.5 | Final staging SQL, local before/after query, empty bucket, Git status (`impl-1-patient-profile-trial.md:40,47-48,61-62`) | Met within aggregate proof |

### Findings

No blocker, major, or minor finding. The consent repair followed the plan's stop-and-user-decision path and used a fresh acceptance rather than the stale local timestamp. The project reference came from a fixed URL component, not a separate SQL assertion; the successful adapter count, staging pre-state, and final SQL Editor result corroborate the target without proving it through an independently repeated connection.

### Scope and remaining limits

- No application-code, schema, or migration change was in this trial. No Prisma migration was needed because persisted field definitions did not change.
- The hosted TLS handshake, service environment, Clerk readback, UI reload, and exact counts are documented by the implementing session; this reviewer could not independently replay them after the temporary helper and credentials were removed.
- Full certificate validation for the **Prisma migration CLI** on the Windows Session pooler remains unverified and must be resolved before production migration. This review approves only the local runtime Patient smoke trial, not production cutover, document authorization, delivery integrations, load, or staff workflows.

### Next step

Plan 1 is approved. `/sdd-ship` may commit the reviewed paths only if the user explicitly requests a commit. No push or deployment is authorized by this review.
