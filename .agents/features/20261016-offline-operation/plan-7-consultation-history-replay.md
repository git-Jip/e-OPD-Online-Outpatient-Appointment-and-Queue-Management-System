---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 2
status: planned
risk: high-risk
---

# Plan 7: Replay an outage as history, not as a live queue

> **Revision 2, 2026-10-17.** A question about patients already in the clinic
> when the outage began exposed a gap: `Queue.appointmentId` is `@unique`, so a
> patient who had **already checked in** has a queue entry with a real number,
> and revision 1 would have tried to insert a second one and failed on the
> constraint. Phase 3 now distinguishes insert from update, keeps the real
> number, does not increment `lastIssuedNumber` on an update, and refuses to
> overwrite an entry already in a final state. PAC88 and PAC89 are new;
> PAC45-PAC52 are unchanged. Back to `planned` pending re-approval.

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD12, PD14, PD15 (provisional)
- Spec revision: none
- Depends on: plans 1-3 and 6 shipped. Plan 5 shipped if offline-registered
  patients are to be queueable.
- Status: planned - REVISED after approval, needs re-approval; see "Blocked by": gate 2, the missing spec, is still open
- Estimate: about 390 lines of diff; split point: after phase 3, deferring the
  diagnosis join (phase 4) and the suite (phase 6) to a second reviewable part
- **This is the most dangerous plan in the feature.** It writes directly into
  the queue and appointment tables, bypassing the live state machine.

## Blocked by

Gate 2 in plan 1 (no spec; gate 1 was cleared on 2026-10-17), plus plans 1-3 and 6.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract,
including "The circular dependency" section, which this plan resolves. It
implements:

- **PD12** — a half-arrived consultation is a *transient* refusal, not a
  failure.
- **PD14** — backfilled rows create no notification, no SMS, and never move
  `currentlyServingNumber`.
- **PD15** — the real `queueNumber` is assigned here, at replay. The device's
  `Offline 3` label is stored for traceability only.

### Provisional acceptance criteria owned by this plan

- PAC45: WHEN offline consultation history is replayed, THE SYSTEM SHALL create the queue entry with the arrival, called, serving and completion times recorded on the device, not the time of replay.
- PAC46: WHEN a historical entry is created, THE SYSTEM SHALL assign its queue number at that moment and SHALL record the provisional label the secretary used.
- PAC47: THE SYSTEM SHALL NOT create any notification or enqueue any SMS for a historical entry.
- PAC48: THE SYSTEM SHALL NOT change the session's currently-serving number when replaying history.
- PAC49: IF the recorded times are impossible — in the future, before the session opened, or out of order — THEN THE SYSTEM SHALL refuse that entry and SHALL NOT store a partial record.
- PAC50: IF a historical consultation is marked completed but its diagnosis has not arrived yet, THEN THE SYSTEM SHALL refuse it transiently so the device retries, and SHALL NOT complete it without one.
- PAC51: IF the claim the history was captured under is missing, expired or held by another device, THEN THE SYSTEM SHALL refuse the history.
- PAC52: WHEN the same historical entry is replayed twice, THE SYSTEM SHALL store it once.
- PAC88: IF a patient had already been given a queue number before the outage, THEN THE SYSTEM SHALL keep that number, record the service times against the existing entry, and SHALL NOT issue a second number.
- PAC89: IF an existing queue entry is already in a final state, THEN THE SYSTEM SHALL refuse the replayed history rather than overwrite it.

## Goal

