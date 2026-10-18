---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 6: One device, one queue — the exclusive offline claim

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD10, PD15 (provisional)
- Spec revision: none
- Depends on: plans 1-3 shipped. Plan 7 depends on this one.
- Status: plan-approved (user, 2026-10-17) - see "Blocked by": approval does NOT clear gate 2, the missing spec
- Estimate: about 290 lines of diff; split point: after phase 2, deferring the
  release path and expiry sweep to a second reviewable part

## Blocked by

Gate 2 in plan 1 (no spec; gate 1 was cleared on 2026-10-17), plus plans 1-3.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract.
This plan implements:

- **PD10** — a consultation's offline record must be captured on one device, so
  exactly one device may run a queue session offline. This plan is what makes
  "exactly one" true rather than assumed.
- **PD15** — the claim does **not** hand out real queue numbers. It is
  permission to capture history, nothing more.

### Provisional acceptance criteria owned by this plan

- PAC38: WHILE a secretary is online, THE SYSTEM SHALL let them take offline capture authority for one queue session on one device.
- PAC39: IF another device already holds an unexpired claim on that session, THEN THE SYSTEM SHALL refuse the request and name who holds it.
- PAC40: THE SYSTEM SHALL grant a claim only while the queue session is OPEN.
- PAC41: WHEN a claim expires, THE SYSTEM SHALL stop accepting offline history recorded under it.
- PAC42: WHEN a claim holder reconnects and finishes syncing, THE SYSTEM SHALL let them release the claim so another device can take it.
- PAC43: THE SYSTEM SHALL record which claim every piece of replayed offline history was captured under.
- PAC44: THE SYSTEM SHALL NOT issue, reserve or imply any real queue number as part of a claim.

## Goal

Before an outage, a secretary's device takes a short-lived exclusive claim on
today's queue session for her doctor. While she holds it, no other device can
capture offline history for that session, so the two-secretaries problem cannot
happen. The claim is checked again at replay, and every backfilled row records
the claim it came from, so the audit trail can answer "which device recorded
this, under whose authority".

## Evidence (checked in the repository)

- `server/prisma/schema.prisma`, `model DoctorSecretary`:
  `assignedDoctorId String @db.Uuid` with `@@index([assignedDoctorId,
  isActive])` — **indexed, not unique**. A doctor may have several secretaries,
  and the index shape suggests the code already queries for the active ones.
  Single-writer is therefore **not** guaranteed by the data model and must be
  enforced. This plan exists because of this one line.
- `server/prisma/schema.prisma`, `model DoctorSecretary`: `userId String
  @unique` — a secretary belongs to exactly one doctor, so a claim is naturally
  scoped by the secretary's own resolved doctor and never needs a `doctorId`
  from the client.
- `server/src/common/validators/walkInSchemas.js:6-9`: the existing precedent
  for that scoping — "the secretary schema uses the base as-is, so a posted
  `doctorId` is silently stripped by Zod and the server's own resolved doctor is
  the only one that can ever be used." The claim endpoints follow it exactly.
- `server/prisma/schema.prisma`, `model QueueSession`:
  `@@unique([doctorId, queueDate])`, `status QueueSessionStatus @default(OPEN)`,
  `lastIssuedNumber Int @default(0)`. One session per doctor per day is the
  natural claim subject.
- `server/prisma/schema.prisma`, `enum QueueSessionStatus`: `OPEN | PAUSED |
  CLOSED`. PAC40 keys off `OPEN`.
- `server/src/services/queueService.js:76-81`: `assignQueueEntry` throws 409
  when the session is not `OPEN`. A claim must not be grantable in a state where
  the eventual replay would be refused anyway.
- `server/src/routes/doctorModuleRoutes.js:55-59`: the shared router guards —
  `authenticate`, `authorizeRoles("DOCTOR", "DOCTOR_SECRETARY")`,
  `authorizePermission("DOCTOR_MODULE_ACCESS")`.
- `server/src/routes/doctorModuleRoutes.js:172-176`: `PATCH
  /queue-sessions/:id/status` is secretary-only with **no** reverification. The
  new claim routes sit beside it with the same narrowing.
- `server/src/server.js:21-30` and `:32-41`: the two existing `setInterval` +
  `.unref()` sweeps. The claim expiry sweep follows them.
