---
artifact: review
schema: 1
feature: 20261012-real-patient-production-launch
revision: 2
status: pass
risk: high-risk
---

# Review 7: Empty-start production preflight

- Plan: `plan-7-empty-start-preflight.md`
- Spec: `spec.md`, revision 2
- Reviewer: independent reviewer agent, 2026-10-14
- Independent from implementation: yes
- Baseline: `90802bd57636eacdb611f77179f0b3571e139845` for tracked files; the three new Plan 7 script/test files are untracked and were read in full
- Diff scope: `server/src/services/roleService.js`, `server/scripts/production-empty-preflight.js`, `server/scripts/lib/productionEmptyPreflight.js`, `server/tests/unit/production-empty-preflight.test.js`
- Expert skills: `migration` (review); checked the command's read-only boundary, fail-closed paths, and rollback behavior

## Round 1 (2026-10-14)

- Scope reviewed: all of Plan 7
- Verdict: changes-requested

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test tests/unit/production-empty-preflight.test.js` from `server` | Pass, 8/8. |
| `npm run lint` | Pass. |
| `npm run build` | Pass, with the existing large-chunk warning. |
| `npm run db:validate` with a placeholder local `DATABASE_URL` | Pass; Prisma schema valid; no database connection. |
| `git diff --check` | Pass. |

The full server integration suite and browser E2E were not run because they are outside this standalone offline command and the checkout contains unrelated work. No hosted production connection, data read, or live-service check was made. The production baseline remains unverified until a later authorized read-only execution.

### Acceptance

| Criterion | Plan 7 result | Evidence |
| --- | --- | --- |
| AC1 | Implemented offline; hosted target unverified | `productionConnection` pins the Supabase project ref and rejects wrong targets in `server/scripts/lib/productionEmptyPreflight.js:27`; target unit test. |
| AC2 | Implemented offline; hosted history unverified | Local migration hashes, exact history, and public-table set are checked at `server/scripts/lib/productionEmptyPreflight.js:62`, `:89`, and `:97`; migration and schema unit tests. This does not prove column-level drift, as the plan states. |
| AC3 | Implemented offline; hosted emptiness unverified | All schema-derived operational tables are counted at `server/scripts/lib/productionEmptyPreflight.js:153`, and the named bucket's objects at `:167`; nonempty-table and bucket tests. |
| AC11 | Implemented offline; hosted baseline unverified | Seed sets, operational counts, private bucket, and zero objects are checked at `server/scripts/lib/productionEmptyPreflight.js:101`, `:112`, and `:119`; focused tests. |
| AC14 | Partially met | Unknown target, query errors, nonempty data, and rollback errors fail closed. The required server-side statement timeout is missing (`server/scripts/lib/productionEmptyPreflight.js:54`), so a stalled statement is not bounded as approved. |
| AC15 | Implemented offline | Credentials enter through `EOPD_PRODUCTION_DATABASE_URL` and errors emit check names only at `server/scripts/production-empty-preflight.js:7` and `:22`; CLI redaction test. |

### Traceability

| Task | Test/evidence | Result |
| --- | --- | --- |
| T7.1 | Target/CLI tests, inspected `BEGIN ... READ ONLY` and `ROLLBACK` | Partially met: statement timeout missing. |
| T7.2 | Migration, table, and seed tests | Met offline; hosted data unverified. |
| T7.3 | Nonempty table and bucket tests | Met offline; hosted data unverified. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | The plan requires a database statement timeout, but the connection sets only `pg`'s client-side `query_timeout`. The installed `pg` client sends `statement_timeout` as a server startup parameter and implements `query_timeout` with a local timer. A timed-out query can therefore continue on the server while the read-only transaction remains open. | `server/scripts/lib/productionEmptyPreflight.js:54` | Configure a server-side `statement_timeout` on the production connection (and retain a client timeout if useful); assert the server timeout in the focused tests. |
| F2 | minor | The approved plan calls for offline connection-failure and missing-bucket tests, but the eight tests cover query failure and malformed target only. | `server/tests/unit/production-empty-preflight.test.js:77`, `:124`, `:139` | Add an offline connection-failure redaction/exit test and a missing-bucket assertion. |
| F3 | minor | The plan calls for a no-secrets invocation example in the plan or code help; neither contains one. | `plan-7-empty-start-preflight.md:39`; `server/scripts/production-empty-preflight.js:6` | Add an explicit invocation example that names the required environment variable without a credential. |

### Scope check

- The four Plan 7 files align with the approved slice. The `roleService.js` change exposes existing seed definitions to the offline checker and moves its Prisma import into the seed function; no role policy or persisted field was changed.
- `.agents/state/tasks.md` and many other working-tree files were already dirty before review. I did not edit them or treat them as Plan 7 changes.
- `docs/proposed-project.md:83` still describes migration of local password accounts. That conflicts with approved spec revision 2 and is a pre-existing documentation issue, outside this plan; the reviewed command imports no local rows or identities.
- No Prisma schema or persisted-field change was made, so this slice needs no schema migration.

## Round 2 (2026-10-14)

- Scope reviewed: fixes for F1–F3 and their affected failure paths
- Verdict: pass for the offline Plan 7 implementation

### Checks run by the reviewer

| Command | Result |
| --- | --- |
| `node --test tests/unit/production-empty-preflight.test.js` from `server` | Pass, 10/10. |
| `npm run lint` | Pass. |
| `npm run build` | Pass, with the existing large-chunk warning. |
| `npm run db:validate` with a placeholder local `DATABASE_URL` | Pass; Prisma schema valid; no database connection. |
| `git diff --check` | Pass. |
| `node server/scripts/production-empty-preflight.js --help` | Pass; printed a no-secrets invocation example. |

### Finding resolution

| Finding | Result | Evidence |
| --- | --- | --- |
| F1, major | Resolved | `server/scripts/lib/productionEmptyPreflight.js` now issues `SET LOCAL statement_timeout = '10s'` immediately after the read-only transaction begins and before all inspection queries. The unit test asserts this order and the rollback. `SET LOCAL` is transaction-scoped. |
| F2, minor | Resolved | The bucket test now rejects a missing bucket; a separate fake-client test checks that connection failure is redacted and the client is closed. |
| F3, minor | Resolved | The CLI `--help` output names `EOPD_PRODUCTION_DATABASE_URL` and gives the Node command without a credential; the new CLI test checks it. |

### Acceptance and traceability

The round-one AC1, AC2, AC3, AC11, and AC15 implementation evidence remains valid. AC14 and T7.1 now meet the approved offline timeout and failure-path requirements. T7.2 and T7.3 remain met offline. No new blocker, major, or minor finding was found in the fix scope.

This is approval of the standalone preflight code only. The dedicated production project's migration history, table counts, seed, bucket policy, and object count have **not** been checked by this reviewer; a later hosted read-only execution is still required before cutover. No production credentials were used, no hosted state was changed, and no schema migration is needed. The full integration and browser suites were not run for this offline slice.

`.agents/state/tasks.md` was already dirty before this review, so its feature line was left untouched under the repository's existing-change rule. The implementer can update that status after reconciling its current edit. The next SDD step for this approved plan is `/sdd-ship` only if the user requests a commit; later production execution is a separate launch gate.
