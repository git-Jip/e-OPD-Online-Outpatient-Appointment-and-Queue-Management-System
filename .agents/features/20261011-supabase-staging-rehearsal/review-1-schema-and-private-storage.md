---
artifact: review
schema: 1
feature: 20261011-supabase-staging-rehearsal
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Schema and private storage rehearsal

- Plan: `plan-1-schema-and-private-storage.md`
- Spec: `spec.md` revision 1
- Reviewer: independent reviewer agent `/root/review_supabase_staging`
- Independent from implementation: yes; this agent made no implementation changes
- Baseline: `2d71a83f94aee089e3c7f265ad014a57c1162e97`
- Diff scope: uncommitted changes to `.agents/state/tasks.md` and `docs/SUPABASE_READINESS.md`, plus every untracked file in this feature folder and `docs/SUPABASE_MIGRATION_SCOPE.md`; no application code diff
- Expert skills: `sdd-review`, `migration`, `verify-and-stop`, `investigate-first`; project skill discovery found no additional matching expert skill

## Round 1 (2026-10-11)

- Scope reviewed: all of Plan 1, including the hosted staging state and the real working-tree files
- Verdict: **changes-requested**

### Checks run by the reviewer

| Check | Result |
| --- | --- |
| `git status --short --branch`, `git diff --stat`, `git diff` and reads of all untracked feature/doc files | Only the expected documentation and SDD files are changed; no schema, migration, seed, app code, or environment file changed. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing warning for a JavaScript chunk over 500 kB. |
| `npm run db:validate` with a nonconnecting placeholder `DATABASE_URL` | Exit 0; Prisma schema valid. |
| `scripts/sync-skills.ps1 -CheckOnly` | Exit 0; 11 skills indexed, no change. |
| `git diff --check` | Exit 0; only line-ending conversion warnings. |
| Five safe unit suites: SMS, queue order, appointment check-in, appointment intervals, account pairing code | All exit 0. SMS and appointment check-in first failed because this worktree lacks `DATABASE_URL` and `JWT_SECRET`; both passed when rerun with nonconnecting placeholder values. |
| Read-only Supabase SQL in `e-opd-staging` | 42 completed and 0 unfinished migrations; 35 public tables; 5 roles, 11 permissions, 17 role links; 0 users, patient profiles, and appointments; 1 private medical bucket; 0 stored files. |
| Supabase dashboard read-only settings | Project `cvztirltawmexeaymcht` is in Singapore `ap-southeast-1` under a Free organization; Data API settings explicitly say disabled. |

`npm run test` and `npm run test:e2e` were not run. The full test command includes database-writing integration suites, and E2E would use the local development services; neither is safe or relevant to this schema-only review. The hosted migration and seed commands were not repeated because they are writes and their successful results were independently checked with read-only SQL.

### Acceptance

| Criterion | Result | Evidence and limit |
| --- | --- | --- |
| AC1, fresh target | Met from historical evidence | `impl-1-schema-and-private-storage.md` records `0|f|1` before migration. This pre-migration state cannot be independently re-observed after deployment. |
| AC2, 42 migrations and tables | Met | Independent hosted SQL: 42 completed, 0 unfinished migrations, 35 public tables. The implementation report records the successful `migrate deploy` exit. |
| AC3, system-only seed | Met | Independent hosted SQL: 5 roles, 11 permissions, 17 links, and zero users, patients, and appointments. `server/prisma/seed.js` calls only `ensureSystemRoles`; `server/src/services/roleService.js` upserts these system rows. |
| AC4, private empty bucket | Met | Independent hosted SQL: one bucket with `public = false`, zero objects. |
| AC5, secret separation | Met with an evidence limit | `git status` and the full changed-file review found no environment or secret file; the implementation report states the password stayed in process memory and out of output. The transient local form/process and historical command output were not independently replayed. |
| AC6, stop on failure | Met from recorded evidence | The implementation report records a wrong table-name guard, TLS failure, and rejected password, each stopping without reset; the migration scope documents the retained state and correction path. No reset/drop commands appear in the changed files. |

### Task traceability

| Task | Evidence | Result |
| --- | --- | --- |
| T1.1 | Historical fresh-target report; independent private/empty bucket SQL; Data API setting | Met, with historical pre-state limit. |
| T1.2 | Migration report; independent 42/0/35 SQL; working-tree secret check | Met, with production CLI certificate-verification follow-up. |
| T1.3 | Seed source and report; independent 5/11/17 and zero-operational-row SQL | Met. |
| T1.4 | Recorded failures and stop/retry documentation | Met; no destructive retry observed in the report or diff. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | The document's “Move in the first rehearsal” list includes creating fictional test accounts and records. The approved D1 limits this rehearsal to existing migrations and system seed rows, and the same document later calls it schema-only. This could direct a subsequent agent to create operational rows under the current approval. | `docs/SUPABASE_MIGRATION_SCOPE.md:13-17`, `docs/SUPABASE_MIGRATION_SCOPE.md:93-95`, `spec.md:35`, `spec.md:41-46` | Remove item 3 from the first-rehearsal move list or move it under a clearly separate, unapproved future stage. Preserve the note that SMS, email, and payments need their own controlled checks. |

### Scope and safety

- No application schema or code change was needed in this repository: this plan applied existing migrations to the separate staging project.
- The staging migration used `sslmode=require`; the Node seed and final checks used `verify-full` with the Supabase certificate. Full CA and hostname verification for Prisma's migration CLI over the Windows Session pooler is **unverified** and is already disclosed in `docs/SUPABASE_READINESS.md`. Resolve this in a separate production migration plan; this review does not approve production use.
- Private document upload/download, authorization, application sign-in, real-data transfer, deployment, and external messaging remain unverified and outside this plan.
- Aside from F1, changed files and hosted state stay within the approved plan.

### Next step

Use `/sdd-implement` for a focused correction of F1, then request an independent review of that fix. Do not commit, push, or deploy under this review.
