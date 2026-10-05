---
artifact: review
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 1
status: pass
risk: high-risk
---

# Review 1: Walk-in invitation, server side

- Plan: plan-1-walk-in-invitation-server.md revision 3
- Spec: spec.md revision 3
- Reviewer: fresh independent reviewer agent, 2026-10-06
- Independent from implementation: yes; I made no implementation edits
- Baseline: edb00ba (clean detached baseline worktree confirmed before and after its test)
- Diff scope: uncommitted tracked changes to package.json, server/package.json, server/src/common/validators/staffSchemas.js and doctorModuleSchemas.js, server/src/controllers/staffController.js, server/src/services/staffService.js and walkInService.js, and server/tests/integration/patient-record-claim-flow.test.js; untracked server/src/services/patientInvitationService.js and server/tests/integration/walk-in-invitation-flow.test.js. I inspected the dirty spec r3, approved plan, design, implementation report, prompts, tasks row, and untracked paths for scope. The unrelated patient-question folder was left untouched.
- Expert skills: sdd-review workflow. The indexed and folder-scanned document-module skill does not apply to this server review; no other expert skill matched.

## Round 1 (2026-10-06)

- Scope reviewed: all Plan 1 phases, real tracked diff, and both new untracked server files
- Verdict: **pass**. No blocker or major finding. The full test chain's patient payment failure was reproduced independently on clean edb00ba, so it is pre-existing.

### Checks run by this reviewer

| Command or check | Result |
| --- | --- |
| npm run lint | Exit 0. |
| npm run build | Exit 0; existing >500 kB chunk warning. |
| npm run db:validate | Exit 0 using a placeholder local database URL; schema valid without connection. |
| Disposable local PostgreSQL setup | Migrated all 40 existing migrations on a unique database at localhost:5433; dropped it afterward (exit 0). No schema or migration file was changed. An initial test attempt failed before execution because JWT_SECRET was absent; the rerun used a disposable test-only secret. |
| npm --prefix server run test:walk-in-invitation | Exit 0 on the migrated disposable database. |
| npm --prefix server run test:record-claim | Exit 0 on the migrated disposable database. |
| npm --prefix server run test:secretary-walk-in | Exit 0 on the migrated disposable database. |
| npm --prefix server run test:staff | Exit 0 on the migrated disposable database. |
| npm --prefix server run test:directory-access | Exit 0 on the migrated disposable database. |
| npm run test | Exit 1 at test:patient: unconfigured PayMongo checkout returned 503, then onsite payment returned 409, “An online payment change is in progress,” at server/tests/integration/patient-flow.test.js:969. Suites after test:patient were not reached by this chained command. |
| Clean baseline npm --prefix server run test:patient | Exit 1 with the same 503 then 409 sequence and line 969 on a separate migrated disposable local database. That database was dropped (exit 0); baseline worktree remained clean. |
| git diff --check | Exit 0; Git printed line-ending normalization notices, no whitespace errors. |
| pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20261002-assisted-patient-account-setup | Exit 1: 0 feature warnings; the pre-existing project.md template placeholder and missing document-module mirror remain. |
| npm run test:e2e | Not run. This worktree has no configured Clerk instance for signed-in browser checks; Plan 2 owns the live activation evidence. |

### Decision and acceptance review