- `server/prisma/migrations/20261004090000_add_checkout_history_and_full_discount/ROLLBACK.md:1-12`:
  the house rollback format.

## Phases

### Phase 1: schema and migration (additive)

- Add `model OfflineQueueClaim`:
  - `id String @id @default(uuid()) @db.Uuid`
  - `queueSessionId String @db.Uuid`
  - `secretaryUserId String @db.Uuid`
  - `deviceLabel String @db.VarChar(80)` — a human-readable name the secretary
    sets once ("Front desk PC", "Clinic tablet"), so PAC39 can name the holder
    in words rather than a uuid
  - `deviceId String @db.VarChar(64)` — an opaque per-device identifier
  - `acquiredAt DateTime @default(now())`
  - `expiresAt DateTime`
  - `releasedAt DateTime?`
  - relations to `QueueSession` (`onDelete: Cascade`) and `User`
    (`onDelete: Restrict`, so a claim cannot lose its actor)
  - `@@index([queueSessionId, releasedAt, expiresAt])`
  - a **partial unique index on `queueSessionId` where the claim is live** is
    the ideal guarantee. Prisma 7 cannot express a partial unique index in the
    schema, so write it as raw SQL in the migration
    (`CREATE UNIQUE INDEX ... WHERE "releasedAt" IS NULL`) and note in the
    schema with a comment that the constraint lives in the migration. If that
    cannot be made to work, fall back to a serialisable transaction around the
    acquire and say so in the report — **do not** fall back to a plain
    read-then-write, which is the race this plan exists to close.
- The `expiresAt` default: end of the session's `queueDate` in the hospital's
  timezone, capped at 12 hours from `acquiredAt`. A claim is for one clinic day.
- Migration plus `ROLLBACK.md`. The down-path must refuse to run while any live
  claim exists, since dropping one silently re-opens the race.

### Phase 2: acquire

- New `server/src/services/offlineQueueClaimService.js`:
  - `acquireOfflineQueueClaim(userId, { queueSessionId, deviceId, deviceLabel })`:
    1. Resolve the secretary and their `assignedDoctorId` from `userId`. Load
       the session and verify it belongs to that doctor — a secretary may only
       claim their own doctor's session. Reject with 404 otherwise, so the
       endpoint never reveals another doctor's session ids.
    2. Refuse unless `session.status === "OPEN"` → 409
       `{ code: "OFFLINE_CLAIM_SESSION_NOT_OPEN" }`. (PAC40)
    3. Insert the claim. On the unique-index violation, read the live claim and
       return 409 `{ code: "OFFLINE_CLAIM_HELD", holder: { deviceLabel,
       secretaryName, expiresAt } }`. (PAC39)
    4. Re-acquiring from the **same** `deviceId` while the claim is live is an
       extension, not a conflict: update `expiresAt` and return 200. This is
       what lets a device top up its claim silently while online.
- Route, beside `doctorModuleRoutes.js:172`:
  `doctorModuleRouter.post("/queue-sessions/:id/offline-claim", authorizeRoles("DOCTOR_SECRETARY"), acquireOfflineClaim);`
  **No `replayGuard`** — acquiring is online-only and must never be queueable.

### Phase 3: release

- `releaseOfflineQueueClaim(userId, claimId)` sets `releasedAt`, but **only if
  the holder has nothing left to sync**. The client passes its pending count;
  the server does not trust it, so the real guard is: refuse to release while
  any `OfflineActionReceipt` for this user with route key
  `consultation.history` is still `IN_FLIGHT`. (PAC42)
- Route:
  `doctorModuleRouter.post("/queue-sessions/:id/offline-claim/release", authorizeRoles("DOCTOR_SECRETARY"), replayGuard("queueClaim.release"), releaseOfflineClaim);`
  This one **is** allowlisted, because a device may go offline again before it
  manages to release.

### Phase 4: expiry sweep and session-close revocation

- `expireOfflineQueueClaims()` in the same service: set `releasedAt` on live
  claims past `expiresAt`, return the count. Call it hourly from
  `startServer()` beside the existing timers, with `.unref()`. (PAC41)
- When a session moves to `CLOSED` through
  `PATCH /queue-sessions/:id/status`, release its live claims in the same
  transaction. A reconnected device then learns at once that its authority is
  gone, instead of discovering it one rejected row at a time.

### Phase 5: the claim in the client

