# Design: assisted patient account setup (invitation half)

- Feature: `.agents/features/20261002-assisted-patient-account-setup/spec.md`
- Spec revision: 1
- Risk lane: high-risk (authentication, patient-record ownership, health-data access)

## Scope of this design

The **invitation half only**: OPD staff offer online access during walk-in
registration, collect an email, and Clerk sends the patient an invitation. The
patient activates it themselves and gets their own account.

Linking that account to the counter record is **unchanged** — the existing
patient-initiated claim plus in-person staff approval. D6 (moving record-link
review into OPD Patients) is not designed here.

## The constraint everything else follows from

`server/src/services/authService.js:367-377` refuses to link a Clerk identity to
a `STAFF_REGISTERED` user that has no `firebaseUid`. Its own comment says why:

> "It cannot fire today, because a shell's email is a synthetic placeholder
> nobody can register -- but the sign-up flow falls back to sign-in on 'already
> has an account', and sign-in links whatever it finds. Anyone who later records
> a real email at the counter would turn that fallback into silent account
> takeover, with no audit entry and no review."

**This feature is the scenario that comment anticipates.** A walk-in record is
created with a synthetic `walkin.<uuid>@local.eopd` address
(`server/src/services/walkInService.js:123`) and `accountOrigin:
"STAFF_REGISTERED"` (`:129`), and `User.email` is `@unique`
(`server/prisma/schema.prisma`, `model User`).

So the rule this design is built on:

> **The patient's real email address is never written to a patient or account
> row.** It is handed to Clerk for the invitation and retained only in the
> restricted invitation audit entry.

That keeps the guard unreachable rather than relaxing it, and it is what makes
the rest of the feature safe. User decision, 2026-10-03.

## Ownership and data flow

```
walk-in registration
  ├─ Patient + User (synthetic email, STAFF_REGISTERED, no firebaseUid)   unchanged
  ├─ Appointment + Queue entry                                             unchanged
  └─ if the patient opted in and gave an email:
        clerkClient.invitations.createInvitation({ emailAddress, ... })
        → audit row: the invitation was sent, to whom it was addressed is
          recorded in the audit entry only, not on the patient record
```

Then, entirely on the patient's own time:

```
patient opens the emailed link
  → Clerk verifies they control the mailbox
  → Clerk collects username, password, legal consent
  → first sign-in: syncClerkUser finds no local row for that email
  → ordinary self-signup path creates a fresh User + Patient
  → the account has NO visit history
```

The counter record and the new account remain **two separate things** until a
claim is approved. That is D5, and it is the existing behaviour, untouched.

## Contracts

### Request

`POST /staff/walk-ins` gains two optional fields on the existing body:

| Field | Type | Meaning |
| --- | --- | --- |
| `invitePatient` | `boolean`, default `false` | the patient opted in |
| `inviteEmail` | email string, max 255 | only read when `invitePatient` is true |

Validated in `server/src/common/validators/walkInSchemas.js:43`
(`walkInVisitBaseSchema`), so both the staff and secretary routes inherit the
shape. A refinement rejects `invitePatient: true` with no `inviteEmail`.

The doctor-secretary walk-in route inherits the fields but **must reject them**:
spec Out of scope says changing doctor-secretary authority to invite patients is
not part of D1.

### Response

The existing `{ appointmentId, queueNumber }` gains
`invitationRequested: boolean`. It reports only that staff requested an
invitation, not whether Clerk accepted the address or delivered mail. A
delivery result would reveal whether an address already has an account because
Clerk can reject existing addresses. Actual outcomes are retained in the
restricted audit trail.

### Failure is never fatal

An invitation failure must not roll back the visit. The patient is standing at
the counter and needs a queue number more than they need a login. So the
invitation is attempted **after** the visit transaction commits, and its failure
is audited, not thrown. This mirrors `triggerSmsDispatch()`
(`walkInService.js:270`), which is already fire-and-forget for the same reason.

### Clerk not configured

Without configured Clerk keys, the invitation is skipped and the outcome is
audited. The public response remains `invitationRequested: true` for an
opted-in request. Tests suppress live Clerk calls even when local keys exist.

## Failure, security, and rollback

**Security.** The route keeps its existing stack: `authenticate`,
`authorizeRoles("OPD_STAFF")`, `authorizePermission("OPD_OPERATIONS_ACCESS")`
(`server/src/routes/staffRoutes.js:30-34,53`). No new permission: inviting is
part of walk-in registration, which OPD staff already own. No reverification is
added — registering a walk-in does not have one today, and sending an invitation
to an address the patient just gave in person is not a step up in privilege.

**Staff never learn a credential.** Staff supply an address and nothing else.
Clerk owns the activation; e-OPD never sees, sets or stores a patient password.
That is D2, and it is why this is an invitation rather than a backend
`createUser` call — Clerk's backend user creation marks supplied emails verified
by default, which would be proof of nothing (spec Problem, last bullet).

**Privacy.** The invitation reveals nothing about whether the address belongs to
an existing patient; it is an ordinary Clerk invitation. Nothing in the response
tells staff whether the address already has an account — that would be an
enumeration oracle. The audit trail records the attempted address and actual
outcome; the address lives in the audit row only.

**Rollback.** No schema change and no migration, so a revert is a code revert.
Invitations already sent remain valid in Clerk and resolve to ordinary
self-signup accounts, which is the same end state as a patient signing up
unaided.

## Non-functional evidence

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | No staff-known credential; no server-side email verification; no automatic record binding; the `authService` guard stays unreachable | AC3, AC5, AC6; integration tests for the declined, failed and already-in-use paths |
| Privacy | The response must not disclose whether an address already has an account | Review of the controller's response shape |
| Accessibility | The opt-in is a labelled checkbox; the email field appears only when it is checked and is then required, with the reason in text not colour | Manual keyboard pass |
| Performance | One network call to Clerk, after the transaction commits, off the critical path of issuing a queue number | AC2 |
| Observability | Attributable invitation audit entries record success, failure, or a configuration skip without any token; the public response does not reveal delivery outcome | AC3, AC5 |
| Rollback | Code revert; no migration | above |

## Alternatives rejected

- **Backend `clerkClient.users.createUser()`** with a staff-set password:
  rejected by D2, and Clerk marks supplied emails verified by default, so it
  would prove nothing about mailbox control.
- **Writing the real email onto the counter record's `User`**: makes the
  `authService` guard reachable, and `User.email` is unique so it would also
  collide with any existing account on that address.
- **Pre-filing a record claim at the counter**: `PatientRecordClaim.claimantUserId`
  is non-nullable with a foreign key to `User`, and at invitation time no such
  user exists. It needs a schema change or a new table, so it is a spec
  question, recorded in Follow-ups rather than designed here.
- **Rolling back the visit when an invitation fails**: care must not depend on
  the portal (D3).