One endpoint accepts a batch of consultations the secretary ran during an
outage and writes them as finished history: queue entries created with their
true timestamps and final statuses, real numbers assigned at that moment, the
provisional labels kept for traceability, and not one notification or SMS
emitted. The live queue state machine is left completely alone, so recovery does
not disturb whoever is being served now.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma`, `model Queue`: `checkedInAt DateTime
  @default(now())`, plus nullable `calledAt`, `serviceStartedAt`,
  `completedAt`, `skippedAt`. **Every timestamp an outage needs is already
  modelled** — this is what makes history replay possible rather than a
  reconstruction. Note `checkedInAt` defaults to `now()`, so a naive insert
  silently stamps the replay time; PAC45 exists because of that default.
- `server/prisma/schema.prisma`, `enum QueueEntryStatus`: `WAITING | CALLED |
  SERVING | COMPLETED | SKIPPED | CANCELLED`. An entry can be created already
  `COMPLETED`, so no fake intermediate transitions are needed.
- `server/prisma/schema.prisma`, `model Queue`:
  `@@unique([queueSessionId, queueNumber])` and `appointmentId String? @unique`.
  The second is the real idempotency anchor for a historical entry — one
  appointment can have at most one queue entry, so a double replay collides on
  it regardless of the number. **It is also why phase 3 must choose between
  insert and update**: a patient already checked in before the outage has an
  entry, and inserting a second one is impossible by construction.
- `server/src/services/appointmentCheckInService.js:102`: `assignQueueEntry` is
  called at **check-in**, not at booking. So a patient who booked online for
  today but arrived during the outage has an `Appointment` and **no** queue
  entry, while a patient who checked in before the outage has both. Those two
  populations take the two different branches in phase 3.
- `server/src/services/appointmentService.js:362`: the other caller of
  `assignQueueEntry`, so some appointments acquire an entry outside the check-in
  path. Read it before assuming which patients arrive with one.
- `server/src/services/queueService.js:83-86`: `lastIssuedNumber: { increment:
  1 }` then `:93` `queueNumber: session.lastIssuedNumber`. The number is a
  server counter; this plan reuses that increment so historical numbers come
  from the same source as live ones and the unique constraint can never be hit
  by a guess. PD15.
- `server/src/services/queueService.js:124-136`: `assignQueueEntry` creates a
  `Notification` — `type: "QUEUE_UPDATE"`, `channel: "IN_APP"`, `status:
  "SENT"`, message `Your OPD queue number is ${queue.queueNumber}.`
- `server/src/services/queueService.js:139`: and then calls
  `enqueueThirdInLineSms(transaction, session.id)`.
  **Together these two are why PAC47 exists.** Replaying through
  `assignQueueEntry` would text patients "you are third in line" hours late for
  consultations that already ended. This plan therefore must **not** call
  `assignQueueEntry`; it needs its own insert.
- `server/src/services/smsService.js:152`: `enqueueThirdInLineSms(transaction,
  queueSessionId)` — the function to avoid, and the one a reviewer should grep
  for in the diff.
- `server/src/services/queueService.js:40-46`: `cancelActiveQueueEntry` clears
  `currentlyServingNumber` with a guarded `updateMany` keyed on the number
  matching. The same care is needed in reverse: history must not set it at all.
  PAC48.
- `server/src/services/doctorModuleService.js:1360-1378`: the live status
  machine. `COMPLETED` at `:1368-1374` throws 409 "The doctor must record a
  diagnosis before the appointment can be completed." reading
  `queue.appointment?.diagnosis` **from the database**.
- `server/src/services/doctorModuleService.js:1057-1065`: the other half —
  a diagnosis is refused unless the appointment is `IN_CONSULTATION` and its
  queue entry is `SERVING`. A historical entry is never `SERVING`, which is why
  plan 9 adds a separate diagnosis endpoint and this plan joins the two.
- `server/src/services/walkInService.js:318-331`: how a walk-in appointment is
  created — `source: "WALK_IN"`, `status: "CHECKED_IN"`, `checkedInAt: new
  Date()`, with `startTime`/`endTime` from input. Historical appointments follow
  this shape but with recorded times and a final status.
- `server/src/services/walkInService.js:333-341`: the `P2002` catch returning
  409 "This patient already has a visit with the doctor at that time."
- `server/src/services/queueOrderService.js:35-36`: walk-ins are always
  `QUEUE_LANES.SCHEDULE`. `:51-56` `byStartTimeThenNumber` sorts waiting entries
  by `startTime` then `queueNumber`. `:129-131` the comment that finished
  entries "keep their place at the end and carry a null position". **This is
  why a historical number out of arrival order is harmless**: completed entries
  are not in line, and nothing re-sorts them into it.
- `server/src/realtime.js:10`: `publishDataChanged()` — called once after the
  batch so the board refreshes, not per entry.

## Phases

### Phase 1: schema for the provisional label and the staged diagnosis

- Add to `model Queue`: `offlineLabel String? @db.VarChar(20)` — the
  `Offline 3` the secretary read out. Nullable, additive, null for every online
  entry. PAC46.
- Add to `model Queue`: `offlineClaimId String? @db.Uuid` with a relation to
  `OfflineQueueClaim` (`onDelete: SetNull`), so every backfilled row records the
  authority it came from. (plan 6's PAC43.)
- Add `model OfflineStagedDiagnosis` — the order-independent join from plan 1's
  "circular dependency":
  - `id String @id @default(uuid()) @db.Uuid`
  - `appointmentId String? @unique @db.Uuid` — null while the appointment does
    not exist yet
  - `localConsultationId String @db.VarChar(64)` — the capturing device's own
    id, which is how a diagnosis finds its consultation when the appointment was
    created in the same batch
  - `doctorUserId String @db.Uuid`
  - `diagnosis String @db.VarChar(2000)`
  - `recordedAt DateTime`
  - `appliedAt DateTime?`
  - `@@unique([localConsultationId, doctorUserId])`
  - `@@index([appliedAt, recordedAt])`
- Migration plus `ROLLBACK.md`. The down-path must refuse to run while any
  `OfflineStagedDiagnosis` has `appliedAt IS NULL`, because that row is the only
  copy of a diagnosis the device may already have discarded.

### Phase 2: validate a batch

- New `server/src/common/validators/offlineHistorySchemas.js`:
  - `offlineConsultationSchema`: `localConsultationId`, either
    `existingAppointmentId` **or** (`patientId`, `startTime`, `endTime`,
    `reasonForVisit`) for a visit created from an offline registration,
    `offlineLabel`, `arrivedAt`, `calledAt?`, `servingAt?`, `finishedAt?`,
    `finalStatus` restricted to `COMPLETED | SKIPPED | CANCELLED`, and
    `priorityHonoured: boolean` recording that the secretary advanced someone by
    judgment.
  - `offlineHistoryBatchSchema`: `claimId`, `queueSessionId`, and
    `consultations` — an array with a hard cap (say 60; one clinic day).
- Time validation, refusing the whole entry on any failure (PAC49):
  - no timestamp in the future, allowing a small clock-skew tolerance;
  - none before the session's `openedAt`;
  - `arrivedAt <= calledAt <= servingAt <= finishedAt` where present;
  - a `COMPLETED` entry must have `finishedAt`.
  Clock skew is a real risk on a counter PC. Pick the tolerance explicitly,
  state it in `design.md`, and reject rather than clamp — a silently clamped
  timestamp is a falsified record.

### Phase 3: write the history

- New `server/src/services/offlineHistoryService.js`,
  `replayOfflineHistory(userId, input)`. One transaction per consultation, not
  one for the batch, so a single bad entry cannot roll back good ones. Each:
  1. Verify the claim: it exists, belongs to this user and this session, and its
     `acquiredAt <= arrivedAt <= expiresAt`. Otherwise 409
     `{ code: "OFFLINE_CLAIM_INVALID" }`. (PAC51)
  2. Resolve or create the appointment. For an existing one, verify it belongs
     to the claim's doctor. For a new one, create it following
     `walkInService.js:318-331` but with `status` matching the final state and
     the recorded times, catching `P2002` as the existing 409.
  3. **Decide whether a queue entry already exists**, because
     `Queue.appointmentId` is `@unique` and a patient who had already checked
     in before the outage has one, with a **real** number they were told:
     - **No entry** (a walk-in registered during the outage, or a booked
       patient who arrived during it and was never checked in) → assign a
       number: `queueSession.update({ lastIssuedNumber: { increment: 1 } })`
       and use the returned value, exactly as `queueService.js:83-93` does. Do
       not guess, do not accept one from the client. Then **insert**. (PAC46)
     - **Entry already exists** → **update it, never insert.** Keep its
       existing `queueNumber` — it is a real issued number and the patient was
       told it — and do **not** increment `lastIssuedNumber`. Set only the
       recorded `calledAt`, `serviceStartedAt`, `completedAt`/`skippedAt` and
       the final `status`, plus `offlineClaimId`. Leave `checkedInAt` as it
       was: the patient really did check in at that earlier moment, online.
       `offlineLabel` stays null for these — there was no provisional label
       because the real number was in use. (PAC88)
     - If the existing entry is already in a final state, the consultation was
       recorded twice. Refuse with the permanent conflict rather than
       overwriting a completed record. (PAC89)
  4. Insert or update the `Queue` row **directly** — not through
     `assignQueueEntry` — with the recorded timestamps, the final `status`,
     `offlineLabel` where one applies, `offlineClaimId`, and `createdById` =
     the secretary on an insert.
  5. **Emit nothing.** No `transaction.notification.create`, no
     `enqueueThirdInLineSms`. (PAC47)
  6. **Touch `currentlyServingNumber` not at all.** (PAC48)
  7. Write an `AuditTrail` row naming the claim, the device label, the
     provisional label and `priorityHonoured`.
- Route:
  `doctorModuleRouter.post("/queues/offline-history", authorizeRoles("DOCTOR_SECRETARY"), replayGuard("consultation.history"), replayOfflineHistoryController);`
- One `publishDataChanged()` after the batch.
- Idempotency comes from two places at once: plan 1's receipt on the batch, and
  `Queue.appointmentId @unique` per entry. Belt and braces, because a batch that
  is partially applied and then retried must not duplicate the entries that
  landed. (PAC52)

### Phase 4: the diagnosis join

- Before completing an entry, look for the diagnosis:
  1. An `OfflineStagedDiagnosis` matching `localConsultationId`, or matching the
     resolved `appointmentId`.
  2. Or a diagnosis already on the appointment, for a consultation the doctor
     finished online before the outage.
- If `finalStatus === "COMPLETED"` and no diagnosis is found, refuse that entry
  with **409 `{ code: "OFFLINE_CONSULTATION_HALF_MISSING" }`** — one of the
  transient codes plan 2 revision 2 keeps retryable. The device retries later,
  by which time the doctor's device has synced. (PAC50, PD12)
- If found: set `appointment.diagnosis` in the same transaction as the entry
  insert, and stamp `appliedAt` on the staged row. Never complete an entry
  without a diagnosis — the live guard at `doctorModuleService.js:1368-1374`
  stays untouched and this path must honour the same rule by its own check.
- A staged diagnosis still unapplied after its clinic day is surfaced to staff
  by plan 10, never deleted silently.

### Phase 5: pruning

- Extend plan 1's `pruneOfflineReceipts()` neighbour with a sweep for
  `OfflineStagedDiagnosis` rows that are applied and older than 7 days.
  Unapplied rows are **never** pruned automatically — they are the only copy.

### Phase 6: the suite

- New `server/tests/integration/offline-history-flow.test.js`, registered in
  both `package.json` files.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T7.1 | plan 6 | `schema.prisma`, migration, `ROLLBACK.md` | PAC46 | `npm run db:validate` |
| T7.2 | T7.1 | `offlineHistorySchemas.js` | PAC49 | integration: each impossible-time case refused |
| T7.3 | T7.2 | `offlineHistoryService.js` insert path | PAC45, PAC46, PAC48, PAC52 | integration |
| T7.9 | T7.3 | the insert-versus-update branch | PAC88, PAC89 | integration: all three patient populations |
| T7.4 | T7.3 | the no-emit guarantee | PAC47 | integration: notification and SMS counts unchanged |
| T7.5 | T7.3 | claim verification | PAC51 | integration: expired and foreign claims refused |
| T7.6 | T7.3 | the diagnosis join | PAC50 | integration: both arrival orders end identically |
| T7.7 | T7.3 | `doctorModuleRoutes.js` one mount site | PAC52 | integration |
| T7.8 | T7.3 | tests, both `package.json` files | all | runs inside `npm run test` |

## Tests

- A three-consultation batch → three entries with the **recorded** times, not
  the replay time; assert each timestamp to the second → integration
- **Notification and SMS counts are unchanged** across the whole batch. Assert
  `notification.count()` before and after, and assert no SMS row was enqueued.
  This is the single most important test in the plan → integration
- `currentlyServingNumber` is identical before and after → integration
- Numbers come from `lastIssuedNumber` and are contiguous with any online
  entries → integration
- `offlineLabel` is stored and readable → integration
- Diagnosis staged **first**, then history → completes → integration
- History **first**, then diagnosis → first attempt 409
  `OFFLINE_CONSULTATION_HALF_MISSING`, retry after the diagnosis arrives →
  completes. Both orders must reach the same final state → integration
- A `COMPLETED` entry with no diagnosis anywhere → never completes →
  integration
- Future, pre-session and out-of-order timestamps → each refused, nothing
  partially written → integration
- Expired claim, another device's claim, another doctor's session → refused →
  integration
- The same batch replayed twice → one set of entries → integration
- **A patient already checked in before the outage** → their existing entry is
  updated, their original `queueNumber` is unchanged, `lastIssuedNumber` is
  **not** incremented, `checkedInAt` keeps its original online value, and no
  second entry exists → integration (PAC88)
- The same patient's entry already `COMPLETED` → refused, and the completed
  record is byte-identical afterwards → integration (PAC89)
- A booked patient who was never checked in → an entry **is** created and a
  number **is** issued → integration
- A mixed batch of all three populations in one call → each takes the right
  branch → integration

## Out of scope

- Everything excluded in plan 1's table.
- Changing the live queue state machine in `doctorModuleService.js:1360-1378`,
  or either guard at `:1057-1065` and `:1368-1374`. This plan goes **around**
  them for history and leaves online behaviour bit-for-bit unchanged.
- Changing `queueOrderService.js`. Nothing here alters ordering: completed
  entries are not in line.
- Re-running the priority interleave for the outage. The secretary's judgment is
  recorded as `priorityHonoured`; the system does not retrospectively reorder
  finished consultations.
- The secretary's capture UI → plan 8. The doctor's diagnosis capture → plan 9.
  The review of what failed → plan 10.
- Backfilling payments or bills for offline consultations. Billing is money and
  stays online.

## Acceptance

- Spec: PAC45-PAC52, PAC88, PAC89.
- Technical: `assignQueueEntry` is **not** called from this path, and
  `enqueueThirdInLineSms` appears nowhere in the diff; no notification is
  created; `currentlyServingNumber` is never written; migrations are additive
  with rollbacks that refuse to drop unapplied diagnoses or live claims; one
  transaction per consultation; a batch cap exists; no new dependency.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`.
