---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: pass
risk: high-risk
---

# Review 5: Archive transaction, audit, and secretary scope

- Plan: `plan-5-archive-transaction-and-scope.md` (approved for spec revision 5)
- Implementation report: `impl-5-archive-transaction-and-scope.md`
- Reviewer: independent reviewer agent; I did not implement this plan
- Baseline: `HEAD` is `f53709b`. The application is mostly staged as new files, with further unstaged changes; `patientArchiveService.js`, the new suite, and feature artifacts are untracked. There is no committed application baseline from which Plan 5 alone can be reconstructed. I inspected `git status`, the index-to-worktree diff, the staged additions, and the complete untracked target files. Unrelated dirty work is not attributed to this plan.
- Diff scope reviewed: `server/src/services/patientArchiveService.js`, `server/src/controllers/doctorModuleController.js`, `server/src/services/adminService.js`, `server/tests/integration/patient-directory-atomicity-flow.test.js`, `package.json`, `server/package.json`, and the revision-5 design and plan.
- Expert skills: none matched. `.agents/skills/INDEX.md` and the folder scan contain only workflow skills.

## Round 1 (2026-10-03)

- Scope reviewed: all of Plan 5.
- Verdict: **changes-requested**. The code paths and complete check chain passed, but the plan's explicit successful-archive preservation proof is missing.

### Checks run by this reviewer

| Command | Result |
| --- | --- |
| `npm run check` in sandbox | Failed in `test:auth` with Prisma `EACCES` at fixture cleanup (`auth-flow.test.js:443`); sandbox could not access the configured local test database. Lint, build, schema validation, and three unit suites had passed before this access failure. |
| `npm run check` with approved local database access | **Passed, exit 0**: lint, build, valid Prisma schema, complete server test chain including all four archive suites and administrator suites, and Playwright **8 passed**. Build warned about the existing 974.96 kB chunk; Clerk logged intermittent remote `Failed to fetch` console errors, but all browser smoke tests passed. |
| `git -c core.autocrlf=false diff --check -- server/src/services/adminService.js server/src/controllers/doctorModuleController.js server/package.json package.json` | Passed. The untracked archive service and new suite were read directly; neither exceeds the 500-line file limit (284 and 263 lines). |

### Acceptance and traceability

| Criterion | Result | Evidence or limit |
| --- | --- | --- |
| AC1 / D2, revalidated | **Not fully proved** | The archive uses `UPDATE "User" SET "id" = "id"` (`patientArchiveService.js:140`) and changes no named account field in source. The successful-archive test only compares `User.status`, `deletedAt`, and counts of appointments, queues, and bills (`patient-directory-archive-flow.test.js:139-190`). It does not compare every committed account, patient, appointment, queue, or payment value, especially `User.updatedAt`. The new full-User comparison (`patient-directory-atomicity-flow.test.js:81-102`) happens only after the archive transaction fails and rolls back. F1. |
| AC12 | Met for this part | Patient archive and manual restore write through the transaction (`patientArchiveService.js:220-228,270-279`); successful audit payload and automatic flag have assertions in the existing archive/restore suites. |
| AC17 | Met | The focused suite forces each of four audit inserts to fail and checks patient or USER state and audit count (`patient-directory-atomicity-flow.test.js:85-112,207-235`). |
| AC19 | Met | The guard checks posted `UNPAID` only (`patientArchiveService.js:179-199`); the focused suite posts `REJECTED` and archives through the staff route (`patient-directory-atomicity-flow.test.js:169-196`). |
| AC20 | Met | The secretary controller supplies the scope server-side (`doctorModuleController.js:169-184`); the locked service requires an active secretary and a completed appointment under the assigned doctor (`patientArchiveService.js:95-114`). The focused suite covers in-scope success, cross-doctor refusal for archive and restore, and OPD staff success. |
| AC21 | Met | USER archive and restore audit inserts use their existing transaction clients (`adminService.js:1018-1032,1111-1124`); the focused suite verifies both rollback paths. |

| Plan task | Result | Evidence |
| --- | --- | --- |
| T5.1 | Met | Locked archive, post-lock guards, same-transaction audit, `REJECTED` test. |
| T5.2 | Met | Transaction-owned manual restore and same-transaction audit; existing automatic restore audit flag tests. |
| T5.3 | Met | Scoped secretary routes and cross-doctor/staff integration tests. |
| T5.4 | Met | Both USER audit paths moved inside their transactions; rollback tests. |
| T5.5 | **Not met** | Successful archive does not assert all values are preserved, including `User.updatedAt` (F1). |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **major** | The new value-preserving SQL update's committed effect is not proved. The only complete User comparison is after a failed archive, so rollback itself explains the equality. On success, the older suite compares just status and deletion time plus related-row counts. The plan explicitly requires a before/after assertion of all account fields, including `updatedAt`, and preservation of patient, appointment, queue, and bill values. A count cannot catch changed clinical or payment data. | `patientArchiveService.js:140`; `patient-directory-atomicity-flow.test.js:81-102`; `patient-directory-archive-flow.test.js:139-190`; Plan 5 T5.5 and Acceptance | In the successful archive case, capture the complete User and Patient rows and related appointment, queue, and payment rows before the call; compare their complete persisted values after the commit. Include `User.updatedAt`. Keep the failed-audit rollback assertion as a separate test. |

### Scope and remaining verification

- Plan 5 made no schema or migration change and introduced no file above 500 lines. The unrelated invitation edit in `adminService.js` and earlier archive additions are present in the dirty baseline; this review does not approve or attribute them.
- Plan 5 does not yet close the archive/activity race. Plans 6-8 must add the shared lock before active work and prove both interleavings and the SERIALIZABLE retry. Plan 9 owns administrator pagination.
- Real signed-in archive UI, keyboard behavior, and Clerk reverification remain manual checks in `manual-verification.md`; the test harness cannot prove AC11.
- Next step: `/sdd-implement` a focused Plan 5 fix for F1, then obtain a fresh independent review before starting Plan 6.

## Round 2 (2026-10-03)

- Reviewer: fresh independent reviewer agent; I did not implement the fix.
- Scope: Round 1 F1 and the new committed-state assertion in `server/tests/integration/patient-directory-atomicity-flow.test.js:37-59,121-149`. The complete Plan 5 review and full `npm run check` result remain recorded in Round 1.
- Verdict: **pass**. F1 is resolved. The successful archive captures complete Prisma scalar rows for the User (including `updatedAt`), Patient, appointment, queue, and posted REJECTED payment before the call, then compares each complete persisted row after commit. The separate failed-audit rollback assertion remains at lines 109-119. The new assertion introduces no application-code change or new issue.
- Focused check: `npm --prefix server run test:directory-atomic` initially failed with local database `EACCES` under the sandbox, before any assertion. Retried with approved local database access and **passed, exit 0**. It printed the expected archive/restore success and denial statuses and the suite completion message.
- Full chain: not rerun after this test-only fix. Round 1's pre-fix `npm run check` passed, exit 0; the implementer also ran lint and the focused suite after the fix. Signed-in UI and Clerk reverification remain manual as previously recorded.
- All Plan 5 tasks T5.1-T5.5 and in-scope AC1, AC12, AC17, AC19-AC21 now have passing evidence. Plans 6-9 remain required; this verdict does not approve the full archive feature or claim the race is closed.
- Next step: implement approved Plan 6, then obtain independent review before Plan 7.
