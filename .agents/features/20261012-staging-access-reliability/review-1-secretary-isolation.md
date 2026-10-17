---
artifact: review
schema: 1
feature: 20261012-staging-access-reliability
revision: 1
status: blocked
risk: high-risk
---

# Review 1: Secretary assignment isolation

- Plan: `plan-1-secretary-isolation.md`, revision 3
- Spec: `spec.md`, revision 3
- Reviewer: fresh independent reviewer agent, 2026-10-12
- Independent from implementation: yes; I made no staging write, invitation, protected request, or product change
- Baseline: `90802bd57636eacdb611f77179f0b3571e139845`
- Diff scope: untracked `.agents/features/20261012-staging-access-reliability/` artifacts and the feature's line in `.agents/state/tasks.md`. The two dirty Supabase documents and other untracked feature folders predate or belong to separate work. No product, schema, package, or configuration diff belongs to Plan 1.

## Round 1 (2026-10-12)

- Scope reviewed: all of Plan 1, including the corrected implementation report.
- Verdict: **blocked**. The hosted Secretary assignment boundary has credible positive evidence, but the trial created an invitation for an unintended near-match address before the intended invitation. Revocation and deactivation contained the error but cannot satisfy the approved stop-before-write condition retroactively. The user must decide how to record or accept this procedural deviation; this plan cannot be shipped as an unqualified pass.
- Expert skills: `sdd-review`, `verify-and-stop`, `investigate-first`, and `migration`. The repository skill index and folder scan found no matching non-workflow skill; `document-module` is for role/module documentation and does not apply. No database migration is needed because Plan 1 made no schema, role-policy, relationship, status-definition, or persisted-field change.

### Checks run by this reviewer

| Command | Result |
| --- | --- |
| `git status --short --branch`, `git rev-parse HEAD`, tracked diff, and untracked feature inventory | Exit 0; branch `SupabaseMigration`, baseline above. Product source, Prisma schema, packages, and configuration have no Plan 1 diff. |
| `git diff --exit-code -- client/src server/src server/prisma client/package.json server/package.json` | Exit 0. |
| Search for the temporary `isolationProbe` control in `SecretaryMedicalRequestsPage.jsx` | No match (search exit 1); the probe is absent. |
| `git diff --check` | Exit 0; only line-ending warnings for already dirty task and Supabase documentation files. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB chunk advisory. |
| `npm run db:validate` with nonconnecting dummy `DATABASE_URL` | Exit 0; Prisma schema valid. |
| `scripts/sync-skills.ps1 -CheckOnly` | Exit 0; 11 skills indexed. |
| `scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate` | Exit 0; zero failures and zero warnings before this review file was written. |
| Listener check for 4001 and 5175 | No listener found. |
| Full integration and browser suites | Not run by this reviewer. They can write fixtures to a shared development database or require live Clerk setup. The implementer reported an earlier isolated Secretary integration run against a disposable database; I did not replay it. |

### Acceptance

