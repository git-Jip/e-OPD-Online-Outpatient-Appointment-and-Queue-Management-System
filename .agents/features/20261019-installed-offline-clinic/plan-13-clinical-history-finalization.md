---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 13: Clinical history finalization and safe live-return boundary

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D9, D10, D11, D15, D16, D18, D19, D20, D21
- Spec revision: 1
- Depends on: plans 11, 12 and 8; plan 1 reviewed design and pricing/schema ownership gate
- Status: planned
- Estimate: about 550-700 implementation diff lines in two required reviewed parts: 13A identity/history/diagnosis finalization, about 300-400; 13B active-return guards and fault tests, about 250-300. Split either part again before exceeding 400.

## Goal

Apply compatible completed local consultation history exactly once without pretending old call/serve events are live operations. A diagnosis and locally finished visit are both required; unfinished or conflicting work remains staged until an explicit checked return to live operation.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:601`: an appointment has at most one queue entry; session uniqueness is at `:634`, queue appointment uniqueness at `:641` and number uniqueness at `:660`.
- `server/src/services/queueService.js:76`: official numbering increments the server session counter; `:92` records an appointment's live IN_QUEUE status, and `:116` sends an operational notification.
- `server/src/services/doctorModuleService.js:1355`: live completion checks diagnosis; `:1389` permits only one active called/serving entry.
- `server/src/services/doctorModuleService.js:1425`: live queue transitions update the serving pointer and then send notifications at `:1440`. Historical replay must not call this live transition service.
- `server/src/services/consultationBillingService.js:26`: ordinary consultation billing requires a completed appointment and no existing bill; `:34` reads the doctor's current rate.
- `server/src/services/queueSessionClosureService.js:89`: queue sessions may close automatically; replay must distinguish original capture authority from today's session state.
- `server/src/services/queueOrderService.js:139`: the existing order function represents lane/priority policy; replay must not replace it with a new policy.

## Phases

### Part 13A: Exact canonical identity and completed history

- T13.1 Add NEW `server/src/services/offlineHistoryFinalizationService.js` and focused history validation helpers. Consume staged history from plan 11 and compatible diagnosis selection from plan 12 through the application transaction in plan 8.
- Validate original grant/claim/fencing provenance against capture time, doctor/day, existing prepared patient membership, event sequence and operation-specific baseline versions. Recheck current authorized actor/assignment and original doctor author eligibility. Do not require simultaneous doctor/secretary browser sessions or attribute the doctor's note to the secretary triggering a retry; preserve each original author.
- For an existing appointment, constrain doctor/patient/day and retain its identity. If a queue entry already exists, update the exact compatible row and preserve its issued number; do not increment lastIssuedNumber. If absent, allocate a canonical number server-side under the session lock and retain its provisional label separately. An active duplicate visit, unrelated terminal row, changed patient/doctor/status or competing online mutation becomes review rather than overwrite.
- For an offline secretary-created visit, create the canonical WALK_IN/SCHEDULE appointment only from its existing prepared patient and validated local visit facts, using the staged server candidate identity. A first-time registration draft is never enough. Preserve device-asserted occurrence timestamps separately from server import time. Reuse existing patient eligibility/archive behavior transactionally where applicable without introducing record merges.
- T13.2 When compatible locally finished history and the exact doctor diagnosis exist, write diagnosis, appointment COMPLETED/timestamps, compatible queue final state, receipt acknowledgements and attributable audit in one serializable transaction. A missing half stays WAITING_DEPENDENCY, preserving both sides; a conflicting diagnosis stays review. No temporarily completed diagnosis-free appointment may escape the transaction.
- Distinguish an acknowledged consumed diagnosis/history from unrelated waiting captures. After rollback, neither half is marked applied. Repeated finalization or lost response returns the same result by action identity plus appointment/queue business identity.
- Invoke finalization through Plan 8's bounded related-work reevaluator after history/diagnosis receipt, post-sync note, permitted resolution or authenticated unchanged nonterminal retry. After successful finalization, wake exact related bill/cash work. A crash after staging before application is recovered through this same path; no indefinite wait on a read-only status poll.
- Under one local visit identity, validate immutable revision/sequence and compatible event-prefix progression. Once a later revision is canonically applied, mark covered earlier revisions durably RESOLVED with `SUPERSEDED_BY_APPLIED_HISTORY` and the descendant/canonical linkage in the transaction. Keep originals/audit; divergent branches or incompatible versions require review. Do not leave earlier unfinished snapshots pending forever or mutate their action bodies.
- Preserve existing consultation billing behavior through the reviewed design: if the finalizer creates an automatic unposted base bill, record its exact offline-history provenance so plan 15 can distinguish it from a competing manual/online bill. Never overwrite an existing bill or silently reprice a captured bill. Finalization does not credit cash.

### Part 13B: Historical side effects and unfinished live return

- T13.3 Historical application suppresses stale assigned/called/third-in-line queue notifications and SMS; do not call `assignQueueEntry`, live queue status or operational SMS helpers. Refresh views with one bounded data-changed publication after commit if appropriate; an audit/status change is not a new instruction to the patient.
- Do not replace or clear a live currentlyServingNumber as part of silent history import. If completing an existing canonical row would leave that pointer targeting a finished row, stage NEEDS_REVIEW for an explicit guarded transition through plan 16. A different currently serving patient always remains untouched. Keep canonical state consistent instead of writing completion beside a stale pointer.
- T13.4 Keep unfinished WAITING/CALLED/SERVING local captures staged. Add NEW `server/src/services/offlineLiveResumeService.js` for the fresh canonical comparison/eligibility seam only: read current versions, number mappings, active entries and conflicts; return a version-bound proposal for plan 16's owner-confirmed action. Do not automatically replay old call/serve events or treat reconnect as permission to move the serving pointer.
- Late arrival after grant expiry/day end may still be received as historical evidence when captured within its valid window. A now-closed queue may receive compatible finished historical rows without reopening it or changing its serving pointer; unresolved active work requires current-session review/resume, not reopening a past clinic day automatically.
- Add NEW `server/tests/integration/offline-history-finalization-flow.test.js` and `server/tests/unit/offline-history-validation.test.js`. Finalizer services remain bounded; split identity resolution from application if approaching the repository's 500-line file limit.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T13.1 | plans 11, 12, 8 | NEW history finalizer identity/number resolution | AC41 | Existing appointment/number preserved, new visit once, duplicate/competing live state reviewed |
| T13.2 | T13.1 | Transactional clinical join/application | AC42 | Both arrival orders, missing diagnosis waits, changed note review, effect+acks+audit atomic |
| T13.3 | T13.2 | Historical side-effect suppression/pointer guard | AC43 | No delayed queue/SMS events, different serving pointer unchanged, same-row pointer conflict reviewed |
| T13.4 | T13.1 | NEW live-resume comparison service | AC44 | Active local history retained, no blind call/serve replay, fresh version-bound explicit-resume proposal |

## Tests

- Existing appointment with existing queue keeps IDs/real number and counter; existing appointment with no queue receives one server number; secretary new visit from a prepared existing patient receives one canonical identity/provisional mapping.
- Duplicate action and different-action same visit converge or review; concurrent online cancellation, diagnosis edit, queue finalization and patient change never get silently overwritten.
- Diagnosis-first and history-first finish identically; missing/ambiguous/changed diagnosis never completes. Inject failure after each canonical/ack/audit write and verify total rollback.
- Historical import does not send queue/SMS events and does not set another patient serving. Current pointer referencing the imported row requires explicit reconciliation before an inconsistent final state is committed.
- WAITING then CALLED then FINISHED revisions for one local visit converge on one canonical history, with compatible covered predecessors terminally acknowledged. Cash-first/history-first/diagnosis-last plus a crash before application still converges through bounded authenticated retries.
- Reconnect with active local entries preserves them, produces fresh version checks and never replays old serving transitions. Delayed valid finished evidence works after grant expiry without restoring offline capture authority.

## Out of scope

- O1: Native packaging, LAN/cross-device networking and closed-app sync guarantees.
- O2: Patient/Administrator operational offline work.
- O3: Secretary first-time record creation or queueing unsynced new-patient drafts.
- O4: Offline gateways/non-cash/refunds/full-discount actions, account links/invitations, MFA changes, documents, SMS sending, reports/backups, scheduling or price editing.
- O5: Directory/history dumps, generic API caching and stored Clerk credentials as offline identity.
- O6: Automatic record merges/refunds, silent amount correction and weakened permissions/MFA.
- O7: Global queue freshness, immediate disconnected revocation and a broad online freeze; no new lane/priority policy.
- O8: Hardware/time attestation, security against compromised unlocked apps and recovery after destroyed storage.
- O9: Offline discovery of secretary-created visits on the doctor device; post-sync exact doctor note remains plan 12.
- Billing/cash application belongs to plan 15; owner-confirmed reconciliation/live-resume presentation and action belongs to plan 16. This plan provides the guarded comparison seam and refuses unsafe automatic transitions.

## Acceptance

- Spec: AC41, AC42, AC43, AC44.
- Technical: existing identities/numbers retained, server allocation for new history, no delayed operational messages, no diagnosis-free completed record and no serving-pointer corruption. No schema addition expected beyond plan 3's history/provenance fields.

## Verification

- Existing root commands: `npm run lint`, `npm run db:validate`, `git diff --check`.
- NEW tests to add/run from `server/`: `npm exec -- tsx tests/unit/offline-history-validation.test.js`; `npm exec -- tsx tests/run-integration-test.js tests/integration/offline-history-finalization-flow.test.js`, with a verified dedicated disposable local database.
- Existing safe regressions: `npm --prefix server run test:queue-order`, `npm --prefix server run test:appointment-check-in`, `npm --prefix server run test:staff` and `npm --prefix server run test:secretary-walk-in` after database isolation is checked where needed.
- Manual: compare before/after canonical IDs, serving pointer, queue counter, diagnosis, provenance and message outbox counts for synthetic partial-outage scenarios. Planned checks are not reported as passes.

## Expert skills to apply

- `lean-build`: explicit historical finalization with the existing domain invariants, not replay of arbitrary live HTTP calls.
- `migration`: mixed-version payload/identity compatibility and pending-history preservation through disable/rollback.

## Risks and stop points

- Missing reviewed exact identity, pointer-conflict or post-sync diagnosis contract: stop rather than guessing patient/visit or weakening live guards.
- A broader online freeze or priority-order change is not authorized. Preserve evidence and require review for partial-outage collisions.
- Shared pricing/schema ownership must be settled before automatic-bill provenance changes. No commit/push/production migration occurs in this planning task.
