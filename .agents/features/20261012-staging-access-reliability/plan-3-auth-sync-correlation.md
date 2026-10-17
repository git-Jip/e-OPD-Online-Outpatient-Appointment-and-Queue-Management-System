---
artifact: plan
schema: 1
feature: 20261012-staging-access-reliability
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 3: Attribute the intermittent Clerk sync failure

- Feature: `.agents/features/20261012-staging-access-reliability/spec.md`
- Implements decisions: D3 and D6; continues the unresolved sign-in branch of conditional AC7.
- Spec revision: 3.
- Depends on: reviewed Plan 2 diagnosis. Plan 1 stays cancelled with its documented exception.
- Status: plan-approved
- Approved by: user direction to focus on fixing the problem, 2026-10-12.
- Estimate: about 180 lines of code and focused tests. Split before the hosted check if instrumentation grows beyond 400 lines of diff.

## Goal

The next failed `POST /api/auth/clerk/sync` has a sanitized request ID and a precise failing stage. An observed failure can then support a separate cause-specific repair; a successful sign-in alone does not close the defect.

## Evidence (checked in the repository)

- `server/src/controllers/authController.js:44-64`: the route verifies the Clerk session, fetches the Clerk user, and calls local account sync.
- `server/src/services/authService.js:317-463`: local sync reads identity/email and later updates the account in a transaction.
- `server/src/middleware/errorHandler.js:35-47`: an unexpected error becomes a generic 500, while current logging has no request/stage correlation.
- `server/src/app.js:35`: Morgan logs requests but does not link them to the failing sync stage.
- `.agents/features/20261012-staging-access-reliability/impl-2-error-diagnosis.md:33-34`: one Doctor sync returned 500 and a state-checked retry returned 200; the observed Prisma P1001 predates the failed request.
- `.agents/features/20261012-staging-access-reliability/review-2-error-diagnosis.md`: the independent review passed the diagnosis but did not identify the failed dependency.

## Phases

### Phase 1: narrowly scoped, safe correlation

- Add a request identifier and elapsed-time/stage markers only around Clerk sync. Distinguish Clerk user retrieval, local identity lookup, local transaction, and response preparation. Record an allowlisted error class/code where available. This is a permanent, reviewed observability change; any temporary local probe or captured trace is removed after the trial.
- Return the opaque request identifier in a response header so a failed browser request can be matched with the server record. Keep the current HTTP status, generic unexpected-error body, role checks, and MFA behavior.
- For these tagged failures, ensure the server log contains no bearer token, email, password, Clerk user ID, connection string, SQL, document data, raw request body, or raw exception message/stack. Avoid a second raw-error log from the global handler.
- Do not change connection pooling, timeouts, retries, Clerk settings, authorization, schema, or database configuration based on the earlier uncorrelated P1001.

### Phase 2: focused regression proof

- Test success and controlled failures at each named boundary with mocks or a disposable local fixture. Assert one correlated safe record per failure, unchanged public error semantics, and absence of identifying or secret text.
- Verify that a failed sync never grants the wrong role or bypasses personnel authenticator MFA, and that retry after a controlled failure does not create a duplicate local account.
- Run lint, build, relevant auth tests, and schema validation with a nonconnecting dummy URL. Do not run a fixture-writing suite against Supabase staging.

### Phase 3: bounded staging observation

- After the local instrumentation and independent review, use the existing fictional Doctor account for at most three normal sign-in attempts. Before any sign-in writes `lastLoginAt`, preflight the exact staging project and TLS hostname, intended development Clerk identity, existing fictional account/role and consent/MFA, private bucket, inactive exact DEMO price rule, disabled PhilSMS/SMTP/PayMongo, and zero pending/processing SMS. Recheck target and identity before each attempt. Capture only request ID, HTTP status, stage, safe error class/code, and timing.
- If the 500 recurs, correlate that exact request and prepare a separate cause-specific fix plan and regression test. If it does not, retain the issue as intermittent and unresolved; do not call the instrumentation a fix.
- Stop on role mismatch, MFA bypass, wrong target, unexpected personal data in logs, or a non-allowlisted response. At the end, read back the inactive DEMO rule, private bucket, unchanged fictional request/object, and zero pending/processing SMS; sign out and stop only trial-owned processes. Remove temporary local probes and traces. No new invitation or account is part of this plan.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | Plan 2 review | auth controller, auth service, error handler | D3, D6; conditional AC7 continuation | Safe stage/ID records and unchanged response/permission behavior. |
| T3.2 | T3.1 | focused auth tests | AC5 safety regression | Controlled Clerk and Prisma failures; no secrets, wrong role, MFA bypass, or duplicate account. |
| T3.3 | independent local review of T3.1-2 | bounded fictional staging sign-in | AC1 preflight; AC5 observation; AC7 decision; AC8 cleanup | Exact request correlation or explicit unresolved result, plus full final-state readback. |

Plan 2 remains the original owner of AC5 and AC7's diagnostic result. These tasks verify a later observation and do not rewrite that reviewed outcome.

## Tests

- Clerk lookup failure, Prisma lookup failure, and transaction failure each produce an attributable sanitized record and the existing generic 500 response.
- Normal sync preserves the exact role and personnel MFA gate.
- Retry after an injected failure does not create a second account.
- A log assertion rejects tokens, email addresses, connection URLs, and raw exception messages.

## Out of scope

- Real patient or clinical content, production data, deployment, payment, live SMS, application SMTP, new Clerk invitations, role/permission/MFA/storage/schema changes, generic retries, and a speculative pooler or timeout fix.
- Claiming the intermittent 500 is fixed without an observed cause and a separately approved repair plan.
- Commit or push.

## Acceptance

- Conditional spec AC7: only an exact correlated failure can justify a cause-specific repair; otherwise the sign-in defect remains open.
- Technical: scoped permanent instrumentation, unchanged auth contract, no sensitive log content, full hosted preflight and final-state checks, and a bounded trial with correct final role.
- Database migration: none, because this plan adds no persisted field, relationship, role, permission, status, enum, or schema change.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate` with a dummy URL, the focused auth suite, `scripts/sync-skills.ps1 -CheckOnly`, and `scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate`.
- Manual: only the bounded fictional Doctor sign-in observation after independent local review; record actual results and never infer failure cause from an earlier log line.

## Expert skills to apply

- `investigate-first`: establish the exact failing boundary before a repair.
- `verify-and-stop`: keep the sign-in attempts bounded and stop on the stated safety conditions.

## Risks and stop points

- A raw exception may contain account or connection information: log only allowlisted fields, prove redaction in tests, and stop if a live trace leaks data.
- A dependency failure might not recur within the bound: report it unresolved; leave the diagnostic capability for a future observed request.
- A staged failure may be environmental rather than application code: write the next plan for the evidenced boundary, without blindly changing retry or pool settings.
