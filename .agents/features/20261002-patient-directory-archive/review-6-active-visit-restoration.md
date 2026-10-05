---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: pass
risk: high-risk
---

# Review 6: Active visit restoration

- Plan: `plan-6-active-visit-restoration.md`, approved for spec revision 5.
- Implementation: `impl-6-active-visit-restoration.md`.
- Reviewer: independent reviewer agent; I made no implementation or test changes.
- Verdict: **pass** for Plan 6 and AC10. This does not certify the signed-in UI or Clerk MFA flow.

## Scope and evidence

I read spec r5, the approved plan, implementation report, Plan 5 review, relevant project rules and accepted payment reverification ADR. I inspected the final source and tests and the real Git diff in worktree `PaymentAndAppointmentPoloshing` at `dd8a0f5`. This is a combined dirty worktree, so there is no isolated Plan 6 commit; payment and appointment changes are outside this verdict. The Plan 6 production paths are `appointmentService.js:336-368`, `walkInService.js:220-270`, `appointmentCheckInService.js:65-107`, `doctorModuleService.js:1100-1189,1193-1283,1320-1420`, and `staffService.js:407-538,605-705`.

| Criterion or task | Result | Evidence |
| --- | --- | --- |
| AC10 / D10-D13 | Met | Booking and walk-in restore under the shared User lock before appointment creation; the shared check-in helper restores before active status writes; queue recall and bulk assignment use the same transaction. `restorePatient` writes the restore audit in that transaction (`patientArchiveService.js:247-283`). |
| T6.1 booking and walk-in | Met | `patient-directory-restore-flow.test.js` covers self-booking and return walk-in with one automatic audit; booking has a serialization retry (`appointmentService.js:195-405`). |
| T6.2 check-in and queue | Met | Staff and secretary check-in call the shared helper; bulk locks distinct User ids in sorted order (`doctorModuleService.js:1233-1262`); CALLED/SERVING transitions restore before writing, while terminal-only transitions do not. `patient-directory-active-visit-flow.test.js:57-127` covers bulk assignment and queue recall; `patient-directory-restore-flow.test.js:343-417` covers check-in and failed restore-audit rollback. |
| T6.3 stale snapshot | Met | `patient-directory-active-visit-flow.test.js:129-184` takes a Serializable snapshot before the archive commits and asserts a retry plus one automatic restore audit. |

## Checks

| Check | Result |
| --- | --- |
| `npm --prefix server run test:directory-active` | I ran it: passed, exit 0. The logged forced audit failure was expected and asserted. |
| `npm run lint`, `npm run build`, `npm run db:validate` | I ran each: passed, exit 0. Build warned about a large existing client chunk. |
| `git -c core.autocrlf=false diff --check` on affected tracked files | I ran it: passed. The new active test was read directly. |
| Full `npm run check` | Coordinating agent ran it in this same worktree after my focused checks: exit 0, including the complete server suite and Playwright 8 passed. I did not run the full chain myself. |

No blocker, major, or minor finding in this plan. The active visit test is 496 lines, within the project's 500-line limit. Real signed-in role flows and the Clerk MFA challenge remain unverified in `manual-verification.md`; automated tests bypass reverification under `NODE_ENV=test`.
