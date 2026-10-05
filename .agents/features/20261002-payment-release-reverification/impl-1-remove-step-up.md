---
artifact: implementation
schema: 1
feature: 20261002-payment-release-reverification
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: Remove extra verification on release and payments

- Plan: `plan-1-remove-step-up.md`
- Part: all
- Date: 2026-10-02
- Spec revision: 1

## Summary

Doctor medical-request release and patient and doctor-secretary payment actions no longer use the extra Clerk reverification middleware or client wrapper. Existing route-group authentication, role and permission checks, personnel sign-in MFA, payment service rules, and verified-payment requirement for document release were not changed. The central requirements and role/security guidance now describe the approved exception.

## Files changed

| File | Change |
| --- | --- |
| `docs/proposed-project.md` | Record the user-approved exception in the authoritative requirements. |
| `.agents/rules/project.md` | Narrow the project security convention to match the exception. |
| `docs/CLERK_SECURITY_SETUP.md` | Correct setup checks for remaining and exempted prompts. |
| `docs/modules/patient/modules.md` | Remove payment from patient action reverification guidance. |
| `docs/modules/doctor/modules.md` | Keep upload/delete step-up and exempt release. |
| `docs/modules/doctor-secretary/modules.md` | Replace payment step-up guidance with payment access controls. |
| `server/src/routes/doctorModuleRoutes.js` | Remove endpoint step-up from doctor release and four secretary payment routes. |
| `server/src/routes/patientRoutes.js` | Remove endpoint step-up from checkout and payment-choice routes. |
| `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx` | Call release service directly; keep upload/delete wrappers. |
| `client/src/pages/patient/PaymentPage.jsx` | Call payment services directly and remove obsolete prompt text. |
| `client/src/pages/common/PaymentWorkspacePage.jsx` | Call secretary payment services directly. |

The worktree already contained staged and unstaged edits in many of these files. The user explicitly authorized preserving and editing those files. No files were staged, reset, committed, pushed, or deployed for this change.

## Deviations from the plan

- None. The authoritative requirements were updated and the user confirmed their wording before the plan was approved.

## Checks (actually run)

| Command | Result |
| --- | --- |
| `npm run lint` | Passed (exit 0). |
| `npm run build` | Passed (exit 0); Vite reported its existing >500 kB chunk warning. |
| `npm run db:validate` | Passed (exit 0); Prisma schema valid. |
| `npm run test` | Passed (exit 0), all 16 chained server suites including auth, patient, doctor, secretary, QR, and operations. |
| `npm run test:e2e` | Passed (exit 0), 8 Playwright auth/public-route checks. Clerk development loading emitted intermittent fetch warnings without test failures. |
| `git diff --check -- <affected files>` | Passed (exit 0); Git only warned about future LF-to-CRLF normalization. |

Pre-existing failures confirmed on the previous commit: none. The repository's existing staged/uncommitted baseline prevented a clean prior-commit comparison and was preserved.

## Manual checks

- Done: inspected the seven route definitions, retained authentication and role middleware, retained upload/delete and unrelated reverification, and checked the service-side paid-before-release and PayMongo confirmation rules remained unchanged.
- Not done: authenticated real-Clerk browser walkthrough for doctor release and every patient/secretary payment action. Existing Playwright tests cover signed-out pages and do not sign in as these roles; the server integration harness bypasses Clerk reverification.

## Notes for the reviewer

- Inspect only the task's listed hunks; the full working-tree diff includes substantial earlier UI changes that were not made for this feature.
- Check that removing step-up from `PATCH /doctor/payments/:id/verify` does not remove the exceptional Verify/Reject business decision; the controller and service remain intact.
- The seven named routes should still reject invalid roles and ineligible payment or medical-request states.

## Outcome metrics

- Lead time: not measured.
- Spec changes after implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: business rules covered by existing integration tests; no real-Clerk step-up walkthrough automated.
- Escaped defects: unknown.
