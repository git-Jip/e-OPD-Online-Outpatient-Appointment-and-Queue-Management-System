---
artifact: spec
schema: 1
feature: 20261005-patient-question-submission
revision: 1
status: spec-approved
risk: high-risk
---

# Patient question submission

- Feature id: 20261005-patient-question-submission
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-05
- Related decisions: none project-wide. Builds on `20261005-public-faq-page`,
  whose Out of scope says "Server, schema or behaviour changes. This is
  presentation only" -- which is why this is a separate feature rather than an
  amendment to it.

**`/sdd-plan` must produce a `design.md` before any plan.** High-risk lane
covers schema and data work, and this feature adds a Prisma model, a migration,
a new RBAC permission, and a store of patient-written free text.

## Problem

`/faq` answers thirteen questions about how e-OPD works. A patient whose
question is not among them has nowhere to put it: the product has no inquiry,
message or contact path at all. Today they would have to find the hospital by
some other means.

There is also no way for the hospital to learn which questions patients actually
ask, so the published FAQ can only ever be guesswork.

Facts found in the code:

- **No** `Inquiry`, `Message`, `Contact`, `Feedback`, `Enquiry`, `Question` or
  `SupportTicket` model exists in `server/prisma/schema.prisma`. A new model and
  a migration are required, which `.agents/rules/project.md` marks "ask first".
- The `Faq` model (`server/prisma/schema.prisma:894-909`) **cannot** hold
  submissions: `createdById` and `updatedById` are non-nullable `User` foreign
  keys with `onDelete: Restrict`. It models a curated answer written by staff,
  not an inbox.
- `server/src/modules/faqs/` and `server/src/modules/notifications/` are both
  **empty directories**. The real implementations live in `server/src/services/`
  (for notifications, `notificationService.js`). `project.md`'s description of
  `server/src/modules` as "business features" is partly aspirational.
- Today the only unauthenticated surfaces are `GET /api/health` and the
  signature-verified PayMongo webhook (`server/src/app.js:65-69`). Everything
  else sits behind `clerkMiddleware` (`server/src/app.js:56-63`). This feature
  adds nothing to that surface.
- `NotificationType` already includes `GENERAL` and `NotificationChannel`
  already includes `IN_APP` (`server/prisma/schema.prisma:136-150`), and
  `Notification` carries `title`, `message`, `readAt` and a `userId`
  (`:713-731`). A reply therefore needs **no new enum value and no new
  channel**.
- `notificationService.js` exposes `listUserNotifications`,
  `markNotificationRead` and `markAllNotificationsRead`; the client renders them
  at `client/src/pages/NotificationPage.jsx`.
- `server/src/routes/patientRoutes.js:38-44` already shows the exact
  rate-limiting shape this feature needs: `windowMs`, `limit`, and
  `keyGenerator: (req) => req.auth?.userId ?? ipKeyGenerator(req.ip)` --
  per-user, falling back to IP.
- `server/src/routes/patientRoutes.js:48-50` shows the auth pattern:
  `patientRouter.use(authenticate, authorizeRoles("PATIENT"))`.
- An `AuditTrail` model (`server/prisma/schema.prisma:930-942`) and
  `server/src/services/auditService.js` already exist, with generic
  `action` / `entityType` / `entityId` / `oldValues` / `newValues` /
  `actorUserId` / `ipAddress` fields. Auditing a staff answer needs no new
  infrastructure.
- `RoleCode` is `PATIENT`, `DOCTOR`, `DOCTOR_SECRETARY`, `OPD_STAFF`, `ADMIN`
  (`server/prisma/schema.prisma:10-16`), and access is governed by `Role` and
  `Permission` tables rather than role checks alone.
- `docs/proposed-project.md`, the scope of record, contains **no** mention of
  patient questions, inquiries, messages, contact or feedback. `project.md`
  requires that document to be updated and approved for anything it does not
  cover.
- `docs/proposed-project.md:53` describes OPD staff as the general
  patient-facing desk: walk-in registration, assisted account setup, in-person
  record-link verification, queue coordination and reporting. Line 110 scopes a
  doctor secretary to **one assigned doctor**, so a general question has no
  routing rule to a secretary.
