---
artifact: spec
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: spec-approved
risk: high-risk
---

# Installed offline clinic workspaces

- Feature id: 20261019-installed-offline-clinic
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk (patient data, offline access, clinical history, cash, concurrency, migrations)
- Approved by: user, 2026-10-19, following the summarized scope and the instruction to create phase-by-phase development plans.
- Related decisions: `.agents/decisions/0001-payment-release-reverification-exceptions.md`, `.agents/decisions/0002-account-connection-reverification-exception.md`; proposed `.agents/decisions/0003-offline-clinic-draft-and-replay-boundaries.md`.
- Supersedes: the provisional implementation assumptions in `.agents/features/20261016-offline-operation/`. Those files remain historical proposals; their earlier approval labels do not approve this feature's plans.
- Planning baseline: `128d8ec51fb7ef3f4b0d60c32fecfd7fa56b2f75` on `offlineModeImplementation`. Revalidate shared pricing files against the reviewed `20261019-secretary-price-rules` work before implementation touches them.

## Problem

The installed PWA currently caches its shell and shows a connection-required screen during an outage. Clinic personnel need to continue a limited set of local workflows and reopen the prepared app offline, then synchronize without losing patient drafts, diagnoses, queue history, or cash evidence. Each device works independently; installing the app does not create a local clinic network.

Facts found in the code:

