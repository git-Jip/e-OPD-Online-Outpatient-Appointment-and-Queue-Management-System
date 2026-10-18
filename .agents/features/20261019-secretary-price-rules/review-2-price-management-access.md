---
artifact: review
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: pass
risk: high-risk
---

# Review 2: Secretary price management and access

- Plan: `plan-2-price-management-access.md`; approved spec revision 1.
- Reviewer: independent `/root/secretary_prices_review` agent; I did not implement or edit application code.
- Baseline and scope: uncommitted `git diff HEAD` plus new files against `28933f0d291bc4404614076efec8850930848828`.
- Expert skills: `sdd-review` and `migration`.

## Round 1 (2026-10-19)

**Verdict: pass.** The server derives the assigned doctor and rejects foreign rule IDs. Administrator price routes are absent. A privileges-grid mismatch found during review was corrected in the final diff: price permission cells are now fixed to Secretary.

### Checks run by this reviewer

| Check | Result |
| --- | --- |
| `npm run db:validate`, `npm run lint`, `npm run build`, `git diff --check` | All pass; build has a large-chunk warning. |
| Focused `doctor-price-rules-flow.test.js` and `test:admin-utils` | Both pass on local `localhost:5433/e_opd`; own/foreign scope, removed Admin URLs, privilege refusal, and audit assertions pass. |
| `npm run test:e2e` | Pass, 45/45; no live Secretary Clerk session. |
| `npm run test` | Stops at the proven pre-existing `auth-flow.test.js:424` archive-route assertion; no pricing test failed. |

### Acceptance and traceability

| Criterion / task | Result and evidence |
| --- | --- |
| AC2 / T2.1-T2.2 | Met: `doctorModuleRoutes.js:139-144` limits management to `DOCTOR_SECRETARY` plus `MANAGE_PRICE_RULES`; `doctorPriceRuleService.js:48-100` resolves the authenticated account's current assignment and constrains updates by doctor ID. Focused integration returns 404 for a foreign ID and reflects reassignment on the next request. |
| AC3 / T2.3 | Met: `adminRoutes.js:71-74` no longer registers price endpoints; `roleService.js:83-92,158-164` grants only Secretary; `adminService.js:914-918` rejects a non-Secretary grant; `AdminPrivilegesPage.jsx:262-282` presents fixed cells. The reviewer observed Admin GET/POST 404 and grant attempt 400. |
| AC9 / T2.1-T2.2-T2.4 | Met in code and local test: inherited Zod positive-price schemas validate inputs; `doctorModuleRoutes.js:142-144` places `requireReverification` before writes; `doctorPriceRuleService.js:64-102` writes actor/rule audit entries. Local legacy-token tests bypass Clerk reverification by design, so an interactive Clerk challenge remains unverified. |

### Findings

None remain in the final diff.

### Scope and limits

- A concurrent assignment change after a request's initial doctor lookup was not race-tested. The server checks assignment on every new request; no cross-doctor ID bypass appeared in the reviewed path.
- No live Clerk second-factor action or production permission migration was exercised.
- The included migration changes persisted grants; old-app startup restores its Administrator default grant if the application is rolled back.
