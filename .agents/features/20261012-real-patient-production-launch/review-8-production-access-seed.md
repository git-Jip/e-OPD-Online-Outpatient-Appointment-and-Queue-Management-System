---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 2
status: pass
risk: high-risk
---

# Review 8: Production access seed repair

- Plan: `plan-8-production-access-seed.md`
- Spec: `spec.md`, revision 2
- Reviewer: independent reviewer agent, 2026-10-14
- Independent from implementation: yes
- Baseline: `90802bd57636eacdb611f77179f0b3571e139845`; the three Plan 8 script/test files are untracked, so there is no tracked-file diff for them. I read them in full and checked `git status` and the available tracked diff.
- Diff scope: `server/scripts/lib/productionAccessSeed.js`, `server/scripts/production-access-seed.js`, `server/tests/unit/production-access-seed.test.js`. Other dirty working-tree files predate this review and are outside Plan 8.
- Expert skill: `migration` (review of exact baseline, atomic forward path, idempotent retry, and rollback boundary).

## Round 1 (2026-10-14)

- Scope reviewed: all of Plan 8's offline implementation.
- Verdict: **pass for code review only**. Hosted preview, apply, and the post-apply read-only preflight are still required. This review neither accessed nor changed production.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/production-access-seed.test.js server/tests/unit/production-empty-preflight.test.js` | Passed, 16/16. |
| `npm run lint` | Passed. |
| `npm run build` | Passed; Vite reported the existing large-chunk warning. |
| `npm run db:validate` with a local-only placeholder `DATABASE_URL` | Passed; no database connection was made. |
| `git diff --check` | Passed for tracked changes; the new Plan 8 files are untracked and were inspected directly and linted. |
| `node server/scripts/production-access-seed.js --help` | Passed; printed a no-secret invocation. |
| `node server/scripts/production-access-seed.js --apply --extra` with a fake target URL | Rejected with `{"status":"failed","check":"arguments"}` before connecting, without exposing the fake password. |
| `npm run test` | Failed first because `DATABASE_URL` and `JWT_SECRET` were absent. With dummy local-only values, four unit suites passed, then `test:auth` stopped with Prisma `P1001`: no PostgreSQL server at `127.0.0.1:5432`. This does not exercise Plan 8's production script. |
| `npm run test:e2e` | Not run; the local database and Clerk test setup are unavailable in this worktree. |

### Acceptance and traceability

| Criterion/task | Result and evidence |
| --- | --- |
| AC2 / T8.1 | The CLI uses the reviewed production-only connection parser (`server/scripts/production-access-seed.js:15`) and verifies exact migration checksums and public tables before a write (`server/scripts/lib/productionAccessSeed.js:76-85`). Hosted verification remains pending. |
| AC11 / T8.1 | The write path locks the three seed tables and all operational tables (`server/scripts/lib/productionAccessSeed.js:70-74`), rejects nonzero operational counts (`:87-95`), and accepts only the exact 5-role/9-permission/13-grant or complete 5/11/17 sets (`:18-41`). It inserts only the two missing permissions and four approved grants (`:104-125`). Medical-object emptiness remains a separate Plan 7 preflight gate. |
| AC14 / T8.1-T8.2 | The repair is one serializable transaction with server-side statement and lock timeouts (`server/scripts/lib/productionAccessSeed.js:63-68`), verifies the final seed before commit (`:123-129`), and rolls back on failure (`:144-146`). Focused tests cover preview, apply, retry, drift, nonempty data, and partial insertion. Public traffic must remain closed until hosted preflight passes. |
| AC15 / T8.2 | Credentials enter only through a server-side environment variable (`server/scripts/production-access-seed.js:15`). The CLI emits aggregate counts or a named check, never a connection string, query parameters, or a database error (`:23-32`). The redaction test passes. |
| T8.3 | Pending: run hosted preview, compare the exact baseline, apply once under the user's authorization, then rerun Plan 7's read-only preflight. No hosted action was performed in this review. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | minor | The fake-client tests exercise an unexpected permission and a nonempty `User` table, but not a changed role, changed grant, or lock/query failure. The implementation does reject these paths through `inspectSeed` and the catch block; offline proof is narrower than the range of possible drift. | `server/tests/unit/production-access-seed.test.js:102-120` | Add those cases before reusing this command for another production target. |
| F2 | minor | A failed `ROLLBACK` is intentionally swallowed. The command still fails closed and closes its client, but the named error does not distinguish a rollback failure from the initiating query failure. | `server/scripts/lib/productionAccessSeed.js:144-146` | Emit a distinct `rollback-uncertain` check on rollback failure, without logging the database error or credential. |

### Scope and limits

- No role policy, schema, migration file, or persisted field changed. This slice inserts approved seed **rows** only, so no Prisma schema migration is needed.
- The code preserves existing rows and provides an idempotent complete-seed no-op. The documented rollback would remove only the two new permissions and four new grants in a guarded transaction; that operational rollback has not been rehearsed.
- The Plan 7 production check previously stopped at `permission-seed`; this review does not independently attest to hosted production counts, storage state, or the later launch gates.
- `.agents/state/tasks.md` was already modified by other work before this review, so I did not edit it.

## Round 2 (2026-10-14)

- Scope reviewed: only the follow-up fixes for F1 and F2 in the untracked Plan 8 library and test files.
- Verdict: **pass**. Both minor findings are resolved; the hosted preview, apply, and post-apply preflight remain separate operational gates.

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test server/tests/unit/production-access-seed.test.js server/tests/unit/production-empty-preflight.test.js` | Passed, 17/17. |
| `npm run lint` | Passed. |
| `git diff --check` | Passed for tracked changes; the affected new files remain untracked and were read in full. |

### Finding resolution

| Finding | Result | Evidence |
| --- | --- | --- |
| F1, minor | Resolved | `server/tests/unit/production-access-seed.test.js:108-130` now asserts inactive-role, extra-permission, extra-grant, nonempty-operational-table, and lock-failure paths stop before inserts and roll back. |
| F2, minor | Resolved | `server/scripts/lib/productionAccessSeed.js:144-149` reports `rollback-uncertain` if rollback fails, without including the database exception. The focused test asserts the named check and redaction at `server/tests/unit/production-access-seed.test.js:126-130`. |

The Round 1 acceptance mapping otherwise remains unchanged. I found no new blocker, major, or minor finding in this fix scope. Build and DB validation passed in Round 1 and were not repeated because the follow-up changed only error handling and focused tests. No hosted production connection or write occurred in this review. No schema migration is needed for this seed-row repair.
