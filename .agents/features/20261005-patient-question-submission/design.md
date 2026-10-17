# Design: Patient question submission

- Feature: `.agents/features/20261005-patient-question-submission/spec.md`
- Spec revision: 1
- Risk lane: high-risk

## Context and constraints

- **Nothing may be added to the unauthenticated surface.** Today that is exactly
  `GET /api/health` and the signature-verified PayMongo webhook
  (`server/src/app.js:65-69`); everything else is behind `clerkMiddleware`
  (`:56-63`). AC15.
- **The `Faq` model cannot be reused.** `createdById` and `updatedById` are
  non-nullable `User` foreign keys with `onDelete: Restrict`
  (`server/prisma/schema.prisma:901-906`) -- it models a staff-authored answer,
  not an inbox. A new model is required (D6).
- **A new permission needs no SQL.** `ensureSystemRoles()`
  (`server/src/services/roleService.js:108`) upserts `permissionDefinitions`
  (`:11`) and `defaultRolePermissions` (`:95`) and runs at server boot
  (`server/src/server.js:15`) and in both seeds. Adding a code to those two
  arrays creates and grants it idempotently. **The migration therefore covers
  the new table only.**
- **A reply needs no new enum value.** `NotificationType.GENERAL` and
  `NotificationChannel.IN_APP` already exist
  (`server/prisma/schema.prisma:136-150`). D5.
- Patient free text will contain personal and possibly health information. It is
  never public, and the form warns against clinical detail (D12).
- `server/src/modules/` is empty scaffolding; real implementations live in
  `server/src/services/`. New code follows the services pattern.

## Ownership and data flow

| State | Owner | Notes |
| --- | --- | --- |
| The question and its answer | A new Prisma model, server-owned | Patients write; OPD staff with the permission read and answer. |
| State transitions | The server service alone | `NEW -> ANSWERED` (staff) and `NEW -> WITHDRAWN` (owning patient). No other transition exists. |
| The reply to the patient | The existing `Notification` table | Written in the same transaction as the answer. |
| The audit record | The existing `AuditTrail` via `auditService` | Written when staff answer. |

Flow:

1. A signed-in patient POSTs a question from `/faq`. The route is behind
   `authenticate` + `authorizeRoles("PATIENT")` + a per-user rate limiter.
2. The service validates with Zod, caps the length, and inserts the row as
   `NEW`.
3. OPD staff holding the new permission list `NEW` questions from the staff
   router and submit an answer.
4. Answering runs in **one transaction**: set `status = ANSWERED`, store the
   answer and the answering user, create the `Notification`
   (`type: "GENERAL"`, `channel: "IN_APP"`, `status: "SENT"`), and write the
   audit entry.
5. The patient sees the notification and can read the exchange in their own
   list.

The patient never reads another patient's row; every patient-side query is
filtered by the authenticated user, not by an id supplied in the request.

## Contracts

New model, additive. Field names are the contract; the planner must not rename
them between plans:

```
PatientQuestion
  id          uuid, pk
  patientId   uuid  -> Patient, onDelete Cascade
  message     text, server-capped
  status      enum PatientQuestionStatus  NEW | ANSWERED | WITHDRAWN, default NEW
  answer      text?        null until answered
  answeredById uuid? -> User, onDelete SetNull
  answeredAt  datetime?
  createdAt   datetime, default now
  updatedAt   datetime, updatedAt
  @@index([status, createdAt])
```

`answeredById` is **nullable with `SetNull`**, unlike `Faq`'s `Restrict` authors:
deleting a staff account must not block, and must not delete a patient's
answered exchange.

Endpoints, all authenticated:

| Method | Path | Guard | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/patient/questions` | `PATIENT` + rate limit | Submit. Returns the created row. |
| `GET` | `/api/patient/questions` | `PATIENT` | The caller's own questions only. |
| `POST` | `/api/patient/questions/:id/withdraw` | `PATIENT` + ownership | Allowed only while `NEW`. |
| `GET` | `/api/staff/questions` | `OPD_STAFF` + `PATIENT_QUESTION_REVIEW` | Paginated inbox. |
| `POST` | `/api/staff/questions/:id/answer` | `OPD_STAFF` + `PATIENT_QUESTION_REVIEW` | Answer, notify, audit. |

New permission code: `PATIENT_QUESTION_REVIEW`, granted to `OPD_STAFF` and
`ADMIN` in `defaultRolePermissions`.

Rate limit follows the existing shape at
`server/src/routes/patientRoutes.js:38-44`: `keyGenerator: (req) =>
req.auth?.userId ?? ipKeyGenerator(req.ip)`.

## Failure, security, and rollback

**Failure paths**

- Unauthenticated submit -> 401 from `authenticate`. AC2.
- Over the length cap -> 400 from Zod. AC3.
- Over the rate limit -> 429. AC4.
- Withdraw an `ANSWERED` question -> 409. AC9.
- Read or withdraw another patient's question -> **404, not 403.** A 403 would
  confirm the row exists and leak that a given id belongs to some patient. AC10.
- Answer without the permission -> 403 from `authorizePermission`. AC12.
- Answer a question that is not `NEW` -> 409, so two staff answering at once
  cannot both win. The update is conditional on the current status **inside the
  transaction**, not read-then-write.

**Authorization and privacy**

- Every patient query filters by the authenticated user's own patient record.
- The staff inbox returns patient-written text to staff holding the permission;
  nothing is public, and AC15 forbids adding any unauthenticated route.
- Answering writes to `AuditTrail` because it is a staff action on
  patient-submitted data (D16).
- No attachments, so no upload, scanning or storage lifecycle (D10).

**Rollback**

- The migration is additive: one new enum and one new table, referenced by
  nothing else. The down path drops both.
- The permission is created by upsert at boot, so reverting the code removes it
  from the catalogue; an orphaned `Permission` row and its `RolePermission`
  grant are harmless and can be deleted by hand.
- Applied **locally only**. `project.md` forbids touching a non-local database.
- **Nothing in this working tree is committed**, so `git revert` is not a
  rollback path for the code. Keep pre-edit copies.

## Non-functional evidence

- **Performance**: the staff inbox must paginate. The
  `@@index([status, createdAt])` serves the default worklist query (`NEW`,
  newest first). Evidence: the list query reviewed against the index.
- **Accessibility**: the form has a labelled textarea, an error message
  associated with it, and the safety notice as readable text rather than colour
  alone. Evidence: manual keyboard pass.
- **Observability**: `AuditTrail` rows with `entityType` naming the new model.
  Evidence: the AC16 integration test asserts a row is written.

## Alternatives rejected

- **Reusing `Faq` for submissions**: its non-nullable author foreign keys model
  a curated answer. A patient submission has no staff author until it is
  answered.
- **A nullable `questionId` column on `Notification`**: would be a second schema
  change for no gain. `GENERAL` + `IN_APP` already carry a reply, and the
  patient's own list is the durable record.
- **Read-then-write on answering**: loses to a concurrent second answer. The
  status is part of the update's where-clause instead.
- **403 for another patient's question**: leaks existence. 404 does not.
- **A `questions` module directory under `server/src/modules/`**: that tree is
  empty scaffolding everywhere else; following it would scatter the
  implementation away from `server/src/services/`, where every comparable
  service lives.
