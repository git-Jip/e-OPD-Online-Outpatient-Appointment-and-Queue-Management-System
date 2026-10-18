---
artifact: review
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: pass
risk: high-risk
---

# Review 1: Doctor rate data

- Plan: `plan-1-doctor-rate-data.md`; approved spec revision 1.
- Reviewer: independent `/root/secretary_prices_review` agent; I did not implement or edit application code.
- Baseline: `HEAD` `28933f0d291bc4404614076efec8850930848828` on `secretaryPriceRulesImplementation`.
- Diff scope: `git diff HEAD`, `git status --short`, and untracked migration, service, test, and Secretary page. The separate patient flowchart edits were left untouched.
- Expert skills: `sdd-review` and `migration`; the repository skill index/folder scan showed no other applicable expert skill.

## Round 1 (2026-10-19)

**Verdict: pass.** The additive schema retains global prices and saved bill amounts. I found a migration-to-app gap during review: doctors created by an old app after the one-time migration would lack copies. The final diff adds an idempotent catch-up before the new server starts serving requests.

### Checks run by this reviewer

| Check | Result |
| --- | --- |
| `npm run db:validate` | Pass, exit 0. |
| `npm run lint` | Pass, exit 0, including the final diff. |
| `npm run build` | Pass, exit 0; Vite reports its large-chunk warning. |
| Focused `doctor-price-rules-flow.test.js` | Pass, exit 0, including repeated copy and startup catch-up assertions. |
| `npm --prefix server run test:admin-utils` | Pass, exit 0. |
| `npm run test:e2e` | Pass, 45/45. No signed-in price page case. |
| `git diff --check` | Pass, exit 0. |
| `npm run test` | Fails at unchanged `auth-flow.test.js:424` after four passing unit suites. `staffRoutes.js:52-60` omits the middleware the unchanged assertion expects; both files are identical at `HEAD`, so this failure predates the pricing diff. Later suites did not run through this command. |

### Acceptance and traceability

| Criterion / task | Result and evidence |
| --- | --- |
| AC4 / T1.1 | Met in code: `schema.prisma:952-973` adds unique `(doctorId, code)` and optional `Payment.doctorServicePriceRuleId`; `migration.sql:1-30` copies each existing global rate with `ON CONFLICT DO NOTHING`. Global `ServicePriceRule` and bill snapshots remain. Actual production migration is unverified. |
| AC4 / T1.2 | Met: the additive migration leaves the old reader's global table intact. The old app's startup `ensureSystemRoles()` restores its required Administrator grant on application rollback. No destructive down migration is required for an app rollback; copied rows remain for later retention review. |
| AC5 / T1.3 | Met: `adminService.js:511-527,732-767` copies current shared rates transactionally on both doctor creation paths; `doctorPriceRuleService.js:18-48` uses duplicate-safe copying and startup catch-up. The focused test checks retries and missing-doctor copies. |

### Findings

None remain in the final diff.

### Scope and limits

- The migration was applied by the implementer to confirmed local `localhost:5433/e_opd`; I did not rerun `migrate deploy` or independently measure its backfill row counts in a disposable database.
- No production database or live rollout was touched. Live deployment and production migration need separate authorization.
- The new table, bill relation, and permission transition require the included Prisma migration; schema validation passed.
