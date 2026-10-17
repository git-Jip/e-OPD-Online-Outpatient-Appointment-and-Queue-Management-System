---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 2
status: planned
risk: high-risk
---

# Plan 8: The secretary's offline board

> **Revision 2, 2026-10-17.** Two changes.
>
> 1. Onsite cash entered scope, so the board gains a *Take cash* affordance and
>    a queued-cash total. **Plan 11 owns that UI** (its phase 4) and its
>    criteria PAC78 and PAC86; this plan's job is to leave room for it and to
>    stop claiming payments are out of scope.
> 2. A patient who had **already checked in** before the outage holds a **real**
>    queue number. The board must show that number, not a provisional label —
>    the patient was told it, and plan 7 revision 2 keeps it. Provisional
>    `Offline N` labels are only for people who have no number yet. PAC90 is
>    new.
>
> PAC53-PAC60 are unchanged. Back to `planned` pending re-approval.

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD9, PD10, PD15 (provisional)
- Spec revision: none
- Depends on: plans 1-3, 5, 6 and 7 shipped. This is the client face of plans 6
  and 7 and cannot be verified without them.
- Status: planned - REVISED after approval, needs re-approval; see "Blocked by": gate 2, the missing spec, is still open
- Estimate: about 390 lines of diff; split point: after phase 3, deferring the
  registration join (phase 4) and the e2e pass (phase 6)

## Blocked by

Gate 2 in plan 1 (no spec; gate 1 was cleared on 2026-10-17), plus plans 1-3, 5, 6 and 7.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract.
This plan implements:

- **PD9** — this device sees only what it captured. It cannot show patients
  registered on Ana's counter during the same outage.
- **PD10** — so if the secretary's device is to queue a walk-in registered
  during the outage, **that device must register them too**. The board offers
  registration itself, and joins the two records locally.
- **PD15** — the board shows `Offline 1, 2, 3`, visibly provisional, never a
  real queue number.

### Provisional acceptance criteria owned by this plan

- PAC53: WHILE offline and holding a claim, THE SYSTEM SHALL let the secretary record a patient's arrival, and show them a provisional label that is visibly not a real queue number.
- PAC54: WHILE offline, THE SYSTEM SHALL let the secretary mark a patient called, being served, completed or skipped, and SHALL store the time of each.
- PAC55: IF the device holds no valid claim, THEN THE SYSTEM SHALL make the offline board read-only and say why.
- PAC56: WHEN a consultation reaches a final state offline, THE SYSTEM SHALL queue it for sending and SHALL NOT wait for the end of the outage.
- PAC57: WHEN the secretary registers a new patient from the board offline, THE SYSTEM SHALL queue the registration and the arrival together, and SHALL send the arrival only after the patient record exists.
- PAC58: THE SYSTEM SHALL show every offline-captured row with a glyph as well as a colour, and SHALL make every control reachable by keyboard.
- PAC59: WHEN the secretary advances a patient out of arrival order, THE SYSTEM SHALL record that she did so.
- PAC60: THE SYSTEM SHALL show the secretary what is still unsent, and SHALL warn before the claim expires.
- PAC90: WHEN a patient already holds a queue number issued before the outage, THE SYSTEM SHALL show that number and SHALL NOT give them a provisional label.

## Goal

