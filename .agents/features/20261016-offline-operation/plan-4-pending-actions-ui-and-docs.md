---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 4: The patient sees what is queued, and the docs say so

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD1, PD4, PD5, PD7 (their user-facing half)
- Spec revision: none
- Depends on: plans 1, 2 and 3 shipped.
- Status: plan-approved (user, 2026-10-17) - see "Blocked by": approval does NOT clear gate 2, the missing spec
- Estimate: about 340 lines of diff; split point: after phase 4, deferring the
  documentation and e2e (phases 6-7) to a second reviewable part

## Blocked by

Gate 2 in plan 1 (no spec; gate 1 was cleared on 2026-10-17), plus plans 1-3.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract.
This plan is where PD4 and PD7 become visible to a patient: an action that was
queued, replayed and then rejected has to be legible, not a silent
disappearance.

### Provisional acceptance criteria owned by this plan

- PAC17: WHEN cached data is shown offline, THE SYSTEM SHALL state when it was last retrieved. (Plan 3 provides `readCachedAt`; this plan renders it.)
- PAC21: WHILE the device is offline, THE SYSTEM SHALL say so persistently, with text and not by colour alone.
- PAC22: WHEN actions are queued, THE SYSTEM SHALL let the patient see every queued action, what it was, and when it was queued.
- PAC23: WHEN a queued action is rejected on replay, THE SYSTEM SHALL show the server's reason against that action and SHALL NOT discard it silently.
- PAC24: WHEN a queued action cannot be confirmed (`OFFLINE_REPLAY_INDETERMINATE`), THE SYSTEM SHALL tell the patient to check before trying again, and SHALL NOT offer a one-click retry for it.
- PAC25: WHEN a queued action has expired, THE SYSTEM SHALL show it as expired and offer to send it again as a new action or discard it.
- PAC26: THE SYSTEM SHALL make the queued-actions view reachable and operable by keyboard, and SHALL carry a glyph as well as a colour on every queued-action status.
- PAC27: WHEN the patient performs an allowlisted action offline, THE SYSTEM SHALL tell them it is queued and SHALL NOT present it as saved.
- PAC28: THE SYSTEM SHALL record this behaviour in `docs/proposed-project.md` and in the patient module documentation.

## Goal

A patient working offline knows three things at all times: that they are
offline, what is waiting to be sent, and what happened to each item once the
connection came back. Nothing in the outbox is invisible, and nothing that
failed is thrown away without a reason the patient can read.

## Evidence (checked in the repository)

- `client/src/utils/statusTone.js:97-102`: the `statusSets` registry, each
  entry `{ map, fallback }`. `:119-134` is `statusPresentation(kind, status)`,
  which throws on an unknown kind and returns `{ tone, icon, className, label
  }`. `:142-144` is `statusTone`. This is the single place a status may be
  defined — `.agents/rules/project.md` says so explicitly: "Status
  presentation is defined once in `statusTone.js` and `StatusBadge.jsx` — a
  status must not look different on one page than on another."
- `client/src/components/common/StatusBadge.jsx:14-27`: the module-private
  `glyphPaths` already contains `clock`, `cross` and `dash`. The three outbox
  statuses need **no new glyph**.
- `client/src/components/common/StatusBadge.jsx:3-13`: the component's own
  comment states the rule — colour and shape always agree, for WCAG 1.4.1.
  PAC26 is that rule, not a new one.
- `.agents/rules/project.md` status palette: amber = pending/needs attention,
  red = rejected/cancelled, grey = no-show/expired/inert. So `PENDING` → amber
  + `clock`, `FAILED` → red + `cross`, `EXPIRED` → grey + `dash`.
- `.agents/rules/project.md` conventions: "Modals render at the **page root**,
  outside the sticky topbar, with a fixed header and action bar and an
  internally scrollable body" and "Page-level success/warning/error messages
  are fixed **toasts**".
- `client/src/components/common/FormDialog.jsx:21`: `FormDialog({ ... })`, the
  existing dialog used for page-root modals.
- Commit `a6702e0` "fix(client): move the checkout follow-up queue into a
  dialog": the house precedent for presenting a queue of follow-up items in a
  dialog rather than inline. The pending-actions view follows it.
