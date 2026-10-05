# Design: assisted patient account setup and record-link review

- Feature: `.agents/features/20261002-assisted-patient-account-setup/spec.md`
- Spec revision: 3
- Design revision: 3 (2026-10-05; invitation-email and selected-record eligibility clarified by user)
- Risk lane: high-risk (authentication, patient-record ownership, health-data access)

## Scope of this design

Plans 1-2: OPD staff offer online access during walk-in registration, collect
an email, and request a Clerk invitation. The patient activates it themselves
and gets their own account. Linking that account to the counter record remains
the existing patient-initiated claim plus in-person staff approval.

Plan 3: move the existing staff review interface and possible-duplicate view
under OPD Patients. Keep the claim service, endpoints, permission, strict staff
reverification and persisted claims. The old URL redirects to the Patients
view only after signed-in checks show it is equivalent.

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

> **The invitation address is never written to the counter record's `User` row,
> an audit row, another invitation-time local record, or a log.** It is handed
> to Clerk for the invitation. After patient-owned sign-up, e-OPD's existing
> flow may store the verified email on the patient's separate online `User` row.

Keeping the real address off the counter record preserves the existing guard.
Keeping it out of audit and other invitation-time storage avoids an unnecessary
copy. The later online account is a different record. User clarified this
boundary on 2026-10-05 (spec D9/AC17).

## Ownership and data flow

```
walk-in registration
  ├─ Patient + User (synthetic email, STAFF_REGISTERED, no firebaseUid)   unchanged
  ├─ Appointment + Queue entry                                             unchanged
  └─ if the patient opted in and gave an email:
        clerkClient.invitations.createInvitation({ emailAddress, ... })
        → audit row: actor, appointment, request outcome and safe reason code;
          no address, invitation link or token
```

Then, entirely on the patient's own time:

```
patient opens the emailed link
  → a valid emailed Clerk invitation link proves control of that mailbox;
    an expired link falls back to ordinary sign-up without automatic verification
  → Clerk collects username, password, legal consent
  → first e-OPD sign-in: syncClerkUser finds no counter row for that email
  → ordinary self-signup path creates a fresh User with the verified email;
    the patient's profile remains separate from the counter Patient record
  → the account has NO visit history
```

The counter record and the new account remain **two separate things** until a
claim is approved. That is D5, and it is the existing behaviour, untouched.
For a selected existing patient, the server checks the same claimable-shell
predicate as `patientMatchService.js`: active `STAFF_REGISTERED` patient user,
no `firebaseUid`, and no deletion. A null `firebaseUid` alone is insufficient:
older `SELF_SIGNUP` rows can also have one but cannot receive an approved
record claim. Linked, inactive, deleted or self-signup records still get their
walk-in visit when the existing visit rules allow it, but no new invitation is
requested (D1 and D3). The staff search and duplicate-candidate payloads must
carry a derived `isInvitationEligible` boolean for the UI. The server must
recheck the predicate when registering the visit; UI state cannot authorize it.

## Record-link review location (Plan 3)

`StaffPatientsPage` owns a directory/links view switch and reads
`?view=links` for old deep links. It reuses the existing
`StaffRecordClaimsPage` UI in the links view. That component continues calling
the same protected `/staff/record-claims` and `/staff/duplicate-flags` APIs;
moving a React component does not change the server's review authority.
Approval and rejection continue to require `PATIENT_RECORD_CLAIM_REVIEW` and
strict staff reverification. A staff member without that permission keeps
ordinary Patients directory access but cannot fetch or decide claims.

The claimant's submitted name, contact and birth date are snapshots from claim
submission. The account email displayed beside them is the current verified
online account email, not a frozen request field. The old
`/staff/record-claims` page redirects to `/staff/patients?view=links` only after
pending requests and possible duplicates are verified in Patients. No claim
rows move, no migration runs, and a code revert restores the old navigation.

## Contracts

### Request

`POST /staff/walk-ins` gains two optional fields on the existing body:

| Field | Type | Meaning |
| --- | --- | --- |
| `invitePatient` | `boolean`, default `false` | the patient opted in |
| `inviteEmail` | email string, max 255 | only read when `invitePatient` is true |

Validated only in the OPD staff schema in
`server/src/common/validators/staffSchemas.js`, with a refinement rejecting
opt-in without an address. Do not add the fields to the shared visit base.
The doctor-secretary schema explicitly rejects both fields rather than silently
stripping them: changing doctor-secretary authority is out of scope for D1.

### Response

The existing `{ appointmentId, queueNumber }` gains `invitationSent: boolean`
and, when false after an attempt, a safe `invitationError` code. `true` means
Clerk accepted creation of the invitation; it does not prove inbox delivery.
Never return Clerk's raw error text or whether an address already has an account.

### Failure is never fatal

An invitation failure must not roll back the visit. The patient is standing at
the counter and needs a queue number more than they need a login. So the
invitation is attempted **after** the visit transaction commits, and its failure
is reported, not thrown. The response waits for the Clerk request, so a slow
Clerk call can delay the staff-facing queue confirmation even though the visit
and queue are already saved. The implementation must bound this wait and report
an uncertain outcome honestly; it must not retry automatically after a timeout.

### Clerk not configured

`clerkEnv.isConfigured` (`server/src/config/env.js:170`) is false in development
without keys and in `NODE_ENV=test`. When it is false the invitation is skipped
and reported as not sent, exactly as `createManagedUser` already handles it.
This is what lets the integration suite run the opt-in path without calling
Clerk.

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
an existing patient; it is an ordinary Clerk invitation. Clerk rejects an
existing or already-invited address by default, but the staff response must not
identify that case — it would be an enumeration oracle. Audit only the actor,
appointment, request outcome and a safe reason category; never persist the
invitation address, raw Clerk error, link or token.

**Rollback.** No schema change and no migration, so a revert is a code revert.
Invitations already sent remain valid in Clerk and resolve to ordinary
self-signup accounts, which is the same end state as a patient signing up
unaided.

## Non-functional evidence

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | No staff-known credential; no server-side email verification; no automatic record binding; the `authService` guard stays unreachable | AC3, AC5, AC6; integration tests for declined, failed and already-in-use paths, plus pre-link patient-route denial across visits, queue, payments, documents and notifications |
| Privacy | No invitation address in local invitation records or logs; the response must not disclose whether an address already has an account | AC17; audit and controller review |
| Accessibility | The opt-in is a labelled checkbox; the email field appears only when it is checked and is then required, with the reason in text not colour | Manual keyboard pass |
| Performance | The database commits before the Clerk call, but the response waits for a bounded result; measure the staff-facing delay | AC2, AC5 |
| Observability | `PATIENT_INVITATION_ATTEMPT` audit outcome on accepted and failed requests, with no address or token; audit failure must not undo a committed visit | AC3, AC5, AC17 |
| Rollback | Code revert; no migration | above |

## Alternatives rejected

- **Backend `clerkClient.users.createUser()`** with a staff-set password:
  rejected by D2, and Clerk marks supplied emails verified by default, so it
  would prove nothing about mailbox control.
- **Writing the real email onto the counter record's `User`**: makes the
  `authService` guard reachable, and `User.email` is unique so it would also
  collide with any existing account on that address.
- **Writing the invitation address into audit or logs**: creates an avoidable
  local copy and contradicts D9; the actor, visit and safe outcome are enough
  to trace the attempt.
- **Pre-filing a record claim at the counter**: `PatientRecordClaim.claimantUserId`
  is non-nullable with a foreign key to `User`, and at invitation time no such
  user exists. It needs a schema change or a new table, so it is a spec
  question, recorded in Follow-ups rather than designed here.
- **Rolling back the visit when an invitation fails**: care must not depend on
  the portal (D3).

Clerk API and invitation behavior checked against the official
[invitation API](https://clerk.com/docs/reference/backend/invitations/create-invitation)
and [invitation guide](https://clerk.com/docs/guides/users/inviting) on
2026-10-05. The configured development instance still needs a live acceptance
test for username, password and consent.