A secretary who loses connection keeps a working board for her doctor's clinic:
who arrived, in what order, who is being seen, who is finished, with the times
captured as they happen. Each finished consultation queues itself immediately.
Nothing on the board pretends to be a real queue number, and nothing can be
captured without the exclusive claim that makes her device the only writer.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma`, `model DoctorSecretary`: `assignedDoctorId`
  is indexed, not unique — the reason the claim from plan 6 is mandatory before
  this board may write anything. PAC55.
- `client/src/utils/statusTone.js:97-102`: the `statusSets` registry. The queue
  statuses already have a set; **reuse it** for `WAITING`/`CALLED`/`SERVING`/
  `COMPLETED`/`SKIPPED` rather than defining a parallel one. Read the registry
  and use the existing key; do not add a second queue status set.
- `client/src/utils/statusTone.js:119-134`: `statusPresentation(kind, status)`
  returns `{ tone, icon, className, label }` and **throws** on an unknown kind,
  so a typo fails loudly rather than rendering unstyled.
- `client/src/components/common/StatusBadge.jsx:14-27`: `glyphPaths` already
  holds `clock`, `check`, `checkDouble`, `cross`, `dash`, `skip`, `queue`,
  `arrowIn`. The board needs **no new glyph**.
- `client/src/components/common/StatusBadge.jsx:3-13`: the component comment
  states the rule PAC58 restates — shape carries the meaning when colour does
  not, for WCAG 1.4.1.
- `.agents/rules/project.md`: the identity orange is allowed on "approved-priority
  queue-number tiles on the secretary board", and those tiles are "supplemental
  to the priority badge's text and glyph". An offline board must not invent a
  new visual language for priority; it follows this.
- `.agents/rules/project.md`: "Modals render at the **page root**" and
  "Page-level success/warning/error messages are fixed **toasts**".
- Commit `a6702e0` "fix(client): move the checkout follow-up queue into a
  dialog" and `42396cf`: the house precedents for how a queue of follow-up items
  and a filter control are presented on these pages.
- `client/src/services/doctorModuleService.js` holds the secretary API client
  (29 mutations), and the secretary queue board page lives under
  `client/src/pages/doctor-secretary/`.
- `client/src/services/api.js:63-65`: the client already switches on
  `error.response?.data?.details?.code`, which is how the board reads plan 6's
  `OFFLINE_CLAIM_HELD` and plan 7's refusals.
- Plan 2 phase 4 (revision 2) dispatches `eopd:outbox-item-applied` with
  `{ routeKey, id, response }` — the hook PAC57 depends on.

## Phases

### Phase 1: the local working store

- New `client/src/services/offlineBoard.js`: a second IndexedDB store,
  `offlineConsultations`, separate from the outbox. The outbox holds **requests
  waiting to be sent**; this holds the **working state of the clinic**, which is
  edited repeatedly before it is ready to send.
- Record: `{ localConsultationId, localPatientRef, patientId, patientName,
  offlineLabel, arrivedAt, calledAt, servingAt, finishedAt, finalStatus,
  priorityHonoured, queuedOutboxId, sessionId, claimId }`.
- `offlineLabel` comes from a local counter in the same store, formatted
  `Offline ${n}`, scoped to the session. It is a label, never an integer that
  could be mistaken for a queue number. PD15.
- **A label is only issued to a patient who has no number yet.** Three
  populations sit on this board and they are not the same:
  - already checked in before the outage → holds a **real** `queueNumber`;
    show it, issue no label, and leave `offlineLabel` null. PAC90.
  - booked online for today but never checked in → no number exists yet
    (`assignQueueEntry` runs at check-in, `appointmentCheckInService.js:102`),
    so a provisional label applies and plan 7 issues the real number at replay.
  - walked in during the outage → same as above, plus the registration join in
    phase 4.
  Store which population a row belongs to; plan 7 revision 2 takes a different
  branch for the first one and must not be handed a label for it.
- Same resilience rule as plan 2: if IndexedDB is unavailable, the board stays
  read-only rather than throwing.

### Phase 2: the board, offline

- In the existing secretary queue board page, when `useConnectivity()` reports
  offline:
  - Replace the live board with the offline board, clearly headed as the offline
    record for this clinic, naming the doctor and the date.
  - Show the claim state. No valid claim → **read-only**, with one line saying
    why and what to do (reconnect, or take the claim from the other device).
    PAC55.
  - Show pre-existing patients only if they are still in page memory from the
    last online load. **Do not cache them** — plan 3's PAC31 forbids caching any
    personnel read, and in-memory page state is not a cache. It dies on reload,
    which is consistent with PD6.
- Row actions: Arrived, Call, Start, Complete, Skip. Each writes its timestamp
  into the working store. PAC54.
- Every row carries a `StatusBadge` from the existing queue status set plus a
  small persistent "offline" marker on the board header, so no row can be
  mistaken for live data. PAC58.

### Phase 3: queue each finished consultation

- When a row reaches `COMPLETED`, `SKIPPED` or `CANCELLED`, enqueue a
  `consultation.history` item carrying **just that consultation** and the claim
  id, and store the returned outbox id on the working record. PAC56.
- Progressive queueing, not one batch at the end, so a two-hour outage does not
  end with a single large payload and a long outage still syncs the morning's
  work as soon as the line comes back.
- A consultation the secretary advanced out of arrival order carries
  `priorityHonoured: true`, which plan 7 writes into the audit row. The board
  asks for it with a plain checkbox labelled in words, not inferred from
  timestamps. PAC59.

### Phase 4: registering a patient from the board

- The board offers the same new-patient form as plan 5, for a walk-in who
  arrives during the outage. PD10: because Ana's counter and this device cannot
  see each other, the only way this device can queue a walk-in is to register
  them itself.
- Capture creates **two** linked records:
  1. a `patient.register` outbox item (plan 5's endpoint), and
  2. a working-store consultation holding `localPatientRef` and **no**
     `patientId`.
- The consultation's history item is marked blocked and is not sent while
  `patientId` is absent. On `eopd:outbox-item-applied` with
  `routeKey === "patient.register"` and the matching id, write the real
  `patientId` from the response into the working record and unblock it. PAC57.
- If the registration ultimately fails — a duplicate candidate, say — the
  consultation stays blocked and appears in plan 10's review. It must never be
  sent with a guessed patient.

### Phase 5: unsent work and claim expiry

- A persistent line on the board: how many consultations are unsent, and how
  long the claim has left. Warn visibly before expiry, because capture stops
  being replayable once the claim lapses (plan 7's PAC51). PAC60.
- On reconnect, show the drain progressing and then plan 10's outcome summary.

### Phase 6: tests

- `tests/e2e/offline-secretary-board.spec.js`.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T8.1 | plan 7 | `client/src/services/offlineBoard.js` | PAC53 | e2e; manual IndexedDB read |
| T8.2 | T8.1 | secretary board page, offline mode | PAC53, PAC54, PAC58 | e2e |
| T8.3 | plan 6 | claim state in the board | PAC55 | e2e: no claim → read-only with a reason |
| T8.4 | T8.2 | progressive enqueue | PAC56, PAC59 | e2e: a completed row queues at once |
| T8.5 | plan 5 | registration join via `eopd:outbox-item-applied` | PAC57 | e2e: history waits for the patient id |
| T8.6 | T8.4 | unsent count and expiry warning | PAC60 | e2e |

## Tests

- Offline with a claim → arrival recorded, label reads `Offline 1` and is not a
  bare integer → e2e
- Call, start, complete → four timestamps stored, in order → e2e
- A completed row produces one queued history item immediately → e2e
- No claim → every control is disabled and a reason is shown → e2e
- Register from the board, then complete → the history item is **not** sent
  until the registration's `patientId` arrives; assert the request order → e2e
- Registration fails as a duplicate → the consultation stays blocked and is not
  sent with a missing patient → e2e
- Keyboard-only pass through arrival, call, start, complete → e2e
- Every status row renders a glyph as well as a colour → e2e
- `client/src/styles.css` byte-identical → checksum in the report

## Out of scope

- Everything excluded in plan 1's table.
- Showing patients registered on another device during the same outage. PD9 —
  impossible without connectivity between them, and plan 10 joins them by hand.
- Opening, pausing or closing the queue session offline.
- Approving priority claims. The secretary honours priority by judgment and the
  system records that she did; it does not approve a claim offline.
- Assigning or displaying a real queue number. PD15.
- Caching any personnel read. Plan 3's PAC31.
- The doctor's diagnosis capture → plan 9. The post-sync review → plan 10.
- **Taking cash → plan 11**, which adds the *Take cash* affordance and the
  queued-cash total to this board. This plan must not build either; it must only
  avoid designing the board in a way that leaves no room for them. In
  particular, a completed row needs somewhere for a per-row action beyond the
  status controls.
- Bills, medical requests, and every non-cash payment method.

## Acceptance

- Spec: PAC53-PAC60.
- Technical: the queue statuses come from the **existing** set in
  `statusTone.js` with no second set added and no new glyph; `styles.css`
  byte-identical; no personnel read is cached; the board is read-only without a
  claim; a history item with no `patientId` can never be sent; no new
  dependency; no file over 500 lines.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run test:e2e`.
  `npm run test` and `npm run db:validate` are unaffected by this plan — do not
  present them as evidence for it.
- Manual: a full offline clinic run in a real browser with the network off at
  the OS level — take the claim, register two patients, run four consultations,
  reconnect, and watch the drain. Then a keyboard-only pass.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **The e2e suite needs Clerk keys, a Chrome channel, and a signed-in secretary
  with a doctor and an open session.** No agent in this repository's history has
  opened a personnel page in a browser — `.agents/state/tasks.md` records that
  for the staff-report feature. If it cannot run, say exactly that and do not
  claim the board is verified.
- **Two IndexedDB stores is a deliberate split**, not duplication. If an
  implementer merges the working store into the outbox, repeated edits to a
  consultation start rewriting a queued request in place and the idempotency key
  stops meaning anything. Keep them separate.
- **The board must never look live.** A secretary who mistakes the offline board
  for the real queue could tell a patient a number that does not exist. The
  offline marker is load-bearing UI, not decoration.
- **Clock.** Every timestamp here comes from the device, and plan 7 rejects
  impossible ones outright. A counter PC with a wrong clock will have its whole
  outage refused. Surface the server's rejection reason plainly in plan 10 so
  the cause is findable.
- Three failed review rounds: stop and ask the user.
