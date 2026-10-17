---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Walk-in invitation server

- Plan: `plan-1-walk-in-invitation-server.md`
- Part: all phases
- Date: 2026-10-16
- Spec revision: 1

## Summary

The OPD staff walk-in endpoint accepts optional patient invitation fields. It registers the visit and queue first, then asks Clerk to email the patient if the patient opted in. Invitation failure does not undo registration. Doctor secretaries cannot submit invitation fields.

## Files changed

| File | Change |
| --- | --- |
| `server/src/common/validators/walkInSchemas.js` | Accept opt-in, validate email only when opted in, and strip stale email on opt-out. |
| `server/src/common/validators/doctorModuleSchemas.js` | Reject both invitation fields on the secretary route. |
| `server/src/controllers/staffController.js` | Pass a trusted client origin to the service. |
| `server/src/services/staffService.js` | Forward that origin to walk-in registration. |
| `server/src/services/walkInService.js` | Send a Clerk invitation after registration only for unlinked records, audit sent/failed/skipped outcomes, and return only `invitationRequested`. |
| `server/tests/integration/staff-flow.test.js` | Check required email, no-fields and declined registration, linked-patient skip, queue preservation, synthetic counter email, no claim, secretary rejection, indistinguishable success/rejection responses, and audit outcomes. Pre-existing uncommitted test edits were preserved. |

## Deviations from the plan

- The plan assumed `clerkEnv.isConfigured` is false during integration tests. Real local Clerk keys made it true, so the invitation helper also checks `env.NODE_ENV === "test"`. An initial focused test exposed this; the guard prevents further test mail.
- The approved design and plans had contradictory response requirements: report actual delivery while concealing whether an email already belongs to a Clerk account. After independent review identified the leak, the design and both affected plans were corrected to return only `invitationRequested`; actual outcomes are restricted to the audit trail. No spec decision changed.
- An invitation audit write failure is caught and logged generically because the visit has committed. An injected failure test proves it does not change the public result.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm --prefix server run test:staff` | Pass after review fixes; covers HTTP and controlled invitation/audit outcomes. Earlier pre-fix run failed and left test fixtures because its assertion expected Clerk to be unconfigured. |
| `npm run lint` | Pass after review fixes. |
| `npm run db:validate` | Pass after review fixes; Prisma schema valid. |
| `npm run build` | Pass after review fixes; existing large-chunk warning. |
| `npm run test` | Passed once before the final conflict classifier edit. Two later full runs failed in the unrelated payment-QR parallel checkout test (HTTP 500/Prisma at `secretary-payment-qr-flow.test.js:1546`); the reviewer reran payment-QR alone and it passed. Focused staff test passed after all invitation edits. |
| `npm run test:e2e` | Passed after all edits: 33 browser tests. These do not cover the authenticated walk-in form. |
| `git diff --check` on changed server and test files | Pass. |

## Manual checks

- Done: inspected request validation and the staff and secretary code paths.
- Not done: real Clerk delivery, patient activation, and record linking. These need a controlled, authenticated test with a patient-owned address; no such account was used for this report.

## Notes for the reviewer

- The new audit row contains the invitation address; the counter `User.email` remains synthetic. No claim or identity link is created by invitation.
- The public response does not report the invitation outcome. A success/failure flag would expose whether an email already has a Clerk account.
- The first failed focused test may have asked the configured Clerk instance to invite a reserved `example.com` test address before the test-mode guard was added. Delivery was not verified.
- `server/tests/integration/staff-flow.test.js` and `.agents/state/tasks.md` had unrelated uncommitted edits before this work. The new edits were added without discarding them.
- Expert skills: none beyond `sdd-implement`; the local skill index lists only workflow skills.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: Round 1 changes requested; independent Round 2 passed code and automated invitation evidence, with live Clerk verification pending.
- Automated acceptance coverage: validation, opt-out, no-fields, linked skip, controlled success/failure and audit-write failure, queue preservation, synthetic account, and secretary rejection; live Clerk delivery remains manual.
- Escaped defects: unknown.
