---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 9: The doctor records a diagnosis offline

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD11, PD12, PD13 (provisional)
- Spec revision: none
- Depends on: plans 1-3 and 7 shipped. Plan 7 owns the
  `OfflineStagedDiagnosis` table this plan writes into.
- Status: plan-approved (user, 2026-10-17) - see "Blocked by": approval does NOT clear gate 2, the missing spec
- Estimate: about 260 lines of diff; split point: after phase 2, deferring the
  UI (phase 3) to a second reviewable part

## Blocked by

Gate 2 in plan 1 (no spec; gate 1 was cleared on 2026-10-17), plus plans 1-3 and 7. **Additionally**: this plan puts
clinical text on a device, which is the sharpest privacy decision in the
feature. The user accepted it on 2026-10-16 together with the retryable-409
rule and the end-of-clinic-day expiry. The spec must record that acceptance as
a decision before this is built.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract,
including "The circular dependency". This plan implements:

- **PD11** — only appointments that **already existed in the database** before
  the outage. A walk-in registered offline on another device has no appointment
  id this device could know.
- **PD12** — the staging endpoint never completes the visit itself; plan 7 joins
  the halves and refuses transiently until both are present.
- **PD13** — a captured diagnosis expires at the **end of the clinic day**, not
  24 hours, and its text is cleared when it expires.

### Provisional acceptance criteria owned by this plan

- PAC61: WHILE offline, WHEN the doctor records a diagnosis for a visit that already existed before the outage, THE SYSTEM SHALL store it on the doctor's device and tell them it is waiting to send.
- PAC62: THE SYSTEM SHALL NOT offer offline diagnosis capture for a visit that does not already exist in the hospital record.
- PAC63: WHEN a captured diagnosis is replayed, THE SYSTEM SHALL stage it against its appointment and SHALL NOT complete the visit by itself.
- PAC64: IF the visit is currently being served when the diagnosis arrives, THEN THE SYSTEM SHALL apply it exactly as an online diagnosis would be applied.
- PAC65: WHEN a captured diagnosis reaches the end of the clinic day unsent, THE SYSTEM SHALL mark it expired and SHALL erase its text from the device.
- PAC66: THE SYSTEM SHALL NOT cache, or hold for reading, any diagnosis on any device.
- PAC67: THE SYSTEM SHALL record who captured each staged diagnosis and when.

## Goal

The doctor keeps working through an outage: for each patient in front of him
whose visit already exists in the record, he types the diagnosis and it waits on
his device. On reconnect it is staged against the appointment, and plan 7's
replay joins it to the secretary's completion — in either arrival order. The
live guards stay untouched, so online consultations behave exactly as before.

## Evidence (checked in the repository)

- `server/src/routes/doctorModuleRoutes.js:70-74`:
  `PATCH /appointments/:id/diagnosis`, narrowed with
  `authorizeRoles("DOCTOR")`, and carrying **no `requireReverification`**. This
  is why a replayed diagnosis needs no MFA change.
- `server/src/services/doctorModuleService.js:1039-1044`:
  `recordDoctorAppointmentDiagnosis(userId, appointmentId, input)` resolves the
  doctor from the user and loads the appointment scoped to that doctor
  (`:1045-1052`), so a doctor can never write another doctor's diagnosis.
- `server/src/services/doctorModuleService.js:1057-1065`: **the guard that
  forces this plan's shape** — it throws 409 "Diagnosis can only be recorded for
  the patient currently being served." unless the appointment is
  `IN_CONSULTATION` **and** its queue entry is `SERVING`. A consultation
  backfilled by plan 7 is created already `COMPLETED` and never passes through
  `SERVING`, so a replayed diagnosis can never satisfy this. The live guard is
  correct for online traffic and **must not be relaxed**; this plan adds a
  separate staging path instead.
- `server/src/services/doctorModuleService.js:1368-1374`: the other half —
  completion refuses without a diagnosis. The two guards point at each other.
- `server/src/services/doctorModuleService.js:1067-1071`: the existing
  transaction writes `data: { diagnosis: input.diagnosis }` on the appointment.
  Phase 2's applier does the same write, so one sentence of behaviour is shared
  rather than reimplemented.
- `server/src/services/doctorModuleService.js` is about **1320 lines** against
  `project.md`'s 500 hard limit — a pre-existing problem recorded in
  `.agents/state/tasks.md` for the staff-report feature. Do not add to it: the
  new service goes in its own file.
