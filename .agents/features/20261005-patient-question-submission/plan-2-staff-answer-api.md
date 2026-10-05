---
artifact: plan
schema: 1
feature: 20261005-patient-question-submission
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 2: The staff inbox API, the reply and the audit record

- Feature: `.agents/features/20261005-patient-question-submission/spec.md`
- Design: `design.md` (required; read it first)
- Implements decisions: D4, D5, D15, D16
- Spec revision: 1
- Depends on: **plan 1** (the model, the status enum and the permission)
- Status: plan-approved
- Approved by: user, 2026-10-05
- Estimate: about 310 lines of diff. No split point needed.

## Goal

OPD staff holding `PATIENT_QUESTION_REVIEW` can list submitted questions and
answer one. Answering sets `ANSWERED`, stores the answer and its author,
delivers the answer to the patient as an in-app notification, and writes an
audit record -- all in one transaction. Still no UI.

## Evidence (checked in the repository)

- `server/src/routes/staffRoutes.js:32-36`: the router guard --
  `staffRouter.use(authenticate, authorizeRoles("OPD_STAFF"),
  authorizePermission("OPD_OPERATIONS_ACCESS"))`.
- `server/src/routes/staffRoutes.js:41-45`: the per-route pattern of an
  **additional** `authorizePermission("ARCHIVE_PATIENT_DIRECTORY")` on top of
  the router-level guard. The answer routes follow this exactly.
- `server/src/middleware/auth.js:176`: `authorizePermission(permissionCode)`.
- `server/prisma/schema.prisma:136-150`: `NotificationType` already includes
  `GENERAL`; `NotificationChannel` already includes `IN_APP`. **No new enum
  value is needed.**
- `server/prisma/schema.prisma:713-731`: `Notification` carries `userId`,
  `type`, `channel`, `status`, `title`, `message`, `sentAt`, `readAt`. Its
  optional foreign keys are `appointmentId`, `queueEntryId` and
  `medicalRequestId` -- there is **no** question slot, which is why the reply
  rides on the generic fields (design.md, Alternatives rejected).
- `server/src/services/consultationBillingService.js:68-80`: the exact shape to
  copy for an in-app notification written inside a transaction --
  `transaction.notification.create({ data: { userId, type, channel: "IN_APP",
  status: "SENT", title, message, sentAt: new Date() } })`.
- `server/prisma/schema.prisma:930-942`: `AuditTrail` with `actorUserId`,
  `action`, `entityType`, `entityId`, `oldValues`, `newValues`, `ipAddress`.
- `server/src/services/auditService.js`: the existing writer.
- `Patient.userId` is how a question reaches the asking patient's `User`, which
  is what `Notification.userId` needs.

## Phases

### Phase 1: The answer service

