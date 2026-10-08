# 0002: Account-connection reverification exception

- Status: accepted
- Date: 2026-10-08
- Source: `.agents/features/20261002-assisted-patient-account-setup/spec.md` (proposed revision 6, D7)

## Context

OPD staff must use an authenticator at sign-in before the personnel workspace or protected API accepts their session. Issuing a patient account code and deciding a counter-record connection currently trigger an additional Clerk reverification prompt. Patient redemption of that code also triggers a Clerk email-code or other available-factor prompt. During the signed-in counter handoff, the staff prompt delayed code issuance until the short-lived handoff expired.

## Decision

For authorized OPD staff account-connection actions, do not require another Clerk reverification prompt after authenticator-backed personnel sign-in. This exception covers new and pre-existing record code issuance, staff completion of a pre-existing record connection, and refusal of a pending record-link request. Until the legacy Record links routes are retired, their approval and rejection decisions use the same rule and must still pass all ownership proof. Patient redemption of a counter code also does not request another Clerk email-code or authenticator challenge after patient sign-in. Keep the active personnel MFA gate, `PATIENT_RECORD_CLAIM_REVIEW`, verified patient email and consent, applicable physical-ID and exact-account checks, short-lived code and encounter limits, conflict checks, and attributable audit. Keep reverification for unrelated protected staff and patient actions.

## Consequences

- A signed-in, authorized staff member can complete these counter actions without a second code prompt; a signed-in patient can redeem the counter code without another email prompt.
- Someone with access to an unattended active staff or patient session has less friction to issue or redeem a code. Session protection, permission checks, physical-ID checks for older records, code limits, ownership proof, and audit therefore remain essential.
- This extends the exception list in decision 0001 for the named account-connection actions only; it does not remove personnel MFA at sign-in.
