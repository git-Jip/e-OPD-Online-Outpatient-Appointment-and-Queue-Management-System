---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: planned
risk: high-risk
---
# Plan 5: production identities and record access

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D4, D5, D8
- Spec revision: 1
- Depends on: Plans 3 and 4; existing staging-access-reliability auth work reviewed and integrated
- Estimate: two slices under 400 lines each; split between personnel identity provisioning and patient record connection.

## Goal
Use a separate claimed production Clerk instance. New patients may register publicly. Existing patient history remains inaccessible until the documented staff-verified connection; personnel identities are provisioned and checked against the hospital roster.

## Evidence
- `server/scripts/migrate-users-to-clerk.js:43`: old migration selects only users without firebaseUid and with password hashes.
- `server/scripts/migrate-users-to-clerk.js:111`: it may mark email verified during migration; it is not safe as the production transfer path.
- `server/src/services/authService.js:358`: counter-created records cannot bind by matching email.
- `server/src/services/patientAccountConnectionService.js:100`: patient connection requires active, verified claimant, staff permission, and a claimable shell.
- `docs/proposed-project.md:294`: production Clerk application and keys are mandatory.

## Phases
1. Resolve and independently review the separate staging-auth changes before editing shared auth files. Extend design.md with identity/roster mapping, ambiguous-email handling, personnel MFA, patient shell transformation, and revocation/rollback.
2. Keep imported historical patient records as unlinked, claimable shells with non-deliverable synthetic emails, where the hospital approved that mapping. Never set emailVerifiedAt merely because an old record has an email.
3. Provision production personnel identities through administrator-controlled invitation and verified roster mapping; do not copy development Clerk IDs or credentials.
4. Verify patient public registration, consent, staff ID check for old records, ownership transfer, role/MFA boundaries, and rejection of email-only or invitation-only access.

## Tasks and traceability
| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T5.1 | T3.2 | production identity preparation | AC6 | New-instance identity mapping, no dev IDs |
| T5.2 | T5.1 | patient connection boundary | AC7 | Ownership and negative-access integration tests |
| T5.3 | T5.2 | public signup and personnel access | AC8 | Browser and protected API checks |

## Out of scope
No development Clerk ID reuse, email-only record linking, local password runtime, demo identities, live payments/SMS, or public launch before Plan 6. All spec exclusions apply.

## Acceptance and verification
- Spec: AC6, AC7, AC8.
- Technical: no account can see historical records before verified connection; personnel MFA remains required; no credential or PHI in logs.
- Run auth, account-connection, and registration tests on a disposable local database; `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`; manual five-role access checks against controlled accounts.
- Expert skills: migration (identity preservation); surgical-patch (narrow auth behavior changes).
- Stop if staging auth ownership is unresolved or any historical record becomes visible from email alone.