Files: `server/src/services/patientQuestionService.js` (extending plan 1's).

- `listQuestionsForStaff({ status, page, pageSize })`: **paginated**, defaulting
  to `NEW`, newest first. The `@@index([status, createdAt])` from plan 1 serves
  it. Never return every row.
- `answerQuestion({ questionId, answer, actorUserId, ipAddress })`, in **one
  transaction**:
  1. Update where `id = questionId` **and `status = "NEW"`**, setting
     `status: "ANSWERED"`, `answer`, `answeredById`, `answeredAt`. The status is
     part of the where-clause, not a prior read -- two staff answering at once
     must not both succeed.
  2. Zero rows updated -> **409**. Do not fall back to a read-then-write.
  3. Create the notification on the asking patient's `userId` with
     `type: "GENERAL"`, `channel: "IN_APP"`, `status: "SENT"`,
     `sentAt: new Date()`, following
     `consultationBillingService.js:68-80`. The title names the exchange; the
     message carries the answer.
  4. Write the audit entry through `auditService` with the new model as
     `entityType` and the question id as `entityId`.
- The answer text is validated by Zod with its own length cap, defined beside
  plan 1's question cap.

### Phase 2: Controller and routes

Files: `server/src/controllers/` (extend the staff controller),
`server/src/routes/staffRoutes.js`.

- `GET /api/staff/questions` and `POST /api/staff/questions/:id/answer`, both
  with an **additional** `authorizePermission("PATIENT_QUESTION_REVIEW")` on top
  of the router-level guards, exactly as the archive routes do at
  `staffRoutes.js:41-45`.
- Do not relax the router-level `authorizeRoles("OPD_STAFF")` or
  `authorizePermission("OPD_OPERATIONS_ACCESS")`.

### Phase 3: Server-surface audit

No new files. A verification task, not a code change.

- Enumerate every route added by plans 1 and 2 and confirm each sits behind
  `authenticate`. Confirm `server/src/app.js` still mounts exactly two
  unauthenticated things: `GET /api/health` and the PayMongo webhook. AC15.
- Confirm no rule is client-side only: the length caps, the rate limit, the
  state machine, ownership and the permission check all live in the service and
  the route guards. AC13.

### Phase 4: Integration tests

Files: `server/tests/integration/patient-question-staff-flow.test.js`,
`server/package.json`, root `package.json`.

- Register as `test:patient-question-staff` and chain it into the root
  `npm run test`.
- Cover: answering sets `ANSWERED`, stores the answer and author, and creates
  exactly one `IN_APP` `GENERAL` notification for the asking patient's user
  (AC11); a user **without** `PATIENT_QUESTION_REVIEW` is refused on both the
  list and the answer (AC12); answering an already-`ANSWERED` question returns
  409; an `AuditTrail` row is written naming the question (AC16); the route
  inventory check for AC15 and the server-enforcement check for AC13 are
  asserted where testable and recorded as review evidence where not.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | plan 1 | `listQuestionsForStaff`, paginated, default `NEW` | - | list test; query reviewed against the index |
| T1.2 | plan 1 | `answerQuestion` atomic on `status = NEW`; 409 on a second answer | AC11 | answer and double-answer tests |
| T1.3 | T1.2 | In-app `GENERAL` notification to the asking patient's user, in the same transaction | AC11 | notification assertion |
| T1.4 | T1.2 | `AuditTrail` entry via `auditService` | AC16 | audit assertion |
| T2.1 | T1.* | Routes with the extra `authorizePermission("PATIENT_QUESTION_REVIEW")` | AC12 | permission-refusal tests |
| T3.1 | T2.1 | Route inventory: nothing unauthenticated added by plans 1 or 2 | AC15 | reviewer reads the route tables and `app.js` |
| T3.2 | T2.1 | Every rule enforced server-side across both plans | AC13 | the refusal tests of plans 1 and 2 taken together |
| T4.1 | all | Suite registered and chained | - | runs from the root |

## Tests

- `server/tests/integration/patient-question-staff-flow.test.js` as above.
- Plan 1's suite re-runs unchanged as the regression net.
- No client test: this plan ships no UI.

## Out of scope

The spec's list in full, plus: every UI (plans 3 and 4), the
`docs/proposed-project.md` update (plan 4), threading, canned replies, and email
or SMS delivery of the answer -- D5 makes the reply in-app, and the two existing
SMS events stay the only SMS events.

## Acceptance

- Spec: AC11, AC12, AC13, AC15, AC16.
- Technical: the answer is one transaction covering status, notification and
  audit; a concurrent second answer returns 409; no new enum value; no new
  unauthenticated route; no new dependency.

## Verification

- `npm run lint`
- `npm run test` (both new suites plus every existing one)
- `npm run build`
- `npm run db:validate` -- should report no schema change from this plan
- `npm run test:e2e` does not apply: no client change.

## Expert skills to apply

- None available in the repository.

## Risks and stop points

- **The answer must be one transaction.** A notification written outside it can
  tell a patient they have an answer that was rolled back.
- **Status belongs in the where-clause.** Read-then-write lets two staff answer
  the same question.
- **Do not add a `questionId` column to `Notification`.** That is a second
  schema change for no gain and was rejected in `design.md`.
- **Do not grant the new permission to any other role** to make a test pass.
  D4 settled who answers.
- If answering needs `requireReverification`, stop and ask -- the spec does not
  ask for it, and `project.md` records payment and release as the approved
  exceptions, not this.
