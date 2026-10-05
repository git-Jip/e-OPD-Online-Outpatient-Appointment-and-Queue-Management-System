# 0001: Reverification exceptions for release and payments

- Status: accepted
- Date: 2026-10-02
- Source: `.agents/features/20261002-payment-release-reverification/spec.md` (D1-D5)

## Context

The extra Clerk reverification dialog interrupts doctor document release and patient and doctor-secretary payment workflows. Normal access checks and payment-state rules already apply at the route and service layers.

## Decision

Do not require an additional Clerk reverification challenge for doctor medical-request document release or patient and doctor-secretary payment actions. Continue requiring a valid session, role and permission access, and personnel MFA at sign-in. Keep reverification on all other protected actions. Keep gateway confirmation, secretary payment review rules, and verified payment before document release.

## Consequences

- The named workflows have fewer verification prompts.
- A stolen active session has less friction on these actions; normal session protection, authorization, audit, and payment-state checks remain critical.
- New payment and release routes must follow this exception only when they implement the same approved actions.
