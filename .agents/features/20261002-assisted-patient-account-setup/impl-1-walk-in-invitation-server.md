---
artifact: implementation
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Walk-in invitation, server side

- Plan: `plan-1-walk-in-invitation-server.md` revision 3
- Part: all four phases
- Date: 2026-10-06
- Branch: `walkinPatientAccountCreation`
- Spec revision: 3

## Summary

OPD staff can opt into an invitation on walk-in registration for a new patient
or an active claimable counter shell. The visit and queue commit first; a
Clerk invitation is then requested with a trusted signup return URL. The
invitation address is not copied into a counter record, audit row, response or
log. Secretary requests reject the invitation fields. The existing patient
record remains separate until the established staff-approved claim flow runs.

## Files changed

| File | Change |
| --- | --- |
| `server/src/common/validators/staffSchemas.js` | Staff-only opt-in/email validation. |
| `server/src/common/validators/doctorModuleSchemas.js` | Explicit rejection of invitation fields on the secretary route. |
| `server/src/controllers/staffController.js` | Pass a trusted client origin from the request. |
| `server/src/services/staffService.js` | Expose a derived invitation-eligibility flag in staff search and forward origin. |
| `server/src/services/walkInService.js` | Add duplicate-candidate eligibility, recheck selected record in the transaction, invite after commit, preserve queue response on audit failure. |
| `server/src/services/patientInvitationService.js` | Shared claimable-shell check, safe Clerk request, five-second staff wait, safe outcome audit. |
| `server/tests/integration/walk-in-invitation-flow.test.js` | New focused route and fake-Clerk checks. |
| `server/tests/integration/patient-record-claim-flow.test.js` | Prove counter visits, queue, payments, documents and notifications remain inaccessible before and during a claim. |
| `server/package.json`, `package.json` | Register the focused test in the server and root chains. |

## Deviations and constraints

- The plan assumed `clerkEnv.isConfigured` becomes false in `NODE_ENV=test`.
  The current implementation does not enforce that. The sender now explicitly
  blocks real Clerk calls in test mode while allowing an injected fake for
  outcome tests. No real invitation was sent by tests.
- The diff exceeded the plan's approximate 400-line split point because the
  isolated integration fixture and five pre-link data classes need setup and
  cleanup. The full server plan is kept together for one independent review;
  no UI or record-claim service changes were added.
- `staffService.js` was already 924 lines before this plan. The required search
  flag adds a few lines to it; the new invitation logic is in a separate file
  and `walkInService.js` remains below 500 lines.
- No Prisma schema, persisted field, role, permission, status or migration was
  changed. The new audit action uses the existing free-text audit field.
- Expert skills: none. The skill index and folder scan found only SDD workflow
  skills and `document-module`, which does not apply to this server plan.

## Checks actually run

| Command or check | Result |
| --- | --- |
| `npm run lint` | Pass, final run after code and test edits. |
| `npm run build` | Pass; existing large-chunk warning. Run before the final server-only edits; no client files changed. |
| `npm run db:validate` | Pass against a placeholder local URL; validation made no connection. No schema changes followed. |
| `npm --prefix server run test:walk-in-invitation` | Pass on a migrated disposable local database after final edits. Covers validation, opt-out, claimable and ineligible paths, payload, safe errors/audit and timeout. |
| `npm --prefix server run test:record-claim` | Pass on a migrated disposable local database. Includes pre-link denial for all five data classes. |
| `test:secretary-walk-in`, `test:staff`, `test:directory-access` | Pass on a migrated disposable local database. |
| `npm run test` | **Fail** at `test:patient`: after PayMongo checkout returned 503 without gateway configuration, the next onsite payment action returned 409, “An online payment change is in progress.” Earlier unit, auth, realtime and record-claim suites passed. Later suites were not reached by the chain. |
| Baseline `npm --prefix server run test:patient` at unchanged `edb00ba` | **Same failure**, same 503 then 409 at `patient-flow.test.js:969`, on a separate migrated disposable local database. This failure predates this feature. |
| `git diff --check` | Exit 0; Git printed line-ending normalization notices only. |
| `scripts/sdd-doctor.ps1 -Path . -Feature 20261002-assisted-patient-account-setup` | Exit 1: 0 feature warnings, 2 pre-existing repository failures (`project.md` template placeholder and missing `document-module` skill mirror). |

All integration databases created for this work were local, disposable and
dropped after their runs. No non-local database was touched.

## Manual checks

- Done: inspected the new response and audit from integration requests; no
  invitation address was present. Confirmed that test mode made no Clerk call.
- Not done: real inbox delivery, patient-owned activation, username/password,
  legal consent and live pre-link UI check. Plan 2 owns those checks with a
  configured development Clerk instance.
- Not done: browser E2E. This plan changes only server behavior, and the
  feature worktree has no Clerk configuration for a signed-in browser run.

## Notes for the reviewer

- `invitationSent: true` means Clerk accepted invitation creation, not inbox
  delivery. `outcome-unknown` means the five-second staff wait expired while
  the underlying request may still finish; no automatic retry runs.
- Check the real diff for email persistence, account enumeration, selected
  legacy `SELF_SIGNUP`/null-Clerk-ID records, audit failure after commit, and
  pre-link access across patient routes.
- The detached temporary baseline worktree at
  `C:/Users/JeffPogi/.codex/worktrees/walkin-phase1-baseline-20261006/e-OPD`
  remains. Automatic command review rejected removal of its dependency
  junctions; no further destructive cleanup was attempted. Its test database
  was dropped. This worktree does not contain feature changes.
- The unrelated untracked patient-question feature was not touched. No commit
  or push was made.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: AC2, AC3, AC5, AC6 and AC17 have targeted
  server evidence; live invitation delivery and activation remain for Plan 2.
- Escaped defects: unknown before independent review.
