---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 3
status: planned
risk: high-risk
---

# Plan 1: Server-side replay idempotency and the eligible-action allowlist

> **Revision 2, 2026-10-16.** The user extended the feature from patient-only
> actions to offline operation for OPD staff, doctor secretary and doctor.
> PD1 and PD2 changed; PD9-PD16 are new; the allowlist gained four route keys
> served by new endpoints in plans 5, 7 and 9. Revision 1 covered PAC1-PAC6 and
> PAC16 and those are unchanged — the receipt mechanism was always role-neutral.
>
> **Revision 3, 2026-10-17.** The user added **onsite cash payment** to scope.
> PD1 changed again (money is no longer blanket-excluded; *gateway* money is),
> PD17-PD19 are new, and the allowlist gained `payment.cash`, served by the new
> plan 11. **Gate 1 escalates:** `docs/proposed-project.md:83` forbids queueing
> "clinical **or financial** actions", so the amendment the user writes must now
> cover money explicitly.

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN** (high-risk lane: new Prisma model, a migration, concurrency, and an authorization boundary)
- Implements decisions: PD1, PD2, PD3, PD4, PD8 (provisional — see "Provisional contract")
- Spec revision: none
- Depends on: nothing in code. **Blocked by gate 2, below** (gate 1 cleared 2026-10-17).
- Status: planned - REVISED after approval, needs re-approval; see "Blocked by": gate 2, the missing spec, is still open
- Estimate: about 340 lines of diff; split point: after phase 3, deferring the
  integration suite to a second reviewable part if the diff passes 400

## Blocked by (one gate left)

1. **Gate 1: CLEARED, 2026-10-17.** `docs/proposed-project.md:83` has been
   amended and approved by the user. It no longer forbids queued offline
   actions; it records limited offline operation as approved scope, not
   completed implementation, and names onsite cash as the only permitted
   financial action. **That paragraph is now the contract** — read it before
   this plan's provisional table, and where the two ever disagree, the scope
   document wins (`.agents/rules/project.md`, Boundaries).
   Two things it did not change: the `project.md` Boundary "Never let a
   secretary mark a QR scan paid without PayMongo confirmation" stays in force,
   and `docs/proposed-project.md:67` was left alone.
2. **Gate 2: still blocking. No approved spec.** `AGENTS.md`
   non-negotiables: no code for a feature without an approved spec and an
   approved plan. Run `/sdd-specify`, convert the provisional decisions below
   into real D-ids, then revisit this plan and replace every PD/PAC id with the
   spec's own.

This plan was written at the user's explicit instruction while both gates were
open. It is a technical proposal, not an approval to build, and six of the
eleven plans still need re-approval after the cash and plan-7 revisions.

## Provisional contract (stands in for the missing spec)

These are the planner's assumptions. Each needs the user's decision. They are
repeated in every plan of this feature so each plan stands alone.

