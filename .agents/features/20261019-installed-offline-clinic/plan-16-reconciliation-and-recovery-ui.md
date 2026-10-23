---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 16: Review, unlock recovery and explicit return to live

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D7, D8, D10, D14, D17, D18, D19, D21.
- Spec revision: 1
- Depends on: plans 10, 12, 13 and 15; consumes the reviewed plan 4 key-recovery and plan 9 sync contracts.
- Status: planned
- Estimate: about 850-1,000 changed lines including tests, in three independently reviewed parts of about 280-350 lines: review transport/presentation, authorized decisions/recovery integration, then live-resume integration. Mandatory split at each phase boundary; split further rather than exceeding 400 lines per part.

## Goal

Authorized personnel can see why their work is waiting, compare it with current server state and perform only resolutions their existing role permits. The original user can recover a sealed device online without losing pending evidence. A secretary returns unfinished turns to live operation through a fresh version-checked confirmation, with official number mapping and no silent serving-pointer overwrite.

## Evidence (checked in the repository)

- `client/src/pages/common/WalkInRegistrationPage.jsx:417` presents duplicate candidates; `:456` selects an existing patient; `:469` explicitly confirms a different person. Reuse those decision semantics for patient-only registration drafts; do not reuse the regular visit-creation submit handler.
- `server/src/services/walkInService.js:102` separates patient creation; `:127` raises `WALK_IN_DUPLICATE_CANDIDATES`; `:181` audits the different-person override. Plan 10 owns the corresponding offline-domain primitives.
- `server/src/routes/staffRoutes.js:45` requires OPD Staff and `:46` the existing operations permission. Review endpoints must retain the role's owning permissions rather than granting every staff member all offline work.
- `client/src/contexts/AuthContext.jsx:108` stores the resolved online user in memory; `:244` handles session expiry; `:351` begins logout. Recovery must reauthenticate the original account instead of restoring that in-memory object as a fake online session.
- `client/src/pages/doctor-secretary/SecretaryQueuePage.jsx:354` changes the live queue; `:371` retains its diagnosis guard. Historical completion and explicit live resume must not silently call these controls with stale offline state.
- `server/src/services/queueOrderService.js:113` owns canonical ordering. Return-to-live compares fresh canonical facts and does not change that policy.
- `client/src/pages/common/PaymentWorkspacePage.jsx:623` renders official receipts. Received/staged/conflicted cash must remain distinct until plan 15 reaches APPLIED.

## Phases

### Phase 1: scoped review transport and honest presentation

- Extend the proposed `server/src/routes/offlineRoutes.js`, mounted once by plan 4, with Phase 1-reviewed `GET /api/offline/review` and `GET /api/offline/review/:actionId`. Add proposed `offlineReviewController.js` and a narrowly scoped projection service if needed.
- Reads are authenticated online and scoped by current role, permissions, assigned doctor, original capture ownership and permitted resolution responsibility. Include only the original capture's necessary fields, relevant canonical state, versions and an actionable reason. Cross-doctor and cross-account ID probes must not reveal existence or diagnosis content.
- Add proposed `client/src/offline/OfflineReviewWorkspace.jsx` and extend `client/src/services/offlineService.js` through its existing reviewed seam. Use bounded pagination and role-specific detail panels rather than dumping every hospital capture to the client.
- Map durable server states RECEIVED and WAITING_DEPENDENCY to pending/waiting presentation, NEEDS_REVIEW to Needs attention, and only APPLIED or explicitly terminal RESOLVED to terminal outcomes. A server receipt is not proof of an officially completed visit or paid bill.
- Show original versus current state, waiting dependency, responsible role, captured/device and server times, and pending cash count/amount. Keep immutable originals; diagnostics/logs use correlation IDs without raw clinical/cash payloads.
- Part A ends with role-scoped read tests and status presentation. No resolution control is released before its domain handler is available.

### Phase 2: authorized decisions and same-account recovery