| Criterion | Result | Evidence and limit |
| --- | --- | --- |
| AC1 / T1.1 | **Failed in part** | Fixed staging target, TLS/hostname, migrations, private bucket, disabled providers, and zero pending SMS were reported in `impl-1-secretary-isolation.md:29`. The exact-address safeguard failed when a near-match row and invitation were created before the intended write (`:21`, `:29`). I did not independently query hosted services. |
| AC2 / T1.2 | **Functionally met** | The corrected report records two own-Doctor DEMO requests visible and the foreign `DEMOTest` request absent in both list views; staging readback found different Doctor assignments (`impl-1-secretary-isolation.md:31`). The user's screenshot corroborated the two visible own requests; a transient auth-sync error interrupted one separate viewing attempt (`:69`). |
| AC3 / T1.3 | **Functionally met, recorded evidence** | The user observed `HTTP 404: Medical request not found` from a one-time signed-in normal-client probe. Readback found the foreign request still `PENDING` with unchanged update time and zero related notifications or audit rows (`impl-1-secretary-isolation.md:32`). I did not replay the protected request. The current service scopes both list and review by `secretary.assignedDoctorId` (`server/src/services/medicalRequestService.js:393`, `:508`), and the local integration test asserts list exclusion and direct 404 (`server/tests/integration/secretary-medical-requests-flow.test.js:539`, `:554`). |
| AC4 / T1.1 | **Failed** | The plan required stopping before personnel creation or invitation if the entered target differed (`spec.md:54`; `plan-1-secretary-isolation.md:40`, `:92`). An unintended near-match Doctor row and Clerk invitation were created. They were later disabled/revoked (`impl-1-secretary-isolation.md:21`, `:33`). |
| AC9 / T1.2 | **Failed bounded procedure** | One invitation to the intended address was accepted, but a separate unintended invitation was also created, for two total (`impl-1-secretary-isolation.md:30`, `:42`). The plan and D2/D5 authorized a single exact-address invitation; whether the unintended email was delivered is unknown. |
| AC10 / T1.2 | **Not triggered for intended Doctor** | The intended Doctor completed onboarding. The unintended near-match row was made inactive and its pending invitation revoked after readback (`impl-1-secretary-isolation.md:33`). This cleanup does not make AC4 or AC9 pass. |
| AC8 / Plan 1 cleanup | **Reported met** | Probe removed, Secretary signed out, trial processes stopped, final bucket private, DEMO rule inactive, and zero pending SMS (`impl-1-secretary-isolation.md:36-42`). I independently found no product diff or trial listeners; I did not replay the hosted final-state query. |

### Findings

| # | Severity | Finding | Where | Required next action |
| --- | --- | --- | --- | --- |
| F1 | blocker | A wrong-target Administrator submission created a near-match Doctor row and Clerk invitation before the one authorized exact-address invitation. This contradicts D2/D5, AC1/AC4/AC9, and the plan's stop point. The invitation was revoked and the row disabled, but an invitation may have left Clerk; delivery was not proved. | `spec.md:36`, `:39`, `:51`, `:54`, `:59`; `plan-1-secretary-isolation.md:40`, `:45`, `:92`; `impl-1-secretary-isolation.md:21`, `:29-30`, `:42` | Keep the corrected factual report and revocation evidence. Ask the user whether to accept the functional access proof with this failed procedural gate or close the trial as a failed run. Do not send another invitation, silently revise the approved spec, or mark Plan 1 passed. |

### Scope and limits

- The hosted functional boundary and the procedural invitation outcome are separate findings. The former does not erase the latter.
- The Clerk invitation outcome, staging counts, and direct 404 are recorded observations from the implementer and user; this reviewer did not access credentials or repeat a hosted write or protected request.
- The sign-in sync error recurred and later succeeded on one retry. Its cause remains unresolved. This Plan 1 verdict makes no sign-in reliability claim; Plan 2's earlier diagnostic review remains separate.
- No product source change, schema migration, dependency, commit, push, deployment, production data operation, live application SMS, or PayMongo charge is part of this plan.
- Next step: obtain the user's explicit disposition of F1. Until then, keep Plan 1 blocked and retain the fictional staging evidence with restricted access.

## User disposition (2026-10-12)

After this blocked review, the user chose: “Record access proof with documented exception.” The functional AC2/AC3 evidence is retained as a staging observation. The original blocked verdict and failed AC1/AC4/AC9 remain unchanged; revocation of the unintended invitation does not turn the procedural gate into a pass. Delivery of that invitation remains unverified.

Plan 1 is closed as `cancelled` in the task index because the user chose to retain the bounded evidence without another trial or an unqualified approval. This disposition does not authorize another invitation, product change, commit, push, deployment, or real-clinic use. Plan 2's reviewed diagnostic result remains separate, and intermittent sign-in remains unresolved.