| # | Assumption | Why |
| --- | --- | --- |
| PD1 | Only **non-reverified** actions may be queued offline, for any role, and of financial actions **only onsite cash** (PD17). Nothing carrying `requireReverification`, nothing that touches a payment gateway, nothing changing record ownership. | A reverification challenge is a live Clerk call a delayed replay cannot satisfy. Gateway money needs a live provider; cash does not. |
| PD2 | The eligible set is exactly the nine endpoints in "Allowlist". The allowlist lives **on the server**, as the set of mount sites; the client cannot widen it. | "Put anything security-, money- or data-sensitive on the server." |
| PD3 | A queued action replays as the **same HTTP request** with an `Idempotency-Key` header. No new replay endpoint, no batch envelope. | Extends existing code instead of adding an abstraction; the services keep their validation. |
| PD4 | A replay that the server cannot prove safe returns **409 `OFFLINE_REPLAY_INDETERMINATE`** and the client must refresh rather than retry. Never double-apply. | A crash between applying and recording must not silently duplicate a booking. |
| PD5 | Offline **reads** are cached per-patient, own-data only, with a visible staleness stamp. | Plan 3. Needs gate 1 cleared; this is the part the scope document most directly forbids. |
| PD6 | A **cold start while offline stays on the offline screen.** Offline only continues a session that was established online. | Evidence below: the synced user is in-memory only; making it survive a reload means persisting account data to browser storage. |
| PD7 | Queued items **expire after 24 hours** and are never retried after that; receipts are pruned after 7 days. | A day-old booking intent is not consent to book now. |
| PD8 | No new runtime dependency on the server; no new client dependency (raw IndexedDB, not `idb`). | `project.md`: a new dependency is "ask first". |
| PD9 | Offline capture is **per device**. Two offline devices cannot reach each other, so records captured on different devices share **no identifier** and are joined by a human at reconciliation. | There is no connectivity between the counter and the clinic desk during an outage. This is a fact, not a choice. |
| PD10 | A consultation's offline record must be captured on **one** device to be joined automatically. One nominated device per queue session holds the offline claim (plan 6). | Follows from PD9. |
| PD11 | The doctor's offline diagnosis is limited to appointments that **already existed in the database** before the outage. | A walk-in registered offline on another device has no appointment id the doctor's device could know. |
| PD12 | A **transient** 409 — the other half of a consultation has not synced yet — leaves the item `PENDING` and retryable. A permanent 4xx marks it `FAILED`. | The diagnosis/completion dependency is circular and cross-device arrival order cannot be controlled. See "The circular dependency". |
| PD13 | Offline-captured diagnoses expire at **end of clinic day**, not the 24 h used for everything else. | Clinical text on a device is held as briefly as possible. |
| PD14 | Backfilled historical entries create **no notification and no SMS**, and never change `currentlyServingNumber`. | Otherwise patients get stale queue texts hours late and the live board shows a wrong "now serving". |
| PD15 | Offline queue numbers are **provisional labels** (`Offline 1, 2, 3`), never written to `Queue.queueNumber`. The server assigns the real number at replay. **A patient who already holds a number keeps it** and gets no label. | A device cannot tell a total outage from a partial one, so it cannot safely choose a real number — but it also must not relabel someone who was already told theirs. |
| PD16 | **No patient directory is ever cached on a staff device.** Duplicates are detected at replay and resolved by a human. | A device holding the hospital's patient directory offline is the largest privacy expansion available here. |
| PD17 | Of financial actions, **only `method: "CASH"` captured at the counter** may be queued. Never `CARD`, `E_WALLET`, `ONLINE` or `FULL_DISCOUNT`; never a QR generation, a checkout session, a gateway sync, a verification review or a refund. | `project.md` Boundary: "Never let a secretary mark a QR scan paid without PayMongo confirmation." That forbids *gateway* money without confirmation. Cash involves no gateway and no confirmation to wait for — the secretary physically holds it. Card and e-wallet both do, so they stay out. |
| PD18 | An offline cash capture records the **`billRevision` it was taken against**, and the replay refuses if the bill has been revised since. The amount is never silently adjusted up or down. | `PaymentRecord.billRevision` already exists for exactly this, and `paymentService.js:558` is the existing precedent for comparing it. A payment recorded against a stale bill is a wrong number in a ledger. |
| PD19 | A refused cash replay is an **operational incident, not a failed request**: money has changed hands and the record was refused. It is surfaced by name, with the amount, and never auto-retried. | This is the only failure in the whole feature where the hospital is already holding the patient's money. |

### The circular dependency (the reason PD12 exists)

Two guards in `server/src/services/doctorModuleService.js` point at each other:

- `:1057-1065` refuses a diagnosis unless the appointment is `IN_CONSULTATION`
  **and** its queue entry is `SERVING`.
- `:1369-1374` refuses to complete a queue entry unless a diagnosis exists.

A backfilled historical entry is created already `COMPLETED` and never passes
through `SERVING`, so **neither half can replay through the normal endpoints**.
Plans 7 and 9 therefore add separate replay endpoints that write the historical
record directly, leaving both live guards untouched for online traffic. Do not
"fix" this by relaxing either guard.

### Allowlist (verified against `server/src/routes/patientRoutes.js`)

Eligible — patient role, no `requireReverification`, no money, no record ownership:

| Route key | Method and path | Route line |
| --- | --- | --- |
| `appointment.create` | `POST /patient/appointments` | `:73` |
| `appointment.cancel` | `PATCH /patient/appointments/:id/cancel` | `:74` |
| `medicalRequest.create` | `POST /patient/medical-requests` | `:91` |
| `medicalRequest.read` | `PATCH /patient/medical-requests/:id/read` | `:97` |
| `medicalRequest.cancel` | `PATCH /patient/medical-requests/:id/cancel` | `:98` |

