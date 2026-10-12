---
artifact: plan
schema: 1
feature: 20261012-secretary-next-up-staging-sms
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: correct next-up highlight, then prove one staging SMS

- Feature: `.agents/features/20261012-secretary-next-up-staging-sms/spec.md`
- Spec: AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, AC9, AC10, AC11
- Implements decisions: D1-D8
- Spec revision: 1
- Depends on: reviewed `20261012-supabase-staging-clinic-flow` trial and retained fictional fixtures
- Status: plan-approved
- Estimate: about 80 lines of application/test diff, one operational report; split point: stop before hosted preflight if focused code checks fail
- Design: `design.md`

## Goal

The Secretary dashboard and queue board name the same next waiting patient. A single new fictional staging queue event tests application outbox, PhilSMS delivery, and the user's Globe handset. The temporary deliverable Patient profile contact is removed after the trial, while restricted delivery records remain.

## Evidence (checked in the repository)

- `client/src/pages/doctor-secretary/SecretaryDashboard.jsx:104-107,178-182`: dashboard selects the first `WAITING` appointment from response order and prefers `SERVING` in its label.
- `client/src/pages/doctor-secretary/SecretaryQueuePage.jsx:254-267,288-291`: board sorts by `queue.boardPosition`, then `queueNumber`, before finding the first waiting entry.
- `server/src/services/doctorModuleService.js:877-891,905-932`: today's API list is created-at descending but carries canonical board position; `:1315-1494` allows `WAITING` to `SKIPPED` and reevaluates third-place SMS in the same transaction.
- `server/src/services/smsService.js:75-103,110-180,345-378`: invalid contact creates `FAILED`, active board position 3 creates a unique per-queue key, and configured dispatch processes pending rows.
- `server/src/common/validators/walkInSchemas.js:25-82`: first-time walk-in form accepts a contact number and today's visit.
- `server/prisma/schema.prisma:346-369,748-766,965-980`: Patient contact and normalized contact are paired fields; SMS records retain recipient and key; AuditTrail supports a nullable actor.
- `.agents/features/20261012-supabase-staging-clinic-flow/impl-1-clinic-flow.md:40-70`: prior staging fixture labels, counts, and one failed SMS; all must be rechecked before this trial.
- `docs/proposed-project.md:93-95`: only the third-place and doctor-cancellation events are supported; delivery requires an approved sender, credits, and valid number.

## Phases

### Phase 1: fix and regression proof before hosted writes

- Run `git status`; preserve the pre-existing Supabase documents and prior clinic-flow artifacts. Stop if either intended product-code file has unrelated edits.
- Add a small pure selector in `client/src/utils/secretaryQueueSummary.js` that filters queued appointments, orders them by `boardPosition` with `queueNumber` tie-break (missing position last), and returns serving and first waiting entries. Use it from the Secretary dashboard without changing queue counts or serving precedence. Leave the already correct board page and canonical server ordering untouched.
- Add a focused Node regression test with appointments returned in reverse board order, a serving case, and an absent-position completed entry. Run this test, lint, and build. If any fail, stop before staging access.

### Phase 2: read-only staging and provider preflight

- Reconfirm branch, fixed Supabase project, strict certificate/hostname TLS, migration status, four existing appointments/three queue entries, original queue order, one earlier `FAILED` SMS, and zero `PENDING` or `PROCESSING` SMS. Recheck local source aggregate counts, hospital-local date, open clinic session, role scopes, and all existing contacts as non-deliverable.
- Verify privately that the user controls the Globe number to enter on the new fictional record; do not request it in chat. Check the configured PhilSMS account's exact approved sender ID and enough remaining credits for this message; inspect all outbox recipients and stop if any other deliverable target is pending or processing. Do not enable PhilSMS yet.
- Start the local branch client/server against only staging, with PhilSMS, SMTP, PayMongo, and remote Storage disabled. Verify app health and protected Secretary dashboard/board agreement for queue #1 before any queue mutation. User signs in to disposable staff roles privately with authenticator MFA.

### Phase 3: make one fresh eligible event and deliver

