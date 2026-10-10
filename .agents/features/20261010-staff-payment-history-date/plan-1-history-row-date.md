---
artifact: plan
schema: 1
feature: 20261010-staff-payment-history-date
revision: 1
status: plan-approved
risk: standard
---

# Plan 1: Label dates in personnel payment history rows

- Feature: `.agents/features/20261010-staff-payment-history-date/spec.md`
- Implements decisions: D1, D2, D3
- Spec revision: 1
- Depends on: none; ship the separate approved Secretary dialog follow-up before this change because it shares the payment area.
- Status: plan-approved
- Estimate: about 20-35 lines of source and documentation diff; no split needed.

## Goal

Doctor Secretary and OPD Staff can see an accurately labelled date and time on each verified History row without opening the receipt. Other payment views and actions remain as they are.

## Evidence (checked in the repository)

- `client/src/pages/common/PaymentWorkspacePage.jsx:123` formats readable payment date/times and returns `Not recorded` for unusable values.
- `client/src/pages/common/PaymentWorkspacePage.jsx:331` defines the shared payment row; the provisional local `:389` line uses a generic transaction-date label and must be adjusted to D2.
- `client/src/pages/common/PaymentWorkspacePage.jsx:880` defaults History to verified records; `:1871` passes History context into each row in the provisional diff.
- `client/src/pages/doctor-secretary/SecretaryPaymentsPage.jsx:255` and `client/src/pages/opd-staff/StaffPaymentsPage.jsx:10` use the shared workspace. Patient payment history uses a separate page.
- `docs/proposed-project.md:259`, `docs/modules/doctor-secretary/modules.md:249`, and `docs/modules/opd-staff/modules.md:168` describe personnel payment history without a row date.

## Phases

### Phase 1: Render an accurate History-only date

- Update the provisional shared row to show `Paid` when `paidAt` is usable, `Verified` when only `verifiedAt` is usable, or `Date not recorded` when neither is usable.
- Preserve the existing date/time formatting, row selection, and the receipt. Keep Current rows and the separate Patient history unchanged.

### Phase 2: Synchronize the descriptions

- Add the narrow History-row date rule to `docs/proposed-project.md` and the corresponding Doctor Secretary and OPD Staff module paragraphs. Do not alter payment status or workflow descriptions.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `PaymentWorkspacePage.jsx` History date | AC1, AC2, AC3 | Independent diff review of paid, verified-only, missing, and invalid timestamp handling. |
| T1.2 | T1.1 | Shared row call sites and existing receipt | AC4, AC5 | Inspect Current/History branch, role callers, and unchanged receipt/actions; signed-in role check if available. |
| T1.3 | T1.2 | Project and two module documents | D1, D2 | Compare all three passages to the approved spec. |

## Tests

- Paid, verification-only, and no usable date -> focused render or browser check using existing safe demo data when available; otherwise independent source review records the fixture limit.
- Current row, Patient history, receipt, and payment controls -> inspect unchanged paths and run branch browser smoke.
- No payment submission, exception resolution, or external gateway action is part of verification.

## Out of scope

- Patient payment history and Current worklist dates.
- Persisted timestamps, gateway reconciliation, billing states, receipt content, or payment permissions.

## Acceptance

- Spec: AC1-AC5.
- Technical: date text is based only on existing fields; no server, schema, permission, or payment-action change; no migration.

## Verification

- Commands: `git diff --check`, `npm run lint`, `npm run build`, and branch-targeted `npm run test:e2e` when its local Clerk/Vite setup is available.
- Manual: in disposable Secretary or OPD Staff sessions, inspect a verified History row and confirm Current rows lack the line. Do not initiate or resolve a payment.

## Expert skills to apply

- `document-module`: inspect the actual shared workspace before revising the two role module paragraphs. Its referenced `module-documentation.md` and `documentation-style.md` rule files are missing in this checkout, so use `AGENTS.md`, `project.md`, and `writing-specs.md` for the narrow prose edit and record that limit.

## Risks and stop points

- A verification-only timestamp could be mistaken for payment time -> use the `Verified` label, and do not fall back under a `Paid` label.
- The shared component serves two personnel roles -> preserve both, and do not extend the line to the separate Patient page.
