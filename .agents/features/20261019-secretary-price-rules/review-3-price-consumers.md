---
artifact: review
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: pass
risk: high-risk
---

# Review 3: Doctor-scoped price consumers

- Plan: `plan-3-price-consumers.md`; approved spec revision 1.
- Reviewer: independent `/root/secretary_prices_review` agent; I did not implement or edit application code.
- Baseline and scope: uncommitted `git diff HEAD` plus new files against `28933f0d291bc4404614076efec8850930848828`.
- Expert skills: `sdd-review` and `migration`.

## Round 1 (2026-10-19)

**Verdict: pass.** During review I found that reposting an existing unpaid bill would read a newly edited rate and replace its saved base amount. The final diff preserves the bill's saved base line item when the same rule remains selected, including inactive doctor rules and legacy global rules. The focused test now covers these cases.

### Checks run by this reviewer

| Check | Result |
| --- | --- |
| `npm run db:validate`, final `npm run lint`, final `npm run build`, `git diff --check` | All pass; build has a large-chunk warning. |
| Focused `doctor-price-rules-flow.test.js` | Pass, exit 0 after the final doctor-query change. Covers two doctors, forged ID, doctorless fallback, saved bill, inactive rule, and legacy bill. |
| `npm --prefix server run test:admin-utils` | Pass, exit 0. |
| `npm run test:e2e` | Pass, 45/45; no signed-in billing case. |
| `npm run test` | Stops at proven pre-existing `auth-flow.test.js:424`; the rest of the chained server suites did not run in this reviewer command. |

### Acceptance and traceability

| Criterion / task | Result and evidence |
| --- | --- |
| AC6 / T3.1 | Met: `doctorService.js:88-128,161-166` limits active price lookup to returned doctor IDs and maps by doctor/code; `consultationBillingService.js:12-52` records the appointment doctor's rate and amount snapshot. Two-doctor test asserts different previews and charges. |
| AC6 / T3.2 | Met: `medicalRequestService.js:122-141,397-414,472-528` selects appointment-doctor rules and global fallback only without an appointment; document preparation leaves an existing bill intact at `:665-723`. Focused test checks linked and doctorless request amounts after rate changes. |
| AC7 / T3.3 | Met: `staffOperationsService.js:196-210` lists the assigned doctor's active rules; `:247-305` rejects foreign IDs and preserves a saved base charge; `:587-604,817-834` passes the existing bill to that resolver. The focused test returns 400 for a forged ID and preserves 650/180/460 bills after editing. |
| AC6-AC7 / T3.4 | Met by focused `doctor-price-rules-flow.test.js:180-317`; changed operations, Secretary, patient, and staff fixtures were inspected. |

### Findings

None remain in the final diff.

### Scope and limits

- Recorded amounts and line-item content remain snapshots; new charge creation uses doctor rules. Existing global-linked bills remain readable and can be posted at their saved amount.
- I did not run a signed-in billing browser flow or external PayMongo path. Concurrency between Secretary reassignment and in-flight bill posting was not exercised.
- The optional doctor-rule bill relation is supplied by the included migration; schema validation passed.