| Criterion | Result | Evidence |
| --- | --- | --- |
| D1 eligibility | Met for server slice. New counter records are eligible; selected records use the claimable-shell fields and do not prevent permitted visits when ineligible. | patientInvitationService.js:6-15; walkInService.js:234-293; walk-in-invitation-flow.test.js:253-301. Optional UI control is AC1, owned by Plan 2. |
| D2, D3, D4, D5, D9 | Met or preserved for Plan 1. Staff supplies only an email; no password or backend user creation is added. Visit commits before invitation; online account and counter record remain separate. Self-signup and claim services are unchanged. | patientInvitationService.js:17-39; walkInService.js:294-341; unchanged authService.js guard; diff and tests below. |
| AC2 | Met. Opt-out and missing-email behavior preserve registration, queue, and non-sign-in counter shell. | staffSchemas.js:18-27; walk-in-invitation-flow.test.js:210-241. |
| AC3 | Met for server initiation. Request carries email only; Clerk invitation creation is patient-owned activation, with no staff-known password or patient identity creation. Live credential and consent behavior remains Plan 2 evidence. | patientInvitationService.js:17-39; walk-in-invitation-flow.test.js:309-322. |
| AC5 | Met for server failure paths. Ineligible, unconfigured, rejected, and slow outcomes do not roll back a committed visit, create a local identity, or disclose an account-existence reason. | walkInService.js:294-341; patientInvitationService.js:35-97; walk-in-invitation-flow.test.js:286-364. |
| AC6 | Met for tested server boundary. Counter shell retains synthetic email and null Clerk ID; activated separate account before and during pending claim gets 403 on visits, queue, payments, medical requests and direct document access, and notification list omits counter notification. | walk-in-invitation-flow.test.js:229-241; patient-record-claim-flow.test.js:78-95,216-246,302-308. Live signed-in confirmation remains Plan 2 evidence. |
| AC17 | Met. Email goes into Clerk invitation payload only. Counter email stays synthetic, response omits address, and audit arguments and persisted unconfigured audit rows contain safe outcome codes only. No request body or raw Clerk error is logged. | patientInvitationService.js:27-37,73-96; walkInService.js:297-341; walk-in-invitation-flow.test.js:228-241,303-354. |

AC1 and AC4 are assigned to Plan 2; AC7-AC16 are assigned to Plan 3. Plan 1 does not claim those criteria complete. D6-D8 and accepted ADR 0001 are not altered.

### Task traceability

| Task | Test or code evidence | Result |
| --- | --- | --- |
| T1.1 | New route test without invitation fields, walk-in-invitation-flow.test.js:214-215 | Met |
| T1.2 | Opt-out with email, lines 216-220 | Met |
| T1.3 | Opt-in without email returns 400, lines 210-213 | Met |
| T1.4 | Secretary rejects true, false, and email, lines 197-208; doctorModuleSchemas.js:12-17 | Met |
| T1.5 | Invitation payload contains no password or patient role metadata, patientInvitationService.js:27-33 | Met |
| T1.6 | Unconfigured opt-in preserves visit and queue, lines 221-228; helper lines 20-25 | Met |
| T1.7 | Counter email remains synthetic, lines 229-241 | Met |
| T1.8 | No claim or link, plus pre-link patient-route denial before and during pending claim, patient-record-claim-flow.test.js:78-95,216-246,302-308 | Met |
| T1.9 | Persisted unconfigured audit excludes email, lines 303-307; injected accepted, failed and slow audit writes assert safe outcome fields, lines 331-354; audit call lines 73-90 | Met |
| T1.10 | Search and duplicate flags and selected claimable versus linked and legacy visits, lines 242-301 | Met |
| T1.11 | Generic rejection and bounded unknown outcome, lines 323-354; helper lines 35-38,55-69 | Met |
| T1.12 | staffController.js:83-90 passes resolveClientOrigin(req) through staffService.js:371-381; helper builds /signup, line 32 | Met |

### Findings

No Plan 1 blocker or major finding.

### Scope, safety, and remaining evidence

- The route's existing OPD staff role and operations permission guards remain in server/src/routes/staffRoutes.js; the secretary schema explicitly rejects invitation fields. The server rechecks claimable eligibility during the visit transaction.
- No Prisma schema, migration, persisted field, permission, account role, or status changed. No migration is needed; PATIENT_INVITATION_ATTEMPT uses the existing free-text audit action. The existing authService.js counter-shell binding guard is untouched.
- staffService.js is 927 lines after three required added lines and was already 924 at baseline, above the project's 500-line convention. No new file exceeds 500 lines. Extracting that pre-existing service during this isolated review would expand scope; this debt remains visible.
- Actual inbox delivery, valid or expired activation links, patient-owned username, password and consent, and live pre-link UI access remain unverified. Plan 2's live Clerk check must record them; invitationSent true means Clerk accepted creation, not delivery.
- The full test chain was not green because of the independently reproduced pre-existing PayMongo patient-flow failure. Later suites in the chain were not run by this reviewer. The two sdd-doctor failures are repository-level and pre-existing.
- tasks.md and the approved spec were already dirty before review. I changed only this feature's task row and created this review file; the unrelated patient-question row and folder and detached baseline worktree were preserved.

### Next step

Plan 1 is approved for /sdd-ship when the user asks to commit. Plan 2 remains open for the staff UI and live Clerk activation checks.
