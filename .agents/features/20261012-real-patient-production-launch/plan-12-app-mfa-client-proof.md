---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 12: MFA client flow and production-equivalent proof

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D4, D11, D12
- Spec revision: 5
- Status: plan-approved by user, 2026-10-15
- Depends on: independently reviewed Plans 10 and 11
- Estimate: two slices of about 350 lines each; split between sign-in/enrollment and account-security/recovery UI

## Goal

Use Clerk Hobby for first-factor sign-in and e-OPD for authenticator challenge, optional patient enrollment, recovery codes, and sensitive-action prompts. Prove the complete flow before any production switch.

## Evidence

- `client/src/pages/auth/LoginPage.jsx:1`: primary sign-in uses Clerk's legacy hook and Clerk second-factor choices.
- `client/src/pages/auth/ClerkSecurityPages.jsx:508-574`: enrollment and backup codes call Clerk paid MFA methods.
- `client/src/hooks/useReverifiedAction.js:1-57`: sensitive actions respond to Clerk reverification errors.
- `client/src/App.jsx:74-77`: personnel enrollment routes already exist.
- `docs/proposed-project.md:21-29`: public registration, optional patient MFA, mandatory staff MFA and recovery are current product behavior.

## Phases

1. Replace Clerk-native MFA enrollment and challenge surfaces with e-OPD API-backed pages. Keep Clerk password/email-code/Google, consent, role routing and invitation behavior. Do not display protected personnel content while the application factor is pending.
2. Preserve optional patient MFA and one-time recovery-code display/use. Adapt account-security and sensitive-action prompts to server responses without bypassing doctor, staff or admin checks. Show the administrator's offline-verifier account input during assisted recovery (AC22).
3. In a disposable environment with Clerk Hobby-equivalent settings, exercise all five roles, both valid and wrong/replayed codes, lost-factor recovery, session switching/sign-out, direct API calls, and the named action exceptions. Review the revised security setup and proposed-project documentation, then enable the replacement path only after independent security review. Hosted deployment and public traffic remain separate launch decisions.

## Tasks and traceability

| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T12.1 | T11.3 | patient MFA and role-aware UI | AC17 | patient opt-in/opt-out and staff-flow browser tests |
| T12.2 | T12.1 | production-equivalent negative checks | AC21 | five-role browser/API matrix and independent review |

## Out of scope

No Supabase Auth migration, weakening staff MFA, hosted schema apply, public traffic, historical import, live payment, or SMS. Other spec exclusions remain.

## Acceptance and verification

- AC17 and AC21 are owned here. A real patient can choose MFA; staff cannot skip it. The full flow works without Clerk's paid MFA methods under production-equivalent settings.
- Run focused client and API tests, `npm run lint`, `npm run build`, `npm run db:validate`, `npm run test:e2e` where configured, and `git diff --check`. Record any unrun checks and independently review before production configuration.
- Expert skills: `surgical-patch` for preserving existing sign-in behavior; `verify-and-stop` for the five-role gate.
- Stop if a paid Clerk method remains in the production path or if a direct API call bypasses MFA.