Added at revision 2. These four are served by **new endpoints** that plans 5, 7
and 9 create; `replayGuard` is mounted on them by those plans, not by this one,
but the route keys are reserved here so the allowlist has one definition:

| Route key | Method and path | Created by | Role |
| --- | --- | --- | --- |
| `patient.register` | `POST /staff/patients` | plan 5 | OPD staff |
| `consultation.history` | `POST /doctor-module/queues/offline-history` | plan 7 | Doctor secretary |
| `diagnosis.offline` | `POST /doctor-module/appointments/:id/offline-diagnosis` | plan 9 | Doctor |
| `queueClaim.release` | `POST /doctor-module/queue-sessions/:id/offline-claim/release` | plan 6 | Doctor secretary |
| `payment.cash` | `POST /doctor-module/appointments/:id/offline-cash-payment` | plan 11 | Doctor secretary |

`POST .../offline-claim` (acquiring the claim) is deliberately **not** on the
allowlist: it is taken while online and is the prerequisite for offline work, so
it must never be queueable.

Excluded, with the rule that excludes each:

| Excluded | Line | Rule |
| --- | --- | --- |
| `PUT /patient/profile` | `:54-59` | `requireReverification` — a ten-minute Clerk challenge cannot be satisfied on delayed replay. Also behind `recordMatchLimiter`, the record-disclosure limiter. |
| `POST /patient/record-claims` | `:64-69` | `requireReverification`, and `project.md` Boundary: never add an automatic path that links a counter record to an online account. |
| `DELETE /patient/record-claims/:targetPatientId` | `:70` | Record ownership. |
| `POST /patient/payments/:id/paymongo-checkout` | `:77-80` | Money. The gateway session must be live. |
| `POST /patient/payments/:id/online-payment-sync` | `:81-84` | Money. Reads gateway truth. |
| `PATCH /patient/payments/:id/pay` | `:85-88` | Money, patient-initiated. A patient declaring their own payment offline has no counter staff holding the cash, so there is nothing for PD17 to rest on. |
| `POST /doctor-module/appointments/:id/payment` (the live route) | `doctorModuleRoutes.js:141-145` | **Not** queued, even though it is where cash is recorded today. It also accepts `CARD`, `E_WALLET` and `ONLINE`, and at `staffOperationsService.js:560-574` it calls out to PayMongo to cancel a QR or expire a checkout. Plan 11 adds a separate cash-only endpoint rather than widening this one. |
| `POST /doctor-module/medical-requests/:id/payment` | `doctorModuleRoutes.js:146-150` | Document-request billing is tied to release, which is reverified. Out of scope by choice; revisit only with a spec decision. |
| `PATCH /doctor-module/payments/:id/verify` | `doctorModuleRoutes.js:151-155` | A verification review is a judgement about evidence the secretary cannot have offline. |
| `POST`/`GET /doctor-module/payments/:id/qr` | `doctorModuleRoutes.js:156-165` | Gateway. The Boundary names this case directly. |
| `PATCH /doctor-module/payments/reconciliation/:id/review` | `doctorModuleRoutes.js:131-135` | Reconciling a gateway exception needs the gateway. |
| `GET /patient/medical-requests/:id/document` | `:92-96` | `requireReverification`; a download, not a write. |
| `POST /doctor-module/unavailability`, `DELETE /doctor-module/unavailability/:id` | `doctorModuleRoutes.js:67-69` | Doctor cancellations notify affected patients. Replayed hours later, a patient receives "your appointment is cancelled" possibly **after travelling to the hospital**. The harm lands on someone who is elsewhere and acting on the message. |
| All `/doctor-module/schedules` writes | `doctorModuleRoutes.js:62-66` | Changes what is bookable. Patients may have booked online during the outage; `20261003-appointment-slot-integrity` exists because concurrent writes here are hazardous. |
| `POST`/`DELETE /doctor-module/medical-requests/:id/document` | `doctorModuleRoutes.js:103-115` | `requireReverification`, plus a multipart upload. Files in an outbox is a separate problem (blob storage, size caps) that this feature does not open. |
| `PATCH /doctor-module/medical-requests/:id/release` | `doctorModuleRoutes.js:116-121` | No reverification, so technically replayable, but worthless offline — the patient cannot download the document without a connection either — and it notifies them. |
| `PATCH /doctor-module/medical-requests/:id` (secretary review) | `doctorModuleRoutes.js:98-102` | Review decisions feed billing and notification. Out of scope by choice, not by rule; revisit only with a spec decision. |
| `PATCH /doctor-module/queue-sessions/:id/status` | `doctorModuleRoutes.js:172-176` | Opening, pausing or closing a session offline would let one device contradict the doctor. The session's state is what the offline claim in plan 6 is granted *against*. |
| All `/admin` routes | `adminRoutes.js` | No offline administrator capability in this feature. |
| All `/staff/payments`, `/staff/reports` writes | `staffRoutes.js:56-59` | Money and generated artefacts. |

