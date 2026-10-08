---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 5
status: ready-for-review
risk: high-risk
---

# Implementation 3: Durable counter account pairing

Current review scope is the **revision 5 revalidation and registration handoff** at the end of this report. Earlier sections preserve the revision 4 implementation history.

- Plan: `plan-3-counter-pairing-server.md`
- Part: A and B implemented; Part A independently reviewed, Part B gate repair ready for review
- Date: 2026-10-06
- Spec revision: 4

## Summary

Added a pairing table and migration without rewriting existing records. The server issues a five-minute code, stores only its HMAC hash, and binds it to one eligible online User and Clerk session after provider verification. Part B adds staff and patient APIs for issuance, binding, safe status recovery, preview and cancellation. Pairing never changes Patient ownership; Plan 4 owns the final in-person transfer.

## Files changed

| File | Change |
| --- | --- |
| `server/prisma/schema.prisma` | Add pairing model, restrictive relations and indexes. |
| `server/prisma/migrations/20261006060341_add_patient_account_pairing/migration.sql` | Add table, keys, indexes and five state checks. |
| `server/prisma/migrations/20261006060341_add_patient_account_pairing/rollback.sql` | Document separately authorized destructive rollback step. |
| `server/.env.example`, `server/src/config/env.js` | Add optional pairing secret placeholder; malformed/missing key fails only a pairing action. |
| `server/src/security/patientAccountPairingCode.js` | Cryptographic code generation, normalization, HMAC and derived state. |
| `server/src/services/patientAccountPairingService.js` | Transactional issue/reissue and exact account/session binding primitives. |
| `server/src/services/authService.js` | Export existing verified-email and consent checks for reuse without changing their behavior. |
| `server/tests/unit/patient-account-pairing-code.test.js` | Exercise alphabet, normalization, keyed hashing and status boundaries. |
| `server/tests/integration/patient-account-pairing-flow.test.js` | Regress lock-wait expiry, withdrawal/refusal after omitted-hint issue, and fresh reissue. |

## Deviations from the plan

- None in product behavior. Prisma generated an unrelated change to `PaymentCheckoutSession` defaults; it was removed from this migration before application.
- The planned server scripts, HTTP routes, status/cancellation APIs and broader focused tests belong to Part B after this review split.

## Checks (actually run)

| Check | Result |
| --- | --- |
| Local migration | Pass on disposable `eopd_plan3_1791266593648_43637` at localhost:5433. All 41 migrations applied; this migration changed only the new table. |
| Upgrade snapshot | Pass: IDs and counts unchanged for 3 Users and 1 each Patient, claim, appointment, queue entry and notification. |
| SQL constraints | Pass: five constraints present; invalid expiry, partial binding, partial legacy claim, unbound consumption and dual terminal state were each rejected. |
| `npm run db:validate` | First attempt failed because this worktree has no `DATABASE_URL`; rerun with the disposable URL passed. |
| `npm run db:generate` | Pass; generated Prisma client is ignored and not edited manually. |
| `node tests/unit/patient-account-pairing-code.test.js` | Pass. |
| `npm run lint` | Pass. |
| `npm run build` | Pass with the existing large-chunk warning. |
| `npm --prefix server run test:record-claim` | Pass. |
| `npm --prefix server run test:walk-in-invitation` | Pass. |
| `npm run test` | Fail at `test:patient`, line 969: checkout returns 503 and a subsequent payment change returns 409. The same symptom occurred during Plan 2; it was not independently confirmed against HEAD in this run. Suites after `test:patient` did not run. |
| `npm run test:e2e`, `npm run check` | Not run: authenticated Clerk setup is blocked by the earlier automatic approval review, and `check` would rerun the failing full test chain. |

## Manual checks

- Done on disposable data: issue, bind through an isolated Clerk provider seam, reject code replay, cancel prior binding on reissue, reject missing secret, and roll back a reissue when audit writing fails. Patient ownership, appointment, queue and claim state remained unchanged.
- Not done: live Clerk session extraction/reverification, HTTP permission gates, status recovery, cancellation, race and pending-claim variants. They require Part B and the later live gate.

## Notes for the reviewer

- The production service receives its identity and session from a trusted caller; no HTTP route exists in Part A. Review the Part B controller before considering identity proof complete.
- Restrictive relations intentionally preserve pairing provenance. Existing personnel archive is a soft delete; unrelated test fixture hard deletes must remove their pairing fixtures first.
- `rollback.sql` was inspected but not executed. It drops the additive table and therefore needs separate authorization and provenance preservation.
- Expert skills: `migration` (additive compatibility, existing-data snapshot, rollback boundary). The `sdd-implement` workflow was used.

## Fix round 1 (independent Part A review)

