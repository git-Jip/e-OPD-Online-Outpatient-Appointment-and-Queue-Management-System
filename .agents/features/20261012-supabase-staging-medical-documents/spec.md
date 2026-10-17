---
artifact: spec
schema: 1
feature: 20261012-supabase-staging-medical-documents
revision: 2
status: spec-approved
risk: high-risk
---

# Private medical documents on Supabase staging

- Feature id: 20261012-supabase-staging-medical-documents
- Revision: 2
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-12 (original trial and bounded follow-up)
- Related decisions: none

## Problem

The first staging trial released and downloaded a fictional medical document through the private bucket, then deactivated its DEMO price rule and stopped the local app. Independent review found that a pre-release download refusal, an unpaid-release refusal, and another Patient's direct download denial were not observed. The already released request can support the other-Patient check; a second fictional request is needed for the two pre-release checks.

Facts found in the code:

- `server/src/services/medicalRequestService.js` requires the assigned Secretary to approve a request before Doctor preparation, an active request price rule before upload, and a verified payment record before Doctor release. Patient download is scoped to the owning Patient and a released request.
- `server/src/services/staffOperationsService.js` treats a positive subtotal discounted to zero as a verified `FULL_DISCOUNT` bill with zero payment received.
- `server/src/services/documentStorageService.js` uses the server-side Supabase service-role key for private object upload, replacement/removal, and a short-lived signed URL fetched by the API. Its delete helper does not currently inspect the returned Storage error object, so object inventory is part of this test.
- `server/src/routes/doctorModuleRoutes.js` requires Doctor authorization and reverification for document upload/removal. `server/src/middleware/upload.js` accepts PDF, JPG, and PNG files up to 5 MB.
- The staging clinic-flow report records one fictional confirmed Patient appointment and one linked Doctor/Secretary pair; no second Doctor/Secretary pair is staged.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | How far should the test go? | Exercise request, assigned-Secretary approval, Doctor upload, replacement/removal, full-discount settlement, release, and Patient download. | This checks the complete existing path instead of only storage upload. |
| D2 | How can release be tested without inventing a real payment? | Use one clearly fictional 100% discounted staging bill with amount paid PHP 0. | The app explicitly supports this verified state without money movement. |
| D3 | How should another Patient's access be checked? | Use an available second disposable Patient sign-in and a new fictional staging profile; require a denied direct document request. | Another role cannot prove the cross-Patient boundary. |
| D4 | How should a missing price rule be handled? | Use only the exact clearly fictional PHP 1 medical-certificate rule in staging when needed; reactivate it briefly for the follow-up upload, then deactivate it again. No real payment is made. | Doctor upload requires an active rule; deactivation prevents later staging tests from mistaking the price for clinic policy. |
| D5 | What file and data may be used? | Use small PDFs labeled DEMO with no clinical or personal information and the existing fictional appointment. Retain the first released request and one additional clearly labeled follow-up request and private test PDF for review. | The extra request allows pre-release checks after the first one was already released. |
| D6 | What external activity is allowed? | Use isolated Supabase staging database and private Storage only; disable PhilSMS, SMTP, and PayMongo; keep production and local patient data untouched. | Limits the hosted write and prevents unintended delivery or payment. |
| D7 | What access check cannot be completed now? | Record different-Doctor Secretary access as pending because a second disposable Doctor/Secretary pair is unavailable. | The existing assigned Secretary cannot demonstrate another assignment's denial. |
| D8 | How should the review gaps be closed? | Make one authenticated pre-release owner download attempt and one authenticated Doctor release attempt while the new request remains unpaid; use the distinct second Patient to request the first released document directly. Record status and response shape without tokens or document bytes. | These are the missing observations; a worklist or mailbox state alone is insufficient. |

## Out of scope

- Another Doctor/Secretary pair and cross-assignment access proof: identities are unavailable in this trial.
- Real patient content, a genuine medical certificate, real payment, live SMS/email, PayMongo, and production data or deployment.
- Permanent application-code or schema changes, auth/MFA policy changes, and Storage-policy changes. A local test-only probe may be used if needed for a protected request and must be removed before review; a discovered product defect returns to a separately approved fix.
- Commit or push; neither was requested in this session.

## Acceptance criteria

- AC1: BEFORE any hosted write, THE SYSTEM SHALL verify the exact staging project, TLS certificate and hostname, existing fictional fixture identities, private bucket, service configuration, and pending SMS state.
- AC2: WHEN the first disposable Patient submits a DEMO medical-certificate request tied to the existing fictional appointment, THE SYSTEM SHALL show it to the assigned Secretary and Doctor; a direct authenticated Patient download before release SHALL return no document bytes or signed Storage URL.
- AC3: WHEN the assigned Secretary approves the request, THE SYSTEM SHALL allow the staged Doctor to prepare a DEMO PDF only after the required role and reverification checks.
- AC4: WHEN the Doctor uploads, replaces, removes, and uploads the final DEMO PDF before settlement, THE SYSTEM SHALL retain only the current expected private object and matching request metadata after each step; stale objects shall be absent.
- AC5: IF the Doctor attempts release before verified settlement, THEN THE SYSTEM SHALL refuse it without releasing the document.
- AC6: WHEN the assigned Secretary posts the fictional full discount, THE SYSTEM SHALL record a verified bill with PHP 0 due and PHP 0 received, with no gateway payment.
- AC7: WHEN the Doctor releases the prepared document after settlement, THE SYSTEM SHALL show one released document in the owning Patient's mailbox and permit its download through the API; downloaded bytes shall match the final DEMO PDF.
- AC8: WHEN the second disposable Patient requests the released document directly, THE SYSTEM SHALL deny access without returning document bytes or a signed Storage URL.
- AC9: THE SYSTEM SHALL leave the Storage bucket private, keep the service-role key server-only, avoid real patient information and live delivery, and end with zero pending/processing SMS.
- AC10: THE SYSTEM SHALL retain the labeled released fictional request and one labeled follow-up request with its expected private test PDF, deactivate the temporary PHP 1 price rule, remove any temporary probe, stop the local trial app, and record exact observed results and limitations for independent review.

Acceptance IDs are stable. Each AC maps to one plan, a task, and observed UI/API or read-only database/storage evidence.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Private bucket; server-only service key; owner and other-Patient access checked with real signed-in disposable identities. | Read-only bucket/config inspection; signed-in API outcomes; no key in client or Git diff. |
| Privacy | Demo-only PDF and profile fields; no personal or clinical content in report. | PDF review and sanitized report. |
| Accessibility | Existing UI controls are used; no UI change. | Manual role workflow; no new accessibility claim. |
| Performance | A small PDF should upload and download without timeout. | Observed upload/download outcomes and file size. |
| Observability | Record request/payment status, object counts, audit outcomes, and exact failed checks without secrets. | Read-only staging state and implementation report. |
| Rollback | Stop on wrong target or partial mutation; inspect state before retry. Retain the released fixture; deactivate a temporary rule. | Preflight/after-state and cleanup record. |

## Follow-ups

- Test denial to a Secretary assigned to another Doctor when a second disposable pair is available.
- If any access or object-cleanup defect appears, specify and approve a separate focused fix before changing product code.
- Production certificate-verified migration, deployment, and real-data transfer remain separate work.

## Change log

- 2026-10-12: Spec approved by the user for a fictional Supabase staging medical-document trial.
- 2026-10-12: Revision 2 approved by the user for one additional fictional request and direct proof of AC2, AC5, and AC8 after review round 1. D4, D5, D8, AC2, and AC10 changed; Plan 1 is historical and stale against this revision. No production or live-provider scope changed.