**Correction recorded at revision 2:** revision 1 of this plan claimed personnel
actions were excluded because `enforcePersonnelMfa` "requires live strict MFA".
That was wrong. `hasVerifiedSecondFactor` at
`server/src/security/mfaPolicy.js:5-8` reads `auth.factorVerificationAge[1] >= 0`
— "has this session ever verified a second factor" — with **no freshness
window**. It is `requireReverification` (`middleware/auth.js:147`) that demands a
fresh challenge, and the nine allowlisted routes do not carry it. This is why
offline staff and doctor actions need **no MFA policy change**: the write lands
at replay on a normal session that still carries its second-factor claim.

### Provisional acceptance criteria owned by this plan

- PAC1: WHEN an allowlisted request arrives with an `Idempotency-Key` it has already completed for that user, THE SYSTEM SHALL return the first response unchanged and apply no second effect.
- PAC2: IF a request carries an `Idempotency-Key` for a route that is not on the server allowlist, THEN THE SYSTEM SHALL ignore the key and process the request normally, and SHALL NOT create a receipt.
- PAC3: IF the server cannot prove whether a keyed request was applied, THEN THE SYSTEM SHALL answer 409 with `details.code = "OFFLINE_REPLAY_INDETERMINATE"` and SHALL NOT re-execute it.
- PAC4: IF a keyed request fails validation or conflicts (4xx from the service), THEN THE SYSTEM SHALL leave no receipt, so an honest later retry is still possible.
- PAC5: WHEN two requests with the same user and key race, THE SYSTEM SHALL apply at most one.
- PAC6: IF a request arrives with no `Idempotency-Key`, THEN THE SYSTEM SHALL behave exactly as today.
- PAC16: WHEN receipts are older than seven days, THE SYSTEM SHALL delete them without touching the records they describe.

## Goal

An allowlisted patient mutation can be sent twice — once optimistically before a
connection dropped, once on replay — and take effect at most once. A new
`OfflineActionReceipt` row reserves the key before the handler runs, so a crash
mid-flight makes the replay answer "indeterminate" rather than booking a second
appointment. Requests without the header are untouched, so nothing about today's
online behaviour changes.

## Evidence (checked in the repository)

- `server/src/routes/patientRoutes.js:48-52`: the router-level guards are
  `authenticate`, `authorizeRoles("PATIENT")`,
  `authorizePermission("PATIENT_PORTAL_ACCESS")`. The receipt must be keyed on
  `req.auth.userId`, which these establish.
- `server/src/routes/patientRoutes.js:71`: `requireCompletePatientProfile` is
  mounted as router middleware, so the five eligible routes all sit below it.
  The new middleware mounts **per route**, after that gate.
- `server/src/routes/patientRoutes.js:54-59, 64-69, 92-96`: the three patient
  routes that carry `requireReverification`. These are why PD1 exists.
- `server/src/middleware/auth.js:147-164`: `requireReverification` calls
  `getAuth(req, { acceptsToken: "session_token" })` and then
  `enforceRoleReverification`, which at `:138-145` demands
  `auth.has({ reverification })` live. Nothing stored can satisfy it later.
- `server/src/middleware/auth.js:134-136`: `getRoleReverificationPreset` returns
  `"strict"` for `PATIENT` and `"strict_mfa"` otherwise.
- `server/src/common/utils/AppError.js:1-8`: `AppError(message, statusCode,
  details)`. `details` is the structured-code channel.
- `server/src/services/patientService.js:49-56`: the house pattern for a
  structured conflict — `throw new AppError(message, 409, { code:
  "PATIENT_RECORD_MATCH_FOUND", candidates })`. `OFFLINE_REPLAY_INDETERMINATE`
  follows it exactly.
- `client/src/services/api.js:63-65`: the client already switches on
  `error.response?.data?.details?.code`, so a new code needs no new transport.
