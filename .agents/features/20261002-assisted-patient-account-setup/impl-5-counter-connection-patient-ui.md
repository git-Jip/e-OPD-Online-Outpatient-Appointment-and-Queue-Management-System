---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 8
status: ready-for-review
risk: high-risk
---

# Implementation 5: Patient counter connection and profile-match choices

The original report below records the spec revision-4 implementation. The revision-5 / Plan 5 revision-3 delta and its fresh checks are recorded at the end.

- Plan: `plan-5-counter-connection-patient-ui.md`, revision 1 approved by the user's 2026-10-06 instruction to proceed after Plan 4; revision 2 approved by the user on 2026-10-06 for independent review of the expanded safety slice
- Part: all three phases, local code only; signed-in browser evidence remains open
- Date: 2026-10-06
- Spec revision: 4

## Summary

An authenticated patient without a Patient record can present a staff code before choosing a profile type or from the existing link page. Binding is shown as waiting for the in-person staff check; only refreshed `/auth/me` ownership opens the dashboard. A masked profile match now opens the counter panel in the same mounted form without submitting a new claim or saving again. Existing pending requests retain their reason, submission time and withdrawal path.

## Files changed

| File | Change |
| --- | --- |
| `client/src/services/patientService.js` | Add current/bind/cancel pairing calls; retain legacy claim retrieval and withdrawal. |
| `client/src/components/patient/PatientCounterConnection.jsx` | Reusable private code entry, patient reverification, bound/cancel/expiry states, explicit refresh, 15-second polling and realtime invalidation; redirect only after `/auth/me` reports `profileComplete`. Fix round 1 derives status copy from the current pairing status. |
| `client/src/pages/patient/PatientProfilePage.jsx` | Show connection before profile-type choice, keep draft in the mounted form through masked match and pending guidance, remove new-claim submission from the counter choice, and use account-neutral copy. |
| `client/src/components/patient/ExistingRecordMatchDialog.jsx` | Replace the request-producing action with counter guidance, retain per-candidate dismissal and masked identity. |
| `client/src/pages/patient/PatientRecordLinkPage.jsx` | Preserve pending request and withdrawal, show the same code panel, share handled claim refreshes across poll/realtime signals, and remove APPROVED-row-based navigation. |
| `client/src/contexts/AuthContext.jsx` | Reject late `/auth/me` refresh results after a Clerk session change or logout so the shared user cannot revert to the prior account. |
| `server/src/common/validators/patientSchemas.js`, `server/src/services/patientService.js` | Preserve the setup marker and reject a bound or stale setup save under the claimant lock, before it can create or overwrite a Patient. |
| `server/tests/integration/patient-record-claim-flow.test.js`, `server/tests/integration/patient-account-connection-flow.test.js` | Prove bound and post-transfer stale setup drafts cannot create or alter the counter record, for earlier pending and direct connections. |
| `plan-5-counter-connection-patient-ui.md`, `.agents/state/tasks.md` | Record the user's approval and this implementation state. |

## Decisions and deviations

- The Plan 3 endpoint/status contract matched the implemented API: `BOUND`, `CONSUMED`, `CANCELLED`, `EXPIRED`; bind returns a safe pairing envelope. No contract change was needed.
- The existing `submitRecordClaim` service function and server route remain for compatibility until Plan 7. The patient profile's counter choice no longer calls them. This follows the plan's instruction to avoid retiring legacy request creation in this UI slice alone.
- No authenticated browser fixture exists in `tests/e2e`. The plan forbids adding a production authentication bypass, hardcoded credentials or a new dependency to create one. No new browser test was written; the required signed-in matrix remains unverified.
- Independent async review found that keying the pages alone cannot stop `AuthContext.refreshUser()` from applying an old-account response globally. The narrow guard in the shared auth context is necessary for T5.4's account-switch condition and changes no authentication policy. A late navigation after withdrawal and known Clerk cancellation were also corrected.
- The reviewer also found that a stale setup form could overwrite the transferred Patient after staff connect it. The new optional `needsCompletion` precondition protects the existing counter record under the same User lock, and rejects profile creation while a bound pairing is active. The in-page Complete profile action is disabled while the connection panel is open. Ordinary already loaded profile edits remain valid. This is necessary to meet the plan's "never replay the draft" requirement. The combined UI, auth, server guard and regression diff exceeds revision 1's 400-line split boundary; approved revision 2 records the concrete expanded slice for independent review.
- Expert skills: `sdd-implement`. The index and folder scan found only SDD workflow skills plus `document-module`, whose trigger does not apply to this UI plan.

