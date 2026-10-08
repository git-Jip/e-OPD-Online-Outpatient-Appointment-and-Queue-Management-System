---
artifact: plan
schema: 1
feature: 20261002-assisted-patient-account-setup
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 4: Transfer the new record on code redemption

- Feature: .agents/features/20261002-assisted-patient-account-setup/spec.md
- Spec revision: 5
- Design: .agents/features/20261002-assisted-patient-account-setup/design.md, revision 5
- Implements decisions: D4-D5, D7-D8, D10-D11
- Depends on: Plan 3 provenance, issuance guard and additive migration
- Status: plan-approved; user approved revision 2 on 2026-10-08.
- Approval note: the revision-4 review does not establish this new automatic path; revision 2 requires fresh implementation evidence and independent review.
- Estimate: about 300-400 changed lines plus focused regressions; split shared transfer extraction from automatic redemption if the reviewable diff exceeds 400 lines

## Goal

Redeeming a valid same-registration code connects the newly created counter Patient to the first eligible authenticated account without later staff approval. Older pairings still require physical ID, exact-account staff confirmation and strict MFA. Both paths preserve a single Patient owner, record history, pending-request evidence, notification and audit.

## Evidence checked in this worktree

- server/src/services/patientAccountPairingService.js:164-293 currently binds a code to a patient account but leaves ownership unchanged.
- server/src/services/patientAccountConnectionService.js:19-209 requires physicalIdChecked true for every transfer, fetches live Clerk session and performs a serializable transfer with audit.
- server/src/services/patientRecordClaimService.js contains the historical claim submit, approval and withdrawal paths; the old note-only approval cannot remain an ownership bypass.
- server/src/routes/patientRoutes.js:79-88 permits bind/current/cancel before profile completion; server/src/routes/staffRoutes.js:83-96 exposes staff completion and exact-target pending/refusal.
- server/prisma/schema.prisma:641-698 defines unique claim pair, pairing and Patient ownership relations. Patient.userId is single-owner.
- server/src/services/walkInService.js:287-295 records patientSource NEW/EXISTING; source alone is insufficient at redemption without Plan 3's signed and persisted provenance.

## Phases

### Phase 1: Keep one guarded transfer core

- Share the existing serializable Patient.userId transfer, shell retirement, notification move and audit work between modes. Extract a small helper rather than making patient binding call the staff-only endpoint or duplicating ownership writes.
- Immediately before the local decision, validate the bound/live Clerk session and exact Clerk User identity; fail closed on provider outage or revoked/changed session. Recheck receiving User's verified email, consent, active PATIENT status and no owned Patient. Do not promise atomic revocation with Clerk across services.
- In the transfer transaction lock the pairing, target Patient and receiving User. Recheck code status/expiry, 15-minute registration deadline for automatic mode, ownership, appointment provenance and visit count, competing claims and account/session binding. Consume the pairing in the same commit as ownership. A failed audit or notification write aborts transfer, not the earlier visit.
- Preserve Patient ID and related visits, queue, payments, documents and notifications. Do not create a second Patient, new visit, pending request or merge. Accurate audit distinguishes code-redemption automatic mode from ID-checked staff mode; automatic notification must not say staff checked ID.

### Phase 2: Same-registration automatic mode

- On patient POST bind, after existing authenticated patient reverification, validate the code and bind it to the first eligible User/session, then complete the new-record transfer before returning success. Neither client nor staff sends an ownership target, email, account ID or physical-ID flag. The route returns a committed ownership status, not a premature BOUND success.
- Reject wrong, expired, cancelled, used or reissued code; selected/pre-existing/resumed target; deadline exceeded; earlier visit; already-owned or switched account; pending request from another account; same account with a request for a different target; concurrent redemption. Status refresh resolves a lost response without replaying the code.
- Before commit, counter-record history remains inaccessible. After commit, only the new owner sees it through existing access checks. A code cannot authorize access while the account is incomplete or the transaction failed.