- `server/prisma/schema.prisma:713-737`, `model Notification`: the existing
  outbox precedent — `deduplicationKey String? @unique`, `attemptCount`,
  `lastAttemptAt`, `failureReason`, `status`. The new model mirrors its shape
  but scopes uniqueness per user, because the key is client-generated.
- `server/src/server.js:21-30` and `:32-41`: the two existing
  `setInterval(...)` + `.unref()` cleanup timers, each calling
  `publishDataChanged()` when they changed something. Receipt pruning extends
  this pattern instead of adding a scheduler.
- `server/src/realtime.js:10`: `publishDataChanged()`.
- `server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/ROLLBACK.md:1-12`:
  the house format for a migration rollback note — additive, forward-fix
  preferred, guarded down-path for a disposable local database.
- `server/package.json` scripts and the root `package.json` `test` script: the
  suite chain is **25** suites, and a new suite must be registered in both.
  (`.agents/rules/project.md` says seventeen; it is stale. Reported, not fixed.)

## Phases

### Phase 1: schema and migration (additive)

- Add to `server/prisma/schema.prisma`:
  - `enum OfflineReceiptStatus { IN_FLIGHT COMPLETED }`
  - `model OfflineActionReceipt`:
    - `id String @id @default(uuid()) @db.Uuid`
    - `userId String @db.Uuid`
    - `idempotencyKey String @db.VarChar(100)`
    - `routeKey String @db.VarChar(60)` — the allowlist key, never a raw path
    - `method String @db.VarChar(10)`
    - `status OfflineReceiptStatus @default(IN_FLIGHT)`
    - `statusCode Int?`
    - `responseBody Json?`
    - `createdAt DateTime @default(now())`
    - `completedAt DateTime?`
    - `user User @relation(fields: [userId], references: [id], onDelete: Cascade)`
    - `@@unique([userId, idempotencyKey])`
    - `@@index([status, createdAt])`
  - the back-relation field on `model User`.
- Write the migration under `server/prisma/migrations/<timestamp>_add_offline_action_receipt/`
  plus a `ROLLBACK.md` in the house format. The down-path must refuse to run
  while any `IN_FLIGHT` receipt exists, because dropping one loses the only
  record that an effect may already have been applied.
- Apply **locally only** with `npm run db:migrate`. Never against a hosted
  database.

### Phase 2: the middleware

- New `server/src/middleware/idempotency.js`, exporting `replayGuard(routeKey)`:
  1. No `Idempotency-Key` header → `next()`. (PAC6)
  2. Key present but malformed (not a v4 UUID, or over 100 characters) → 400
     `AppError("A malformed replay key was sent.", 400, { code:
     "OFFLINE_REPLAY_KEY_INVALID" })`.
  3. Try to insert the reservation `{ userId, idempotencyKey, routeKey, method,
     status: IN_FLIGHT }`. The `@@unique` constraint is the concurrency gate.
     (PAC5)
  4. Insert succeeded → wrap `res.json` to capture the body, then `next()`.
     - On a 2xx: update the receipt to `COMPLETED` with `statusCode`,
       `responseBody`, `completedAt`.
     - On a 4xx: delete the reservation. Nothing was applied, so an honest
       retry must still be possible. (PAC4)
     - On a 5xx or an unhandled throw: leave it `IN_FLIGHT`. (PAC3)
  5. Insert hit the unique constraint → read the existing receipt:
     - `COMPLETED` → replay the stored `statusCode` and `responseBody`, and set
       the response header `X-Idempotent-Replay: true`. (PAC1)
     - `IN_FLIGHT` → 409 `AppError("We cannot confirm whether this request was
       already applied. Refresh and check before sending it again.", 409, {
       code: "OFFLINE_REPLAY_INDETERMINATE" })`. (PAC3)
- Keep the file under 300 lines (`project.md` aims under 300, hard limit 500).

### Phase 3: mount it on the five routes

- In `server/src/routes/patientRoutes.js`, add `replayGuard("<route key>")` to
  each of lines `:73`, `:74`, `:91`, `:97`, `:98`, after the existing router
  middleware and before the controller.
- Mount it **nowhere else**. The route key is passed at mount time, so the
  allowlist is the set of mount sites — a client cannot name a route. (PAC2)

### Phase 4: pruning

- New `server/src/services/offlineReceiptService.js` exporting
  `pruneOfflineReceipts()`: delete `COMPLETED` and `IN_FLIGHT` receipts older
  than 7 days, returning the count. (PAC16)
