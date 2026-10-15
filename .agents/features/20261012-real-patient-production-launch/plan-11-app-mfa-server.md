---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 11: server MFA enforcement and recovery

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D4, D11, D12
- Spec revision: 5
- Status: plan-approved by user, 2026-10-15
- Depends on: independently reviewed Plan 10
- Estimate: two reviewable slices of about 350 lines each; split after enrollment/verification endpoints, before replacing authorization

## Goal

Expose server-verified enrollment, challenge, recovery and step-up operations, then replace Clerk-native second-factor authorization without allowing a Clerk first-factor session to bypass the new gate.

## Evidence

- `server/src/middleware/auth.js:81-121`: authenticated Clerk sessions map to local accounts and currently call `enforcePersonnelMfa`.
- `server/src/middleware/auth.js:124-165`: sensitive actions use Clerk `strict_mfa` or `strict` reverification.
- `server/src/controllers/authController.js:42-80`: Clerk sync reports the user's MFA state.
- `server/src/routes/authRoutes.js:15-35`: login routes already have a rate limiter and a separate legacy-test branch.
- `server/src/services/adminService.js:268`: administrator-assisted MFA recovery requires an offline identity check by hospital staff and a different administrator to reset the factor; the active verifier account must be recorded in the audit.

## Phases

1. Add narrowly scoped authenticated routes for MFA setup, confirmation, challenge, recovery-code use, factor reset and status. Enrollment routes must remain reachable while the rest of the personnel API is blocked. Bind every operation to server-validated Clerk user ID and session ID; reject missing, revoked or mismatched sessions. Add per-account/IP throttling and audit without codes/secrets.
2. Use server-owned assurance for all five roles. Personnel need enrolled and verified assurance before workspace or protected API. A patient enrolled voluntarily needs assurance on later sessions. Keep role, permission, account-status and patient-record checks intact.
3. Replace the Clerk `strict_mfa` dependency for sensitive API actions with recent server-side proof; preserve accepted ADR 0001/0002 exceptions. Preserve the existing additional first-factor requirement where specified, or fail closed until its production-equivalent is verified. For administrator-assisted recovery, require and validate a named active staff verifier distinct from the resetting administrator and target, record the verifier and offline method in success and partial audits, revoke sessions, and require staff reenrollment.
4. Keep the new path behind a fail-closed release switch until Plan 12 client and Plan 13 production-equivalent checks pass. Never turn off the old gate as an interim shortcut.

## Tasks and traceability

| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T11.1 | T10.2 | authenticated factor endpoints | AC19 | session-binding, replay, rate-limit and revocation integration tests |
| T11.2 | T11.1 | staff and optional-patient middleware | AC16 | five-role allow/deny API tests, client-bypass tests |
| T11.3 | T11.2 | sensitive actions and recovery | AC20, AC22 | pre-side-effect, exception, distinct-active-verifier, audit and revocation tests |

## Out of scope

No Supabase Auth migration, relaxing MFA, hosted database apply, public traffic, historical import, new business actions, live payment, or SMS. UI changes belong to Plan 12; other spec exclusions remain.

## Acceptance and verification

- AC16, AC19 and AC20 are owned here. A valid Clerk token alone never authorizes a personnel operation. Assurance is bound to the same user and session and expires/revokes correctly.
- Run focused auth/authorization integration tests, `npm run lint`, `npm run build`, `npm run db:validate`, and `git diff --check`; independently review the exact diff.
- Expert skills: `surgical-patch` for preserving middleware contracts; `migration` for simultaneous old/new gate compatibility.
- Stop on ambiguous first-factor step-up equivalence or any route that can reach a side effect before its check.