## Checks actually run

| Check | Result |
| --- | --- |
| `npm run lint` | Exit 0 after the auth, stale-setup guard and focused regression edits. |
| `npm run build` | Exit 0 after those edits; existing >500 kB chunk warning. |
| `npm run db:validate` | Exit 0 using the disposable localhost:5433 database URL. |
| `npm --prefix server run test:record-claim` | Exit 0 after the server guard change; bound and post-transfer setup saves each return 409 and leave Patient ownership/details intact. |
| `npm --prefix server run test:account-connection` | Exit 0 after the server guard change; direct bound and post-transfer setup saves each return 409. |
| `npm run test` | Initial Plan 5 run exited 1 at the concurrent payment QR checkout in `secretary-payment-qr-flow.test.js:1169` with Prisma P2034/HTTP 500, a failure documented in Plan 4 before Plan 5. A final run **after** the server guard and regression edits exited 0 through `test:admin-utils`. The independent reviewer also ran a full chain before these final server edits and reported exit 0. |
| `npm --prefix server run test:payment-qr` | Exit 0 in isolation after the full-chain failure. |
| `git diff --check` | Exit 0; Windows line-ending notices only. |
| `npm run test:e2e -- tests/e2e/auth-smoke.spec.js`, `npm run check` | Not run. They start the Clerk-backed development server; prior automatic approval review rejected that startup under a policy block without further reason. No retry or workaround was attempted. |

## Manual and external checks

- Done by source inspection: direct link and incomplete profile both mount code entry; client rejects malformed code before POST; code stays in component state and is cleared on success, cancellation and unmount; bound pairing does not navigate; match choice calls no claim POST or profile save; one candidate dismissal leaves the form mounted; old pending request keeps withdrawal; redirect requires refreshed `profileComplete`.
- Not done: a signed-in invited/new or existing User-only session; actual Clerk patient reverification; wrong/expired code and timeout in a browser; keyboard focus, screen reader, 390px layout; network proof of no claim POST or second profile save; dirty draft through live realtime events; terminal-claim direct transfer, refusal and withdrawal race in browser. The approved plan lists this manual matrix; an authenticated fixture and permitted Clerk-backed startup are required.
- No invitation, live Clerk call, non-local database operation, deployment, commit or push occurred.

## Notes for the reviewer

- Inspect `PatientCounterConnection.jsx`'s in-memory code normalization against Plan 3's server alphabet, and the versioned single-flight refresh. A stale request cannot overwrite a newer bind/cancel result; a late result after unmount is ignored. A network-uncertain bind reads current state before a deliberate retry and does not automatically resubmit the code. If current state cannot be read, code entry remains unavailable until a successful refresh. This last guard was added after the first review handoff; lint, build and diff check were rerun and exited 0.
- `PatientProfilePage.jsx` stays mounted while the panel opens, so its form values, registration choice, priority choice and dirty flag remain. Account-id keys remount the pages on account change. Confirm no other patient UI still invokes `submitRecordClaim`.
- The link page's claim refresh returns a handled shared promise, so a second poll/realtime trigger during a failed GET does not create an unhandled rejection. This correction landed during review setup; lint and build were rerun after it and exited 0.
- `AuthContext.refreshUser()` now captures the current Clerk session and a local refresh epoch. The context rejects an old `/auth/me` result before applying or returning it after session change/logout; its state updater rechecks the same guard if React processes it later. The reviewer identified the stale-global-user race. A signed-in browser race remains unverified because the Clerk-backed server cannot be started under the earlier automatic approval block.
- The link page's old `APPROVED` shortcut was removed. The code panel's `/auth/me` refresh navigates only for `profileComplete`, including direct transfers where a prior REJECTED/DISMISSED claim remains unchanged.
- Plan 5 now also touches the profile request validator and service to prevent stale setup saves. This is request validation and transaction logic, with no Prisma model, role, permission, enum, relationship or persisted-field change. **No new migration is needed.**

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: preliminary independent review identified three async/data-preservation issues and hit a usage limit before a verdict. Independent revision 2 round 1 requested one UI status-copy fix, now applied and awaiting fix-round review.
- Automated acceptance coverage: local static/build checks and server no-duplicate regression for AC20; signed-in UI acceptance remains unverified.
- Escaped defects: unknown.

## Fix round 1 — stale presented-account message