- Manual: with a session mid-flight and someone being served, replay a batch and
  confirm the live board still shows the same "now serving" and the same waiting
  order, with the backfilled consultations at the end carrying no position.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **This plan writes history directly into the queue tables.** It is the one
  place in the feature where a bug corrupts a clinical record rather than just
  failing. Every entry is validated, every write is in one transaction, and
  nothing is clamped or defaulted silently. If any phase tempts the implementer
  into "just set it to now()", stop.
- **The no-emit requirement is easy to break and hard to notice.** A future
  refactor that routes this path through `assignQueueEntry` for "consistency"
  would start texting patients hours after their visit. Put a comment at the
  insert saying exactly that, and keep the count assertions in the test.
- **`20261002-patient-directory-archive` plans 6-9 touch `queueService.js` and
  `staffService.js`** and are approved but unbuilt. This plan reads
  `queueService.js` closely and adds a sibling service. Run `git status`, and if
  that feature is mid-build, finish it first.
- **Clock skew on a counter PC is real.** The tolerance is a decision, not an
  implementation detail: put it in `design.md` and reject outside it. A clamped
  timestamp is a falsified medical record.
- **If the partial unique index from plan 6 was not achieved**, two devices'
  histories can both claim the same session and this plan cannot tell them
  apart. Do not start until plan 6's constraint is proven by its race test.
- Three failed review rounds: stop and ask the user.
