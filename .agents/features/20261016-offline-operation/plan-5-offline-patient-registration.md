---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 5: OPD staff register a walk-in patient offline

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD1, PD2, PD3, PD9, PD16 (provisional)
- Spec revision: none
- Depends on: plans 1, 2 and 3 shipped. Plan 1 revision 2 reserves the
  `patient.register` route key.
- Status: plan-approved (user, 2026-10-17) - see "Blocked by": approval does NOT clear gate 2, the missing spec
- Estimate: about 300 lines of diff; split point: after phase 2, deferring the
  UI (phase 4) to a second reviewable part

## Blocked by

Gate 2 in plan 1 — the missing spec. Gate 1, the
`docs/proposed-project.md:83` amendment, was cleared on 2026-10-17. Plus plans 1-3.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract.
This plan implements:

- **PD1/PD2** — `POST /staff/patients` is a new allowlisted route. It carries no
  reverification and touches no money, so a replay is legitimate.
- **PD9** — capture is per device. A patient registered on Ana's counter is not
  visible to Maria's desk during the outage, and the two records are joined by a
  human later (plan 10).
- **PD16** — no patient directory is cached. Duplicate detection happens at
  replay, never offline.

### Provisional acceptance criteria owned by this plan

- PAC32: WHILE offline, WHEN OPD staff enter a new walk-in patient's details, THE SYSTEM SHALL validate them on the device using the same rules the server applies, and SHALL store the registration locally.
- PAC33: WHEN the registration is stored offline, THE SYSTEM SHALL tell staff it is waiting to send and SHALL NOT present the patient as registered or give them a queue number.
- PAC34: WHEN connectivity returns, THE SYSTEM SHALL create the patient record and SHALL NOT create a visit, appointment or queue entry for it.
- PAC35: IF a replayed registration matches an existing patient, THEN THE SYSTEM SHALL refuse to create a second record, SHALL return the masked candidates, and SHALL NOT merge anything automatically.
- PAC36: THE SYSTEM SHALL NOT store or cache any existing patient's details on the staff device.
- PAC37: IF the same registration is replayed twice, THEN THE SYSTEM SHALL create exactly one patient record.

## Goal

A new, separate endpoint creates a counter patient record **and nothing else**.
Offline, OPD staff fill the existing walk-in patient fields, the device validates
them with the same Zod object the server uses, and the registration waits in the
outbox. On reconnect the record is created, or the existing duplicate-candidate
conflict comes back for a human to resolve. No visit, no appointment, no queue
number, so there is no scarce resource to coordinate and no collision possible.

## Evidence (checked in the repository)

- `server/src/routes/staffRoutes.js:40`: `GET /patients` exists
  (`findPatients`); there is **no `POST /patients`**. The only way to create a
  counter patient today is the combined walk-in route.
- `server/src/routes/staffRoutes.js:53`: `staffRouter.post("/walk-ins",
  createWalkIn)` — note it carries **no `requireReverification`**, unlike the
  archive routes at `:41-52` and `PUT /profile` at `:38`.
- `server/src/routes/staffRoutes.js:32-36`: router-level guards —
  `authenticate`, `authorizeRoles("OPD_STAFF")`,
  `authorizePermission("OPD_OPERATIONS_ACCESS")`. The new route inherits them.
- `server/src/controllers/staffController.js:83-92`: `createWalkIn` parses
  `walkInRegistrationSchema`, calls `registerWalkIn`, and replies 201 with
  `Walk-in registered with queue number ${result.queueNumber}`. The new
  controller must **not** copy that message — there is no queue number.
- `server/src/services/walkInService.js:160-163`:
  `createWalkInPatient(transaction, input, { confirmedNewPerson = false,
  actorUserId = null })`. **This is the function to reuse.** It is already
  separate from the visit.
- `server/src/services/walkInService.js:181-192`: inside it,
  `findWalkInDuplicateCandidates` runs and, when candidates exist and
  `confirmedNewPerson` is false, throws
  `AppError(..., 409, { code: "WALK_IN_DUPLICATE_CANDIDATES", candidates:
  candidates.map(maskForCounter) })`. The comment at `:172-180` states this is
  "the only thing standing between the counter and a duplicate record" and that
  a clerk may override it — which is exactly the reconciliation path plan 10
  surfaces.
