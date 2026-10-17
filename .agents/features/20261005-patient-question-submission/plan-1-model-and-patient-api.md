---
artifact: plan
schema: 1
feature: 20261005-patient-question-submission
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Data model, permission and the patient API

- Feature: `.agents/features/20261005-patient-question-submission/spec.md`
- Design: `design.md` (required; read it first)
- Implements decisions: D2, D6, D7, D8, D10, D11, D15
- Spec revision: 1
- Depends on: none
- Status: plan-approved
- Approved by: user, 2026-10-05
- Estimate: about 400 lines of diff. Split point: **end of Phase 2** -- the
  model, migration and permission land together and are verifiable with
  `npm run db:validate` before any endpoint exists.

## Goal

A `PatientQuestion` table exists with its status enum, `PATIENT_QUESTION_REVIEW`
is in the permission catalogue, and a signed-in patient can submit, list their
own, and withdraw an unanswered question. Every rule is enforced on the server.
No staff-facing surface and no UI yet.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:894-909`: the `Faq` model, whose non-nullable
  `createdById`/`updatedById` with `onDelete: Restrict` are **why a new model is
  needed** rather than reuse.
- `server/prisma/schema.prisma:10-16`: `RoleCode`.
- `server/prisma/schema.prisma:233-247`: `Permission` and `RolePermission`.
- `server/src/services/roleService.js:11`: `permissionDefinitions`, the
  permission catalogue.
- `server/src/services/roleService.js:95-100`: `defaultRolePermissions`, where
  `OPD_STAFF` currently holds `OPD_OPERATIONS_ACCESS`,
  `PATIENT_RECORD_CLAIM_REVIEW` and `ARCHIVE_PATIENT_DIRECTORY`.
- `server/src/services/roleService.js:108-158`: `ensureSystemRoles()` upserts
  roles, permissions and grants.
- `server/src/server.js:15`, `server/prisma/seed.js:5`,
  `server/prisma/demo-seed.js:600`: all three call it, so **a new permission
  needs no SQL migration**.
- `server/src/middleware/auth.js:71`: `authenticate`; `:166` `authorizeRoles`;
  `:176` `authorizePermission`.
- `server/src/routes/patientRoutes.js:38-44`: the rate-limit shape to copy --
  `windowMs`, `limit`, `keyGenerator: (req) => req.auth?.userId ?? ipKeyGenerator(req.ip)`.
- `server/src/routes/patientRoutes.js:48-50`:
  `patientRouter.use(authenticate, authorizeRoles("PATIENT"))`.
- `server/src/common/validators/` holds the Zod schema files, one per area.
- `server/prisma/migrations/`: naming is
  `YYYYMMDDHHMMSS_snake_case_description`; most recent is
  `20261004110000_checkout_request_payload`.
- `server/tests/integration/*-flow.test.js` run via
  `tests/run-integration-test.js`, each registered as an npm script in
  `server/package.json` and chained into the root `npm run test`.

## Phases

### Phase 1: Schema and migration

Files: `server/prisma/schema.prisma`, a new migration directory.

- Add `enum PatientQuestionStatus { NEW ANSWERED WITHDRAWN }`.
- Add the `PatientQuestion` model **exactly as `design.md` Contracts specifies**
  -- field names are the contract across all four plans.
- `answeredById` is `String?` with `onDelete: SetNull`, deliberately unlike
  `Faq`'s `Restrict`: removing a staff account must not block, and must never
  delete a patient's answered exchange.
- `@@index([status, createdAt])` for the staff worklist (plan 2).
- Add the back-relations on `Patient` and `User`.
- Create the migration with a working **down** path dropping the table and the
  enum. `project.md` requires additive migrations with a rollback.
- **Apply locally only** (`npm run db:migrate`). Never a remote database.

**STOP AND ASK before running the migration** if the schema diff touches
anything beyond the new enum, the new table and the two back-relations.
`project.md` marks schema changes ask-first and the user approved this shape,
not a larger one.

### Phase 2: Permission

Files: `server/src/services/roleService.js`.

- Add to `permissionDefinitions`:
  `{ code: "PATIENT_QUESTION_REVIEW", name: "Review patient questions",
  description: "Read and answer questions submitted by patients." }`.
- Add `"PATIENT_QUESTION_REVIEW"` to `defaultRolePermissions.OPD_STAFF` and to
  `ADMIN`.
- No SQL. `ensureSystemRoles()` upserts it at boot.

**Phase 2 exit state:** `npm run db:validate` passes, the permission exists after
a boot or seed, and nothing else has changed. A safe stopping point.

### Phase 3: Validation and service

Files: a new Zod schema in `server/src/common/validators/`, a new
`server/src/services/patientQuestionService.js`.

- Zod: `message` is a trimmed non-empty string with a maximum length. Define the
  cap as a named constant in the service and reuse it in the schema so the API
  and the client (plan 3) cannot drift.
- `submitQuestion(userId, message)`: resolves the caller's patient record, then
  inserts `status: "NEW"`.
- `listOwnQuestions(userId)`: filtered by the caller's own patient record.
  **Never by an id from the request.**
- `withdrawQuestion(userId, questionId)`:
  - The update's where-clause includes both the owning patient **and**
    `status: "NEW"`, so ownership and state are enforced in one atomic write
    rather than read-then-write.
  - Zero rows updated -> distinguish the two cases with a follow-up read scoped
    to the owning patient: if the row exists and is not `NEW`, **409**; if it
    does not exist for this patient, **404**.
  - **404, never 403, for another patient's question.** A 403 confirms the row
    exists and leaks that an id belongs to some patient.

### Phase 4: Controller, routes, rate limit

Files: `server/src/controllers/` (new or extend the patient controller),
`server/src/routes/patientRoutes.js`.

- Routes per `design.md` Contracts: `POST /questions`, `GET /questions`,
  `POST /questions/:id/withdraw`, all under the existing
  `patientRouter.use(authenticate, authorizeRoles("PATIENT"))`.
- A dedicated limiter for `POST /questions` only, copying the shape at
  `patientRoutes.js:38-44`. Do not rate-limit the list or the withdraw.
- Do **not** add `requireReverification`: submitting a question is not a
  sensitive side effect like a payment or a profile change, and the spec does
  not ask for it.

### Phase 5: Integration tests

Files: `server/tests/integration/patient-question-flow.test.js`,
`server/package.json`, root `package.json`.

- Register the suite as `test:patient-question` in `server/package.json` and
  chain it into the root `npm run test`, as every other suite is.
- Cover: submit stores `NEW` (AC1); unauthenticated refused (AC2); over-length
  refused (AC3); over-rate refused (AC4); withdraw while `NEW` succeeds (AC8);
  withdraw an `ANSWERED` row returns 409, seeding that row directly since plan 2
  does not exist yet (AC9); another patient's question returns **404** on both
  read and withdraw (AC10).

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `PatientQuestionStatus` enum and `PatientQuestion` model | - | `npm run db:validate` |
| T1.2 | T1.1 | Additive migration with a down path, applied locally | - | migration applies and reverts locally |
| T2.1 | none | `PATIENT_QUESTION_REVIEW` in the catalogue and granted to `OPD_STAFF` and `ADMIN` | - | present after seed; no SQL in the diff |
| T3.1 | T1.2 | Zod schema with a shared length constant | AC3 | over-length test |
| T3.2 | T1.2 | `submitQuestion` inserts `NEW` against the caller's patient | AC1 | submit test |
| T3.3 | T1.2 | `listOwnQuestions` filtered by the caller | AC10 | cross-patient read returns 404 |
| T3.4 | T1.2 | `withdrawQuestion` atomic on owner + `NEW`; 409 vs 404 split | AC8, AC9, AC10 | withdraw tests |
| T4.1 | T3.* | Routes under the patient guards | AC2 | unauthenticated test |
| T4.2 | T4.1 | Per-user rate limiter on submit only | AC4 | rate-limit test |
| T5.1 | all | Suite registered and chained into `npm run test` | - | the suite runs from the root |

## Tests

- `server/tests/integration/patient-question-flow.test.js` as above. It needs a
  reachable local Postgres from `server/.env` `DATABASE_URL` and forces
  `NODE_ENV=test`, like every other integration suite.
- No client test: this plan ships no UI.

## Out of scope

The spec's list in full, plus deferred to later plans: the staff inbox and the
answer path (plan 2), every UI (plans 3 and 4), and the
`docs/proposed-project.md` update (plan 4).

## Acceptance

- Spec: AC1, AC2, AC3, AC4, AC8, AC9, AC10.
- Technical: the migration is additive with a working down path and applied
  locally only; the permission appears with **no SQL**; no unauthenticated route
  is added; no file over 500 lines; no new dependency.

## Verification

- `npm run db:validate`
- `npm run db:migrate` (local only)
- `npm run lint`
- `npm run test` -- the new suite plus every existing one, since this changes
  shared server files
- `npm run build`
- `npm run test:e2e` does not apply: no client change.

## Expert skills to apply

- None available in the repository: `.agents/skills/` holds only the ten `sdd-*`
  workflow skills and `project.md`'s override table is empty.

## Risks and stop points

- **The schema change is ask-first.** Stop and ask if the diff touches anything
  beyond the new enum, the new table and the two back-relations.
- **Never apply the migration to a non-local database.** `project.md` forbids it.
- **404 not 403** for another patient's row. Getting this wrong turns the
  endpoint into an id oracle.
- **The withdraw must be one atomic conditional update.** Read-then-write races
  a concurrent answer from plan 2.
- **Do not weaken the length cap or the limiter to make a test pass.**
