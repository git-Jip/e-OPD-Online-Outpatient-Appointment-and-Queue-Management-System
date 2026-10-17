---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 2: Offering online access on the walk-in form

- Feature: `.agents/features/20261002-assisted-patient-account-setup/spec.md`
- Design: `.agents/features/20261002-assisted-patient-account-setup/design.md`
- Implements decisions: D1, D2, D3
- Spec revision: 1
- Depends on: Plan 1, independently reviewed and passed
- Status: plan-approved
- Estimate: about 150 lines of diff; no internal split needed

## Goal

The OPD staff walk-in form offers the patient online access as an optional
extra. A clerk ticks a box, types the patient's email, and registers the visit
as before. The form says plainly what will happen, and says nothing that implies
staff choose or see the patient's password.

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
  returns only `invitationRequested`. Actual delivery outcome stays in the
  restricted audit trail so the response cannot reveal an existing account.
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

### Phase 2: Send it, and explain the next step

- Include both fields in the `registerWalkIn` payload only when the box is
  ticked; send nothing otherwise.
- On success, the existing confirmation gains one neutral line when
  `invitationRequested` is true: *"If this address can receive an invitation,
  the patient will get an email. They can also sign up on their own."* Do not
  claim delivery or show a reason. Clerk can reject already registered or
  invited addresses, and a different message would expose that status.
- The visit remains successful regardless of delivery; present the line as
  information, not as an error toast (D3 — care must not depend on the portal).
- Do not echo the email back in the confirmation or store it in component state
  after the form resets.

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
| T2.2 | 1 | AC3 | manual: nothing on the form sets, shows or asks for a password |
| T2.3 | 1 | — | manual: keyboard reaches the box and the field; the label is associated |
| T2.4 | 2 | AC2 | manual: leaving it unticked sends no invitation and the visit still registers |
| T2.5 | 2 | AC5 | manual: with Clerk unconfigured the visit succeeds and the neutral request line is shown |
| T2.6 | 3 | — | manual: the secretary walk-in page renders no invite control at all |

## Tests

This repository has **no client test runner**, and `project.md` does not list
one. Do not add one — that is a new dependency and an "ask first" item.

Everything above is a manual check. `npm run lint` and `npm run build` are the
only automated gates, and neither can prove a checkbox does what its label says.
Plan 1's integration tests own the server behaviour.

The archive feature in this repository shipped a presentation bug that three
green runs could not see — a refusal message rendered underneath a modal
scrim — so manual checks here are the control, not a formality.

## Out of scope

Everything in the spec's Out of scope list, plus:

- All server behaviour → Plan 1
- D6, the record-link move → its own plan after the archive feature settles
- Resending or revoking an invitation from the UI
- Any change to the existing Link record page

## Acceptance

- Spec: **AC1 only.** The offer exists, is optional, and never blocks
  registering a visit.
  AC2, AC3, AC5 and AC6 are owned by Plan 1 and proved on the server, where
  they are structural rather than cosmetic. This plan must not weaken them, and
  its manual checks confirm the form does not interfere — but it does not claim
  them.
- Technical:
  - No raw Tailwind colour family; every colour resolves to a token.
  - No client test framework added.
  - `WalkInRegistrationPage.jsx` stays under 500 lines. It is at 790 today,
    **already over** — so if this plan would grow it, extract the invite block
    into its own component rather than adding to the file.
  - The invite control is absent from the DOM for doctor secretaries, not
    disabled.

## Verification

- Commands: `npm run lint`, `npm run build`
- Manual, as OPD staff: register a walk-in with the box unticked and confirm
  nothing changes; register one with it ticked and a real address; read the
  confirmation line; check the inbox.
- Manual, as a doctor secretary: confirm the control is not in the DOM.
- Manual, keyboard only: tab to the checkbox, toggle it, tab to the email field.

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