- `docs/proposed-project.md:91` explicitly prohibits operational offline caching and clinical/financial replay. This approved future scope must be recorded there before operational implementation; it must not be described as already delivered.
- `client/vite.config.js:105` configures the static app-shell cache and excludes API/socket navigations. `client/src/main.jsx:16` places `ConnectivityGate` outside Clerk and the application auth provider.
- `client/src/components/common/PwaExperience.jsx:78` replaces the app on the browser's offline hint. `client/src/contexts/AuthContext.jsx:108` keeps the local user in memory; `client/src/routes/ProtectedRoute.jsx:21` requires a live-resolved user. Persisting that user and pretending it is a Clerk login is not an acceptable offline bootstrap.
- `client/src/pages/doctor-secretary/SecretaryWalkInPage.jsx:40` sets `allowNewPatient={false}`; `server/src/services/doctorModuleService.js:2058` rejects secretary new-patient input.
- `server/src/services/walkInService.js:102` separates patient creation, but the regular walk-in workflow also creates an appointment and queue. A patient-only draft needs its own application adapter.
- `server/src/services/doctorModuleService.js:1043` requires an in-consultation appointment and serving queue for live diagnosis entry; `:1355` requires a diagnosis before live completion. Directly replaying offline calls through these live routes cannot safely implement historical completion.
- `server/src/services/staffOperationsService.js:632` requires an officially completed visit before ordinary billing; `:669` and `:677` call gateway cancellation/expiry. Offline cash needs separate staging and application, not queued calls to this function.
- `server/prisma/schema.prisma:634`, `:641`, and `:660` enforce one doctor/day session, one queue per appointment, and unique official queue numbers. These identities remain authoritative.
- `server/src/services/staffOperationsService.js:197` and `server/prisma/schema.prisma:954` now use doctor-owned rates. Older global-price assumptions are stale.
- `.agents/state/tasks.md:9` records reviewed pricing work sharing the schema, billing, and payment UI. Establish its stable reviewed baseline and file ownership first; this task does not authorize committing or pushing it.
- `playwright.config.js:22` starts Vite development. Offline service-worker qualification requires a built-preview harness. `server/tests/run-integration-test.js:13` sets test mode without isolating the database.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What runs offline? | Extend the existing installed PWA; devices work independently and sync later. | User selected independent devices over a shared local server. |
| D2 | Which roles are included? | OPD Staff, Doctor Secretary, and Doctor. Patient and Administrator operational offline work is outside this first version. | This is the discussed clinic scope. |
| D3 | How is a device prepared? | Require online Clerk sign-in, current personnel MFA, active local role/permissions, explicit daily preparation, a permitted dataset, and a server-issued device/role/scope grant. | Installation alone supplies neither authority nor clinic data. |
| D4 | Can the app reopen offline? | Yes, through a dedicated local workspace unlocked with a separate passphrase; it is not a Clerk sign-in or a general application session. | User accepted the installed-app reopening flow after the passphrase explanation. |
| D5 | How long is offline access valid? | Until the prepared clinic-day boundary, capped at 12 hours from preparation. The boundary is server-computed in the hospital timezone; new capture stops at expiry. | User selected the clinic-day/12-hour option. |
| D6 | What is downloaded? | Only selected existing patients and today's eligible visits/queue facts needed for the role, plus the assigned doctor's permitted rate snapshots. No entire hospital directory, historical record dump, or blanket API cache. | Limits device exposure while allowing the agreed work. |
| D7 | What happens when the phrase is forgotten? | Preserve the sealed work. Recovery requires the original user's online authentication and fresh personnel assurance; it cannot reset access offline or silently erase drafts. | Recovery must not sacrifice unsynced clinical or cash evidence. The technical key-recovery design is a Phase 1 review gate. |
| D8 | Can staff register a new patient? | Staff capture a new-patient registration draft locally. On sync, patient-only creation and duplicate checks produce an official record or a review item; no visit/queue is implied. | User confirmed staff drafts and asked to retain new-patient registration. |
| D9 | Who can the secretary queue? | Existing patients explicitly prepared on that device. A first-time staff draft cannot enter the electronic secretary queue before registration sync; use the clinic's manual handoff in the meantime. | User chose existing patients only and this restriction was repeated in the confirmed summary. |
| D10 | What can the doctor document? | Capture diagnosis drafts for eligible assigned appointments already prepared on the doctor's device. A visit created only on a disconnected secretary device needs manual notes and identified doctor documentation after sync before official completion. | Independent devices cannot discover or automatically correlate a new visit. Standard live diagnosis guards remain unchanged. |
| D11 | What does Complete mean offline? | Finish the local queue turn and allow the next patient to be served, recording the actual local sequence. Official clinical completion still requires the doctor's diagnosis and server validation. | Keeps the line moving without fabricating completed clinical records. |
| D12 | Can new bills be created? | Yes, for locally finished consultations, using prepared doctor rates and the existing charge-entry/line-item/discount arithmetic and full-payment rules. Preserve the captured bill snapshot; changing clinic price rules stays online. | User explicitly selected new consultation bills, not just already posted bills. |
| D13 | What money can be taken offline? | Cash onsite only, with collection time, amount and mandatory paper-receipt reference. A zero-total/full-discount settlement, card, QR, e-wallet, hosted checkout, refund, or provider verification is not an offline cash action. | User selected cash onsite; physical cash evidence must remain distinguishable from gateway proof. |
| D14 | When is a cash payment official? | Save the cash observation even while its visit/diagnosis/bill dependencies wait. Apply one canonical payment only after clinical and financial checks; preserve conflicts for review. | Cash may already be in the drawer even when the server cannot yet credit the bill. |
| D15 | Who owns the offline queue? | One nominated device per doctor/clinic session, enforced online during preparation, with local single-writer control. Preserve the existing lane/priority policy on the prepared snapshot. Do not add a broad freeze of other online operations. | Prevents competing offline boards without silently changing the online product. Partial outages can still produce review items. |
| D16 | What numbers and live state are shown? | Preserve already issued queue numbers; use clearly provisional labels for new offline arrivals. Label the board as local/stale, never globally live. | An offline device cannot allocate authoritative global numbers or see remote arrivals/cancellations. |
| D17 | Is sync automatic? | Yes while the app is open, unlocked as needed, and the API is reachable. Resume on reopening online. Pause for expired authentication; do not promise OS/background sync while closed. | User asked for automatic sync; browser online hints alone do not prove API access. |
| D18 | Who validates replay? | The server rechecks current account, role, permission, doctor assignment, entity versions, grant provenance and business rules. Stable action identity plus domain deduplication prevents repeat effects. | Old offline authority must not bypass current server controls. |
| D19 | How are dependencies and conflicts handled? | Durable receipt/staging is separate from canonical application. Waiting completion cannot block diagnosis or unrelated work. Conflicts remain visible with their original values and an attributable permitted resolution. | Avoids replay deadlocks, false Synced states and silent overwrites. |
| D20 | What is shipped now? | Specification and development plans only. Implementation, migrations, production changes, commits, pushes and rollout require their own authorized stage. | User requested phased development and explicitly withheld further pushes. |
| D21 | How long does pending work survive? | Access expiry, logout, account switch and app updates lock rather than erase unsynced work. Never auto-expire pending cash or diagnoses. Retain durable deduplication identity while delayed replay is accepted. Remove sensitive local payload only after durable terminal application/resolution. | Access validity and data retention are different obligations. |
| D22 | Which earlier proposals apply? | This spec supersedes the old cold-start ban, diagnosis deletion, secretary first-time registration, pre-existing-bill-only cash and patient offline proposals. Align the source of truth and record the reviewed pricing baseline before implementation. | Earlier plans conflict with both current code and the confirmed scope. |

