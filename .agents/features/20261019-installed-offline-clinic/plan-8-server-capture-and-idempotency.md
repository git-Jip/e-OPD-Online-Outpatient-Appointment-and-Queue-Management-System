---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 8: Authenticated capture receipt and application boundary

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D3, D14, D18, D19, D20, D21
- Spec revision: 1
- Depends on: plans 3 and 4; plan 1 reviewed `design.md` and shared-file ownership gate
- Status: planned
- Estimate: about 500-650 implementation diff lines in two required reviewed parts: 8A ingestion/auth/status and negative tests, about 300-350; 8B atomic application seam and transaction-fault tests, about 200-300. Split either part again before exceeding 400.

## Goal

Accept each authorized capture durably and independently, expose its real processing state, and provide the transaction boundary used by later canonical applications without letting stale offline authority bypass current server permissions.

## Evidence (checked in the repository)

- `server/src/app.js:73`: JSON payloads already have a global 1 MB limit; offline payload validation needs narrower reviewed per-kind bounds.
- `server/src/app.js:75`: feature routers mount under `/api`; NEW offline routes must be mounted once at `/api/offline`.
- `server/src/middleware/auth.js:112`: authentication resolves live identity and personnel assurance; role/permission helpers exist at `:327` and `:337`.
- `server/src/routes/doctorModuleRoutes.js:78`: diagnosis is Doctor-only, while `:181` starts the Doctor Secretary-only live queue status route. The offline router must not inherit broad access from a shared router.
- `server/src/services/doctorModuleService.js:1043`: ordinary diagnosis requires live serving state; `:1355` completion requires persisted diagnosis. Receipt ingestion must not invoke these live transitions.
- `server/tests/run-integration-test.js:13`: test mode is not proof of isolated database selection.

## Phases

### Phase 1: One-event ingestion and status contract

- T8.1 Add NEW `server/src/common/validators/offlineCaptureSchemas.js`, `server/src/controllers/offlineCaptureController.js` and `server/src/services/offlineCaptureService.js`; extend `server/src/routes/offlineRoutes.js` established by plan 4. Keep plan 4's single `/api/offline` router mount.
- Implement `POST /api/offline/actions` for one versioned event, and `GET /api/offline/actions/:actionId` for its current state. Approved kinds only: patient.registration, queue.history, diagnosis.draft, bill.draft and cash.capture. Each request carries action/device/grant identity, device-asserted capture time, format and bounded payload; transport acknowledgement never invents canonical IDs.
- Run current Clerk authentication/personnel MFA, current active account/role/permission checks, current doctor assignment, exact entity/prepared scope and original grant/device ownership before accepting content. Verify original capture time falls inside its grant/claim period; current expiry alone does not destroy late valid captures. Rate/bill/history conflicts are preserved for review by their owning adapters, not silently recomputed.
- Resolve the actor from authentication, never a posted user ID; bind device to that actor. Reject malformed, foreign-scope, altered-grant and unsupported-format events without a domain effect. Failed authorization leaves original client payload intact; return an actionable pause/review code without disclosing unrelated patient data.

### Phase 2: Durable staging distinct from completion

- T8.2 In one transaction, insert/locate the receipt through plan 3's identity/hash guard and stage the immutable permitted evidence. A duplicate returns the prior outcome. Return RECEIVED/WAITING_DEPENDENCY/NEEDS_REVIEW separately from APPLIED; the client may not display Synced on HTTP success alone.
- T8.3 Recheck eligibility at application, not only receipt. Deactivated/reassigned/changed records must pause or become review items, preserving original captures. GET status returns only the authenticated user's currently allowed metadata/projection; no broad patient-data lookup and no ownership inferred from knowledge of an action UUID.
- A waiting dependency neither consumes the action as a permanent failure nor blocks receipt of another kind. Persist the reason/IDs needed for later attempts. Return bounded retry guidance; do not add an unbounded server daemon or generic batch job framework.
- Make progress executable: a new relevant receipt/application/resolution invokes a bounded reevaluator for exact related staged identities. An authenticated duplicate POST with the same identity/hash re-attempts eligible RECEIVED/WAITING_DEPENDENCY work rather than merely returning its stale wait state; terminal outcomes return unchanged, and NEEDS_REVIEW requires its permitted typed resolution. GET status stays read-only. Persist remaining-work cursors when a bounded pass cannot finish, and the client retries nonterminal POSTs with their original IDs. Revalidate original authors' current role/assignment on each application without requiring simultaneous live sessions or granting the triggering user another role's authoring power.

### Phase 3: Atomic canonical application seam