- Add the reviewed thin `POST /api/offline/review/:actionId/resolutions` transport. Accept a closed set of typed decisions, the expected action/entity version and a stable resolution identity; delegate to domain handlers owned by plans 10, 12, 13 and 15.
- Staff duplicate decisions are explicit existing-record selection or different-person confirmation. They create no queue, merge no clinical history and grant no account connection. Use plan 10's idempotent patient-only outcome.
- Doctor diagnosis conflicts are resolved only by the authorized assigned doctor through plan 12's clinical handler. Secretaries cannot author/overwrite a diagnosis. Changed-authority or ambiguous-identity items remain reviewable, not force-applied.
- Cash detail shows immutable money/reference/time and current bill/payment state. Plan 15 guards any permitted financial decision. Offer no generic `mark paid`, blind retry, delete evidence, automatic refund or override-current-version control. Refund work links only to a separately authorized online procedure if one actually exists; otherwise show the responsible next action without fabricating an endpoint.
- Every permitted resolution commits its outcome, durable acknowledgement and attributable audit atomically in the owning domain. Preserve local encrypted payload until that terminal acknowledgement is fetched and verified; repeat resolution requests cannot double-create a patient/payment.
- Connect the local unlock screen to plan 4's original-user ONLINE recovery flow. Keep the vault sealed until fresh Clerk authentication plus required personnel assurance authorizes key recovery. Verify the account/device binding before rewrapping; another account cannot recover or drain this user's work.
- After recovery, unlock the same pending vault and resume plan 9's eligible drain. Wrong-account sign-in, cancellation, MFA failure or interrupted rewrapping preserves the old vault and original pending data. Never send a local phrase in URLs/logs.
- Part B ends after typed resolution and recovery interaction tests. This plan does not redesign the cryptographic recovery protocol.

### Phase 3: explicit version-checked return to live

- Add the Phase 1-reviewed thin `POST /api/offline/queue-resume` route, delegating canonical transition/number checks to plan 13. Require the nominated secretary's current authorization, claim/session, expected queue/session versions, explicit active-row decisions and a stable resume identity.
- Fetch a fresh canonical view first and show each unfinished WAITING/CALLED/SERVING local turn beside any exact existing appointment/queue mapping. New local arrivals obtain authoritative identity/number only through the server's reviewed domain path. Never guess a demographic match or reuse a temporary label as an official number.
- Require owner confirmation of active/called/serving handling and any permitted pointer transition. Use compare-and-set against fresh server/session state; if another device changed it, refresh and review again. A conflicting serving patient must remain protected.
- Explicitly include `FINISHED_SAME_POINTER` review items: a pre-outage canonical SERVING row may have been finished locally while its pointer still references it. Show its exact canonical diagnosis/history and current session version. The authorized owner may confirm a single transaction that applies compatible completion/acknowledgement/audit and clears only that exact unchanged pointer. A different pointer, changed row/version, missing diagnosis or another serving patient refuses/refreshes the proposal. Never infer this permission from ordinary history upload.
- Imported FINISHED history never overwrites the live serving pointer. Do not blindly replay stale call/serve events or mark all local active turns finished. Preserve unresolved local rows and any patient handoff while the operator decides.
- The explicit confirmed same-row transition above is separate from silent FINISHED import: it cannot set a different patient serving or replay an old serving sequence. After its successful domain application, use Plan 8's bounded wake-up to attempt dependent cash and acknowledge compatible covered history revisions.
- End local operation/release authority only after the explicit handoff is acknowledged and pending ownership is accounted for. Other online activity is not broadly frozen while this review occurs.
- Part C ends with end-to-end active-row mapping and concurrent-live-change tests, including number changes explained to the secretary.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T16.1 | plans 10, 12, 13, 15 | Proposed scoped review GETs and workspace | AC54 | Exact original/current/reason/role projection; cross-account/doctor probes refused; RECEIVED never rendered Synced. |
| T16.2 | T16.1, plan 10 | Typed staff duplicate controls and patient-only domain delegate | AC55 | Explicit existing/different-person choices; repeated decision creates at most one patient and no queue/history merge. |
| T16.3 | T16.1, plan 4 | Recovery link and same-account pending-vault return | AC56 | Forgotten phrase recovered online with required assurance; wrong account and interrupted recovery retain sealed work. |
| T16.4 | T16.1, plans 10, 12, 13, 15 | Typed resolution transport, audit and terminal cleanup | AC57 | Role/permission/version checks; audit atomicity; payload retained until terminal acknowledgement; no generic refund. |
| T16.5 | T16.4, plan 13 | Explicit queue-resume transport and confirmation UI | AC58 | Fresh canonical mapping, owner confirmation, CAS conflict, official numbers, protected serving pointer and no stale replay. |

## Tests

