---
artifact: plan
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Doctor rate data

- Feature: `.agents/features/20261019-secretary-price-rules/spec.md`
- Implements decisions: D1, D4, D5, D6
- Spec revision: 1
- Depends on: none
- Status: plan-approved
- Estimate: about 250 lines of diff; split before new-doctor initialization if larger

## Goal

Keep existing shared rules and bill rows, add doctor-specific copies, and initialize current and future doctors without duplicate rates.

## Evidence (checked in the repository)

- `server/prisma/schema.prisma:931`: `ServicePriceRule.code` is globally unique and lacks a doctor relation; old readers assume that uniqueness.
- `server/prisma/schema.prisma:436`: doctors have Secretary relations; `DoctorSecretary.assignedDoctorId` is at line 471.
- `server/prisma/schema.prisma:840`: bills link to a rule while storing monetary amounts.
- `server/src/services/roleService.js:107`: role initialization runs at startup, but price copying does not.
- `server/src/services/adminService.js:157`: doctor profiles are created during account creation; role assignment also creates profiles near line 798.

## Phases

### Phase 1: Additive schema and existing doctor copies

- T1.1 Add a separate doctor-price table keyed by `(doctorId, code)` and an optional `doctorServicePriceRuleId` link on bills. Do not alter the existing global table or its unique `code` key. Add an idempotent migration that copies each shared rule to each existing doctor once; copy active state, amount, name, and description.
- T1.2 Add a rollback procedure that lets the old app continue reading untouched global rules and historical bill snapshots. Do not delete doctor copies or modify a non-local database in this task.

### Phase 2: Future doctor copies

- T1.3 When a new doctor profile is created through either administrator path, copy the current global starting set in the same transaction, without duplicating rows on retry.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Prisma schema and migration | AC4 | Migration validation and local fixture test |
| T1.2 | T1.1 | Migration rollback instructions | AC4 | Reversal review without production execution |
| T1.3 | T1.1 | Doctor creation service | AC5 | New-doctor and retry integration test |

## Tests

- Existing global rows and historical bills stay intact; each doctor gets exactly one copy per code. An old app version must still read only the global table during a mixed-version rollout.
- New doctors get one copy per code; retry does not duplicate.

## Out of scope

- Doctor or OPD Staff price editing; internal role rename; doctorless request workflow changes; retroactive bill recalculation.

## Acceptance

- Spec: AC4, AC5.
- Technical: additive migration, local-only execution, separate unique doctor/code and unchanged global-code keys, rollback instructions.

## Verification

- Commands: `npm run db:validate`, `npm run lint`, focused safe tests, `git diff --check`.
- Manual: inspect generated migration and backfill row counts in a disposable local database.

## Expert skills to apply

- `migration`: prove idempotent backfill, mixed-version safety, and rollback preserving bills.

## Risks and stop points

- A database URL pointing outside local test infrastructure → do not run the migration there.
