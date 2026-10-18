---
artifact: implementation
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 3: Doctor-scoped price use

- Plan: `plan-3-price-consumers.md`
- Part: all
- Date: 2026-10-19
- Spec revision: 1

## Summary

Patient previews and future appointment-linked charges use the appointment doctor's active rates. Doctorless requests continue using shared fallback rates. Secretary billing lists the assigned doctor's prices, rejects another doctor's rule ID, and preserves bill snapshots after a rate changes or is deactivated.

## Files changed

| File | Change |
| --- | --- |
| `server/src/services/doctorService.js`, `server/src/services/consultationBillingService.js` | Doctor directory and consultation pricing. |
| `server/src/services/medicalRequestService.js`, `server/src/common/validators/patientSchemas.js`, `server/src/controllers/patientController.js` | Scoped medical request preview, bill, and saved document behavior. |
| `server/src/services/staffOperationsService.js`, `server/src/services/paymentService.js`, `server/src/services/doctorModuleService.js` | Secretary selection, scoped billing, and legacy/new bill serialization. |
| `client/src/pages/patient/MedicalRequestsPage.jsx`, `client/src/services/patientService.js` | Appointment-aware price preview. |
| `server/tests/integration/doctor-price-rules-flow.test.js` and updated patient, staff, operations, Secretary fixtures | Doctor separation, billing snapshots, fallback, and regression coverage. |

## Deviations from the plan

- None. Existing manual charge behavior remains available; a submitted price-rule ID is always checked against the assigned doctor.

## Checks (actually run)

- Focused doctor-price test, `test:operations`, `test:secretary`, lint, build, schema validation, diff check: pass.
- `test:patient` reaches an unrelated `priorityRequest.findUniqueOrThrow` fixture failure at line 493; `test:staff` stops at patient-search ordering at line 276 before pricing assertions. Baseline reproduction not run.
- `npm run test` stops earlier in unchanged `test:auth` at archive-route assertion line 424. `npm run test:e2e`: 45/45 pass.

## Manual checks

- Done: Local database integration test with two doctors, linked and doctorless requests, and preserved bills after a rule edit and deactivation.
- Not done: Signed-in production billing or external payment flow.

## Notes for the reviewer

- Check transaction and concurrency behavior around Secretary reassignment and bill creation. The focused test changes assignment between requests but does not race simultaneous writes.
- Applied `sdd-implement` and `migration` skills.

## Outcome metrics

- Lead time: not measured. Spec changes: 0. Review rounds: 0. Escaped defects: unknown.
