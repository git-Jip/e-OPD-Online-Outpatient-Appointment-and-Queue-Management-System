---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 11: Secretary offline walk-ins and queue turns

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D2, D9, D11, D15, D16, D18, D21.
- Spec revision: 1
- Depends on: plans 7, 9, 5 and 8, plus the reviewed Phase 1 design.
- Status: planned
- Estimate: about 600-700 changed lines including tests, in two independently reviewed parts of about 300-350 lines. Mandatory split after Phase 2; split earlier if either part exceeds 400 lines. Keep each new source file below 300 lines where practical and never above 500.

## Goal

The nominated secretary device admits only prepared existing patients and runs a clearly local queue. Calls, serving, skips and a Complete button persist actual local turns. Complete changes the local turn to FINISHED and releases the next eligible patient; it does not assert that the official consultation is completed. Existing official numbers remain visible, while new arrivals receive temporary labels. Independent devices still require manual handoffs.

## Evidence (checked in the repository)

- `client/src/pages/doctor-secretary/SecretaryWalkInPage.jsx:40` passes `allowNewPatient={false}`. The offline form preserves this restriction instead of enabling the staff registration form.
- `client/src/pages/doctor-secretary/SecretaryQueuePage.jsx:24` identifies the active queue states; `:349` serves a patient, and `:354` invokes live completion. These live handlers call APIs and must not become a generic offline request queue.
- `client/src/pages/doctor-secretary/SecretaryQueuePage.jsx:371` explains the live diagnosis requirement. The local Complete action needs its own wording and state rather than removing that guard.
- `server/src/services/queueOrderService.js:22` interleaves verified priority into every third schedule slot; `:74` merges appointment and schedule lanes; `:113` owns canonical ordering. Preserve its semantics rather than placing every priority patient first.
- `client/src/services/doctorModuleService.js:239` updates live queue status. This method remains online-only; historical import belongs to plan 13.
- `client/src/components/common/StatusBadge.jsx:22` already supplies queue/status glyphs. Reuse the common presentation system for local/pending notices.
- `docs/proposed-project.md:91` still describes an offline screen only. Plan 1 must record approved future scope before operational implementation.

## Phases

### Phase 1: a local queue state machine

- Add proposed `client/src/offline/secretary/localQueue.js` and its focused unit tests, using the encrypted commit API from plan 6 and the capture/outbox API from plan 9.
- Identify every local turn with a stable local visit ID, patient ID, grant/claim ID, actor/device, clinic-day/session, prepared entity versions and a monotonic local event sequence. Record device-asserted times; retain the preparation snapshot time separately.
- Existing appointment/queue IDs remain unchanged. New walk-ins require a patient explicitly contained in the signed prepared scope and a compatible assigned-doctor clinic session; reject arbitrary IDs and any new-patient body even if UI validation is bypassed.
- Persist each transition and its outbox intent atomically before acknowledging it. A failed local transaction leaves the prior turn actionable and reports save failure.
- Enforce legal transitions and at most one locally active serving turn. Finish only from serving; preserve skip events with their real times. Idempotent button submission does not append duplicate turn events.
- Model local FINISHED independently of canonical COMPLETED. Emit versioned `queue.history` through `POST /api/offline/actions`; do not replay historical calls to live queue APIs.
- Each committed history action has an immutable revision/sequence and base-version under the same local visit ID. Preserve prefix compatibility between successive snapshots. Plan 13 durably resolves covered earlier WAITING/CALLED/SERVING revisions only after their compatible descendant is applied or explicitly resolved; divergent branches become review rather than permanent orphaned pending actions.

### Phase 2: authority, numbering and unchanged ordering

- Require a valid secretary grant, its matching doctor/session claim and the local single-writer lock before every edit. Another tab is read-only. Loss of the lock, expiry or clock anomaly stops new edits without deleting prior history.
- Preserve authoritative numbers for pre-outage entries. Allocate a separate local sequence for `Temporary 1`, `Temporary 2`, scoped to this claim; never increment or fabricate the official counter.
- Use a browser-compatible projection of the existing ordering rule, approved in Phase 1 and tested against fixtures from `queueOrderService.js`. Prefer reusing its pure implementation through a narrow shared seam; do not modify its ordering policy or import server infrastructure into the browser.
- Preserve prepared lane and already verified priority facts. Do not offer offline priority verification, schedule changes, notifications or manual reorder policy. Display that remote arrivals, cancellations and live changes are unavailable.
- Part A ends here: pure state, authority and ordering behavior plus tests are independently reviewed before the presentation layer.

### Phase 3: secretary offline board