- F1: Capture issuance time after the target lock. Binding now locks target and pairing rows before checking expiry, and reads the clock again immediately before the conditional binding write. The regression advances the clock when the target lock returns; the expired code is rejected and remains unbound.
- F2: Before binding, reject a code if any request for its target or its claimant was dismissed/refused since issue, even when staff omitted the legacy request ID. This leaves terminal evidence untouched and requires a new code. The regression uses actual withdrawal and refusal services, then proves a fresh code can bind after the terminal decisions.
- Focused regression command: `npx tsx tests/run-integration-test.js tests/integration/patient-account-pairing-flow.test.js` from `server/` passed on the disposable local database. Ownership stayed with the shell.
- Rechecked: `npm run lint`, `npm run build` (same chunk warning), `npm run db:validate` with disposable URL, record-claim suite, invitation suite, and pairing-code unit file all passed. An initial unit invocation from the repository root failed with `MODULE_NOT_FOUND`; running it from `server/` passed. `git diff --check` on tracked server files passed with line-ending notices.
- `npm run test` again stopped at `test:patient` line 969 after checkout 503 and payment change 409. Later suites did not run. This failure was also seen before the fix; no clean-HEAD proof was performed. E2E, live Clerk, and `npm run check` remain unrun for the reasons above.
- No schema or migration changes were needed for these fixes.

## Follow-up: full-test gate repair (separate narrow fix)

- Reproduced the patient payment 503→409 failure on clean commit `8b947ba` in a temporary detached worktree with a disposable local database. The baseline worktree and database were removed afterward.
- An unconfigured PayMongo checkout now fails before reserving the bill. The patient-flow regression proves no operation token or checkout history is left behind and that the later cash payment succeeds.
- The archived-patient checkout test now opts into a dummy PayMongo key before importing the app; its gateway responses remain mocked. An unrelated admin MFA test then exposed a guard-order issue, fixed by rejecting an administrator's self-reset before checking Clerk configuration.
- Latest local checks: `npm run test` exit 0 across the complete server chain with no PayMongo or Clerk key; `npm --prefix server run test:patient` exit 0 with a dummy test key; `npm run lint`, `npm run build`, and `npm run db:validate` exit 0. The build retained its large-chunk warning.
- `npm run test:e2e` and the live Clerk invitation/signup check remain unrun. Earlier automatic approval review rejected starting this worktree's server with development Clerk keys (`blocked by policy`, without a further reason). No invitation was sent, and Plan 2 cannot receive a final review pass from these local tests.

## Part B: API, recovery, cancellation and tests

| File | Change |
| --- | --- |
| `server/src/services/patientAccountPairingService.js` | Add initiator-only preview, account-only current status and transactional cancellation; recheck target and legacy request for staff preview. |
| `server/src/controllers/patientAccountPairingController.js`, `server/src/common/validators/patientAccountPairingSchemas.js` | Parse strict inputs, derive Clerk User/session from authenticated server context, and apply separate account and IPv6-safe IP limiters. |
| `server/src/routes/staffRoutes.js`, `server/src/routes/patientRoutes.js` | Mount six planned endpoints behind existing role and permission gates, with patient bind before the complete-profile gate and its existing reverification check. |
| `server/tests/integration/patient-account-pairing-api-flow.test.js` | Cover HTTP authority, status, privacy, cancellation, provider/key/audit failures, races, rate limits and saved-care preservation on disposable data. |
| `server/package.json`, `package.json` | Register pairing code, service and API suites in the full test chain. |

No new schema, dependency, role or permission was added in Part B. A second focused API test file and script keep each test file under the 500-line limit; the planned service test file remains separately registered.

| Check | Part B result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing large-chunk warning. |
| `npm run db:validate`, `npm run db:generate` | Exit 0 with the approved disposable local database URL. |
| `npm --prefix server run test:account-pairing-code` | Exit 0. |
| `npm --prefix server run test:account-pairing` | Exit 0. |
| `npm --prefix server run test:account-pairing-api` | Exit 0. The fixture initially failed on an overlong test contact and then on its 429 plain-text parser; both fixture errors were corrected before the passing run. |
| `npm --prefix server run test:record-claim`, `npm --prefix server run test:walk-in-invitation` | Exit 0 on the same disposable local database. |
| `npm run test` | Exit 0 across the full server chain, including all three new pairing suites, with no live Clerk or PayMongo credentials. |
| `git diff --check` | Exit 0; Git reported line-ending conversion notices only. |
| `npm run test:e2e`, `npm run check` | Not run. The former would start a server needing live Clerk keys, which the earlier automatic approval review blocked; `check` includes that step. |

