---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 3
status: stale
risk: high-risk
---

# Plan 1: Walk-in invitation, server side

> **Historical completed plan:** independently reviewed and committed as
> `8b947ba` against spec revision 3. Its invitation behavior remains part of
> revision 4, but this older plan is no longer an implementation authorization.

- Feature: `.agents/features/20261002-assisted-patient-account-setup/spec.md`
- Design: `.agents/features/20261002-assisted-patient-account-setup/design.md`
- Implements decisions: D1, D2, D3, D4 (preserved), D5 (preserved), D9
- Spec revision: 3
- Depends on: `20261002-patient-directory-archive` in `origin/main`; see "Sequencing".
- Status: stale
- Approval: user approved revision 3 on 2026-10-05, including the clarified
  invitation-email boundary, selected-record eligibility and access proof.
- Estimate: about 260 lines of diff; split point: after phase 3, deferring the
  integration tests if the diff passes 400

## Goal

`POST /staff/walk-ins` accepts an optional opt-in and email for a new or selected
existing *claimable counter-created* patient. When eligible and Clerk is configured, the server
requests a Clerk invitation after the visit is registered and reports whether
Clerk accepted it. The hospital record, visit and queue number are unaffected
by invitation failure. The invitation address is not persisted by e-OPD;
ordinary patient-owned sign-up may later store the verified email on a separate
online account (D9).

## Sequencing

The archive feature is in `origin/main` as of 2026-10-05. This server plan
does not change the Patients surface, so its 39 unrecorded protected-UI and
MFA checks are a gate for Plan 3, not for this isolated server slice. Do not
start implementation until this revised plan is approved. A development Clerk
instance is needed for Plan 2's live activation check, not for Plan 1's
mocked and unconfigured-path tests.

## Evidence (checked in the repository)

- `server/src/services/walkInService.js:85`: `createWalkInPatient` creates the
  counter record; `:123` sets the synthetic `walkin.<uuid>@local.eopd` address
  and `:129` sets `accountOrigin: "STAFF_REGISTERED"`.
- `server/src/services/walkInService.js:198`: `registerWalkInVisit({ doctorId,
  actorUserId, auditAction, input })` is the single entry point for both staff
  and secretary walk-ins. Its transaction ends at `:276`; `triggerSmsDispatch()`
  runs at `:277`; the audit row is written at `:279-288`; it returns
  `{ appointmentId, queueNumber }` at `:290-293`. The existing-patient lookup
  at `:221-225` does not yet check whether that record has an online identity.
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
- `server/src/controllers/staffController.js:82-90` calls
  `server/src/services/staffService.js:369-377` (`registerWalkIn`), which then
  calls `registerWalkInVisit`. Thread the trusted client origin through both
  calls; the doctor-secretary service must not gain invitation authority.
- `server/src/services/walkInService.js:81` and
  `server/src/services/staffService.js:307-308`: staff search results expose
  linked-account status; duplicate candidates do too. Neither is enough for
  eligibility because a legacy `SELF_SIGNUP` user may have no `firebaseUid`.
  Derive a separate `isInvitationEligible` flag for both payloads.
- `server/src/services/patientMatchService.js:20-29` defines
  `CLAIMABLE_SHELL_USER`: `STAFF_REGISTERED`, null `firebaseUid`, active,
  not deleted, patient role. Claim approval enforces the same core predicate in
  `patientRecordClaimService.js:434-443`.
- `server/src/config/env.js:170`: `clerkEnv.isConfigured`, false without real
  keys and in `NODE_ENV=test`.
- `server/src/services/auditService.js:4,12`: `requestAuditContext(req)` and
  `writeAuditTrail`; `AuditTrail.action` is a free `VarChar(100)`
  (`server/prisma/schema.prisma:892`), so a new action needs no migration.
