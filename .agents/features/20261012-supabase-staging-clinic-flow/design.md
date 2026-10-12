# Design: isolated Doctor, Secretary, appointment, and queue trial

- Feature: .agents/features/20261012-supabase-staging-clinic-flow/spec.md
- Spec revision: 1
- Risk lane: high-risk

## Context and constraints

- The Supabase staging project holds only fictional trial data. The local source database and production are separate and read-only for this trial.
- The branch API runs locally against staging with certificate and hostname verification. The browser client receives only its API address and Clerk publishable key.
- Administrator, OPD Staff, and Patient staging records already exist. Their current state must be rechecked, not assumed from an earlier report.
- Existing disposable Doctor and Secretary Clerk identities are reused only after exact-email, verified-status, current-consent, and MFA preflight. No invitation branch is allowed.
- Every Patient contact used in the queue is non-deliverable. PhilSMS, SMTP, PayMongo, and remote document Storage remain inactive.

## Ownership and data flow

1. Administrator User Management creates one fictional Doctor profile, then one Secretary profile assigned to that Doctor. The verified existing-Clerk-user branch links each identity.
2. Doctor signs in with authenticator MFA and creates one active APPOINTMENT booking window for a future date.
3. The existing staging Patient requests one slot in that window. Appointment service stores PENDING with no queue entry.
4. The assigned Secretary signs in with authenticator MFA and approves the request. Appointment service stores CONFIRMED with no queue entry.
5. OPD Staff registers two distinct fictional first-time walk-ins for today's hospital-local date. Each registration creates a checked-in appointment and queue entry.
6. The Secretary selects the existing staging Patient for the third same-day walk-in under the assigned Doctor. The queue board and Patient view must agree on third position.
7. SMS service may create a unique third-place outbox event. Invalid, non-deliverable contact must leave it FAILED rather than PENDING; dispatch remains disabled. Read-only final checks verify no pending SMS or duplicate event key.

## Contracts

- Existing Administrator, Doctor, Secretary, Patient, and OPD Staff API/UI paths are used. No new route, schema, role, or permission is introduced.
- Future by-appointment approval does not place the Patient in today's queue. Walk-in queue entries are created only by their respective same-day registrations.
- Secretary walk-in doctor scope is derived from the assigned Doctor, and the Patient must already have a hospital record.
- The third-place proof uses the actual Secretary board order, not queue numbers alone; its SMS key is unique to that queue entry.

## Failure, security, and rollback

- Before every write, verify target, service flags, exact actor and fixture, and current database state. Stop if a prior write already produced the intended record.
- After an interrupted submit, query exact row state read-only before retry. Do not blindly submit a personnel record, schedule, appointment, walk-in, or review twice.
- If identity, current consent, or MFA cannot be proved, stop that account's write or access check. Clerk metadata changes need separate explicit user authorization.
- If any staging contact is deliverable or SMS is configured or pending, stop before a queue mutation. Do not clear an outbox automatically.
- Retain the authorized fictional fixtures after success. On failure, preserve evidence and ask before deleting or modifying any partial hosted record.
- Stop temporary processes, remove temporary secret-bearing files, and record only non-secret aggregates and statuses.

## Non-functional evidence

- Performance: only one Doctor flow and four appointment records; this is a smoke test, not a load claim.
- Accessibility: no UI change; note any observed keyboard or reading blocker.
- Observability: record appointment states, queue board order, SMS outbox status/key counts, audit effects, and local/staging aggregate deltas.

## Alternatives rejected

- Copy local demo rows into staging: violates isolation and could bring real contact values.
- Use deliverable contact with SMS disabled: a pending outbox row could send later.
- Run broad integration tests against hosted staging: they create unrelated records outside this bounded trial.