- Call it from `startServer()` in `server/src/server.js` beside the existing two
  timers, hourly, with `.unref()`, following `:21-30` exactly. Do **not** call
  `publishDataChanged()` — pruning changes no user-visible data.

### Phase 5: the suite

- New `server/tests/integration/offline-replay-flow.test.js`.
- Register it in `server/package.json` as
  `"test:offline-replay": "tsx tests/run-integration-test.js tests/integration/offline-replay-flow.test.js"`
  **and** add it to the root `package.json` `test` chain. A suite in only one
  place never runs in `npm run check`.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `schema.prisma`, new migration + `ROLLBACK.md` | PAC1 (storage) | `npm run db:validate`; migration applied locally |
| T1.2 | T1.1 | `server/src/middleware/idempotency.js` | PAC1, PAC3, PAC4, PAC5, PAC6 | `offline-replay-flow.test.js` |
| T1.3 | T1.2 | `server/src/routes/patientRoutes.js` (5 mount sites) | PAC2 | test: keyed request to `PUT /patient/profile` creates no receipt |
| T1.4 | T1.1 | `offlineReceiptService.js`, `server/src/server.js` | PAC16 | test: a receipt dated 8 days back is pruned, a 6-day one is not |
| T1.5 | T1.2 | `server/tests/integration/`, both `package.json` files | all of the above | the suite runs inside `npm run test` |

## Tests

- Same key twice on `appointment.create` → one appointment exists, both
  responses identical, the second carries `X-Idempotent-Replay`
- Same key twice on `appointment.cancel` → one cancellation, no second audit row
- Two concurrent requests, one key → exactly one effect (PAC5)
- Forced 500 inside the handler, then a replay → 409
  `OFFLINE_REPLAY_INDETERMINATE`, and still exactly one effect
- A 4xx (past-date booking) then a corrected retry with the same key → the
  retry is allowed to proceed
- A keyed request to an unmounted route (`PUT /patient/profile`) → normal
  behaviour, zero receipts
- No header → response identical to today's
- Pruning boundaries at 6 and 8 days

## Out of scope

- Everything in the exclusion table above, each for the rule named there.
- Offline reads and the service-worker cache → plan 3.
- The client outbox, its storage and its replay loop → plan 2.
- Any offline capability for Doctor, Doctor Secretary, OPD Staff or
  Administrator.
- Offline authentication, and persisting the signed-in user. PD6.
- Reconciling two patient records that both carry history — the unresolved open
  question in `docs/proposed-project.md`.
- Changing `requireReverification`, any permission, or any MFA policy.

## Acceptance

- Spec: PAC1-PAC6, PAC16. No real AC ids exist until the spec is written.
- Technical: the migration is additive and has a `ROLLBACK.md` that refuses to
  drop `IN_FLIGHT` rows; no file over 500 lines; the new suite is registered in
  both `package.json` files; no new dependency; no response shape change for a
  request without the header.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test` (all 25 suites plus the new one). There is no types command.
- Manual: with the server running, send the same keyed `POST
  /patient/appointments` twice and confirm one appointment and an identical
  second response; kill the server between the reservation and the response,
  restart, replay, and confirm the 409.

## Expert skills to apply

- none. `.agents/skills/` holds only the workflow `sdd-*` skills, which
  `.agents/rules/skill-discovery.md` step 3 says to ignore.

## Risks and stop points

- **The migration is a schema change.** `project.md` marks it "ask first". The
  implementer must have the user's approval of this plan and must apply it to
  the local database only. Stop if `DATABASE_URL` is not local.
- **Capturing the response body by wrapping `res.json` is fragile.** If a
  controller streams or uses `res.send`, the capture misses. Read the five
  allowlisted controllers first; if any does not return through `res.json`,
  stop and report rather than widening the wrapper.
- **The receipt stores a response body**, which contains the patient's own
  appointment or request data. It is row-level data for that user, pruned after
  7 days, and must never be logged. If the spec's privacy decision forbids
  storing a response at all, this design needs a different shape — stop and ask.
- **`appointment.create` conflicts are the real hazard.** A replayed booking can
  fail because the slot went. That is correct behaviour, not a bug, but the
  patient experience depends entirely on plan 4 surfacing it. If plan 4 is
  dropped, `appointment.create` must leave the allowlist.
- Three failed review rounds on this plan: stop and ask the user.
