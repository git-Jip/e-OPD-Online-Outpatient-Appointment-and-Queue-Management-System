# Prompts: Patient question submission

Four plans, in dependency order: data and server first, then UI. Each step
starts only after the previous one is reviewed.

**This is High-risk.** `design.md` is part of the contract -- every implementer
reads it before the plan. It holds the model's field names, the endpoint table,
the failure codes and the rollback story.

## Before you start (every session)

```text
powershell -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20261005-patient-question-submission
```

Expect **one** failure, pre-existing and not yours:

```text
FAIL: project.md still contains template placeholder: <!--
```

## Plan 1: Data model, permission and the patient API

```text
/sdd-implement .agents/features/20261005-patient-question-submission/plan-1-model-and-patient-api.md
```

Then, in a new session: `/sdd-review` the same path, and `/sdd-ship` after a
pass.

### Notes for the implementer

- **The schema change is ask-first.** Stop and ask if the diff touches anything
  beyond the new enum, the new table and the two back-relations.
- **Apply the migration locally only.** `project.md` forbids a non-local
  database. The migration must have a working down path.
- **A new permission needs no SQL.** `ensureSystemRoles()` upserts
  `permissionDefinitions` and `defaultRolePermissions` at boot
  (`roleService.js:108`, `server.js:15`). If you find yourself writing SQL for
  the permission, stop.
- **404, never 403, for another patient's question.** 403 confirms the row
  exists and turns the endpoint into an id oracle.
- **Withdraw is one atomic conditional update** on owner **and** `status = NEW`.
  Read-then-write races plan 2's answer.
- Field names in `design.md` are the contract for all four plans. Do not rename.

## Plan 2: The staff inbox API, the reply and the audit record

```text
/sdd-implement .agents/features/20261005-patient-question-submission/plan-2-staff-answer-api.md
```

### Notes for the implementer

- **One transaction** covers the status change, the notification and the audit
  entry. A notification written outside it can tell a patient about an answer
  that was rolled back.
- **Status goes in the where-clause**, so two staff answering at once cannot
  both succeed. The loser gets 409.
- `NotificationType.GENERAL` and `NotificationChannel.IN_APP` already exist.
  **Do not add an enum value, and do not add a `questionId` column to
  `Notification`** -- both were rejected in `design.md`.
- Copy the notification shape from
  `server/src/services/consultationBillingService.js:68-80`.
- Per-route `authorizePermission("PATIENT_QUESTION_REVIEW")` on top of the
  router guards, exactly as `staffRoutes.js:41-45` does for archiving.

## Plan 3: The patient-facing UI

```text
/sdd-implement .agents/features/20261005-patient-question-submission/plan-3-patient-ui.md
```

### Notes for the implementer

- Signed out, `/faq` renders **no textarea at all** -- not a disabled one.
- The safety notice must be visible before submitting, not behind a disclosure.
  Reuse the Terms' existing wording.
- Put the form **outside** the `.legal-document` card's question groups, or
  `faq.spec.js`'s existing assertions break.
- Status badges come from `statusTone.js` and `StatusBadge`. **Do not introduce
  a colour.**
- If a signed-in e2e session cannot be driven here, **report AC6 and AC14 as
  manual evidence**. Do not stub authentication for a green test.

## Plan 4: The OPD staff inbox and the scope document

```text
/sdd-implement .agents/features/20261005-patient-question-submission/plan-4-staff-inbox-ui.md
```

### Notes for the implementer

- Follow `StaffRecordClaimsPage.jsx` -- it is the same shape of problem.
- A staff account **without** the permission must see a denied state, not an
  empty list.
- `docs/proposed-project.md` gets the capability **and its limits**. Do not
  answer the retention question there; D9 left it to the hospital.
- The inbox needs a permissioned staff session, so its evidence is manual.
  Report it as manual.

## Checks for every plan

```text
npm run lint
```

```text
npm run build
```

```text
npm run test
```

```text
npm run db:validate
```

```text
npx playwright test tests/e2e/faq.spec.js tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js
```

Plans 1 and 2 change shared server files, so `npm run test` runs **every** suite,
not just the new one. Plans 3 and 4 change no server file -- say that
`npm run test` and `npm run db:validate` do not apply rather than claiming a
pass.

## All in one session

**Not allowed for this feature.** It is High-risk: a migration, a new
permission, and patient-submitted free text. Independent review is part of the
control.
