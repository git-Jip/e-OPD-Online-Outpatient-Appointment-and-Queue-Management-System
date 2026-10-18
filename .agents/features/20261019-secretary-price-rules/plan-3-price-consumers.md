---
artifact: plan
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 3: Doctor-scoped price use

- Feature: `.agents/features/20261019-secretary-price-rules/spec.md`
- Implements decisions: D1, D5, D6
- Spec revision: 1
- Depends on: plans 1 and 2
- Status: plan-approved
- Estimate: about 400 lines of diff; split medical requests into a separate reviewable part if larger

## Goal

Every new doctor-linked charge and price choice uses that doctor's rules, while doctorless requests use unchanged shared fallback rates and existing bills remain unchanged.

## Evidence (checked in the repository)

- `server/src/services/doctorService.js:111`: doctor browsing currently reads two global consultation rules.
- `server/src/services/consultationBillingService.js:33`: completed consultations select a global rule.
- `server/src/services/medicalRequestService.js:122`: request pricing reads shared codes; creation at line 447 and document release near line 633 use it.
- `server/src/services/staffOperationsService.js:193`: Secretary billing lists all active global rates; selected IDs are checked only for active state near line 239.
- `server/src/services/staffOperationsService.js:303`: Secretary payments are already scoped by assigned doctor.

## Phases

### Phase 1: Doctor and request prices

- T3.1 Show the correct consultation rates for each doctor in patient browsing and use the appointment doctor for completed consultation bills.
- T3.2 For appointment-linked medical requests, choose that doctor's rule in patient-facing price previews, request creation, request display, and document preparation. For doctorless requests, keep the shared fallback. Do not recalculate bills already created.

### Phase 2: Secretary billing

- T3.3 List only the assigned doctor's active rules for Secretary payment forms. Reject a selected rule from another doctor even if its ID is submitted directly. Store the optional doctor-rule link while preserving line item and amount snapshots; keep existing global-rule bill links readable.
- T3.4 Add focused tests for two doctors with different rates, linked and doctorless requests, cross-doctor billing denial, and historical amounts.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | plan 1 | doctor list and consultation billing | AC6 | Two-doctor fee and bill test |
| T3.2 | T3.1 | medical request service | AC6 | Linked/unassigned request test |
| T3.3 | plan 2 | Secretary billing service | AC7 | Scope and forged-ID tests |
| T3.4 | T3.1-T3.3 | server tests | AC6, AC7 | Focused local integration test |

## Tests

- Two doctors with different rates produce different previews and future bills.
- Doctorless medical requests use the shared fallback; historical bill amounts do not change.
- A forged rule ID from another doctor is rejected.

## Out of scope

- Doctor or OPD Staff price editing; internal role rename; doctorless request workflow changes; retroactive bill recalculation.

## Acceptance

- Spec: AC6, AC7.
- Technical: query by doctor at every owning boundary; no amount read from an unscoped rule.

## Verification

- Commands: `npm run lint`, `npm run db:validate`, focused safe tests, `git diff --check`.
- Manual: compare two doctor booking prices and Secretary billing choices with known local fixtures.

## Expert skills to apply

- `migration`: verify old bills and shared fallback remain readable across transition.

## Risks and stop points

- Any rule lookup without known doctor context → retain only the approved doctorless fallback, otherwise stop and resolve scope.
