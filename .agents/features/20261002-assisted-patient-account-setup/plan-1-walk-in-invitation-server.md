---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Walk-in invitation, server side

- Feature: `.agents/features/20261002-assisted-patient-account-setup/spec.md`
- Design: `.agents/features/20261002-assisted-patient-account-setup/design.md`
- Implements decisions: D1, D2, D3, D4 (preserved), D5 (preserved)
- Spec revision: 1
- Depends on: `feat/patient-directory-archive` merged. See "Sequencing".
- Status: plan-approved
- Estimate: about 260 lines of diff; split point: after phase 3, deferring the
  integration tests if the diff passes 400

## Goal

`POST /staff/walk-ins` accepts an optional opt-in and email. When both are
present and Clerk is configured, the server sends the patient a Clerk invitation
after the visit is registered. The public response reports only that the request
was made; actual delivery outcome stays in the restricted audit trail. The hospital record,
the visit and the queue number are unaffected either way, and the patient's
email address is retained only in the restricted invitation audit entry, never
on a patient or account row.

## Sequencing

**Do not start until `feat/patient-directory-archive` is merged.** That branch
rebuilt the OPD Patients surface this feature's D6 will later reshape. This plan
itself touches no file that branch touches, but building the two features
concurrently is what the repository's one-feature-per-file rule exists to
prevent, and it already made attribution impossible once this session.

## Evidence (checked in the repository)

- `server/src/services/walkInService.js:85`: `createWalkInPatient` creates the
  counter record; `:123` sets the synthetic `walkin.<uuid>@local.eopd` address
  and `:129` sets `accountOrigin: "STAFF_REGISTERED"`.
- `server/src/services/walkInService.js:198`: `registerWalkInVisit({ doctorId,
  actorUserId, auditAction, input })` is the single entry point for both staff
  and secretary walk-ins. Its transaction ends at `:269`; `triggerSmsDispatch()`
  at `:270` is the existing precedent for work done after the commit; the audit
  row is written at `:272`; it returns `{ appointmentId, queueNumber }` at
  `:283-286`.
- `server/src/services/authService.js:367-377`: refuses to link a Clerk identity
  to a `STAFF_REGISTERED` user with no `firebaseUid`. The reason this plan never
  stores the real email locally — see design.md.
- `server/prisma/schema.prisma`, `model User`: `email` is `@unique`.
- `server/src/common/validators/walkInSchemas.js:21`: `newWalkInPatientSchema`;
  `:43`: `walkInVisitBaseSchema`, which both role schemas extend; `:59`:
  `withWalkInRefinements` is where cross-field rules already live.
- `server/src/common/validators/staffSchemas.js:15`: `walkInRegistrationSchema =
  withWalkInRefinements(walkInVisitBaseSchema.extend({ doctorId }))`.
- `server/src/routes/staffRoutes.js:30-34`: router guards —
  `authenticate`, `authorizeRoles("OPD_STAFF")`,
  `authorizePermission("OPD_OPERATIONS_ACCESS")`; `:53`: `POST /walk-ins`.
- `server/src/controllers/staffController.js:82`: `createWalkIn` parses with
  `walkInRegistrationSchema` and spreads the service result into the response.
- `server/src/services/adminService.js:445`: the only existing
  `clerkClient.invitations.createInvitation` call — the shape to copy, including
  `notify: true`, `expiresInDays: 7`, and a `redirectUrl` built from
  `resolveClientOrigin(req)` rather than `env.CLIENT_URL`.
- `server/src/config/allowedOrigin.js:43`: `resolveClientOrigin(req)`.
- `server/src/config/env.js:170`: `clerkEnv.isConfigured`, false without real
  keys and in `NODE_ENV=test`.
- `server/src/services/auditService.js:4,12`: `requestAuditContext(req)` and
  `writeAuditTrail`; `AuditTrail.action` is a free `VarChar(100)`
  (`server/prisma/schema.prisma:892`), so a new action needs no migration.
- `server/tests/integration/secretary-walk-in-flow.test.js` and
  `staff-flow.test.js`: the existing walk-in suites.

## Phases

### Phase 1: Accept the fields

- Add to `walkInVisitBaseSchema` (`walkInSchemas.js:43`):
  - `invitePatient: z.boolean().optional().default(false)`
  - `inviteEmail` is validated as an email of at most 255 characters only when
    `invitePatient` is true; otherwise ignore and strip it.
- Add a refinement in `withWalkInRefinements` (`:59`): if `invitePatient` is
  true, `inviteEmail` must be a non-empty valid address. Message in the style of
  the existing refinements.
- **The doctor-secretary route must reject both fields.** Spec Out of scope:
  changing doctor-secretary authority to invite patients is not part of D1.
  Enforce it in the secretary schema, not by hoping nobody sends them.

### Phase 2: Send the invitation

- New `sendPatientInvitation({ email, clientOrigin, actor })` in
  `server/src/services/walkInService.js`, or a small module beside it if that
  file grows past 500 lines.
- It must:
  1. return `{ sent: false, reason: "not-configured" }` when
     `clerkEnv.isConfigured` is false, without calling Clerk
  2. call `clerkClient.invitations.createInvitation({ emailAddress, notify: true,
     expiresInDays: 7, redirectUrl })` where `redirectUrl` is
     `new URL("/signup", clientOrigin)` — the same reasoning as
     `adminService.js:445`: the link is emailed and must still work days later
  3. catch every error and return `{ sent: false, reason }`. **It must never
     throw into the caller.**
- **Do not** set `publicMetadata.eopdRole`. Personnel invitations carry it; a
  patient invitation must resolve through the ordinary self-signup path.

### Phase 3: Call it after the visit commits