- Add proposed `client/src/offline/SecretaryQueueWorkspace.jsx` behind the dedicated offline workspace from plan 7. Reuse existing queue card/badge patterns through small presentational seams; avoid adding offline logic throughout the large live page.
- The picker searches only prepared existing patients. Explain that first-time registrations remain staff drafts until sync and that information from another disconnected device arrives through manual handoff.
- Show the snapshot timestamp, local-device marker, grant expiry, pending count and explicit temporary number labels. Use text/glyphs as well as color, with keyboard focus and field errors.
- Offer Call, Serve, Complete and Skip only when state and authority permit. The Complete explanation states `Local turn finished; official completion waits for the doctor's diagnosis and sync`. Finishing frees the next eligible local turn without waiting for the doctor device.
- Expose a narrow read-only selector of locally finished visits for plan 14's new-bill/cash capture. Do not mark them officially completed or manufacture a doctor's diagnosis.
- Keep unfinished/called/serving rows intact on reconnect; plan 16 owns the explicit return-to-live flow. Do not replace the live serving pointer or silently switch boards.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T11.1 | plans 5, 7, 8, 9 | Proposed local queue eligibility and existing-patient picker | AC34 | Reject new-patient bodies, unsynced staff drafts and patient IDs outside prepared scope; accept a prepared existing patient. |
| T11.2 | T11.1 | Proposed local queue transition model and controls | AC35 | Persist call/serve/finish/skip order and times; finish releases next turn without diagnosis; failed commits never advance it. |
| T11.3 | T11.2 | Proposed queue numbering and board presentation | AC36 | Existing number survives restart; new arrivals get unique temporary labels and visible preparation time. |
| T11.4 | T11.2 | Claim/writer guard and unchanged ordering projection | AC37 | Other tab/device cannot edit; expired grant stops capture; approved priority/lane fixtures match the existing rule. |

## Tests

- Proposed `tests/offline-unit/local-queue.test.js`: transition legality, duplicate click, two active-serving rejection, patient scope, numbering, deterministic ordering and storage transaction failure.
- Proposed `tests/e2e/offline-secretary-queue.spec.js`: prepared boot, cold offline reopen, call/serve/finish/next, keyboard interaction and restart recovery. Use the built-preview harness introduced by plan 7 and extended by plan 17 for qualification.
- Unit-test current priority fixtures beside the projected implementation. No ordering policy change is authorized by this plan.
- Browser test two tabs sharing one vault, then simulate writer-lock loss during a save. Assert exactly one committed local event and no optimistic success after failure.
- Clinical reconciliation, official queue numbering and serving-pointer application are secondary integration coverage owned by plans 13/16/17.

## Out of scope

- O1: Native apps, LAN coordination and guaranteed closed-app background sync.
- O2: Patient and Administrator operational offline work.
- O3: Secretary first-time patient creation or queueing unsynced staff registrations.
- O4: Gateway/non-cash/refund/full-discount settlement, account invitations/linking, MFA changes, document release, SMS, reporting, backups, scheduling and price-rule editing.
- O5: Full directory/history caches, generic API caching and persisted Clerk credentials.
- O6: Automatic record merges, silent money corrections/refunds and general permission weakening.
- O7: Globally fresh ordering, immediate disconnected revocation and broad online clinic freezes.
- O8: Hardware attestation, tamper-proof clocks, protection of an already compromised unlocked app, or recovery after storage/device destruction.
- O9: Doctor offline discovery of secretary-created visits; use manual notes and post-sync documentation.
- Official historical application is plan 13; doctor drafts are plan 12; billing/cash is plan 14; explicit return to live is plan 16; qualification is plan 17.

## Acceptance

- Spec: AC34, AC35, AC36, AC37.
- The live diagnosis guard and ordinary queue endpoints retain their online behavior.
- All local writes use the encrypted vault, current writer guard and commit-before-success behavior from the foundation plans.
- No new database migration: this client plan consumes the grant/action persistence designed and migrated by plans 2/3 and applies no official database effects.
- No new dependency, stylesheet palette, role permission or queue policy is introduced. Any required foundation change returns to its owning plan.

## Verification

- Existing commands, after configuring a synthetic disposable localhost test database: `npm run lint`, `npm run build`, `npm run db:validate`, `npm --prefix server run test:queue-order`, `npm --prefix server run test:doctor`, `npm --prefix server run test:secretary-walk-in`, `npm run test:e2e`.
- New direct command after the proposed unit file exists: `node --test tests/offline-unit/local-queue.test.js`. Plan 17 owns registration in the final offline qualification chain.
- New built-preview command after plan 7 creates its configuration: `npx playwright test --config playwright.offline.config.js tests/e2e/offline-secretary-queue.spec.js`. Report missing prerequisite automation as pending rather than using the development server as offline proof.
- Manual: prepare the secretary device online; disconnect; reopen/unlock; serve two prepared patients in order; finish the first without a synced diagnosis; confirm the official screen never claims completion; reconnect and retain an unfinished turn for the plan 16 handoff.

## Expert skills to apply

- `lean-build`: reuse queue presentation and pure ordering at narrow seams; do not add a parallel online board or expand role permissions.
- `migration`: preserve mixed-version local history and encrypted pending work across restarts and workspace upgrades.
- `verify-and-stop`: stop once the mapped local behavior is proven; do not turn this into an online queue redesign.

## Risks and stop points

- The clinic can still change online during a partial outage. Keep the local snapshot warning; route conflicting canonical state to plan 13 review rather than freezing online activity.
- If the Phase 1 design has no approved portable ordering or local-writer contract, stop before implementation and complete that design. Never improvise a different priority policy.
- Doctor-created documentation cannot cover a newly created remote offline visit automatically. Preserve manual handoff and identified post-sync documentation instead of guessing a cross-device match.
- The pricing feature owns shared payment files; this plan does not change them. No commit, push, public tunnel or production action is part of this plan.