### Phase 3: Preserve pre-existing ID-checked mode

- A pairing with null registration provenance remains presentation only. Staff preview the exact authenticated receiving account, check physical ID against the selected counter record and explicitly complete under PATIENT_RECORD_CLAIM_REVIEW and current strict MFA. Missing ID or changed session/target fails.
- Keep each earlier PENDING request's submitted evidence, status and history. The sole eligible requesting account can connect without a new visit. A pending request from a different account or a different target stops automatic connection and needs target-scoped staff resolution or withdrawal. Refusal requires reason, patient notification and audit; only the claimant may withdraw.
- A prior terminal request is not rewritten as a fresh request. Existing claims stay retrievable. Guard or retire any old note-only approval route so a cached UI cannot bypass pairing/ID/account checks. Do not release the server slice while the corresponding staff UI is unavailable.

## Tasks and traceability

| Task | Depends on | Files/area | Primary AC | Test or manual evidence |
| --- | --- | --- | --- | --- |
| T4.1 | Plan 3 | ownership and access boundary | AC6, AC8 | invitation-only and older code-only denied; valid new code commits before history access |
| T4.2 | T4.1 | pending request service | AC11, AC12 | existing evidence/status preserved; same claimant connects with ID; refusal reason, notification, withdrawal |
| T4.3 | T4.1 | transfer transaction | AC13, AC24 | Patient ID/history stable; one owner, audit, races and session switch denied |
| T4.4 | T4.2 | conflicts and target-specific resolution | AC21 | other-account or other-target PENDING blocks; bounded staff detail, no silent override |

## Tests

- Focused service/API integration on disposable local Postgres for new code auto-transfer, old code awaiting staff, missing ID, wrong staff, revoked permission/MFA, target mismatch, provider outage, changed Clerk user/session, account already owning a Patient, conflicts and previous terminal claims.
- Race and replay cases: two redeeming accounts, same account double request, concurrent profile creation, cancellation/withdrawal/refusal racing transfer, expired 5/15-minute limits and lost response recovery.
- Snapshot Patient ID and attached appointment, queue, payment, document, notification and claim rows before/after. Test audit or notification failure rollback. Confirm no new visit and no pre-transfer access.

## Out of scope

- Staff-created passwords; phone/SMS or email-free access; ownership by email/invitation/demographics; merging populated Patient records; weakening older-record ID, separate permission, strict MFA or audit; changing pending-account portal gates; a new asynchronous review worklist; doctor-secretary connection authority.
- Patient/staff presentation: Plans 5-6. Separate Record links retirement: Plan 7.

## Acceptance

- Primary spec criteria: AC6, AC8, AC11-AC13, AC21 and AC24.
- A valid new code can transfer only the just-created Patient before both deadlines. A pre-existing code cannot transfer without staff's physical-ID and exact-account decision. Failed transfer cannot undo care.
- No route can bypass the same ownership checks. The old note-only approval path is proof-gated or disabled before release. No file exceeds 500 lines.

## Verification

- Commands after implementation: npm run lint; npm run build; npm run db:validate; npm --prefix server run test:account-pairing; npm --prefix server run test:account-pairing-api; npm --prefix server run test:account-connection; npm --prefix server run test:record-claim; npm run test on the disposable local database.
- Manual after Plans 5-6: new code immediate access, older code awaiting ID/account check, pending request resolution and strict MFA, failure preserving queue.
- Independent reviewer checks real diff, transaction/route authority and negative evidence against spec revision 5.

## Expert skills to apply

- migration: preserve older pairing/claim readers and writers while introducing the new ownership mode.

## Risks and stop points

- If the transfer cannot be atomic with code consumption and audit, stop and revise the plan before adding a shortcut.
- Clerk session validation is live but not atomic with revocation. Record the exact check and fail closed on fetch failure; never treat email match as proof.
- Do not expose the new path to users or retire the old page until Plans 5-7 and live checks pass.
