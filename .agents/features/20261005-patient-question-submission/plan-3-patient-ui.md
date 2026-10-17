---
artifact: plan
schema: 1
feature: 20261005-patient-question-submission
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 3: The patient-facing UI

- Feature: `.agents/features/20261005-patient-question-submission/spec.md`
- Design: `design.md`
- Implements decisions: D3, D12
- Spec revision: 1
- Depends on: **plan 1** (the patient API)
- Status: plan-approved
- Approved by: user, 2026-10-05
- Estimate: about 330 lines of diff. Split point: **end of Phase 2** -- the form
  works before the history view exists.

## Goal

A signed-in patient sees a question form on `/faq` with the safety notice; a
signed-out visitor sees a prompt to sign in instead. A patient can read their
own questions and answers and withdraw one that has not been answered.

## Evidence (checked in the repository)

- `client/src/pages/FaqPage.jsx`: the public FAQ page, built on `LegalShell`
  with `meta={null}`. Its thirteen entries and three groups are **not** touched
  by this plan.
- `client/src/App.jsx:65`: `/faq` is public and outside `ProtectedRoute`, so the
  page renders for both audiences and must branch on the session itself.
- `client/src/contexts/AuthContext.jsx` supplies `useAuth()`; `LandingPage.jsx`
  already branches on `user` to swap its hero call to action, which is the
  pattern to copy.
- `client/src/services/` holds the Axios clients, one per area; a patient
  question client belongs beside `patientService.js`.
- `client/src/components/common/FormField.jsx` and `PageHeader.jsx` exist and
  are the shared form primitives.
- `project.md`: page-level messages are fixed **toasts**; field-level validation
  stays beside its field. Modals render at the page root.
- `project.md`: colour is a token, never a literal. Status presentation is
  defined once in `client/src/utils/statusTone.js` and
  `components/common/StatusBadge.jsx` -- **a question's status badge must use
  these, not a new colour.**
- `client/src/pages/patient/` holds the patient workspace pages, reached through
  `ProtectedRoute` with `allowedRoles={["PATIENT"]}` (`App.jsx`).
- The existing `tests/e2e/faq.spec.js` asserts three group headings, thirteen
  rows and no hospital facts. **Those assertions must keep passing**, so the
  form is added outside the `.legal-document` card's question groups.

## Phases

### Phase 1: The API client

Files: `client/src/services/` (new client beside `patientService.js`).

- `submitQuestion(message)`, `listMyQuestions()`, `withdrawQuestion(id)` against
  the three routes plan 1 added.
- Share the message length cap with the server: import it or mirror it in one
  named constant, and **state in a comment that the server is authoritative**.
  The client cap is a courtesy, not the rule (D15).

### Phase 2: The form on `/faq`

Files: `client/src/pages/FaqPage.jsx`.

- Branch on `useAuth()`:
  - **Signed out** -> a short block inviting the visitor to sign in to ask, with
    a link to `/login`. **No form, no textarea.** AC5.
  - **Signed in as a patient** -> the form. AC6.
  - Signed in as personnel -> show neither; they are not patients. Keep this
    branch explicit rather than letting staff see a patient form.
- The form is a labelled textarea, a character counter against the shared cap,
  a submit button, and a field-level error beside the field.
- **The safety notice is required and must be visible before submitting**, not
  hidden behind a disclosure: the form is for questions about using e-OPD, it is
  not medical advice, and urgent concerns go to the nearest emergency
  department. Reuse the wording already in the Terms rather than inventing new
  phrasing. AC7.
- Success and failure are page-level **toasts**, per `project.md`.
- Place the form **after** the `.legal-document` card, not inside it, so
  `faq.spec.js`'s existing group-heading and row-count assertions are unaffected.

**Phase 2 exit state:** a patient can ask a question from `/faq` and a
signed-out visitor is invited to sign in. AC5, AC6 and AC7 are met. A safe
stopping point.

### Phase 3: The patient's own questions

Files: `client/src/pages/patient/` (new page), `client/src/App.jsx`, plus the
patient navigation definition.

