---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: pass
risk: high-risk
---

# Review 7: Posted bill restoration

- Plan: `plan-7-bill-restoration.md`, approved for spec revision 5.
- Implementation: `impl-7-bill-restoration.md`.
- Reviewer: independent reviewer agent; I made no implementation or test changes.
- Verdict: **pass** for Plan 7 and AC15. This is an archive-restoration verdict, not approval of the separate payment checkout feature.

## Scope and evidence

I read spec r5, the approved plan, implementation report, Plan 5 review, relevant project rules and accepted payment reverification ADR. I inspected the final writer inventory and real diff in the combined dirty `PaymentAndAppointmentPoloshing` worktree at `dd8a0f5`. The payment service also contains extensive unrelated checkout changes, so an isolated Plan 7 patch baseline is unavailable.

| Criterion or task | Result | Evidence |
| --- | --- | --- |
| AC15 / D9-D13 | Met | Both secretary upserts call transaction-owned automatic restore before posting `UNPAID` (`staffOperationsService.js:577-679,803-905`). QR generation, hosted checkout attachment, and cash selection do the same before changing a posted bill to `UNPAID` (`paymentService.js:1251-1294,1890-1949,2136-2189`). `restorePatient` writes one audit inside the caller's transaction (`patientArchiveService.js:247-283`). |
| T7.1 writer inventory and lock | Met | I searched all service writes of `isPosted` and `UNPAID`: consultation and medical-request draft writers use `isPosted: false` (`consultationBillingService.js:44-58`, `medicalRequestService.js:480-489,669-677,775-787`); the reachable posted-unpaid writers are the paths above. Each takes the Patient User lock through `restorePatient` before the state write. |
| T7.2 restore and state distinction | Met | `patient-directory-active-visit-flow.test.js:196-302` tests draft `UNPAID`, posted `REJECTED`, consultation and medical-request posting, and exactly one restore audit. Lines 304-414 cover hosted checkout and cash after `REJECTED`; `secretary-payment-qr-flow.test.js:624-641` covers QR restoration. A draft or still-rejected bill remains archive-eligible. |
| T7.3 failure rollback | Met | `patient-directory-active-visit-flow.test.js:243-264` forces `PATIENT_RESTORED` audit insertion to fail through `support/posted-bill-audit-failure.js:3-48`; the posted state and archive restoration both roll back. |

## Checks

| Check | Result |
| --- | --- |
| `npm --prefix server run test:directory-active` | I ran it: passed, exit 0; the deliberate audit failure returned the asserted error and did not fail the suite. |
| `npm run lint`, `npm run build`, `npm run db:validate` | I ran each: passed, exit 0. |
| `git -c core.autocrlf=false diff --check` on affected tracked files | I ran it: passed. The new active suite and audit helper were read directly. |
| Full `npm run check` | Coordinating agent ran it in this same worktree after my focused check: exit 0, including payment QR and all server suites and Playwright 8 passed. I did not run the full chain myself. |

No blocker, major, or minor finding in the archive paths. The separate payment feature's large diff and gateway behavior need their own review. Real gateway calls and signed-in secretary/patient UI were not exercised here; protected directory interaction and Clerk MFA remain manual checks in `manual-verification.md`.