- Proposed `server/tests/integration/offline-review-flow.test.js`: scoped list/detail, typed authorization negatives, duplicate resolution, repeat decision, audit rollback and immutable money evidence.
- Proposed `server/tests/integration/offline-queue-resume-flow.test.js`: unfinished/called/serving mapping, canonical number allocation, same-action retry and pointer/version race.
- Include FINISHED_SAME_POINTER with diagnosis: confirmation completes and clears only its unchanged pointer once; a concurrent different serving patient is untouched and blocks stale confirmation. Cash waiting on that completion becomes eligible automatically after the authorized transition.
- Proposed `tests/e2e/offline-review.spec.js`: local received/waiting/review display, role-specific decisions, keyboard/focus/320px layouts, no clinical text visible to unrelated role.
- Extend the plan 7 proposed `tests/e2e/offline-unlock.spec.js` for recovery navigation only; reuse plan 4's key-recovery tests rather than inventing a second protocol.
- Lost response after resolution and logout/account switch before local cleanup both retain pending encrypted work until the confirmed terminal result is retrieved.

## Out of scope

- O1: Native/LAN deployment and guaranteed background sync while closed.
- O2: Patient and Administrator operational offline workflows.
- O3: Secretary first-time registration or queueing staff drafts before official sync.
- O4: Offline gateways/non-cash/refunds/full-discount settlement, account connection/invitations, MFA policy changes/recovery, documents, SMS, reports, backups, schedules and price editing. Online vault-key recovery is distinct from MFA recovery.
- O5: Full directory/history access, blanket API caching and persisted Clerk credentials.
- O6: Automatic clinical/patient merges, silent amount adjustment/refund and permission weakening.
- O7: Globally fresh disconnected queues, instant revocation and broad online freezes.
- O8: Tamper-proof devices/time, compromised unlocked app protection and recovery after destroyed storage.
- O9: Offline doctor discovery of another device's new visit; plan 12 provides identified post-sync documentation.
- Cryptographic recovery is plan 4; domain business application remains plans 10/12/13/15; final clinic qualification is plan 17.

## Acceptance

- Spec: AC54, AC55, AC56, AC57, AC58.
- Reviewed endpoints expose a closed typed workflow and preserve current role/domain authority. No generic force-apply capability exists.
- Durable received capture never appears officially Synced/paid/completed until the application outcome supports that statement.
- No new schema migration is expected: this plan consumes action/reconciliation provenance from plans 2/3 and the existing domain migration slices. Missing persistence requirements return to those reviewed owners before implementation.

## Verification

- Existing commands against synthetic isolated localhost fixtures: `npm run lint`, `npm run build`, `npm run db:validate`, `npm --prefix server run test:staff`, `npm --prefix server run test:doctor`, `npm --prefix server run test:secretary-walk-in`, `npm --prefix server run test:payment-foundation`, `npm run test:e2e`.
- New server scripts to ADD to `server/package.json` and the root aggregate: `test:offline-review` runs `tsx tests/run-integration-test.js tests/integration/offline-review-flow.test.js`; `test:offline-resume` runs the corresponding `offline-queue-resume-flow.test.js`. Run `npm --prefix server run test:offline-review` and `npm --prefix server run test:offline-resume` after registration.
- New built-preview command using plan 7's config: `npx playwright test --config playwright.offline.config.js tests/e2e/offline-review.spec.js tests/e2e/offline-unlock.spec.js`.
- Manual: recover a vault with pending diagnosis/cash as its original user; inspect a duplicate decision; compare an unpaid/changed bill with its cash evidence; finish explicit queue handoff while a separate online client changes the canonical queue; verify the version conflict is explained and no active patient is silently displaced.

## Expert skills to apply

- `lean-build`: keep transport thin and reuse each domain owner; do not build a universal reconciliation engine.
- `migration`: recovery and acknowledgement preserve old envelopes/action identity until terminal resolution; no destructive cleanup on account switch.
- `verify-and-stop`: prove exactly the listed review/recovery/handoff outcomes and report unavailable role/provider evidence honestly.

## Risks and stop points

- Phase 1 must approve review/resolution/resume contracts and recovery design. If required domain handlers are absent, finish their owning reviewed plan before adding a button or generic mutation.
- Original captured money cannot be erased because a bill conflict is inconvenient. Preserve amount/reference, responsible-role reasoning and the separate online refund boundary.
- Recovery is impossible after browser storage destruction; do not imply key recovery reconstructs absent ciphertext.
- No commit, push, production connection, public tunnel or payment-provider mutation is authorized by this plan.