- OPD Staff registers one clearly fictional first-time Patient walk-in for the staged Doctor on the same clinic date, with the user's controlled Globe contact entered only in the app, no invitation, and no priority claim. Confirm the exact new record is queue #4 and fourth on the active board; verify no new SMS event for it. Do not submit again on an uncertain result.
- Stop the no-SMS server. Recheck exact staging target/TLS, all four queue entries, the new Patient's normalized contact privately, the old failed event unchanged, zero pending/processing SMS, and PhilSMS sender/credits. Start only the staging server with selected PhilSMS token/sender in private runtime state; keep other external services off. Confirm no unexpected dispatch before the queue action.
- Assigned Secretary skips only fictional `Demo QueueOne` (#1) once through the protected queue UI. Recheck that the new entry is third, that one unique `sms:queue-near` key was created for its queue ID, and that the earlier failed event was not retried or altered. Observe outbox attempt/result and PhilSMS record; ask the user for private yes/no handset confirmation. Record a failure or unknown honestly rather than repeating the skip or sending directly.

### Phase 4: cleanup, checks, and independent review

- Stop SMS-enabled local processes. Conditionally replace only the new fictional Patient's contact and normalized contact with a distinct non-deliverable test value in one staging transaction; write a non-sensitive audit action. This is a direct hosted write because the staff UI has no counter-contact edit. Verify one affected row, invalid SMS normalization, and zero pending/processing SMS. Retain the outbox/provider records containing the controlled number as approved.
- Compare staged and local aggregate counts with baseline, list only fictional fixture labels and non-secret statuses, inspect `git diff --check`/secret-pattern scan, remove temporary launch helpers, and verify ports stopped.
- Write `impl-1-dashboard-and-sms.md` with actual command outputs, UI/provider/handset evidence, failures, partial writes, and cleanup state. Request an independent review in `review-1-dashboard-and-sms.md`; the reviewer must not repeat hosted writes or live SMS.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Dashboard selector and focused test | AC1, AC2 | Reverse-response-order and serving test, lint/build, signed-in dashboard/board comparison. |
| T1.2 | T1.1 | Staging/provider preflight and retry protocol | AC3, AC4, AC11 | Fixed-target TLS, exact queue/outbox/recipient checks, sender approval/credits, recorded stop decisions. |
| T1.3 | T1.2 | Fictional fourth walk-in | AC5 | One UI registration, fourth board position, no new event for that entry. |
| T1.4 | T1.3 | Secretary skip and SMS readbacks | AC6, AC7, AC8 | Queue position, unique key/count, old failed row comparison, outbox/provider state, handset answer. |
| T1.5 | T1.4 | Conditional contact replacement and final report | AC9, AC10 | One-row transaction, non-deliverable readback, zero pending/processing, source/staging counts, stopped processes. |

## Tests

- Pure selector -> focused Node test for response order differing from board order, serving precedence, and finished entry with no board position.
- Real UI -> compare Secretary dashboard's next-up label with Secretary board before hosted mutations; repeat after the one skip if possible.
- SMS -> one application-generated staging event, outbox uniqueness, provider record, and handset yes/no; these are distinct outcomes.
- Safety -> strict-TLS target and provider/recipient/outbox preflight; conditional contact cleanup with exact one-row result.

## Out of scope

- Doctor-cancellation SMS, repeat sends, broader queue changes or priority rules.
- Schema, auth, role, server SMS retry/deduplication, and canonical queue-order changes.
- Production deployment/migration, local clinical-data copying, invitations, email, payments, remote documents.
- Commit or push.

## Acceptance

- Spec: AC1-AC11 each map to one task and named test or manual evidence.
- Technical: no new dependency, schema or queue-order change; no secret or full number in project artifacts; code diff stays focused.
- Operational: at most one new intended external SMS event, complete post-test contact cleanup, and zero pending/processing SMS before shutdown.

## Verification

- Commands: `git status --short --branch`, `node --test tests/unit/secretary-queue-summary.test.js`, `npm run lint`, `npm run build`, `npm run db:validate` with a non-connecting dummy URL, `npm --prefix server run test:queue-order`, `npm --prefix server run test:sms-unit` with dummy URL/test-only JWT, `git diff --check`, `pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Feature 20261012-secretary-next-up-staging-sms -AllowProjectTemplate`, and `pwsh -NoProfile -File scripts/sync-skills.ps1 -CheckOnly`. Record actual results.
- `npm run test` and `npm run test:e2e` require a separate disposable local database/browser setup and must never target hosted staging; run if safely configured, otherwise record the exact skip and reason, not a pass.
- Manual: private Staff and Secretary sign-ins, dashboard/board comparison, one walk-in, one skip, outbox/provider/handset checks, and read-only final state.

## Expert skills to apply

- `surgical-patch`: keep the dashboard correction narrow and prove the observed regression.
- `migration`: protect staging/local boundaries, inspect partial writes before retry, and verify contact replacement.
- `verify-and-stop`: gather only the evidence needed for one live event and stop after the result is known.

## Risks and stop points

- Unapproved sender, low credit, target/TLS mismatch, stale clinic date, different queue order, unknown deliverable recipient, or old pending SMS -> stop without enabling PhilSMS or advancing queue.
- New walk-in creates a third-place event unexpectedly -> keep PhilSMS off, inspect state, and stop.
- Skip result is uncertain -> inspect queue/outbox/provider before any retry; do not repeat an action to force delivery.
- Contact cleanup affects other than exactly one record or leaves a deliverable number -> stop SMS-enabled processes and report incomplete cleanup immediately.
- Provider says delivered but handset says no -> report provider delivery only, not end-to-end success.