- T8.4 Expose a narrowly scoped transaction-aware application helper in the receipt service, consumed by plans 10, 12, 13 and 15. Lock/compare receipt and relevant business identities, revalidate current authority, execute domain mutation, update APPLIED/canonical result and append redacted attributable audit in the same Prisma transaction.
- Never wrap gateway I/O in replay/application. Failed mutation, acknowledgement or audit rolls back the canonical effect. Losing an HTTP response after commit is recovered by the status/identity lookup. Expose tests of this boundary with a minimal fixture rather than declaring real clinical/cash application delivered here.
- Add NEW `server/tests/integration/offline-capture-flow.test.js` and `server/tests/unit/offline-capture-schemas.test.js`. Keep sensitive text, tokens and amounts out of ordinary request/error logs; correlate action/grant/device IDs and structured codes only.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T8.1 | plans 3, 4 | NEW validators/controller/capture service; offline router and app mount | AC22 | Role/MFA/device/grant/scope/bound/format negatives and valid expired-at-delivery capture |
| T8.2 | T8.1 | Receipt plus staging transaction and GET state projection | AC23 | Receipt success while dependency waits never reports canonical Synced |
| T8.3 | T8.2 | Revalidation/status authorization | AC24 | Assignment/account/record change preserves evidence without unauthorized mutation/disclosure |
| T8.4 | T8.2, T8.3 | Transaction-aware application seam and fault tests | AC25 | Effect+APPLIED+audit commit together; injected failure commits none; response-loss retry |

## Tests

- All five kinds have role-specific allowlists; Doctor cannot submit cash/registration, Staff cannot submit secretary queue actions, and Secretary cannot submit diagnosis.
- Foreign device/user/grant, wrong doctor, patient absent from preparation, malformed sequence, oversize text/array, unsupported version and identity/hash mismatch fail safely.
- Authority changes between receipt and application prevent the effect and preserve staged content; status reads never expose a different actor's action.
- A waiting clinical completion can coexist with subsequent diagnosis receipt and unrelated registration; plan 9 owns client scheduling and later plans prove real finalization.
- Crash after durable staging but before first application; restart and authenticated same-ID retry must progress. Cash-first then diagnosis-last wakes exact compatible history/bill/cash applications without a manual conflict decision; a GET alone never writes.
- Crash before commit, audit error and acknowledgement error leave no partial effect; retry after committed lost response returns one outcome.

## Out of scope

- O1: Native packaging, LAN/cross-device communication and closed-app sync guarantees.
- O2: Patient/Administrator operational offline work.
- O3: Secretary first-time records or queueing unsynced first-time registrations.
- O4: Offline gateways/non-cash/refunds/full-discount settlement, linking/invitations, MFA changes, documents, SMS, reports/backups and schedule/price editing.
- O5: Whole-directory/history caching, generic API caching and cached Clerk credentials as identity.
- O6: Automatic merges/refunds, silent amount corrections and weakened permissions/MFA.
- O7: Global queue freshness, instant disconnected revocation and a broad online freeze.
- O8: Hardware/time attestation, compromised-unlocked-device guarantees and recovery after storage destruction.
- O9: Doctor discovery of visits created on another disconnected device.
- Preparation remains plan 4; automatic client scheduling is plan 9. Domain application remains plans 10, 12, 13 and 15; reconciliation UI is plan 16.

## Acceptance

- Spec: AC22, AC23, AC24, AC25.
- Technical: authenticated one-event route, no live-route proxy, stable receipt semantics, no provider calls and no side effect outside the atomic application boundary.

## Verification

- Existing repository-root commands: `npm run lint`, `npm run db:validate`, `git diff --check`.
- NEW tests to add and execute from `server/`: `npm exec -- tsx tests/unit/offline-capture-schemas.test.js`; `npm exec -- tsx tests/run-integration-test.js tests/integration/offline-capture-flow.test.js`. Run integration only against a verified disposable local database; do not print its connection string.
- Existing regression commands, once safely configured: `npm --prefix server run test:auth`, `npm --prefix server run test:realtime`.
- Manual: inspect returned receipt/status for accepted-but-waiting input and verify no official payment/consultation appears. Planned commands are not execution evidence.

## Expert skills to apply

- `lean-build`: narrow kind adapters and one receipt boundary instead of generic queued HTTP replay.
- `migration`: preserve grant/receipt/payload compatibility for older pending work and safe draining while capture is disabled.

## Risks and stop points

- Missing reviewed authorization/API contract, unclaimed router ownership or overlapping pricing/schema changes: resolve the gate before implementation.
- A proposal to accept stale assignment as current authority or to treat RECEIVED as paid/completed contradicts the spec; stop rather than weakening checks.
- Tests pointing to a shared/non-local database must not run. No commits, pushes, public endpoints or production changes are authorized by this plan.
