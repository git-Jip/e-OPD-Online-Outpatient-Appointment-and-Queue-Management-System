---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: plan-approved
risk: high-risk
---

# Plan 2: Offering online access on the walk-in form

- Feature: `.agents/features/20261002-assisted-patient-account-setup/spec.md`
- Design: `.agents/features/20261002-assisted-patient-account-setup/design.md`
- Implements decisions: D1, D2, D3, D9
- Spec revision: 3
- Depends on: Plan 1, independently reviewed and passed
- Status: plan-approved
- Approval: user approved revision 3 on 2026-10-05, including narrowed
  selected-record eligibility and complete pre-link proof.
- Estimate: about 150 lines of diff; no internal split needed

## Goal

The OPD staff walk-in form offers a new or selected existing *claimable counter-created* patient
online access as an optional extra. Staff tick a box, type the patient's email,
and register the visit as before. The form says plainly that the patient chooses
their own credentials. Ineligible records are not offered an invitation.

## Evidence (checked in the repository)

- `client/src/pages/common/WalkInRegistrationPage.jsx` — 790 lines. Shared by
  the OPD staff and doctor-secretary walk-in pages.
- `:27-39`: `emptyPatient`, the new-patient form shape.
- `:40`: `emptyVisit`, the visit-details shape.
- `:65-74`: form state — `mode`, `newPatient`, `visit`, `error`, `saving`,
  `lastRegistered`.
- `:51`: `registerWalkInVisit` imported from the service layer.
- `client/src/services/staffService.js`: `registerWalkIn(details)` posts to
  `/staff/walk-ins`.
- Plan 1 adds `invitePatient` and `inviteEmail` to that request body, and
  returns `invitationSent` and `invitationError`.
- `server/src/services/staffService.js:307-308` maps ordinary search results to
  `hasOnlineAccount`. `walkInService.js:81` provides `isLinkedOnline` for
  duplicate candidates, but `selectExistingCandidate()` currently drops it.
  A null Clerk ID is insufficient for invitation eligibility because legacy
  `SELF_SIGNUP` users can have one. Plan 1 adds a derived
  `isInvitationEligible` boolean to both search payloads; preserve it through
  both selection paths. The server remains the authority for eligibility.
- `.agents/rules/project.md` Conventions: colour is a token never a literal;
  page-level messages are fixed toasts; status carries a glyph as well as a
  colour; files aim under 300 lines, hard limit 500.

## Phases

### Phase 1: The opt-in

- Add `invitePatient: false` and `inviteEmail: ""` to the visit or patient form
  state (`:27-40`) — whichever the submit handler already spreads; do not
  introduce a third state object.
- Render a labelled checkbox: *"Offer this patient an online account"*. The
  email field appears only when it is ticked, and is then required.
- Helper text under the field, in plain words: *"We email the patient a link.
  They choose their own username and password — you will not see them."* That
  sentence is the user-facing expression of D2 and should not be softened into
  something that implies staff set up the login.
- The checkbox must be reachable and operable by keyboard, and its label must be
  associated with it. The email input needs `type="email"`.
- Show the opt-in only for new or selected existing records whose
  `isInvitationEligible` is true. Clear an earlier opt-in when staff switch to
  any ineligible record, including a legacy `SELF_SIGNUP`/null-ID record. This
  UI guard is secondary to Plan 1's server check.

### Phase 2: Send it, and say what happened

- Include both fields in the `registerWalkIn` payload only when the box is
  ticked; send nothing otherwise.
- On success, the existing confirmation gains one line driven by the response:
  - `invitationSent: true` → *"The invitation was requested. Ask the patient to
    check their email."* Clerk accepted creation; inbox delivery is not proven.
  - generic failure or ineligible record → *"The visit is registered. No
    invitation was sent."*
  - `outcome-unknown` → *"The visit is registered. We could not confirm the
    invitation. Ask the patient to check their email before trying again."*
  Never display a raw Clerk error or say an address already has an account.
- **The failure line must not block or alarm.** The visit succeeded; the
  invitation is an extra. Present it as information, not as an error toast
  (D3 — care must not depend on the portal).
- Do not echo the email after submit or keep it in component state after the
  form resets. The staff entered it while the form was open; no second copy is
  needed for confirmation (D9).

### Phase 3: Only where it belongs

- The doctor-secretary walk-in page shares this component. The spec's Out of
  scope says inviting is not part of doctor-secretary authority, so the controls
  must not render there.