The API test uses a dummy local pairing secret and an isolated Clerk provider seam for successful binding. Production HTTP binding accepts only a verified Clerk session from the authentication middleware and SDK, never a test token or request-supplied identity. The local legacy-token HTTP attempt correctly returned 401. This does not prove real Clerk session extraction or recent reverification; those live checks remain pending. The default limiters use one process's memory store and reset on restart, so the tested 10/account and 60/IP limits are not distributed throttles.

The API suite created one counter Patient with an appointment, queue entry and notification. Issue, bind, cancellation, reissue, expiration, provider failure, audit failure and racing attempts left those records and their ownership unchanged. It also checked that the patient's portal still denied appointment access before Plan 4's transfer. Test fixture cleanup removed its own rows.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 2 for Part A; Part B awaits independent review.
- Automated acceptance coverage: AC18's local care-preservation and pretransfer-denial paths covered; real Clerk proof and final counter transfer remain unverified.
- Escaped defects: unknown.

## Part B verification gate repair

- The independent Part B review found no confirmed pairing-code defect but requested a fix for gate G1. Its full chain and isolated appointment-slot suite returned HTTP 500 instead of the expected 409 during a concurrent booking. A subsequent full-chain run reproduced the same failure with PostgreSQL SQLSTATE `40001` in a direct `DriverAdapterError`.
- `isSerializationConflict` in the unchanged shared transaction helper recognized Prisma `P2034` and wrapped `P2010` errors, but returned false for the adapter's direct `{ cause: { originalCode: "40001" } }` shape. This explains why the appointment handler returned 500. A direct before-edit probe returned false for that shape.
- Added that direct adapter shape to the existing serialization-conflict predicate in `server/src/common/utils/transaction.js`. This is a narrow bug fix for the verification gate; it does not change pairing behavior or require a migration.
- A direct after-edit probe returned true for `40001` and `40P01`, and false for unrelated `23505`. `npm --prefix server run test:appointment-slots` exited 0 and observed one concurrent 201 and one 409. `npm run test` then exited 0 across the complete server chain on the approved disposable local database with a disposable JWT secret and no live Clerk or PayMongo keys. `git diff --check -- server/src/common/utils/transaction.js` exited 0 with a line-ending notice.
- The reviewer temporarily removed this worktree's ignored dependencies through a junction while checking clean HEAD, then restored them from the primary checkout and regenerated Prisma. Its focused pairing API suite passed after restoration; tracked source was unchanged by that incident. The restored dependencies were used for the passing gate rerun above.
- The live Clerk/E2E limitation remains. This repair and the passing full-chain result require a narrow independent review before Part B can receive a pass verdict.

## Revision 5: registration-scoped code issuance (2026-10-08)

- Plan: `plan-3-counter-pairing-server.md` revision 2, approved for this step by the user's “proceed to plan 3” direction after the additive migration was described.
- Scope: both Plan 3 phases. The earlier pairing table, API and tests remain local and were revalidated. Plan 2 UI is still planned; Plan 4 ownership transfer is outside this implementation.

### Changes

| File | Change |
| --- | --- |
| `server/prisma/schema.prisma`, `server/prisma/migrations/20261008090000_add_registration_pairing_provenance/` | Add nullable registration appointment and automatic deadline to pairings, matching-null check, FK/index, and documented rollback boundary. Existing rows are not backfilled. |
| `server/src/security/patientRegistrationHandoff.js`, `server/src/services/walkInService.js` | After committed OPD NEW registration only, return a signed, purpose-separated, appointment/staff-bound proof expiring 15 minutes from the committed appointment time. Optional proof failure leaves the visit and queue intact. |
| `server/src/services/patientRegistrationScope.js`, `server/src/services/patientAccountPairingService.js` | Recheck signature, actor, exact appointment, single-visit target, pending conflicts, active shell and archive state under transaction. Require the proof or physical-ID attestation. Clip code expiry to the registration deadline, cancel prior code on reissue, and audit only safe provenance. |
| `server/src/common/validators/patientAccountPairingSchemas.js`, `server/src/routes/staffRoutes.js` | Validate the exclusive issue modes and require staff reverification on every issue request after OPD authority and review permission. |
| `server/tests/unit/patient-account-pairing-code.test.js`, `server/tests/integration/walk-in-invitation-flow.test.js`, `server/tests/integration/patient-account-pairing-flow.test.js`, `server/tests/integration/patient-account-pairing-api-flow.test.js` | Cover proof tampering, target/deadline/reissue boundaries, archived target rejection, old null/null provenance, and existing API behavior. |

No new dependency, role or permission was added. The initial pairing migration was left unchanged. No Patient owner, appointment, queue or claim is rewritten by the new migration. The previous ordinary pairing rows read with null registration provenance and stay on the ID-checked path. `patientAccountPairingService.js` is 487 lines; the other touched files are below the 500-line hard limit.