- A page listing the caller's questions, newest first: the question, its status
  badge, the answer when present, and a withdraw control shown **only** while
  the status is `NEW`.
- The status badge uses `statusTone.js` and `StatusBadge.jsx`. Every badge
  carries a glyph as well as a colour, per `project.md`.
- Withdrawing asks for confirmation through the shared `ConfirmDialog`, rendered
  at the page root.
- A patient whose withdraw is refused by the server (409, because staff answered
  first) sees a toast explaining it was answered, and the list refreshes. **Do
  not hide the race by disabling the button optimistically** -- the server is
  authoritative.
- Register the route under the existing patient `ProtectedRoute` block and add
  it to the patient navigation.

### Phase 4: Tests

Files: `tests/e2e/faq.spec.js` (extend), `tests/e2e/patient-questions.spec.js`
(new, if a signed-in session is reachable).

- Extend `faq.spec.js`: signed out, `/faq` shows the sign-in prompt and **no
  textarea** (AC5), and the safety notice is present wherever the form is
  (AC7).
- The signed-in cases (AC6, AC14) need a real patient session. `project.md`
  records that `npm run test:e2e` needs Clerk keys and an installed Chrome
  channel. **If a signed-in session cannot be driven in this environment, say so
  in the report and cover AC6 and AC14 by recorded manual evidence instead.** Do
  not fake a session to turn a test green.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | plan 1 | API client with the shared length constant | - | used by T2.1 |
| T2.1 | T1.1 | Signed-out `/faq` shows a sign-in prompt and no form | AC5 | e2e: no textarea present |
| T2.2 | T1.1 | Signed-in patient `/faq` shows the form | AC6 | signed-in e2e **or** manual evidence |
| T2.3 | T2.2 | Safety notice visible before submitting | AC7 | e2e text assertion |
| T3.1 | plan 1 | Patient questions page: question, status badge, answer | AC14 | signed-in e2e **or** manual evidence |
| T3.2 | T3.1 | Withdraw shown only while `NEW`; 409 surfaces as a toast | - | manual; the server rule is plan 1's AC8 |
| T4.1 | T2.*, T3.* | `faq.spec.js` extended without disturbing its existing assertions | - | the existing nine tests still pass |

## Tests

- `tests/e2e/faq.spec.js` extended. **Its nine existing assertions must keep
  passing unchanged** -- especially the three group headings, the row count and
  the no-hospital-facts regex.
- `tests/e2e/landing-layout.spec.js` and `auth-smoke.spec.js` re-run as the
  regression net.
- No server test: this plan changes no server file.

## Out of scope

The spec's list in full, plus: the staff inbox UI and the
`docs/proposed-project.md` update (plan 4), and any change to the thirteen
existing FAQ answers or how they are stored.

## Acceptance

- Spec: AC5, AC6, AC7, AC14.
- Technical: no server file changed; the status badge uses the shared
  `statusTone`/`StatusBadge` rather than a new colour; no raw colour literal;
  `faq.spec.js`'s existing assertions untouched and passing; no new dependency.

## Verification

- `npm run lint`, `npm run build`
- `npx playwright test tests/e2e/faq.spec.js tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
- `npm run test` and `npm run db:validate` do not apply: no server or Prisma
  change. Say so; do not claim a pass.
- Manual, signed in as a patient: submit, see the toast, see it listed as new,
  withdraw it, and confirm an answered one cannot be withdrawn.

## Expert skills to apply

- None available in the repository.

## Risks and stop points

- **The signed-out branch must render no textarea at all**, not a disabled one.
  AC5 says the form is not presented.
- **Do not let the form break `faq.spec.js`.** Keep it outside the
  `.legal-document` card's question groups.
- **The safety notice is not decoration.** If it is moved behind a disclosure or
  trimmed, AC7 fails and the page starts inviting clinical detail.
- **Do not invent new status colours.** `project.md` defines status presentation
  in exactly one place.
- If a signed-in e2e session cannot be driven here, **report AC6 and AC14 as
  manual evidence**. Do not stub authentication to produce a green test.