- Follow the pattern the archive feature settled on: the capability arrives as a
  prop the page either passes or does not, so the control is **absent from the
  DOM** rather than rendered and disabled. A conditional inside the component
  that reads a role string is the version that gets inverted by accident later.

## Tasks and traceability

| Task | Phase | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- |
| T2.1 | 1 | AC1 | manual: the box is optional; registering without it is unchanged |
| T2.2 | 1 | — | manual: nothing on the form sets, shows or asks for a password |
| T2.3 | 1 | — | manual: keyboard reaches the box and the field; the label is associated |
| T2.4 | 2 | — | manual: leaving it unticked sends no invitation and the visit still registers |
| T2.5 | 2 | — | manual: with Clerk unconfigured the visit succeeds and the line reads "No invitation was sent" |
| T2.6 | 3 | — | manual: the secretary walk-in page renders no invite control at all |
| T2.7 | 1, 3 | AC1 | new and selected active claimable counter records can opt in; linked and legacy `SELF_SIGNUP`/null-ID records have no invite control, including after a duplicate-candidate selection |
| T2.8 | 2 | AC4 | live development Clerk check: valid emailed link, patient-owned username/password and legal consent, separate online account; before approval, check counter visits, queue, payments, documents and notifications are inaccessible |
| T2.9 | 2 | — | after form reset, neither the confirmation nor persistent UI state retains the invitation address |

## Tests

This repository has no client unit or component test runner, but it has
Playwright browser tests under `tests/e2e/`. Add focused browser checks for the
opt-in, selected-record eligibility, success/uncertain feedback and absence for
doctor secretaries if an authenticated test fixture can exercise those routes
without real credentials in source. Otherwise record those as manual limits.
Do not add a new test dependency merely to satisfy this plan. Plan 1's
integration tests own the server behavior.

The archive feature in this repository shipped a presentation bug that three
green runs could not see — a refusal message rendered underneath a modal
scrim — so manual checks here are the control, not a formality.

## Out of scope

Everything in the spec's Out of scope list, plus:

- All server behaviour → Plan 1
- D6-D8, the record-link move and preserved claim safeguards →
  Plan 3, after the archive feature's protected UI is verified
- Resending or revoking an invitation from the UI
- Any change to the existing Link record page

## Acceptance

- Spec: AC1, AC4
  A live development Clerk check is required before this plan can receive a
  final pass; a valid emailed invitation link proves control of the mailbox
  without necessarily asking for a second email code. Plan 1 owns persistence
  and non-interference; this UI must not weaken them.
- Technical:
  - No raw Tailwind colour family; every colour resolves to a token.
  - No client test framework added.
  - `WalkInRegistrationPage.jsx` stays under 500 lines. It is at 790 today,
    **already over** — so if this plan would grow it, extract the invite block
    into its own component rather than adding to the file.
  - The invite control is absent from the DOM for doctor secretaries, not
    disabled.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`, and focused
  Playwright checks where an authenticated test setup is available. Run the
  relevant server regression suites on a disposable local database.
- Manual, as OPD staff: register a walk-in with the box unticked and confirm
  nothing changes; register one with it ticked and a real address; read the
  confirmation line; check the inbox.
- Manual, as a doctor secretary: confirm the control is not in the DOM.
- Manual, keyboard only: tab to the checkbox, toggle it, tab to the email field.
- Manual, with development Clerk and an address the tester controls: receive
  the valid invitation link, finish username/password and legal consent, sign
  in to a separate account, verify counter visits, queue, payments, documents
  and notifications are inaccessible before and during a pending claim, then
  complete an in-person record claim. Record actual results before Plan 2's
  review passes; Plan 1 owns the integration proof for pre-link access denial.

## Expert skills to apply

- none. `.agents/skills/` holds only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes.

## Risks and stop points

- **`WalkInRegistrationPage.jsx` is already 790 lines**, well over the 500-line
  hard limit. Do not grow it. If the invite block does not fit cleanly, extract
  it — and say so in the report rather than letting the file drift further.
- **The helper text is part of the feature, not decoration.** D2 is the decision
  that staff never know a patient credential; the sentence telling the patient
  so is how that decision reaches the person it protects. If it gets cut for
  space, stop and ask.
- **Do not add a "resend invitation" control** on a hunch. It is not in the
  spec, and an unthrottled resend button on a patient-facing address is an
  email-bombing vector.