- `client/src/pages/FaqPage.jsx` and the `/faq` route
  (`client/src/App.jsx:65`) exist and are public.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Risk lane | High-risk; `design.md` required before planning | New model, migration, new RBAC permission, and a store of patient-written free text. |
| D2 | Who may submit | Signed-in patients only | Keeps the asker identified and rate-limitable per user, and the data behind the same auth as their other records. |
| D3 | Where the patient submits | On `/faq`: the form for a signed-in patient, a "sign in to ask" prompt for a signed-out visitor | The question arises where the answers are. |
| D4 | Who reads and answers | OPD staff, in a new inbox screen, behind a new RBAC permission | They are the general patient-facing desk (`proposed-project.md:53`). A doctor secretary is scoped to one doctor (`:110`), so a general question has no routing rule. |
| D5 | Reply channel | An in-app notification using the existing `NotificationType.GENERAL` and `NotificationChannel.IN_APP` | Both values already exist and the patient already has a notifications page: no new enum value, no new channel. |
| D6 | Storage | A new Prisma model; `Faq` is not reused | `Faq`'s non-nullable author foreign keys model a curated answer, not an inbox. |
| D7 | Question states | `NEW`, `ANSWERED`, `WITHDRAWN` | The minimum an inbox worklist and a withdrawal path need. |
| D8 | Withdrawal | A patient may withdraw their own question while it is `NEW`; once `ANSWERED` it is kept and stays visible to them | A patient who wrote something they regret has recourse, and an answered exchange is a record both sides may need. |
| D9 | Automatic deletion | None in this feature | How long a hospital keeps patient correspondence is a policy and legal decision, not one to invent. Recorded as a follow-up. |
| D10 | Attachments | None; plain text only | Patient-initiated uploads add virus scanning, storage lifecycle and a large data-protection surface. The existing document storage is a staff-led release flow, not this. |
| D11 | Length and rate | A capped message length and a per-user rate limit, both on the server | An open text box needs both. `patientRoutes.js:38-44` already supplies the pattern. |
| D12 | Safety notice | The form states it is for questions about using e-OPD, is not medical advice, and is not for urgent concerns, which go to the nearest emergency department | Patients will type symptoms into any open box. The Terms already carry this language, so it is reused rather than invented. |
| D13 | Publishing answers to the FAQ | Not in this feature | `FaqPage` is hardcoded, so a published row would have nowhere to render without a public read endpoint and a staff editor -- the whole deferred `Faq` follow-up. |
| D14 | Scope of record | `docs/proposed-project.md` gains a subsection for this capability and a line in the OPD staff role description | `project.md` requires that document to be updated and approved for anything it does not cover. |
| D15 | Where rules are enforced | Validation, the length cap, the rate limit, the state machine, ownership and the permission check are all enforced on the server with Zod; the client form is convenience only | `project.md`: anything security- or data-sensitive belongs on the server. |
| D16 | Audit | A staff answer is recorded in the existing `AuditTrail` | It is a staff action on patient-submitted data, and the infrastructure already exists. |

## Out of scope

- **A public or anonymous submission path.** Three shapes were considered and
  rejected: a public form emailed to the hospital (health data into an inbox
  with no audit trail or deletion path); a public form stored with an admin
  inbox (makes the hospital a controller of unsolicited health data from
  unidentified senders); and publishing the hospital's contact details instead
  (they appear nowhere in this repository).
- **Publishing answers to the FAQ page**, and anything else that wires the
  dormant `Faq` model: a public read endpoint, a staff editor, or moving the
  thirteen hardcoded entries into the database. D13.
- **Attachments or file uploads.** D10.
- **A retention period or automatic deletion.** D9 -- needs the hospital's
  policy.
- **Threading.** One question, one answer. No back-and-forth conversation, and
  no patient reply to an answer.
- **Email or SMS delivery of the answer.** D5 makes the reply in-app. The two
  existing SMS events stay the only SMS events.
- Canned replies or answer templates for staff.
- Search or filtering in the staff inbox beyond its status states.
- Changing `/faq`'s thirteen existing answers or how they are stored.

## Acceptance criteria

- AC1: WHEN a signed-in patient submits a question, THE SYSTEM SHALL store it in
  state `NEW` against that patient.