## Out of scope

- O1: Native application packaging, a shared LAN/local server, cross-device networking, and guaranteed sync while the app is closed.
- O2: Patient self-service and Administrator operational offline work.
- O3: Secretary creation of official first-time patient records or electronic offline queueing of unsynced first-time registrations.
- O4: Offline gateway operations, non-cash methods, refunds, full-discount settlement, account linking/invitations, MFA enrollment/recovery, document upload/release, SMS, reports, backups, scheduling changes and clinic price-rule editing.
- O5: A full patient directory, all historical clinical records, generic API caching, and persisted Clerk tokens/passwords as an offline identity mechanism.
- O6: Automatic patient/clinical-record merges, silent amount corrections, automatic refunds, or general permission/MFA weakening.
- O7: Globally current queue ordering or immediate remote revocation while devices cannot communicate; a broad online clinic freeze is not approved.
- O8: A promise of hardware attestation, tamper-proof local time, encryption against a compromised unlocked app, or recovery after browser storage/device destruction.
- O9: Doctor-side offline discovery of visits first created on another disconnected device; those visits use manual notes and post-sync doctor reconciliation.

Every plan repeats these exclusions by stable ID. Its additional deferrals must identify the owning later plan.

## Acceptance criteria

The primary plan/task/test mapping is in `prompts.md` and each plan's traceability table. Each AC has one primary owner; later integration tests may exercise it again.