- `client/src/pages/patient/`: `AppointmentListPage.jsx`,
  `BookAppointmentPage.jsx`, `MedicalRequestsPage.jsx`, `PatientDashboard.jsx`,
  `QueuePage.jsx` are the pages affected — the first three host the five
  allowlisted actions, the last two host cached reads.
- `client/src/services/patientService.js:37-45, 85-102`: the five call sites
  that must learn to report "queued".
- `docs/modules/patient/modules.md` is 327 lines and is the per-role module
  document `.agents/rules/project.md` points to.
- `.agents/rules/project.md`: "**Colour is a token, never a literal.** Every
  colour is defined once in the `@theme` block at the top of
  `client/src/styles.css`." This plan adds no colour, so `styles.css` must stay
  byte-identical.

## Phases

### Phase 1: register the three statuses once

- In `client/src/utils/statusTone.js`, add a module-private
  `offlineActionStatuses` map and register it in `statusSets` as
  `offlineAction: { map: offlineActionStatuses, fallback: "FAILED" }`:
  - `PENDING` → `{ tone: <amber tone name>, icon: "clock" }`
  - `FAILED` → `{ tone: <red tone name>, icon: "cross" }`
  - `EXPIRED` → `{ tone: <grey tone name>, icon: "dash" }`
- Use the tone names already in `toneClasses`; do not add a tone and do not add
  a glyph. `StatusBadge` then renders these with no change at all.
- `formatStatusLabel` already turns `PENDING` into "PENDING"; if sentence case
  is wanted, pass an explicit label rather than changing that shared function.

### Phase 2: the offline banner

- New `client/src/components/common/OfflineBanner.jsx`, consuming
  `useConnectivity()` from plan 3 and `countPending()` from plan 2.
- Renders when offline **or** when any item is pending: a single line of text
  naming the state and the count, plus a button that opens the dialog in phase
  3. Text carries the meaning; colour is supporting only. (PAC21)
- Place it inside the authenticated patient layout, below the topbar, so it is
  present on all five pages without each page importing it.
- It must not be a toast: a toast is for a transient page-level message, and
  this state persists.

### Phase 3: the pending-actions dialog

- New `client/src/components/patient/PendingActionsDialog.jsx`, built on
  `FormDialog`, rendered at the page root per the convention.
- One row per outbox record: a human label derived from `routeKey` (not the raw
  URL), the queued time, a `StatusBadge` with `kind="offlineAction"`, and the
  stored `failureReason` when present. (PAC22, PAC23)
- Row actions:
  - `PENDING` → "Discard" only. There is nothing to retry; the drain owns it.
  - `FAILED` with `OFFLINE_REPLAY_INDETERMINATE` → **no retry button**, and
    text telling the patient to refresh and check whether it already happened.
    (PAC24)
  - `FAILED` with any other code → "Try again" (sets the record back to
    `PENDING` via `updateAction`, which keeps the **same** idempotency key, so
    plan 1 still protects it) and "Discard".
  - `EXPIRED` → "Send as new" (enqueue a **fresh** record with a **new** key,
    because the old intent is 24 h stale and must not be replayed under its
    original key) and "Discard". (PAC25)
- Listens to `outboxChangedEvent` and `eopd:outbox-drained` from plan 2 so it
  updates without a reload.
- Keyboard: reachable from the banner button, focus trapped by `FormDialog` as
  it already does, every row action a real `<button>`. (PAC26)

### Phase 4: the five call sites report "queued"

- In `AppointmentListPage.jsx`, `BookAppointmentPage.jsx` and
  `MedicalRequestsPage.jsx`, wrap each of the five calls so an error with
  `isQueuedOffline(error)` shows a queued toast — "Saved on this device. It
  will be sent when you are back online." — instead of an error toast, and does
  **not** optimistically add a row to the list. (PAC27)
- Do not fabricate an entity in the list. The list shows what the server
  returned; the dialog shows what is waiting. Mixing them is how a patient ends
  up believing a booking exists.

### Phase 5: staleness stamps

- On `QueuePage.jsx`, `AppointmentListPage.jsx` and `MedicalRequestsPage.jsx`,
  when offline, render the `readCachedAt` value from plan 3 as a short "Last
  updated HH:mm" line at the top of the list. (PAC17)
- Omit it entirely when online. A stamp on live data is noise.

### Phase 6: documentation