### Verification actually run

All database checks used a newly created disposable PostgreSQL database `eopd_plan3_r5_20261008` on `localhost:5433`. The database host was checked before migration/tests. Test execution suppressed development Clerk, PayMongo and PhilSMS credentials; no invitation or external request was sent.

| Check | Result |
| --- | --- |
| `prisma migrate deploy`, `prisma migrate status` | Exit 0; all 42 migrations applied and schema current on the isolated local database. Existing local databases were not migrated. |
| `npm run db:generate`, `npm run db:validate` | Exit 0. Prisma generated client is ignored. |
| `npm --prefix server run test:account-pairing-code`, `test:account-pairing`, `test:account-pairing-api`, `test:walk-in-invitation` | Exit 0; the last two were repeated after final test assertions. |
| `npm run test` | Exit 0 across the full server chain on the isolated database, before the final two focused assertions were added; both affected focused suites were then rerun and passed. |
| `npm run lint` | Exit 0 after final edits. |
| `npm run build` | Exit 0 with the existing large-chunk warning. |
| `git diff --check` | Exit 0 with line-ending conversion notices. |
| `npm run test:e2e`, `npm run check` | Not run: Playwright is configured to reuse servers on ports 4000/5173, and port 4000 was already occupied by a separate process. A reused app would not prove this worktree. These checks also do not cover signed-in Plan 3 flow or live Clerk MFA. |
| `npm run db:migrate` | Not run; `migrate deploy` applied the approved migration to the isolated database without Prisma's development reset behavior. |

### Manual evidence and limits

- Done: inspected the migration SQL, rollback instructions, route-guard order, proof payload and audit fields; checked successful fresh-database migration and old-mode nullable provenance through the API suite. The new proof and raw code do not enter URL, invitation payload, stored readable code, or audit values in the inspected paths.
- Not done: populated pre-migration upgrade snapshot, destructive rollback, live Clerk staff MFA, signed-in counter handoff, or browser E2E. The migration is additive but upgrade with existing rows needs independent reviewer scrutiny. The server cannot detect staff leaving a page; Plan 6 must clear the proof from the success state. The current client still sends the older issue payload, so this server slice must not be released alone.
- Expert skills: `sdd-implement` and `migration`. Plan 3's approved scope was followed; the archived-record denial is required by its active-target condition. No spec decision changed.

### Outcome metrics for revision 5

- Lead time: not measured.
- Spec changes after this implementation began: 0.
- Review rounds for revision 5: 0 before independent review.
- Automated acceptance coverage: proof, deadline, old-mode, authorization and care-preservation paths covered locally; live MFA and success-page presence remain manual gates.
- Escaped defects: unknown.

## Revision 5 fix round 1: deadline-crossing issuance

The independent revision-5 review passed the server slice with minor finding R5-1: work between the first clock read and insertion could return an expired code. `issueAccountPairing` now reads the clock again immediately before insertion, rejects a registration handoff that crossed its 15-minute deadline, and starts the five-minute code lifetime from that issuance read. The regression advances the clock between the two reads, expects 409, and confirms the attempted reissue did not cancel the earlier code.

Final local checks on disposable `eopd_plan3_r5_20261008` at localhost:5433: `npm --prefix server run test:walk-in-invitation`, `npm run lint`, `npm run test` (complete chain), `npm run build`, `npm run db:validate` and relevant `git diff --check` all exited 0. The build retained the large-chunk warning. The pairing service is 491 lines, below the hard 500-line limit. Browser E2E and live Clerk MFA remain unverified for the reasons above. This fix requires a narrow independent review of R5-1; no commit or push occurred.

## Revision 5 review and schema gate closure (2026-10-08)

- The independent `review-3-counter-pairing-server.md` passed the revision-5 server slice and its R5-1 fix round. Its live Clerk strict-MFA and signed-in handoff checks remain release gates; the server slice does not transfer ownership by itself.
- After Plan 2 was committed, the user explicitly approved Plan 3's separate additive schema gate: nullable `registrationAppointmentId` and `automaticUntil`, their matching-null constraint, appointment foreign key/index and new migration. The existing pairing migration remains unchanged. No schema or migration file was edited in this gate-closure step.
- Current read-only checks: `npm.cmd run db:validate` exited 0; targeted `git diff --check` exited 0 with line-ending notices. The earlier implementation and independent review record the migration, focused tests and full server-chain results. Those tests were not repeated in this gate-closure step because the source had not changed since the passing fix review.
- Plan 3 is independently approved but uncommitted. Plan 4, client handoff, live Clerk MFA, and Record links retirement remain separate work. No database outside the disposable local test database was migrated, and no commit, push or invitation occurred in this step.