Independent review round 1 found that a successful bind stored a second success message. A later server refresh could change the pairing from `BOUND` to `EXPIRED` or `CANCELLED` while leaving that message visible. I removed the stored message. The `BOUND` branch now supplies the presented-account message only while the current pairing is bound; the `EXPIRED` and `CANCELLED` branches each supply their own next step. Cancellation still states that the hospital record and visits remain unchanged. Source inspection verified both BOUND → EXPIRED and BOUND → CANCELLED display branches and found no independent success-message state. This has not been exercised in a signed-in browser because the Clerk-backed startup remains blocked by the earlier automatic approval review.

After the fix, `npm run lint`, `npm run build` (with the existing chunk warning), `npm run db:validate`, the full `npm run test` chain through `test:admin-utils`, and `git diff --check` all exited 0. The first full-test attempt stopped before tests because the disposable environment set optional Clerk and PayMongo keys to empty strings, which configuration rejects; after removing those test-only overrides, the complete rerun exited 0. No application failure was observed in the first attempt. No E2E, live Clerk check, commit, push or deployment occurred.

## Revision-5 follow-up — automatic new-record outcome (2026-10-08)

- Approved basis: spec revision 5, design revision 5, Plan 5 revision 3. The user approved the plan on 2026-10-08. Earlier revision-4 review is historical and does not approve this delta.
- `client/src/services/patientService.js` now returns the full bind response, including the server's committed `connection`, instead of discarding it. `PatientCounterConnection.jsx` distinguishes `CONSUMED` with committed connection from an older `BOUND` pairing. It says a newly created walk-in record connected only when the server's bind response confirms both statuses. It still navigates only after a fresh `/auth/me` reports `profileComplete`. An older pairing continues to require staff's ID and exact-account check.
- The entered code clears immediately on submission, and the existing cancellation, unmount, terminal-status and account-switch paths remain. The profile-match choice retains the mounted draft and creates no new request or Patient; earlier pending requests keep refusal details and claimant withdrawal. No server schema, access rule, or migration changed in this UI delta.
- The Plan 4 API was checked directly: same-registration bind returns `pairing.status = CONSUMED` plus `connection.status = CONSUMED`; an older record returns `pairing.status = BOUND` only. The patient service has one bind caller.

### Fresh checks

| Check | Actual result |
| --- | --- |
| `npm run lint` | Exit 0 after the final copy edit. |
| `npm run build` | Exit 0 after the final copy edit; existing >500 kB bundle warning. |
| `npm run db:validate` | Exit 0 using the disposable localhost:5433 database URL. |
| `npm --prefix server run test:account-connection` | Exit 0 when run alone; ownership, stale proof, refusal, withdrawal and rollback cases passed. |
| `npm --prefix server run test:record-claim` | Exit 0 when run alone; earlier request and stale profile-save cases passed. |
| `npm run test` | Exit 0 through `test:admin-utils` on the same disposable local database. The test run started before a final copy-only edit; lint and build were rerun after that edit. |
| `git diff --check` on tracked Plan 5 client paths | Exit 0; Windows line-ending notices. The new code component is untracked and was read directly. |

An initial account-connection run stopped at environment validation because optional Clerk and PayMongo keys were set to empty strings; removing those test-only overrides let it pass. Before that, running account-connection and record-claim concurrently on the same database caused a shared-role test-fixture collision (Prisma P2025). Both suites passed when rerun sequentially, and the full chain passed. These setup failures were not treated as application failures.

Signed-in browser checks remain unverified: live Clerk signup/reverification, new-code transfer, older-code waiting state, account switch, expired/wrong code, profile draft, pending withdrawal, keyboard and small-screen rendering. The prior automatic approval review rejected starting the Clerk-backed development server; no startup was retried. No external invitation, non-local database change, commit, push or deployment occurred. Independent review of this revision-5 delta is next.

### Round 3 minor-finding fix

The independent revision-5 Round 3 review passed locally and noted that a failed later refresh could leave the old BOUND instruction visible. I gated that instruction and its cancel action on `statusKnown`; when refresh fails, the panel now shows the unavailable-status message and error instead of asking the patient to rely on an unconfirmed pairing. This one-condition UI fix changes no ownership or server behavior. After it, `npm run lint` and `npm run build` exited 0; the build retained its existing >500 kB warning. The full server chain had already exited 0 before this UI-only fix and was not rerun for it. Signed-in BOUND → failed-refresh rendering remains unverified under the earlier startup block. A narrow independent fix review is needed before recording the final Plan 5 verdict.