- `server/src/services/walkInService.js:194-199`: the shell user is created with
  `email: walkin.${localId}@local.eopd` where `localId = crypto.randomUUID()`,
  generated **server-side**. So two devices cannot collide on the synthetic
  address, and nothing about it needs to be decided offline.
- `server/src/services/walkInService.js:204`: `accountOrigin:
  "STAFF_REGISTERED"`, which `patientMatchService.js` treats as a claimable
  shell.
- `server/src/common/validators/walkInSchemas.js:22-42`:
  `newWalkInPatientSchema` — `firstName`, `middleName`, `lastName`, `suffix`,
  `contactNumber`, `gender`, `addressLine`, `city`, `province`, `postalCode`,
  `dateOfBirth`. **Every rule is local**: string lengths, a phone regex at
  `:27-30`, and a date-in-the-past refinement at `:36-41` using
  `getBusinessDateText()`. There is no database lookup anywhere in it, so the
  client can run this exact object unchanged.
- `server/src/common/validators/walkInSchemas.js:44-57`:
  `walkInVisitBaseSchema` is what adds `appointmentDate`, `startTime`,
  `endTime`, `priorityCategory`. The new endpoint uses **only** the patient
  schema, not this one.
- `client/src/services/staffService.js` holds the staff API client (8
  mutations today); the new call belongs there beside `registerWalkIn`.

## Phases

### Phase 1: the endpoint

- New controller `createCounterPatient` in
  `server/src/controllers/staffController.js`:
  - Parse a new `counterPatientSchema` =
    `newWalkInPatientSchema.extend({ confirmedNewPerson: z.boolean().optional().default(false) })`.
    Build it in `server/src/common/validators/staffSchemas.js` beside
    `walkInRegistrationSchema`, reusing the imported patient schema rather than
    restating any field.
  - Call a new thin service `registerCounterPatient(actorUserId, input)` in
    `server/src/services/walkInService.js` that opens a transaction, calls the
    existing `createWalkInPatient(transaction, input, { confirmedNewPerson,
    actorUserId })`, writes the audit row the same way the walk-in path does,
    and returns `{ patientId }`. **It must not call `assignQueueEntry`, must not
    create an appointment, and must not call `triggerSmsDispatch`.** (PAC34)
  - Reply 201 `{ message: "Patient record created.", patientId }`.
- Mount it in `server/src/routes/staffRoutes.js` beside `:53`:
  `staffRouter.post("/patients", replayGuard("patient.register"), createCounterPatient);`
  Nothing else is added to the router. (PAC37)
- The duplicate conflict needs no new code: it propagates out of
  `createWalkInPatient` as the existing 409 with masked candidates. (PAC35)

### Phase 2: the client call and eligibility

- Add `createCounterPatient(details)` to `client/src/services/staffService.js`,
  calling `api.post("/staff/patients", details)`.
- Add the `patient.register` entry to `OFFLINE_ELIGIBLE_ROUTES` in
  `client/src/utils/outboxRules.js` (plan 2 phase 1), method `POST`, pattern
  matching `/staff/patients` exactly — **not** a prefix that would also catch
  `/staff/patients/:id/archive` or `/staff/patients/:id/restore`, both of which
  carry `requireReverification` and must never be queued. Add a negative test
  for each.

### Phase 3: validate on the device

- New `client/src/utils/counterPatientRules.js` re-exporting the **same** Zod
  object the server uses. `newWalkInPatientSchema` imports only `zod` and
  `getBusinessDateText` from `server/src/common/utils/date.js`, so the schema
  cannot be imported across the client/server boundary as-is.
  - **Read `getBusinessDateText` first.** If it is a pure date helper with no
    server dependency, copy it into a shared client util and keep the two in
    step with a comment naming the server file. If it reaches for config or the
    database, stop and report — a divergent copy of a validation rule is worse
    than no local validation, and the user should decide.
- The form shows field-level errors beside each field, per `project.md`
  ("field-level validation stays beside its field"). (PAC32)

### Phase 4: the offline registration form

