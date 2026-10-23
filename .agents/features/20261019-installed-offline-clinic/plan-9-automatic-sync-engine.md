---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 9: Automatically synchronize pending work without duplicate effects

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D14, D17-D21
- Spec revision: 1
- Depends on: Plans 6-8; Plan 4 online authority/recovery contracts; reviewed Phase 1 design.
- Status: planned
- Estimate: approximately 300-400 changed lines per reviewed part. Split after the pure dependency scheduler and lease tests, before browser/status integration, if the phase would exceed that budget.

## Goal

The open app automatically sends supported encrypted pending work when the API is reachable and the same user has a valid online session. It resumes safely after restart, retries or lost responses, and distinguishes server receipt from actual application of the clinic action.

## Evidence (checked in the repository)

- `client/src/services/api.js:5`, `:20`: a fresh token provider supplies normal online requests. Do not persist its returned bearer token with offline actions.
- `client/src/services/api.js:51`, `:61`: session-expired and MFA events already exist. Observe them to pause the drain rather than inventing offline authentication.
- `client/src/components/common/PwaExperience.jsx:86`: browser network hints already exist, but they cannot prove API reachability.
- `client/src/contexts/AuthContext.jsx:203`: online local-role resolution is asynchronous. Offline unlock alone cannot start authenticated replay.
- `server/src/services/doctorModuleService.js:1043`, `:1355`: completion waits for diagnosis. A single global FIFO that stops at that dependency would deadlock valid later work.
- `package.json:12`: lint includes `client/src`, `server/tests` and `tests`; there is no TypeScript/typecheck command to invent.

## Phases

### Phase 1: Build an explicit durable-action client

- NEW `client/src/offline/actionQueue.js` uses Plan 6's encrypted vault transactions. Create the UUID, captured payload, version and content digest once at the first committed capture; preserve them through every retry. Domain workspaces explicitly call this API.
- Only the Phase 1 allowlisted action kinds may enter the queue. Do not add a generic Axios interceptor that queues arbitrary failed payment, document, role or record-link calls. Do not replay uncertain ordinary live API requests as if they were safe offline events.
- NEW `client/src/offline/syncScheduler.js` selects ready actions and their dependencies. An accepted/waiting history or bill must not prevent sending a later diagnosis, cash observation or unrelated registration. A cash observation may be durably received while its eventual credit waits.
- Lease the drain per vault/user/device. Use Web Locks where available or an explicitly tested IndexedDB atomic transaction lease; a non-atomic localStorage boolean is not sufficient. A stale lease may be recovered, while the server remains the final deduplication authority.
- Extend NEW-from-Plan-4 `client/src/services/offlineService.js` for `POST /api/offline/actions` and `GET /api/offline/actions/:actionId`; include the registered device/grant proof without storing a Clerk bearer token.

### Phase 2: Connect API reachability, authentication and status

- NEW `client/src/offline/useOfflineSync.js` runs only in the limited offline workspace or authenticated preparation/recovery surface. Attempt on startup, visibility/resume, online hint and a bounded jittered backoff while the app is open. Do not rely on OS scheduled background work.
- Probe the actual configured API health endpoint with no cache and a bounded timeout. `navigator.onLine=true` is a hint, not a successful probe. Avoid treating the frontend's own cached HTML as API health.
- Acquire the current same-user online session and required personnel assurance before submitting. On 401 or required MFA, stop attempts and expose Sign in to sync; after that user authenticates, resume. On changed permission/assignment, retain the sealed work and show the owning-role review/support path; do not submit it as the newly signed-in account.
- Implement NEW `client/src/offline/OfflineOnlineSyncBridge.jsx` at Plan 7's lazy mount seam. Once the API is reachable, mount the existing Clerk/auth integration for online validation only, acquire ephemeral tokens and resolve current role/MFA. Keep the local workspace/vault intact, and compare the real online user with its owner before enabling the drain. If necessary show Sign in to sync and return to that vault after authentication. Do not require this bridge, Clerk script or a token during cold offline boot.
- When capture authority expired, use Plan 6/7's freshly authenticated online drain-only unlock with the original phrase or Plan 4 recovery. Open only pending captures/status for the same user; never use this route to renew capture authority or expose expired roster snapshots.
- Preserve local encrypted payload through `RECEIVED` and `WAITING_DEPENDENCY`. Store the durable server acknowledgement before any local cleanup. Only `APPLIED` or an explicit durable resolution makes the row terminal; `NEEDS_REVIEW` keeps the captured facts accessible to its authorized owner.
- Poll status with bounded retries for server-received items instead of recreating their IDs. Re-POST unchanged RECEIVED/WAITING_DEPENDENCY actions using the original identity/hash to request Plan 8's bounded reevaluation after dependency changes or a crash; a status GET is read-only and cannot be the only progress mechanism. Do not auto-reapply NEEDS_REVIEW items. If a response was lost, query/retry the same identity and reconcile its hash/outcome.
- NEW compact `client/src/offline/OfflineSyncStatus.jsx`: show Pending sync, Syncing, Synced and Needs attention; include waiting reasons, pending count and last successful server check. Explain that a closed app resumes when reopened online. Never color a mere receipt as fully synced clinic work.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T9.1 | Plans 6, 8 | NEW `actionQueue.js`, `syncScheduler.js`; single-drain lease | AC28 | NEW `tests/unit/offline-sync-scheduler.test.js`: completion waiting, later diagnosis/unrelated work continues |
| T9.2 | T9.1; Plan 7 | NEW `useOfflineSync.js`; API health and wake-up events | AC26 | NEW built-preview `tests/e2e/offline-sync.spec.js`: browser online/API down, then reachable automatically drains |
| T9.3 | T9.2; Plan 4 | Existing API/auth event seams and new sync pause/resume | AC27 | Same-user 401/MFA pause and reauthentication test; no cross-account replay |
| T9.4 | T9.1; Plan 8 | Receipt/status adapter and encrypted acknowledgement transaction | AC29 | Two tabs, stale lease, commit then response loss, process restart; one effect and retained payload |
| T9.5 | T9.2-T9.4 | NEW `OfflineSyncStatus.jsx` and status polling | AC30 | Receipt versus application/waiting/review UI assertions; reopen-online resumes |

