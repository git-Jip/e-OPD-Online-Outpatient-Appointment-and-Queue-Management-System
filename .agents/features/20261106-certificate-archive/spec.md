---
artifact: spec
schema: 1
feature: 20261106-certificate-archive
revision: 1
status: spec-approved
risk: high-risk
---

# Certificate archive

- Feature id: 20261106-certificate-archive
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-11-06
- Related decisions: none

## Problem

Doctors can delete an eligible unfinished draft, but their Sent / completed tab has no way to organize finished certificates. The archive needs to preserve the original signed record and the patient's access to it.

- `client/src/components/medical/CertificateRecords.jsx` already exposes Delete draft and views for the three certificate statuses.
- `server/src/services/medicalCertificateService.js` checks draft deletion eligibility and uses issuance status for PDF access and verification.
- `docs/proposed-project.md` preserves released certificates and patient access after expiration.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What can doctors delete? | Keep Delete draft for eligible unfinished drafts. | Signed records support patient downloads, verification, and billing history. |
| D2 | What happens to a sent or completed certificate? | Archive moves it to the doctor's Archived tab. Restore moves it back to Sent / completed. | Doctors can organize their list without changing the signed record. |

## Out of scope

- Revocation, deletion of a prepared or issued certificate, changes to billing or delivery, and new offline write commands.

## Acceptance criteria

- AC1: WHEN a doctor archives their own issued certificate, THE SYSTEM SHALL move the row from Sent / completed to Archived and record the action.
- AC2: WHEN a doctor restores their own archived certificate, THE SYSTEM SHALL move the row back to Sent / completed and record the action.
- AC3: WHILE a certificate is archived, THE SYSTEM SHALL preserve its issuance status, PDF, patient access, verification, and related payment history.
- AC4: IF a certificate is unissued or belongs to another doctor, THEN THE SYSTEM SHALL reject archive and restore requests.
- AC5: THE SYSTEM SHALL continue to show and accept Delete draft only for eligible unfinished drafts.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security and privacy | Apply existing doctor authentication and certificate ownership to both actions. | API integration tests |
| Accessibility | Provide labelled actions, a confirmation, and keyboard-accessible tabs. | Browser test |
| Observability | Audit each successful state change once. | API integration tests |
| Rollback | Preserve data when reverting application code with the additive field in place. | Prisma migration and disposable database validation |

## Change log

- 2026-11-06: User approved reversible archive for sent or completed certificates and deletion only for eligible drafts.