- `docs/proposed-project.md`: rewrite the Installable Web Application paragraph
  at `:83`. This is the **amendment the whole feature is blocked on**, so by
  the time this phase runs the user has already approved its wording — paste
  the approved text, do not invent it. It must state exactly which five actions
  queue, which reads cache, the 24-hour expiry, and that payments,
  record-claims, profile edits and all personnel actions never queue.
- `docs/modules/patient/modules.md`: add the queued-actions behaviour to the
  patient module description.
- Do **not** touch the other role module documents. No other role gets offline
  behaviour.

### Phase 7: verification

- Extend `tests/e2e/offline-outbox.spec.js` from plan 2, or add
  `tests/e2e/offline-ui.spec.js`: banner appears offline; dialog lists a queued
  item with its status badge; a rejected item shows the server's reason; the
  indeterminate case offers no retry; keyboard reaches the dialog and its
  buttons.
- Run the existing `auth-smoke` and `landing-layout` suites **unedited** as the
  regression net, and record the counts.
- Prove `client/src/styles.css` is unchanged with its checksum, the way
  `20260929-landing-portal-entrance` did.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T4.1 | plan 3 | `client/src/utils/statusTone.js` | PAC26 (half) | e2e asserts a glyph and text per status |
| T4.2 | T4.1 | `OfflineBanner.jsx`, patient layout | PAC21 | e2e |
| T4.3 | T4.2 | `PendingActionsDialog.jsx` | PAC22, PAC23, PAC24, PAC25, PAC26 | e2e |
| T4.4 | T4.3 | three patient pages, five call sites | PAC27 | e2e |
| T4.5 | plan 3 | three patient pages | PAC17 | e2e asserts a stamp is rendered offline and absent online |
| T4.6 | T4.4 | `docs/proposed-project.md`, `docs/modules/patient/modules.md` | PAC28 | the approved wording is present |
| T4.7 | T4.6 | `tests/e2e/` | all of the above | suites pass with counts recorded |

## Tests

- Offline → banner text present, not colour-only → e2e
- Queue two actions offline → dialog lists both with queued times → e2e
- Replay rejects one → its reason is shown on its row → e2e
- `OFFLINE_REPLAY_INDETERMINATE` → no retry control exists for that row → e2e
- An expired row offers "Send as new", and taking it creates a record with a
  **different** id → e2e
- Tab from the banner to the dialog and through every row action → e2e
- `auth-smoke` and `landing-layout`, unedited → regression
- `client/src/styles.css` checksum unchanged → recorded in the report

## Out of scope

- Everything excluded in plan 1's table.
- Any optimistic rendering of a queued action as a real appointment or request.
- Offline behaviour or UI for Doctor, Doctor Secretary, OPD Staff or
  Administrator, and their module documents.
- New colours, new tones, new glyphs, and any change to
  `client/src/styles.css`.
- Changing `formatStatusLabel`, which every other status set shares.
- The landing page, legal pages and FAQ.

## Acceptance

- Spec: PAC17, PAC21-PAC28.
- Technical: `styles.css` byte-identical; no new glyph and no new tone; the
  three statuses defined only in `statusTone.js`; the dialog renders at the
  page root; no file over 500 lines; no new dependency.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run test:e2e`.
  `npm run test` and `npm run db:validate` are unaffected by this plan — do not
  present them as evidence for it.
- Manual: the whole offline journey in a real browser with the network off at
  the OS level, including a keyboard-only pass through the banner and dialog,
  and a screen-reader check that each status is announced by its text.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **This plan is what makes the feature honest.** If it is cut, plan 2's
  `appointment.create` must be dropped from the allowlist: a booking that fails
  silently hours later is worse than one that fails immediately.
- **`statusTone.js` is shared by every role's pages.** A mistake in the
  registry changes clinical badges everywhere. Add only the new set; touch no
  existing entry.
- **The amendment wording is the user's, not the implementer's.** If phase 6 is
  reached and no approved text exists, stop. Do not draft scope-document
  language and present it as decided.
- **The e2e suite needs Clerk keys and a signed-in patient.** If it cannot run,
  say exactly that in the report; do not claim the UI is verified. The UI
  behind patient auth has never been opened in a browser by an agent in this
  repository's history, per the notes in `.agents/state/tasks.md`.
- Three failed review rounds: stop and ask the user.
