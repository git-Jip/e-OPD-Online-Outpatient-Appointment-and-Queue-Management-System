---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: ready-for-review
risk: high-risk
---

# Implementation 4: Connect the verified account to one counter record

The sections through Fix round 1 record the earlier revision-4 staff-only path. The current revision-5 implementation and checks are recorded in the final section below.

- Plan: `plan-4-counter-connection-server.md`, revision 1
- Part: phases 1–3, locally implemented; external identity checks remain unverified
- Date: 2026-10-06
- Spec revision: 4

## Summary

Only a bound pairing can now transfer a counter Patient to an online account. Staff completion requires an explicit physical-ID attestation at the route, separate review permission, strict role reverification, and a live matching Clerk session immediately before the serializable local transfer. The old note-only approval route delegates to the same service and rejects its former request body. Refusal and patient withdrawal cancel unconsumed pairings for the selected record; request evidence and refusal reasons remain stored.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/patientAccountConnectionService.js` | Single transaction for exact claimant, target, staff, session, pending-claim version, transfer, notification, audit and one-time pairing consumption. |
| `server/src/services/patientRecordClaimService.js` | Remove the old direct transfer; retain retrieval/refusal/withdrawal, add exact-target pending list, cancel target pairings when a request closes, preserve terminal refusal on later withdrawal. |
| `server/src/controllers/patientAccountPairingController.js`, `server/src/common/validators/patientAccountPairingSchemas.js` | Add strict staff completion handler and ID-attestation input. |
| `server/src/controllers/staffController.js`, `server/src/common/validators/staffSchemas.js` | Require pairing proof on the old approval path; expose exact-target pending list/refusal. |
| `server/src/routes/staffRoutes.js` | Protect completion and refusal with OPD role, separate permission and existing strict reverification middleware. |
| `server/tests/integration/patient-record-claim-flow.test.js` | Keep the full saved-visit transfer regression while proving note-only approval fails and the approved pending row is preserved. |
| `server/tests/integration/patient-account-connection-flow.test.js` | Disposable account/session, authority, direct/legacy/terminal, refusal/withdrawal, competing request, concurrency and rollback scenarios. |
| `server/package.json`, `package.json` | Register the connection suite in the full server test chain. |
| `plan-4-counter-connection-server.md`, `.agents/state/tasks.md` | Record the user's instruction to proceed as plan approval and this implementation state. |

## Decisions and deviations

- No product-behavior deviation from approved spec revision 4 or Plan 4 was made. The old review UI cannot supply the new pairing proof until Plan 6; the backend must **not** be released separately from its replacement staff UI. This temporary integration state is named in Plan 4.
- A prior DISMISSED or REJECTED claimant/target row is retained unchanged. The consumed pairing and `PATIENT_ACCOUNT_CONNECTED` audit row record the new in-person decision. If no prior row exists, the transaction creates one already APPROVED; it never creates an intermediate PENDING request.
- The project SDD skill index and folder scan found only workflow skills plus `document-module`, whose module-documentation trigger does not apply. Expert skills: none beyond `sdd-implement` for this server plan.

## Checks actually run

| Check | Result |
| --- | --- |
| `npm --prefix server run test:record-claim` | Exit 0 on the approved disposable localhost:5433 database. The first updated run covered note-only denial, bound pending approval, unchanged Patient/visit history and pretransfer access denial. |
| `npm --prefix server run test:account-connection` | Exit 0 after correcting an uppercase fixture email that the test login normalized to lowercase. The final run covered wrong actor, absent ID attestation, revoked/wrong/unavailable session, permission denial, direct and terminal-row connection, already-owned account, new/different-target pending requests, exact-target refusal, withdrawal, competing claims, parallel completion, concurrent refusal and audit rollback. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 on the disposable local URL. |
| `npm run test` | Exit 0 across the complete server chain, including Plan 3 pairing, Plan 4 connection, record claim, staff, walk-in, patient, payment, directory and admin suites. Used a disposable JWT secret; no live Clerk or PayMongo keys. |
| `git diff --check` | Exit 0 with Windows line-ending notices only. |
| `npm run test:e2e`, `npm run check` | Not run. The earlier automatic approval review blocked starting this worktree's development server with Clerk keys; `check` includes E2E. No retry or bypass was attempted. |

The first connection fixture run failed before product assertions because its mixed-case email did not match the test login's lowercase lookup. The fixture was corrected and the suite then passed. A first record-claim run emitted a `pg` concurrent-query deprecation notice from parallel queries inside one transaction; those reads were made sequential and the later focused/full runs passed. No clean-baseline reproduction was needed for these fixture issues.

## Manual and external checks

- Done locally with isolated provider seams: active, revoked, mismatched and unavailable Clerk session responses; exact account transfer; no transfer on failed proof; saved notification and Patient ownership; terminal request preservation; one winner under concurrent decisions.
- Not done: an actual configured Clerk `sessions.getSession` call or strict MFA challenge, activated invitation, signed-in patient/staff UI, live permission change, or deployment check. The existing automatic approval block prevents starting the development Clerk-backed server. These are acceptance gates before release, and Plan 6 must make the staff path usable before any backend release.

## Notes for the reviewer

- Check the trusted session ID, user ID, `active` status and Unix-second `expireAt` comparison at `completeAccountPairing`, followed by the transaction-time immutable pairing, local account, role/permission, target and claim-version checks. The external check is immediately before the transaction but cannot be atomic with later Clerk revocation.
- Inspect the old `/staff/record-claims/:id/approve` route: it now requires `pairingId` and `physicalIdChecked: true` and delegates to the same transfer service, with the claim ID required to match the attached legacy claim. A note alone cannot change ownership.
- The new service is 211 lines, the shortened claim service 444 lines and the focused connection suite 326 lines; all are below the project's hard 500-line limit.
- No schema, role, permission, enum, relationship or persisted field changed in Plan 4. Existing Plan 3 pairing storage, Patient ownership, claim provenance, notifications and audit JSON support the transfer; **no new migration is needed**.
- No commit, push, deployment or non-local database operation was performed.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 1; F1 and F2 fixes submitted for independent rereview.
- Automated acceptance coverage: local negative and preservation paths for AC7, AC8, AC11–AC14; live Clerk/MFA and UI release evidence remains unverified.
- Escaped defects: unknown.

## Fix round 1 (2026-10-06)

- F1: Refusal now reads the target's current claimable shell owner under the existing target lock. The refusal audit stores the exact target Patient ID, receiving online User ID, former shell User ID and reason alongside the existing actor/IP/user agent fields. The connection suite checks these fields and excludes the counter contact number from the audit values.
- F2: The saved walk-in regression now checks the original queue, payment, medical request, downloadable local document and queue notification before and after ownership transfer. It also removes the review permission temporarily and proves preview/refusal are denied while the patient directory and a new walk-in still work. The connection suite checks the patient's refusal reason and notification, plus an actual withdrawal-versus-completion race with one terminal winner.
- After these edits, `test:record-claim` and `test:account-connection` exited 0. `npm run lint`, `npm run build` and `git diff --check` exited 0. `npm run db:validate` initially failed because the separate shell did not have `DATABASE_URL`; it exited 0 after setting the disposable localhost URL.
- The first post-fix `npm run test` reached the unrelated `test:payment-qr` concurrent checkout and failed with Prisma `P2034` / HTTP 500. Isolated `npm --prefix server run test:payment-qr` exited 0. A second post-fix full-chain run failed at the same payment concurrency point. The earlier pre-fix full-chain run exited 0. No payment code was changed in this fix round, and a post-fix full-chain pass is **not** claimed.
- Live Clerk session/MFA and E2E remain unverified because automatic approval review blocked starting the development server with Clerk keys. No retry, commit, push, deployment or non-local database operation was attempted.

## Spec revision 5 / Plan 4 revision 2 implementation (2026-10-08)

**Status:** ready for a fresh independent review. The user approved Plan 4 revision 2 on 2026-10-08. This supersedes the revision-4 staff-only conclusion above; Review 4 round 2 is historical evidence, not approval of the automatic path.

### Changes

- Extracted the existing ownership, shell retirement, notification move, terminal-claim preservation and audit writes into `server/src/services/patientAccountTransferService.js`. Code consumption and ownership still commit in one serializable transaction. A pending request from a different account now stops connection instead of being silently rejected.
- Moved patient code redemption into `server/src/services/patientAccountRedemptionService.js`, keeping the existing `bindAccountPairing` export. For registration-scoped codes only, redemption checks the live Clerk session, verified primary email, legal consent, one owner, current staff permission, exact walk-in appointment, single-visit scope, both deadlines and competing requests. It binds and transfers in one transaction, then returns `CONSUMED`. A null-provenance older code still returns `BOUND` for ID-checked staff completion.
- Updated `server/src/services/patientAccountConnectionService.js` to recheck the live Clerk user and verified email as well as the session, reject registration-scoped codes on the staff-only endpoint, and call the same transfer transaction with `STAFF_ID_CHECKED` audit and notification wording. A stale/consumed code is rejected before a provider call.
- Added `server/tests/integration/patient-account-automatic-flow.test.js` and registered it in `server/package.json` and the root full test chain. It covers pre-transfer access denial, immediate access to the same visit after redemption, preserved Patient ID and notification, status refresh, replay, already-owned account, provider outage, changed session, 15-minute deadline, two-account race, extra-visit rejection, competing pending request preservation and audit-failure rollback. Adjusted older pairing/connection/claim fixtures to supply the new identity proof and to expect conflict resolution before transfer.
- No Plan 4 schema change or new migration. The approved Plan 3 registration-provenance migration is a dependency. No client UI, invitation flow, Record links navigation or unrelated patient-question files were changed for this revision.

### Checks run in this session

| Check | Result |
| --- | --- |
| Local database | Created disposable `localhost:5433/eopd_plan4_r5_20261008`; `prisma migrate deploy` applied all 42 migrations, including Plan 3 provenance. `npm run db:generate` exit 0. No non-local database used. |
| `npm run lint`, `npm run build`, `npm run db:validate` | Exit 0 after implementation. Build reported only the existing large-chunk warning. The isolated database URL was set for validation. |
| `npm --prefix server run test:account-pairing`, `test:account-pairing-api`, `test:account-connection`, `test:record-claim`, `test:account-automatic` | Each exited 0 after the expected fixture/old-behavior updates. The final automatic suite and lint reran after its last assertions were added. |
| `npm run test` | Exit 0 through every server suite on the disposable database, including the new automatic suite. This complete run preceded the final three automatic-test assertions (status refresh, already-owned account, extra visit), which subsequently passed in the focused suite. |
| `git diff --check` on tracked Plan 4 paths | Exit 0 with Windows line-ending notices only. New files were linted and read directly. |
| `npm run test:e2e`, `npm run check`, live Clerk session/strict MFA and signed-in UI | Not run. The prior automatic approval review blocked starting this worktree's Clerk-backed dev server; `check` includes E2E. Local provider substitutes do not prove live Clerk behavior. |

The first lint run found a now-unused helper after the extraction; it was removed and lint then passed. The first full test chain stopped at the record-claim fixture's missing Clerk-user substitute; that fixture was corrected, its suite passed, and the second complete chain passed. The prior connection test expected silent rejection of a competing request; it now proves the connection stops, staff explicitly refuse the competing request with a reason, and a new pairing can proceed. No production behavior was relaxed to make tests pass.

### Reviewer focus and release limits

- Check that the automatic scope is derived only from Plan 3's persisted registration appointment, never from the supplied email, target ID, demographics or client ownership flag. Inspect the lock order and audit/notification failure rollback in both transfer modes.
- Check the exact session/user/email/consent boundary and the gap between the live Clerk fetch and local commit; the latter cannot be atomic across services. Test live Clerk `sessions.getSession` and strict staff MFA before release.
- Check that a different-account pending request remains PENDING and must be resolved explicitly. The old note-only approval path still requires a valid bound pairing, ID check and current staff authority.
- Plans 5-7 and signed-in checks must complete before the server slice is released or the separate Record links page is retired. No commit, push or deployment occurred.

**Expert skills:** `sdd-implement` and `migration` (compatibility of older null-provenance codes and pending claim history). No new schema migration was needed for Plan 4.