- In `registerWalkInVisit` (`:198`), after the transaction returns at `:269` and
  alongside the existing `triggerSmsDispatch()` at `:270`, call
  `sendPatientInvitation` when `input.invitePatient` is true.
- **After, never inside, the transaction.** A failed invitation must not roll
  back a registered visit (D3). The patient needs the queue number more than the
  login.
- Write a `PATIENT_INVITATION_SENT` audit entry on success, carrying the actor
  and the appointment id. The email address belongs in the audit row only —
  never on the patient record.
- Return `invitationRequested: boolean` from `registerWalkInVisit`, and let
  `staffController.createWalkIn` (`:82`) spread it into the response as it
  already spreads `queueNumber`. Do not return actual success or failure:
  Clerk rejects already registered or invited addresses, so such a flag would
  reveal account existence.
- **The response must not say whether the address already has an account.** That
  would be an enumeration oracle; see design.md Privacy. Audit success,
  rejection, and configuration skip with the actor, appointment, and email in
  the audit row only. An audit failure must not cancel care.

### Phase 4: Tests

Extend `server/tests/integration/staff-flow.test.js`, or add
`walk-in-invitation-flow.test.js` and register it in `server/package.json` and
the root `test` chain. Say which in the report.

Under `NODE_ENV=test`, live Clerk calls are suppressed even if local Clerk keys
exist. A controlled fake sender can exercise accepted and rejected outcomes;
the HTTP response must remain identical while audit rows differ. **Whether
Clerk actually delivers the email is a manual check**, and the report must say
so.

## Tasks and traceability

| Task | Phase | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- |
| T1.1 | 1 | AC1 | integration: a walk-in with no invite fields still registers |
| T1.2 | 1 | AC2 | integration: `invitePatient: false` plus an email sends nothing |
| T1.3 | 1 | — | integration: `invitePatient: true` with no email is a 400 |
| T1.4 | 1 | — | integration: the secretary route rejects the fields |
| T1.5 | 2 | AC3 | code review: no password is set, read or returned anywhere |
| T1.6 | 2, 3 | AC5 | integration: with Clerk unconfigured the visit and queue still succeed; the public result does not disclose the skip |
| T1.7 | 3 | AC2 | integration: the counter record's `User.email` is still the synthetic address after an opt-in |
| T1.8 | 3 | AC6 | integration: no `PatientRecordClaim` row and no `firebaseUid` is created by inviting |
| T1.9 | 3 | — | integration: a `PATIENT_INVITATION_SENT` audit row is written |
| T1.10 | 4 | AC4 | **manual only** — Clerk owns activation; see Verification |

## Tests

- A walk-in without the new fields behaves exactly as before → integration
- Opt-out with an email present sends nothing → integration
- Opt-in without an email is rejected before any side effect → integration
- The secretary route refuses the fields → integration
- With Clerk unconfigured, the visit and queue number are unaffected and the
  skip is audited → integration
- The counter record keeps its synthetic email → integration
- Inviting creates no claim and no identity link → integration

## Out of scope

Everything in the spec's Out of scope list, plus:

- **D6 and AC10-AC13, AC15**: moving record-link review into OPD Patients. Its
  own plan, after `feat/patient-directory-archive` has merged and settled.
- **AC7, AC8, AC9, AC14, AC16**: existing behaviour this plan must not change.
  Covered by the existing record-claim suites, which must keep passing
  untouched. They are not re-proved here.
- **Staff pre-filing a record claim at the counter.** It was considered and is
  not buildable without a schema change: `PatientRecordClaim.claimantUserId` is
  non-nullable with a foreign key to `User`, and no such user exists at
  invitation time. Recorded as a spec Follow-up, not designed.
- **Resending or revoking an invitation.** Not in the spec. If staff need it,
  it is a follow-up.
- **Storing the patient's email anywhere in e-OPD.** See design.md.

## Acceptance

- Spec: **AC2, AC3, AC4, AC5, AC6.** AC4 is Clerk's to satisfy and can only be
  shown manually — see Verification.
  AC1 is owned by Plan 2: whether the offer is presented as optional is a
  property of the form, not the endpoint.
- Technical:
  - No change to `server/prisma/schema.prisma`; no migration.
  - The patient's email appears only in the restricted invitation audit row,
    not in `User`, `Patient`, or another patient/account table. Grep the diff.
  - `authService.js:367-377` is unmodified.
  - A failed or skipped invitation cannot fail a walk-in.
  - No new permission; the route's existing guard stack is unchanged.
  - No file over 500 lines.

## Verification

- Commands: `npm run lint`, `npm run db:validate`, `npm run build`,
  `npm run test`
- Record real output. The last three implementation reports in this repository
  recorded a bare "pass" and `AGENTS.md` asks against it.
- **Manual, and required — no suite can reach it.** With real Clerk keys and
  `NODE_ENV` not `test`: register a walk-in with the opt-in and a real address;
  confirm the email arrives; follow it; confirm Clerk asks for a username, a
  password and consent; complete it; confirm the new account signs in and has
  **no visit history**; confirm the counter record is still listed separately in
  OPD Patients. Then confirm the existing claim flow can still link them.

## Expert skills to apply

- none. `.agents/skills/` holds only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes.

## Risks and stop points

- **The `authService` guard is the safety property of this whole feature.** If
  anything in implementation seems to need that guard relaxed, or needs the real
  email written to a local row, **stop and ask**. That is the account-takeover
  path its comment describes.
- **If `walkInService.js` passes 500 lines**, put the invitation helper in its
  own module rather than letting the file grow.
- **If Clerk's invitation API rejects an address that already has an account**,
  report the failure generically. Do not surface "this address already exists"
  to staff — it discloses whether a person has an account here.
- **Do not touch the record-claim services.** Linking is out of scope for this
  plan, and those files carry the ownership controls D7 protects.