- New `client/src/services/offlineClaim.js`: holds the `deviceId` (generated
  once with `crypto.randomUUID()` and kept in `localStorage` — it is not a
  credential and identifies a machine, not a person), acquires a claim, and
  tops it up on a timer **while online**.
- Expose the current claim through the connectivity context so plan 8's board
  can refuse to capture anything without one, and plan 7's replay can attach
  the claim id.
- If no claim is held, the offline board is read-only. Capturing without a claim
  is the failure this plan prevents, so the client must not allow it even
  though the server would also refuse at replay.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T6.1 | plan 1 | `schema.prisma`, migration with raw partial unique index, `ROLLBACK.md` | PAC39 | `npm run db:validate`; migration applied locally |
| T6.2 | T6.1 | `offlineQueueClaimService.js` acquire | PAC38, PAC39, PAC40 | `offline-queue-claim-flow.test.js` |
| T6.3 | T6.2 | release path | PAC42 | integration: release refused while a receipt is IN_FLIGHT |
| T6.4 | T6.2 | expiry sweep, `server/src/server.js`, session-close hook | PAC41 | integration: expired claim stops being honoured |
| T6.5 | T6.2 | `doctorModuleRoutes.js` two mount sites | PAC44 | integration: no `lastIssuedNumber` change on acquire |
| T6.6 | T6.5 | `client/src/services/offlineClaim.js`, connectivity context | PAC38 | e2e: no claim → board is read-only |

## Tests

- Two devices acquire the same session → the second gets 409
  `OFFLINE_CLAIM_HELD` naming the holder's `deviceLabel` → integration
- Concurrent acquires from two devices → exactly one claim row (the race this
  plan closes) → integration
- Same device re-acquires → `expiresAt` extends, no new row → integration
- `PAUSED` and `CLOSED` sessions refuse a claim → integration
- A secretary claiming another doctor's session → 404, and the response reveals
  nothing about that session → integration
- Acquire does **not** change `lastIssuedNumber` → integration (PAC44)
- Release refused while a `consultation.history` receipt is `IN_FLIGHT` →
  integration
- Closing the session releases live claims → integration
- Expiry sweep at the boundary → integration

## Out of scope

- Everything excluded in plan 1's table.
- Reserving or issuing real queue numbers. PD15 — numbers are assigned at
  replay in plan 7, and the claim deliberately grants none.
- Capturing anything. This plan grants authority; plan 7 replays and plan 8
  captures.
- Offline capture authority for OPD staff. Plan 5's registration needs no claim:
  it creates no shared or ordered resource, so two counters registering
  different patients offline cannot conflict with each other.
- Any claim for the doctor's device. Plan 9's diagnosis is keyed on a real
  appointment id and is naturally single-writer.
- A cross-device lock between Ana's counter and Maria's desk. PD9 says they
  cannot see each other; plan 10 joins their records with a human.

## Acceptance

- Spec: PAC38-PAC44.
- Technical: the exclusivity is a **database constraint**, not an application
  check; the migration is additive with a rollback that refuses to drop live
  claims; a posted `doctorId` can never widen a secretary's reach; acquire is
  not allowlisted; `lastIssuedNumber` is untouched; no new dependency.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`.
- Manual: take a claim on one browser profile, try to take it on a second,
  confirm the refusal names the first device; close the session and confirm the
  claim is released.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **The partial unique index is the whole plan.** If it is implemented as a
  read-then-insert in application code, two secretaries acquiring at the same
  moment both succeed and the feature's core guarantee is gone. If the index
  cannot be created, stop and report rather than shipping the check in
  JavaScript.
- **`deviceId` in `localStorage` is clearable.** A secretary who clears site
  data gets a new device identity and cannot extend her own live claim; she must
  wait for expiry or have it released. Document it; do not solve it by making
  the claim weaker.
- **A claim is not an authorization.** It does not replace role, permission or
  the second-factor claim on the session. Every replayed row still goes through
  the normal guards. If anyone proposes using the claim *instead of* the session
  token, stop — that is the MFA relaxation this feature deliberately avoids.
- **Timezone.** `expiresAt` is "end of the clinic day", which depends on the
  hospital's timezone, not the server's. Use the same helper the rest of the
  codebase uses for business dates; if there is none that is timezone-aware,
  stop and ask rather than assuming UTC.
- Three failed review rounds: stop and ask the user.