- Plan 7 phase 1 defines `model OfflineStagedDiagnosis` with
  `localConsultationId`, `appointmentId @unique`, `doctorUserId`, `diagnosis`,
  `recordedAt`, `appliedAt` and `@@unique([localConsultationId, doctorUserId])`.
  This plan writes rows; plan 7 applies them.
- Plan 3's PAC31 forbids caching any personnel read, including anything carrying
  a diagnosis. The doctor's appointment list is therefore **not** cached — it is
  whatever is still in page memory from the last online load, which dies on
  reload. That is consistent with PD6 and is the basis of PAC62.
- `client/src/services/doctorModuleService.js` holds the doctor-module API
  client; the doctor's consultation page is under `client/src/pages/doctor/`.

## Phases

### Phase 1: the staging endpoint

- New `server/src/services/offlineDiagnosisService.js` — a new file, because
  `doctorModuleService.js` is already 1320 lines:
  - `stageOfflineDiagnosis(userId, appointmentId, input)`:
    1. Resolve the doctor from `userId` and load the appointment scoped to that
       doctor, reusing the same lookup shape as
       `doctorModuleService.js:1045-1052`. Not found → 404. A doctor can only
       ever stage against their own appointment.
    2. Upsert the `OfflineStagedDiagnosis` row on
       `[localConsultationId, doctorUserId]`, storing `diagnosis`,
       `recordedAt` (the device's capture time, validated as not in the future
       and not before the appointment's date) and `appointmentId`. PAC63,
       PAC67.
    3. **Then attempt to apply it immediately**, which covers the case where the
       visit is still being served when the connection returns: if the
       appointment is `IN_CONSULTATION` and its queue entry is `SERVING`, write
       `appointment.diagnosis` in the same transaction and stamp `appliedAt`.
       This reproduces the live semantics at
       `doctorModuleService.js:1057-1071` rather than bypassing them. PAC64.
    4. Otherwise leave it staged with `appliedAt` null, and reply 202 with
       `{ staged: true, applied: false }`. Plan 7's replay will apply it when the
       secretary's completion arrives. **Never complete the visit here.**
  - Validate `diagnosis` with a Zod schema matching the existing diagnosis
    schema's bounds — read it, do not invent a length.
- Route, beside `doctorModuleRoutes.js:70`:
  `doctorModuleRouter.post("/appointments/:id/offline-diagnosis", authorizeRoles("DOCTOR"), replayGuard("diagnosis.offline"), stageOfflineDiagnosisController);`
- The live `PATCH /appointments/:id/diagnosis` is **not touched**.

### Phase 2: the transient refusal

- If the appointment's queue entry does not exist yet — the secretary's history
  has not synced — the staging still succeeds (the row is the point), so this
  endpoint does not need a transient code of its own.
- The transient code `OFFLINE_DIAGNOSIS_PENDING` that plan 2 revision 2 lists is
  raised by **plan 7**, not here, when a completion arrives with no diagnosis
  staged. Both codes are in `TRANSIENT_REPLAY_CODES`, and this plan's only
  obligation is to make sure the staged row is findable by
  `localConsultationId` **and** by `appointmentId`, so plan 7 can match it
  either way.

### Phase 3: capture on the doctor's device

- Add `stageOfflineDiagnosis(appointmentId, details)` to
  `client/src/services/doctorModuleService.js`, posting to the new route.
- Add `diagnosis.offline` to `OFFLINE_ELIGIBLE_ROUTES` in `outboxRules.js`,
  with `ROUTE_RETENTION` set to **end of the clinic day** (plan 2 revision 2,
  PD13).
- On the doctor's consultation page, when `useConnectivity()` reports offline:
  - List only the appointments **already in page memory** from the last online
    load, and only those whose queue entry was `SERVING` or had been served.
    Nothing else may be offered. PAC62.
  - Show a clear offline notice: the diagnosis will be sent when the connection
    returns, and the consultation is not complete until the secretary's record
    syncs too.
  - On an `isQueuedOffline(error)` rejection, show the queued toast. PAC61.
  - If the page is reloaded offline, the list is gone and the doctor sees the
    offline screen (PD6). Say so in the notice so it is not a surprise.
- **No diagnosis is ever read back from storage for display.** The outbox row
  exists to be sent; the page does not offer a "review captured diagnoses" list.
  PAC66.

### Phase 4: end-of-day expiry and erasure

- `ROUTE_RETENTION` for `diagnosis.offline` is a function of `createdAt`
  returning the end of that clinic day, not a duration (plan 2 revision 2).
- When the drain marks such an item `EXPIRED`, it **clears the `body`** so the
  diagnosis text does not linger on the device waiting for someone to press
  Discard. The row remains, with its status and the appointment reference, so
  plan 10 can tell the doctor that a diagnosis was lost and must be re-entered.
  PAC65.
- Plan 7 phase 5 prunes **applied** staged rows after 7 days and never prunes
  unapplied ones automatically — they are the only copy.

### Phase 5: tests

- New `server/tests/integration/offline-diagnosis-flow.test.js`, registered in
  both `package.json` files.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T9.1 | plan 7 | `offlineDiagnosisService.js`, one route | PAC63, PAC67 | integration |
| T9.2 | T9.1 | immediate-apply branch | PAC64 | integration: SERVING entry → applied like an online write |
| T9.3 | plan 2 | `outboxRules.js` route + retention | PAC65 | unit: end-of-day boundary |
| T9.4 | T9.3 | doctor consultation page, offline | PAC61, PAC62, PAC66 | e2e |
| T9.5 | T9.3 | expiry clears the body | PAC65 | unit |
| T9.6 | T9.1 | tests, both `package.json` files | all | runs inside `npm run test` |

## Tests

- Stage for an appointment whose entry is `SERVING` → applied at once, and the
  appointment's `diagnosis` matches what an online `PATCH` would have written →
  integration
- Stage for an appointment with no queue entry → staged, `appliedAt` null, visit
  **not** completed → integration
- Another doctor's appointment → 404, revealing nothing → integration
- The live `PATCH /appointments/:id/diagnosis` behaves **identically** to before
  this plan, including its 409 for a patient not being served → integration
  regression
- Same key twice → one staged row → integration
- End-of-day boundary: captured 09:00 is live at 17:00 and expired next morning;
  captured 23:50 expires that night, not the following night → unit
- An expired item has an empty `body` and still shows which appointment it
  belonged to → unit
- Offline, an appointment not in page memory cannot be chosen → e2e
- No UI anywhere reads a stored diagnosis back for display → e2e and by
  inspection

## Out of scope

- Everything excluded in plan 1's table, including every other doctor action:
  unavailability and cancellations (stale cancellation texts), schedule edits,
  document upload and delete (`requireReverification` plus a file upload), and
  medical-request release.
- Relaxing either guard at `doctorModuleService.js:1057-1065` or `:1368-1374`.
- Completing a visit from the doctor's side. Completion is the secretary's
  action and stays so.
- Diagnoses for visits created offline. PD11.
- Caching or reading back diagnoses. PAC66.
- Any change to `doctorModuleService.js` beyond what is strictly needed to reuse
  its appointment lookup — the file is already 2.6× the hard size limit.

## Acceptance

- Spec: PAC61-PAC67.
- Technical: the new service is its own file; the live diagnosis route and both
  guards are unchanged; a staged row is findable by `localConsultationId` and by
  `appointmentId`; retention is end-of-clinic-day and expiry erases the text; no
  diagnosis is cached or displayed from storage; no new dependency.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`, `npm run test:e2e`.
- Manual: offline, record a diagnosis for a patient being served; reconnect;
  confirm it lands and the consultation completes only once the secretary's
  record has synced too. Then inspect IndexedDB and confirm an expired item
  holds no text.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **This is clinical text on a workstation.** `project.md` states the system is
  explicitly not an EMR. A diagnosis sitting in IndexedDB on a clinic PC until
  sync cuts against that, which is why retention is the clinic day and expiry
  erases. If the spec's privacy decision lands differently — for example "no
  clinical text may ever be stored client-side" — **this plan is cancelled, not
  adjusted**, and the doctor records diagnoses after recovery instead. Confirm
  before building.
- **Do not relax the `SERVING` guard.** It is the obvious-looking shortcut and
  it would let any doctor write a diagnosis onto any of their past
  appointments through the live route. The staging table exists to avoid it.
- **`doctorModuleService.js` is 1320 lines** against a 500 hard limit. Adding to
  it would make a pre-existing violation worse. New file, and say so in the
  report.
- **A lost diagnosis is a real clinical consequence.** If expiry erases text the
  doctor never re-entered, a completed consultation is missing its diagnosis —
  and plan 7 will refuse to complete it, so it will sit unresolved in plan 10's
  review. That is the safe failure, but plan 10 must make it loud.
- Three failed review rounds: stop and ask the user.