- AC2: IF a submission request arrives without an authenticated patient session,
  THEN THE SYSTEM SHALL refuse it.
- AC3: IF a submitted message exceeds the configured maximum length, THEN THE
  SYSTEM SHALL refuse it.
- AC4: IF a patient exceeds the configured submission rate, THEN THE SYSTEM
  SHALL refuse further submissions until the window resets.
- AC5: WHEN a signed-out visitor opens `/faq`, THE SYSTEM SHALL present a prompt
  to sign in to ask a question and SHALL NOT present a submission form.
- AC6: WHEN a signed-in patient opens `/faq`, THE SYSTEM SHALL present the
  submission form.
- AC7: THE SYSTEM SHALL state on the form that it is not for medical advice and
  not for urgent concerns, directing urgent concerns to the nearest emergency
  department.
- AC8: WHILE a question is in state `NEW`, THE SYSTEM SHALL allow the patient who
  submitted it to withdraw it.
- AC9: IF a patient attempts to withdraw a question in state `ANSWERED`, THEN THE
  SYSTEM SHALL refuse.
- AC10: IF any patient attempts to read or withdraw a question they did not
  submit, THEN THE SYSTEM SHALL refuse.
- AC11: WHEN OPD staff answer a question, THE SYSTEM SHALL set its state to
  `ANSWERED` and deliver the answer to the asking patient as an in-app
  notification.
- AC12: IF a user without the question-inbox permission requests the inbox or
  answers a question, THEN THE SYSTEM SHALL refuse.
- AC13: THE SYSTEM SHALL enforce the length cap, the rate limit, the state rules,
  ownership and the permission check on the server.
- AC14: THE SYSTEM SHALL keep an answered question and its answer visible to the
  patient who submitted it.
- AC15: THE SYSTEM SHALL add no unauthenticated endpoint.
- AC16: WHEN OPD staff answer a question, THE SYSTEM SHALL record the action in
  the audit trail.
- AC17: THE SYSTEM SHALL describe this capability in
  `docs/proposed-project.md`.

Acceptance IDs are stable. Each AC maps to exactly one plan, one or more tasks,
and test or manual evidence.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Every new endpoint is authenticated. Patient endpoints require the `PATIENT` role and ownership of the record; the inbox and answer endpoints require a new RBAC permission. All input validated with Zod. Per-user rate limit on submission. | Integration tests for each refusal path: AC2, AC4, AC10, AC12. |
| Privacy | Patient-written free text will contain personal and possibly health information. It is stored behind the patient's own authentication, readable only by staff holding the permission, and never exposed publicly. The form warns against clinical detail (D12). **No automatic deletion** -- see Follow-ups. | Ownership tests; the rendered notice; AC15. |
| Accessibility | The form has a labelled field, an associated error message, and the safety notice as readable text rather than colour alone. The inbox is keyboard-operable. | Manual keyboard pass; contrast check. |
| Performance | Not a hot path. The inbox is a staff worklist and must paginate rather than load every question. | Review of the list query. |
| Observability | A staff answer is written to `AuditTrail` via the existing `auditService` (D16). | AC16 test. |
| Rollback | The migration must be additive with a working down path, applied locally only. Because the new model is additive and nothing else references it, reverting means dropping the table and the permission row. **Nothing in this working tree is committed**, so `git revert` is not available -- keep pre-edit copies. | `npm run db:migrate` locally; the down migration. |

## Follow-ups

- **Retention.** D9 leaves this open deliberately. The hospital must decide how
  long patient questions and answers are kept, and whether a purge job is
  needed. Until it does, data accumulates indefinitely.
- Publishing answers to the public FAQ, which would finally give the `Faq` model
  a purpose (D13). Already recorded as a follow-up on
  `20261005-public-faq-page`.
- Canned replies or templates if staff find themselves repeating answers.
- Whether a patient should be able to reply to an answer, which this feature
  deliberately excludes.
- Whether questions should be routed by topic once volume is known.
- `server/src/modules/` is largely empty scaffolding while implementations live
  in `server/src/services/`. `project.md`'s Structure section describes the
  former as "business features", which is misleading for anyone new.

## Change log

- 2026-10-05: spec approved.