- AC01: THE SYSTEM SHALL persist device, role/scope grant, expiry and queue-authority provenance separately from existing Clerk/MFA identities.
- AC02: WHEN two devices request authority for the same doctor/clinic session, THE SYSTEM SHALL grant at most one active offline queue claim and retain prior claim provenance.
- AC03: WHEN authorization persistence is added or rolled back, THE SYSTEM SHALL preserve existing records and refuse a rollback that discards dependent or unresolved offline work.
- AC04: THE SYSTEM SHALL distinguish durable received captures, waiting dependencies, review items and applied canonical records.
- AC05: WHEN the same action identity is submitted again, THE SYSTEM SHALL return its existing outcome; IF its content differs, THEN THE SYSTEM SHALL reject the mismatch without another effect.
- AC06: THE SYSTEM SHALL retain unresolved captures and sufficient replay identity for every accepted delayed replay, including cash replay beyond seven days.
- AC07: WHEN an active permitted personnel user with current online MFA prepares a device, THE SYSTEM SHALL issue only that user's allowed offline scope.
- AC08: THE SYSTEM SHALL compute grant expiry as the earlier of the server-defined clinic-day boundary and preparation plus 12 hours, refusing preparation when the applicable boundary cannot be established.
- AC09: WHEN a prepared grant is altered, belongs to another device/user, or has an unsupported format, THE SYSTEM SHALL refuse offline workspace access.
- AC10: WHEN the original permitted user recovers a vault online with fresh required assurance, THE SYSTEM SHALL restore key access without deleting pending payloads and SHALL audit the recovery.
- AC11: THE SYSTEM SHALL prepare only role-authorized selected patients, eligible same-day visit/queue facts and form prerequisites, without a hospital-wide directory or historical record dump.
- AC12: WHEN rates are prepared, THE SYSTEM SHALL include the assigned doctor's permitted rate identities, revision/version and exact amounts without changing historical bill amounts.
- AC13: IF a required dataset is incomplete, stale during preparation, exceeds its documented bound or cannot be verified, THEN THE SYSTEM SHALL withhold the Ready for offline state.
- AC14: THE SYSTEM SHALL store sensitive offline snapshots and captures as authenticated ciphertext, without raw passphrases, Clerk bearer tokens or sensitive API responses in ordinary caches/localStorage.
- AC15: WHEN a local save succeeds, THE SYSTEM SHALL report saved offline only after its storage transaction commits; IF storage fails, THEN THE SYSTEM SHALL show failure without implying a saved record.
- AC16: WHEN access expires, logout/account switch occurs or the app is restarted, THE SYSTEM SHALL preserve unsynced registrations, diagnoses and cash while preventing access by another account.
- AC17: IF required cryptography, durable storage or persistence readiness checks fail, THEN THE SYSTEM SHALL refuse operational offline preparation and explain the failed prerequisite.
- AC18: WHEN a prepared installed app is reopened without a network connection, THE SYSTEM SHALL offer its offline unlock workspace without requiring Clerk initialization.
- AC19: WHEN the correct local passphrase and a valid prepared grant unlock the workspace, THE SYSTEM SHALL expose only its granted role data/actions; wrong phrases SHALL expose no clinic data.
- AC20: WHEN offline access expires or a clock anomaly is detected, THE SYSTEM SHALL stop new capture and lock ordinary offline access while retaining unsynced work; device timestamps SHALL remain identified as device-asserted.
- AC21: WHEN the application or vault format updates, THE SYSTEM SHALL preserve recoverability of pending work and SHALL NOT silently replace an unreadable vault with an empty one.
- AC22: WHEN a capture is submitted, THE SYSTEM SHALL authenticate the current online user and validate permission, assignment, exact scope, grant provenance and bounded payload before accepting it.
- AC23: WHEN a capture is durably staged but not canonically applied, THE SYSTEM SHALL acknowledge receipt separately and SHALL NOT report its clinical/payment action as Synced.
- AC24: IF access, assignment or entity eligibility changed, THEN THE SYSTEM SHALL pause or mark review required without discarding the device's original capture or bypassing current authorization.
- AC25: WHEN a canonical effect is committed, THE SYSTEM SHALL commit its application acknowledgement and audit atomically or commit neither.
- AC26: WHEN the open app confirms API reachability, THE SYSTEM SHALL automatically attempt eligible pending sync using startup/resume/reconnection and bounded retries.
- AC27: WHEN online authentication expires during sync, THE SYSTEM SHALL pause until the same user signs in with required assurance and SHALL retain pending work.
- AC28: WHEN an action waits on a dependency, THE SYSTEM SHALL continue eligible diagnosis and unrelated actions rather than blocking the entire outbox.
- AC29: WHEN tabs, retries, crashes or lost responses repeat a sync attempt, THE SYSTEM SHALL converge on one durable effect and preserve local payload until terminal server application/resolution is confirmed.
- AC30: THE SYSTEM SHALL show Pending sync, Syncing, Synced or Needs attention, including waiting reasons and counts, and SHALL resume closed-app work on the next online opening.
- AC31: WHEN OPD staff capture a first-time patient's details offline, THE SYSTEM SHALL save a registration draft without issuing an official record or queue number.
- AC32: WHEN that draft syncs, THE SYSTEM SHALL create only the permitted patient record or return duplicate candidates for staff review, without creating a visit/queue or automatically merging records.
- AC33: WHEN a staff registration is retried or reviewed, THE SYSTEM SHALL create at most one official patient and retain the attributable outcome.
- AC34: WHEN a secretary registers an offline walk-in, THE SYSTEM SHALL require an existing patient explicitly present in that device's prepared scope and SHALL reject first-time-patient input.
- AC35: WHEN the secretary calls, serves, finishes or skips a local queue turn, THE SYSTEM SHALL persist its sequence/times and allow the next eligible turn without claiming official clinical completion.
- AC36: THE SYSTEM SHALL preserve pre-outage official numbers and clearly distinguish provisional numbers and local snapshot time for new offline arrivals.
- AC37: THE SYSTEM SHALL require the nominated device and local writer authority for offline queue edits, preserving prepared lane/verified-priority ordering without claiming global freshness.
- AC38: WHEN a doctor captures an offline diagnosis, THE SYSTEM SHALL require an eligible prepared appointment belonging to that doctor and SHALL retain the author's original draft.
- AC39: WHEN a secretary-created offline visit has no doctor-side prepared appointment, THE SYSTEM SHALL present the identified pending visit to its doctor after sync for documentation before official completion.
- AC40: WHEN diagnosis and secretary history arrive in either order, THE SYSTEM SHALL retain and match their exact eligible identity without overwriting a changed diagnosis or guessing a match.
- AC41: WHEN queue history applies, THE SYSTEM SHALL preserve existing appointment/queue identities and real numbers or resolve a new visit server-side, with competing live records routed to review.
- AC42: THE SYSTEM SHALL mark the official consultation completed only after a valid doctor diagnosis and a compatible locally finished visit are both available.
- AC43: WHEN completed history is imported, THE SYSTEM SHALL suppress stale queue notifications/SMS and SHALL NOT replace the live currently-serving pointer.
- AC44: WHEN unfinished local work reconnects, THE SYSTEM SHALL retain it for a version-checked explicit return to live operation rather than blindly replaying old call/serve events.
- AC45: WHEN an offline consultation bill is created, THE SYSTEM SHALL calculate it from the prepared rate and the existing permitted line-item/discount rules while retaining exact captured amounts and versions.
- AC46: WHEN offline cash is collected, THE SYSTEM SHALL require a locally finished consultation, CASH method, a paper-receipt reference and the existing full-payment rule; zero-total/non-cash settlements SHALL remain online-only.
- AC47: THE SYSTEM SHALL preserve immutable collected amount/time, bill snapshot, visit reference and receipt reference and SHALL display pending cash count and total without automatic discard.
- AC48: WHILE cash is unsynced or waiting on clinical/financial checks, THE SYSTEM SHALL label its local receipt as provisional and SHALL NOT present a gateway-confirmed or officially paid e-OPD receipt.
- AC49: WHEN an authorized offline bill/cash capture syncs, THE SYSTEM SHALL durably preserve it even when visit/diagnosis prerequisites have not yet applied.
- AC50: WHEN cash is applied, THE SYSTEM SHALL require a valid completed visit and an unpaid compatible bill without settled, unresolved gateway or conflicting payment state, and SHALL make no payment-provider calls in replay.
- AC51: IF rate/bill versions, amounts or payment state conflict, THEN THE SYSTEM SHALL require review, preserve captured values and SHALL NOT silently adjust, overwrite or refund.
- AC52: WHEN cash finally posts, THE SYSTEM SHALL create one bill/payment/line-item effect with its durable acknowledgement and audit, using business identity as well as action identity to detect duplicates.
- AC53: THE SYSTEM SHALL retain the device-asserted actual collection time separately from server receipt/application/verification times and retain the offline provenance on the canonical result.
- AC54: WHEN a review item is shown, THE SYSTEM SHALL display the original capture, server state, responsible role and actionable reason without exposing unrelated patient data.
- AC55: WHEN staff resolve a duplicate registration, THE SYSTEM SHALL use explicit authorized existing-record/different-person decisions without merging clinical history automatically.
- AC56: WHEN the user follows online unlock recovery from the device, THE SYSTEM SHALL preserve its vault and return to the same account's pending work after authorized key rewrapping.
- AC57: WHEN a conflict is resolved, THE SYSTEM SHALL enforce the resolving role's existing authority, retain an audit trail and clear local payload only after durable resolution; refunds SHALL use a separately authorized online process.
- AC58: WHEN a clinic returns from local to live operation, THE SYSTEM SHALL require a fresh canonical view and explicit owner confirmation for active rows, canonical-number mapping and any permitted serving-pointer transition.
- AC59: THE SYSTEM SHALL demonstrate cold reopening and service-worker behavior through a built-preview offline browser suite, rather than treating a development-server test as proof.
- AC60: THE SYSTEM SHALL document supported-device installation, preparation, offline reopen/unlock and recovery evidence before clinic qualification, including a physical-device check.
- AC61: THE SYSTEM SHALL retain correct work through the documented storage, authentication, timing, migration, concurrency, dependency and payment-conflict fault matrix.
- AC62: THE SYSTEM SHALL preserve the existing online authentication, MFA, role limits, queue ordering, price ownership, booking and gateway-confirmed payment behavior under regression checks.
- AC63: WHILE required design, migration, workflow and qualification gates are incomplete, THE SYSTEM SHALL keep operational offline capture disabled for release and SHALL describe delivered versus planned behavior truthfully.
- AC64: WHEN new offline capture is disabled or a release is rolled back, THE SYSTEM SHALL retain unlock/recovery and safe draining of existing work, and SHALL refuse destructive rollback of unresolved clinical/cash data.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Dedicated offline bootstrap; no fabricated Clerk session; least-scope signed grants; separate signing/recovery keys; no weakening existing live MFA. Offline revocation and local time are not tamper-proof. | Phase 1 reviewed design, authorization negatives, offline boot/clock tests, online regression. |
| Privacy | Per-user/device encrypted vault; prepared minimal roster only; no diagnosis/history directory dump; lock decrypted state; pending evidence survives sealing. Browser/device deletion can still destroy unsynced work. | Storage inspection, account-isolation tests, readiness failure and operational guidance. |
| Accessibility | Unlock/preparation, queue actions, cash capture and review are keyboard usable; local/pending/conflict states have text/glyphs and focus/error handling. | Browser checks at 320px and desktop; manual keyboard/focus review. |
| Performance | Preparation uses documented bounded projections; no silent truncation. Capture and save progress remain visible. Phase 1 fixes dataset limits and the supported low-end device benchmark before implementation. | Projection boundary tests, storage-quota tests, recorded target-device timings. |
| Observability | Correlate action/grant/device/actor/canonical IDs and server/device times; no raw diagnoses, passphrases, tokens or cash payloads in logs. Show counts, waiting reasons and pending cash total. | Redaction and status tests; synthetic outage walkthrough. |
| Data and rollback | Additive Prisma migrations for device/grant/queue authority, durable action receipts, staged visit/diagnosis/cash and reconciliation provenance. Do not apply migrations in this planning task. Disable capture before any rollback; keep data needed to drain/recover. | Local disposable-database upgrade/rollback rehearsals and preservation assertions. |
| Compatibility | Version grants, vault envelopes and action kinds. Keep old payload readers/tombstones while old work can still sync; incompatible preparation fails clearly. | Mixed-version/update tests; no automatic store replacement. |
| Release | Each phase is independently reviewed; no production database, public tunnel, commit or push implied. Establish reviewed pricing ownership before shared-file edits. | Phase reports, plan dependencies, final qualification evidence. |

## Follow-ups

- First-time patient participation in the secretary's electronic queue before registration sync.
- A deliberately approved manual-code/QR transfer protocol for doctor drafts against visits first created on another offline device.
- Shared clinic LAN deployment, native packaging, and patient self-service offline work.
- Stronger device-loss protection or encrypted removable exports, requiring a separate privacy/operational decision. No browser design guarantees recovery after local storage destruction.
- Hospital-specific retention/incident ownership and production rollout approval remain release operations; the implementation must retain pending work until an explicit authorized resolution.

## Change log

- 2026-10-19: revision 1 scope approved in conversation; specification recorded before phased planning. Earlier 20261016 drafts remain historical and are not implementation authority.
