---
artifact: plan
schema: 1
feature: 20261002-payment-release-reverification
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Remove extra verification on release and payments

- Feature: `.agents/features/20261002-payment-release-reverification/spec.md`
- Design: `.agents/features/20261002-payment-release-reverification/design.md`
- Implements decisions: D1-D6
- Spec revision: 2 (revalidated: D1-D6 and AC1-AC8 unchanged)
- Depends on: none
- Status: plan-approved
- Estimate: about 100-180 lines of diff across routes, pages, docs and checks; split point: after server and client route changes if the diff exceeds about 400 lines

## Goal

The named doctor, patient and secretary actions use the signed-in Clerk session without an additional reverification dialog. Authentication, role and permission controls, payment truth, and verified-payment release eligibility remain enforced.

## Evidence (checked in the repository)

- `docs/proposed-project.md:29,224`: central requirements now state the user-approved exception.
- `server/src/routes/doctorModuleRoutes.js:49-55,81-132`: route group access controls, document actions, release, and secretary payment endpoints.
- `server/src/routes/patientRoutes.js:46-52,77-90`: patient route group access controls and payment endpoints.
- `server/src/middleware/auth.js:20,71-112,127-164`: personnel MFA is enforced during authentication; role-aware reverification is a separate action-level check.
- `client/src/pages/doctor/DoctorMedicalRequestsPage.jsx:74-80,288-299`: upload/delete/release wrappers and release caller.
- `client/src/pages/patient/PaymentPage.jsx:776-777,1011,1047,1087`: patient payment wrappers and callers.
- `client/src/pages/common/PaymentWorkspacePage.jsx:861-870,1511,1592-1597,1634`: secretary payment wrappers and callers.
- `client/src/pages/opd-staff/StaffPaymentsPage.jsx:10-24`: shared workspace is read-only for OPD staff.
- `server/src/services/medicalRequestService.js:844-856`: verified-payment requirement remains on document release.
- `server/src/services/paymentService.js:651-663,926-958,1090-1142`: QR, hosted checkout, and patient-choice eligibility checks remain in services.
- `server/tests/integration/secretary-medical-requests-flow.test.js:619-626,773-785`: unpaid release is rejected and paid release succeeds.
- `server/tests/integration/patient-flow.test.js:926-1017` and `server/tests/integration/secretary-payment-qr-flow.test.js:381-468`: patient and QR payment state checks.

## Phases

### Phase 1: Align remaining policy documentation

- Update `.agents/rules/project.md` to describe the approved exception, preserving its unrelated dirty changes.
- Update `docs/CLERK_SECURITY_SETUP.md` and the patient, doctor and doctor-secretary module descriptions so setup and role guidance no longer claim those actions trigger a second prompt.
- Keep `docs/proposed-project.md`'s already updated user-approved text and unrelated pending edits intact.

### Phase 2: Remove named API step-up gates

- Remove `requireReverification` from doctor release and four doctor-secretary payment routes in `server/src/routes/doctorModuleRoutes.js`.
- Remove it from patient checkout and `/pay` routes in `server/src/routes/patientRoutes.js`.
- Keep route group auth, role and permission middleware, doctor upload/delete guards, patient profile/document guards, service validation, gateway and webhook code intact.

### Phase 3: Remove matching browser prompts

- Call `releaseDoctorMedicalRequest` directly on doctor release; keep the upload/delete reverification wrappers.
- Call patient payment service functions directly for cash/online choice and hosted checkout; remove the obsolete reverification-specific text in the checkout comment.
- Call the four payment service functions directly from the common payment workspace; maintain errors, loading, refresh, and success feedback. Do not add changes to the read-only OPD staff payment page.

### Phase 4: Verify the scope and behavior

- Check that the seven named routes lack endpoint-level reverification while other protected routes still retain it.
- Run all required checks and record exact outputs; the test harness bypasses production Clerk step-up, so a real Clerk browser check remains required to prove the dialog is absent.
- Run focused payment and medical-request suites for the existing business rules, and inspect the diff for accidental payment-state or authorization changes.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | Project rule and role/security docs | AC8 | Documentation diff review. |
| T1.2 | T1.1 | Doctor release route and page | AC1, AC2, AC7 | Medical-request integration suite, route diff, real Clerk browser release. |
| T1.3 | T1.1 | Patient payment routes and page | AC3 | Patient and QR integration suites, real Clerk browser cash and checkout. |
| T1.4 | T1.1 | Secretary payment routes and shared workspace | AC4 | Payment/medical-request suites, real Clerk browser secretary actions. |
| T1.5 | T1.2-T1.4 | Auth and service boundaries | AC5, AC6 | Auth, payment and medical-request suites; manual review of unchanged guards. |

## Tests

- Existing medical-request suite: unpaid document release remains blocked and paid release succeeds.
- Existing patient suite: unposted bill remains unavailable, cash choice remains an unpaid request, and online choice behaves correctly.
- Existing QR suite: QR amount/state rules and gateway confirmation remain intact.
- Existing auth suite: personnel MFA and unrelated reverification policy remain intact.
- Manual real-Clerk browser check: no second prompt on all named actions, and an unauthorized role is still denied. The legacy test harness bypasses step-up and cannot prove this UI behavior by itself.

## Out of scope

- Remove the secretary's exceptional Verify/Reject payment decision.
- Change personnel sign-in MFA or other sensitive-action reverification.
- Change payment amounts, statuses, gateway/webhook logic, QR lifecycle, or release eligibility.
- Add schema, dependencies, or redesigned UI.

## Acceptance

- Spec: AC1-AC8 covered by this plan.
- Technical: no route group auth or service payment rule changes; preserve unrelated uncommitted edits and the existing staged state; no schema or dependency change.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test`, `npm run test:e2e` from the repository root. Record every actual result and environmental failure.
- Focused commands if the full chain fails: `npm --prefix server run test:auth`, `npm --prefix server run test:patient`, `npm --prefix server run test:doctor`, `npm --prefix server run test:secretary`, `npm --prefix server run test:payment-qr`.
- Manual: doctor release, patient cash and hosted checkout, secretary post/edit/record/QR/exceptional review under real Clerk sessions; unauthorized action denial. Record any untested flow as unverified.

## Expert skills to apply

- None from `.agents/skills/INDEX.md` or the folder scan match this cross-role auth-policy change beyond the SDD workflow skills. Use the high-risk design and independent review gates.

## Risks and stop points

- Removing only the client wrapper would leave server 403 challenges; removing only server middleware would leave an obsolete client wrapper. Change both sides together.
- Payment and release invariants live in services and must not be weakened. If a service edit seems necessary, stop and re-evaluate against the spec.
- The current worktree has staged and unstaged changes in relevant files; the user authorized preserving and editing those exact files. Do not stage, reset, or overwrite unrelated edits.
- The user approved this plan on 2026-10-02 before implementation.
- Revalidated against spec revision 2 on 2026-10-02: the new D7-D9 and AC9-AC13 are assigned only to Plan 2; no Plan 1 decision, task, or acceptance criterion changed. Review 1 remains the evidence for Plan 1.