Each primary AC above appears in one task row only. Plan 17 repeats the complete outage scenarios as release qualification rather than claiming new primary ownership.

## Tests

- Pure scheduler tests do not need a database and must exercise dependency graph order independently of insertion order.
- Built-preview tests use the synthetic isolated fixture/harness introduced by Plan 7, not production identities or a development service worker.
- Inject timeout before request, timeout after server commit, network flapping, another tab's drain, quota failure while recording acknowledgement, incompatible action version and missing token provider.
- Verify cash collection facts and diagnoses remain encrypted and recoverable when the drain is stopped, grants have expired or a captured event is received but blocked.
- Cold-open `/offline` without Clerk, reconnect, lazily establish online same-user auth and automatically drain; repeat with an expired capture grant and prove drain-only access never enables capture.
- Stage cash/history before diagnosis, crash before application, then upload the diagnosis last; authenticated retries and related wake-ups must complete the compatible chain without manual review or head-of-line starvation.

## Out of scope

- Spec O1-O9: no native/LAN or guaranteed closed-app sync; no Patient/Admin offline; no secretary new-patient creation/queueing; no non-cash/provider/refund/link/document/report/schedule/price-policy work; no directory dump/Clerk token persistence; no auto-merges or weakened permission checks; no global-live or immediate revocation claim; no hardware/storage-loss guarantee; no doctor discovery of a visit created elsewhere while disconnected.
- Domain registration/history/diagnosis/billing handlers are owned by Plans 10-15. Cross-role review/live resume belongs to Plan 16.

## Acceptance

- Spec: AC26, AC27, AC28, AC29, AC30.
- No false Saved or Synced indicator; no blanket queuing of normal failed APIs; no dependency starvation.
- Foreground restart/retry behavior is proved with two tabs and a lost response; no background-sync guarantee is required.

## Verification

- Existing commands: `npm run lint`, `npm run build`.
- Add a NEW `test:offline-sync-unit` root script running `node --test tests/unit/offline-sync-scheduler.test.js`; run it after creation.
- Use NEW-from-Plan-7 `playwright.offline.config.js`: `npx playwright test --config=playwright.offline.config.js tests/e2e/offline-sync.spec.js` after building and selecting its disposable localhost fixture. This config/test does not exist on the planning baseline.
- `git diff --check`; no database changes are expected in this phase because Plans 2-3 own persistence.

## Expert skills to apply

- `lean-build`: explicit allowlist and narrow service adapters; avoid a generic offline request framework.
- `migration`: preserve action/vault version readers and replay identity across updates.
- `verify-and-stop`: prove the scheduler and retry conditions before extending domain features.

## Risks and stop points

- If an action lacks stable identity or a server durable acknowledgement contract, do not enable its drain.
- If logout/switching accounts destroys a vault, or a failed acknowledgement write deletes a payload, stop and repair the storage boundary before workflow integration.
- Preserve the user's no-push instruction. A passing local test does not authorize a commit, public tunnel, production test or rollout.