- In the existing OPD staff walk-in page, when `useConnectivity()` reports
  offline:
  - Hide or disable the existing-patient search. There is no cached directory
    and there will not be one. (PAC36)
  - Hide the visit fields — doctor, date, start and end time, priority. They
    belong to the online walk-in flow and have no meaning here.
  - Keep the new-patient fields, and submit through `createCounterPatient`.
  - On an `isQueuedOffline(error)` rejection, show the queued toast and clear
    the form for the next patient. Do **not** add the patient to any list, and
    do not show a queue number. (PAC33)
- Add a short printed-slip affordance or an on-screen "write this down" prompt
  carrying the patient's name and the capture time, because until the sync
  confirms, this device holds the only copy.

### Phase 5: tests

- Extend `server/tests/integration/offline-replay-flow.test.js` from plan 1, or
  add `server/tests/integration/counter-patient-flow.test.js` registered in
  both `package.json` files.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T5.1 | plan 1 | `staffSchemas.js`, `walkInService.js`, `staffController.js` | PAC34, PAC35 | integration: creates a patient, zero appointments, zero queue entries |
| T5.2 | T5.1 | `staffRoutes.js` one mount site | PAC37 | integration: same key twice → one patient |
| T5.3 | plan 2 | `outboxRules.js` | PAC36 (half) | unit: `/staff/patients` matches; archive and restore do not |
| T5.4 | T5.3 | `counterPatientRules.js` | PAC32 | unit: the same inputs the server rejects are rejected locally |
| T5.5 | T5.4 | OPD staff walk-in page | PAC33, PAC36 | e2e offline: queued toast, no search, no number |
| T5.6 | T5.1 | tests, both `package.json` files | all | the suite runs inside `npm run test` |

## Tests

- Replayed registration creates a patient and **nothing else** — assert
  `appointment.count()` and `queue.count()` are unchanged → integration
- Duplicate details → 409 `WALK_IN_DUPLICATE_CANDIDATES` with masked
  candidates, and no second patient row → integration
- `confirmedNewPerson: true` → the record is created despite candidates →
  integration
- Same idempotency key twice → one patient → integration
- A keyed request to `POST /staff/patients/:id/archive` → no receipt, normal
  reverification refusal → integration
- Offline: the directory search is not reachable and no `/staff/patients` GET is
  issued → e2e
- Local validation rejects a bad phone number and a future birth date without a
  network call → unit

## Out of scope

- Everything excluded in plan 1's table.
- Assigning a queue number, creating a visit, or anything in `assignQueueEntry`
  → plan 7.
- Searching or caching existing patients. PD16.
- The secretary's arrival list → plan 8.
- Joining this registration to an arrival record captured on another device →
  plan 10, and it is a **human** step by PD9.
- The patient invitation flow (`invitePatient`, `inviteEmail`) from
  `20261002-assisted-patient-account-setup`. An invitation sends mail, so it
  cannot be queued; the new endpoint must not accept those fields.
- Editing a patient record offline.

## Acceptance

- Spec: PAC32-PAC37.
- Technical: the new service calls `createWalkInPatient` and no queue or
  appointment code; one new mount site; `newWalkInPatientSchema` is reused, not
  restated; no new dependency; the 201 message does not mention a queue number;
  `walkInService.js` stays under 500 lines or the new service goes in its own
  file.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`, `npm run test:e2e`.
- Manual: offline, register two patients at the counter; reconnect; confirm two
  patient records, no appointments, no queue entries, and that one flagged as a
  duplicate appears for review rather than being created.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **`20261002-assisted-patient-account-setup` owns `walkInService.js` right
  now** — its plans 1-2 are built with operational checks pending, and
  `git status` shows its artifacts uncommitted. The workflow rule is one feature
  at a time per file. Run `git status` first and stop if that file carries
  uncommitted changes from that feature.
- **`createWalkInPatient` may not be safely callable alone.** Read it end to end
  before reusing it: if it assumes a caller that also creates an appointment —
  for example by relying on `appointmentDate` for anything — stop and report
  rather than passing a synthetic value.
- **The validation copy is the subtle risk.** If `getBusinessDateText` cannot be
  shared cleanly, a hand-copied phone regex or date rule will drift from the
  server's and start rejecting patients the server would accept. Stop and ask
  rather than copying by eye.
- **This device holds the only copy** until sync. Say so in the UI; the paper
  slip is part of the design, not a workaround.
- Three failed review rounds: stop and ask the user.