- Official Clerk [invitation API](https://clerk.com/docs/reference/backend/invitations/create-invitation)
  confirms these parameters, rejects existing users or invitations by default,
  and has a 100-request/hour application limit. The
  [invitation guide](https://clerk.com/docs/guides/users/inviting) says a valid
  emailed link automatically verifies its invited address; an expired link
  returns to ordinary sign-up without that automatic verification.
- `server/tests/integration/secretary-walk-in-flow.test.js` and
  `staff-flow.test.js`: the existing walk-in suites.

## Phases

### Phase 1: Accept the fields

- Add only to `walkInRegistrationSchema` for OPD staff
  (`staffSchemas.js:15`), not the shared base inherited by secretaries:
  - `invitePatient: z.boolean().optional().default(false)`
  - `inviteEmail: z.string().trim().email().max(255).optional().or(z.literal(""))`
- Add a staff-specific refinement: if `invitePatient` is true, `inviteEmail`
  must be a non-empty valid address. Message in the style of the existing
  refinements. The shared `withWalkInRefinements` continues to validate both
  routes' existing visit fields.
- **The doctor-secretary route must reject both fields.** Spec Out of scope:
  changing doctor-secretary authority to invite patients is not part of D1.
  Extend its schema with forbidden optional fields (for example
  `z.never().optional()` for each), because a normal Zod object would otherwise
  silently strip unknown keys. Test explicit true, false and email inputs.
- Keep validation on the staff route and enforce eligibility server-side for a
  selected existing record: invite only if its user satisfies the
  `CLAIMABLE_SHELL_USER` predicate. A linked, inactive, deleted or legacy
  `SELF_SIGNUP` record with null `firebaseUid` still receives its visit when
  existing visit rules permit, but no invitation. New counter records are
  eligible. Recheck after selecting the patient within the transaction; do
  not trust the staff search result or the browser.
- Add derived `isInvitationEligible` to the ordinary staff patient-search
  result and duplicate-candidate result so Plan 2 can hide the opt-in for
  ineligible selected records. Do not expose the invitation email in search.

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
  3. catch every error and return a safe outcome code such as `unavailable`;
     never return Clerk's raw error or distinguish an existing account from an
     already-pending invitation. **It must never throw into the caller.**
- **Do not** set `publicMetadata.eopdRole`. Personnel invitations carry it; a
  patient invitation must resolve through the ordinary self-signup path.
- `sent: true` means Clerk accepted invitation creation and email sending was
  requested; actual inbox delivery is verified only in the live manual check.

### Phase 3: Call it after the visit commits

- In `registerWalkInVisit` (`:198`), after the transaction returns at `:276` and
  alongside the existing `triggerSmsDispatch()` at `:277`, call
  `sendPatientInvitation` when `input.invitePatient` is true.
- **After, never inside, the transaction.** A failed invitation must not roll
  back a registered visit (D3). The patient needs the queue number more than the
  login.
- Pass a trusted `clientOrigin` from `staffController.createWalkIn`, obtained
  with `resolveClientOrigin(req)`, through `staffService.registerWalkIn` and
  `registerWalkInVisit` to the helper.
  Do not derive an email redirect from an arbitrary request header.
- Write a `PATIENT_INVITATION_ATTEMPT` audit entry for accepted, failed or
  ineligible attempts. Record actor, appointment id, outcome and a safe reason
  code only. Never write the address, invitation URL/token or raw Clerk error
  to an audit row or log. An audit-write failure after the visit commits must
  not turn the completed visit into a failed registration response.
- Return `invitationSent` and, when an attempt failed, `invitationError` from
  `registerWalkInVisit`, and let `staffController.createWalkIn` (`:82`) spread
  them into the response as it already spreads `queueNumber`.
- **The response must not say whether the address already has an account.** That
  would be an enumeration oracle; see design.md Privacy.
- The Clerk request is outside the transaction but still delays the HTTP
  response. Cap the staff-facing wait at five seconds. If the request remains
  unsettled, return a generic `outcome-unknown` status without automatic retry;
  the underlying request may still finish. Audit that uncertainty without
  logging the address or token. Test this slow-response case with a fake Clerk
  request. Never claim confirmed inbox delivery.

### Phase 4: Tests

Extend `server/tests/integration/staff-flow.test.js`, or add
`walk-in-invitation-flow.test.js` and register it in `server/package.json` and
the root `test` chain. Say which in the report.

Under `NODE_ENV=test`, `clerkEnv.isConfigured` is false, so a real Clerk call
cannot prove delivery. The integration suite must prove validation, both new
and selected existing claimable paths, linked and legacy-self-signup/null-ID
ineligibility, visit and queue non-interference, and no address persistence.
For AC6, create a separate activated online patient account in the test
harness, leave the counter record unlinked, and assert that counter appointment,
queue, posted payment, medical-request/document and notification fixtures are
not exposed through that account's patient APIs before and during a pending
claim. A bare account may receive a profile-gate 403 for patient data routes;
notification list must not contain the counter notification, and direct document
access by ID must fail. Include a same-email or matching-demographics case so
the absence of an ownership link is tested rather than assumed. A mocked Clerk
transport or narrow injected helper must also prove accepted, failed and
slow-request audit outcomes without making a network call. **Actual inbox
delivery and activation are manual checks** after Plan 2, and the report must
say so.

## Tasks and traceability

| Task | Phase | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- |
| T1.1 | 1 | — | integration: a walk-in with no invite fields still registers |
| T1.2 | 1 | AC2 | integration: `invitePatient: false` plus an email sends nothing |
| T1.3 | 1 | — | integration: `invitePatient: true` with no email is a 400 |
| T1.4 | 1 | — | integration: the secretary route rejects the fields |
| T1.5 | 2 | AC3 | code review: no password is set, read or returned anywhere |
| T1.6 | 2, 3 | AC5 | integration: with Clerk unconfigured the visit and queue still succeed and `invitationSent` is false |
| T1.7 | 3 | AC2 | integration: the counter record's `User.email` is still the synthetic address after an opt-in |
| T1.8 | 3, 4 | AC6 | integration: invitation creates no claim or identity link; activated separate account before/during pending claim cannot read counter visits, queue, payments, medical requests/documents or notifications, including direct document-ID access |
| T1.9 | 3, 4 | AC17 | mocked accepted, failed and slow requests produce a `PATIENT_INVITATION_ATTEMPT` audit row with actor, appointment and safe outcome only; no address, link or token is persisted or logged |
| T1.10 | 1, 3 | AC2, AC5 | selected active claimable counter shell can be invited; linked and legacy `SELF_SIGNUP`/null-ID records still get a permitted visit but no invitation |
| T1.11 | 3, 4 | AC5 | mocked Clerk errors for existing or pending address use one generic response; a slow request returns `outcome-unknown` within five seconds and never triggers automatic retry |
| T1.12 | 3 | AC3 | invitation redirect uses a trusted origin supplied by the staff controller |

## Tests

- A walk-in without the new fields behaves exactly as before → integration
- Opt-out with an email present sends nothing → integration
- Opt-in without an email is rejected before any side effect → integration
- The secretary route refuses the fields → integration
- With Clerk unconfigured, the visit, queue number and existing walk-in audit still succeed →
  integration
- The counter record keeps its synthetic email → integration
- Inviting creates no claim and no identity link → integration
- Activated separate account cannot read counter visits, queue, posted payments,
  medical requests/documents or notifications before claim approval, including
  a pending-claim state and direct document access → integration
- Selected existing claimable counter shell is eligible; linked and legacy
  `SELF_SIGNUP`/null-ID records are not, and permitted visits still succeed →
  integration
- Accepted, failed and slow Clerk responses are simulated to check safe audit
  outcomes, generic staff responses and the five-second bound → focused test
- Invitation email is absent from the counter record, audit fields and logs;
  the later patient-owned online account may store its verified email → review

## Out of scope

Everything in the spec's Out of scope list, plus:

- **D6-D8**: record-link review, existing claim protections and
  the move into OPD Patients belong to Plan 3. This plan must not change the
  record-claim services; existing suites must still pass.
- Live patient activation is owned by Plan 2's final manual check.
- **Staff pre-filing a record claim at the counter.** It was considered and is
  not buildable without a schema change: `PatientRecordClaim.claimantUserId` is
  non-nullable with a foreign key to `User`, and no such user exists at
  invitation time. Recorded as a spec Follow-up, not designed.
- **Resending or revoking an invitation.** Not in the spec. If staff need it,
  it is a follow-up.
- **Storing the invitation address on the counter record, in audit, or in
  another invitation-time local record or log.** Normal patient-owned sign-up
  later stores the verified email on the separate online account (D9).

## Acceptance

- Spec: AC2, AC3, AC5, AC6, AC17
  Plan 1 may be independently reviewed on server evidence, but the invitation
  feature cannot be called complete before the later live activation check.
- Technical:
  - No change to `server/prisma/schema.prisma`; no migration.
  - The invitation address appears in no counter, audit or invitation-time
    local table or log. Normal online sign-up remains unchanged.
  - `authService.js:367-377` is unmodified.
  - A failed or skipped invitation cannot fail a walk-in.
  - No new permission; the route's existing guard stack is unchanged.
  - No file over 500 lines.

## Verification

- Commands: `npm run lint`, `npm run db:validate`, `npm run build`,
  `npm run test`
- Record real output. The last three implementation reports in this repository
  recorded a bare "pass" and `AGENTS.md` asks against it.
- **Manual after Plan 2, and required for feature completion.** With real
  development Clerk keys and `NODE_ENV` not `test`: register an opted-in walk-in
  using an address the tester controls; confirm the valid link arrives and
  leads to patient-owned username, password and consent; confirm the new
  account has **no counter visit history** until the existing claim is approved
  in person. The Plan 1 review records this as pending, not as a pass.

## Expert skills to apply

- none. `.agents/skills/` holds only the `sdd-*` workflow skills, which
  `.agents/rules/skill-discovery.md` step 3 excludes.

## Risks and stop points

- **The `authService` guard is the safety property of this whole feature.** If
  anything in implementation seems to need that guard relaxed, or needs the
  invitation address on the counter record or in invitation-time persistence,
  **stop and ask**. The separate online account may store its verified email.
- **If `walkInService.js` passes 500 lines**, put the invitation helper in its
  own module rather than letting the file grow.
- **If Clerk's invitation API rejects an address that already has an account**,
  report the failure generically. Do not surface "this address already exists"
  to staff — it discloses whether a person has an account here.
- **Do not touch the record-claim services.** Linking is out of scope for this
  plan, and those files carry the ownership controls D7 protects.
