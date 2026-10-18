---
artifact: spec
schema: 1
feature: 20261019-secretary-price-rules
revision: 1
status: spec-approved
risk: high-risk
---

# Secretary price rules by doctor

- Feature id: 20261019-secretary-price-rules
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk (money, authorization, data migration)
- Approved by: user, 2026-10-19
- Related decisions: none

## Problem

Price Rules is currently an Administrator-only page and API. The rates are shared globally, so moving only the menu would let a Secretary change every doctor's prices or leave the feature inaccessible.

Facts found in the code:

- `client/src/App.jsx`, `client/src/components/navigation/dashboardNavigation.js`, and `client/src/pages/administrator/AdminDashboard.jsx` place the page under Administrator.
- `server/src/routes/adminRoutes.js` restricts its endpoints to Administrator; `server/src/services/roleService.js` requires `MANAGE_PRICE_RULES` for that role.
- `server/prisma/schema.prisma` gives `ServicePriceRule.code` a global unique key and no doctor relation.
- `server/src/services/consultationBillingService.js`, `server/src/services/medicalRequestService.js`, `server/src/services/doctorService.js`, and `server/src/services/staffOperationsService.js` read shared prices.
- `DoctorSecretary.assignedDoctorId` identifies the Secretary's current doctor. Medical requests may have no appointment or doctor.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Who manages prices? | Secretaries create and edit every price type only for their currently assigned doctor. | The user wants each doctor's pricing under their Secretary. |
| D2 | What happens to Administrator access? | Remove the Administrator menu, page access, and price editing API access. | Hiding the menu alone leaves access available. |
| D3 | How is the role renamed? | Show “Secretary” in visible labels; retain the `DOCTOR_SECRETARY` internal code and existing accounts. | Avoid an account migration. |
| D4 | How are existing and future doctors initialized? | Copy current shared rates into every current doctor's price set and use those shared rates as the starting set for future doctors. | Existing fees must continue working. |
| D5 | How are unassigned medical requests priced? | Keep existing shared rates as a read-only fallback for requests without a doctor. | Preserve the current request workflow. |
| D6 | What happens to existing bills? | Keep their recorded amounts and historical line items unchanged. | Price changes apply to future charges only. |

## Out of scope

- Doctors and OPD Staff editing prices.
- Changing the internal role code or existing account identities.
- Reassigning doctorless medical requests or changing their submission workflow.
- Retroactive recalculation of bills.

## Acceptance criteria

- AC1: WHEN a Secretary opens Price Rules, THE SYSTEM SHALL show only their currently assigned doctor's rates and allow creating, updating, and activating or deactivating those rates.
- AC2: IF a Secretary attempts to read or change another doctor's rate by API request, THEN THE SYSTEM SHALL reject the request without changing data.
- AC3: IF an Administrator or another role attempts to access price management, THEN THE SYSTEM SHALL deny access and omit the Administrator Price Rules navigation and dashboard shortcut.
- AC4: WHEN the data migration runs, THE SYSTEM SHALL retain shared rates and existing bills while creating one starting copy of each shared rate for every current doctor; retries shall not duplicate copies.
- AC5: WHEN a new doctor is created, THE SYSTEM SHALL give that doctor starting copies of the shared rates.
- AC6: WHEN a future appointment or doctor-linked medical request is priced, THE SYSTEM SHALL use that doctor's active rate; a doctorless medical request shall use the read-only shared fallback.
- AC7: WHEN a Secretary prepares a bill, THE SYSTEM SHALL offer and accept only their assigned doctor's active price rules.
- AC8: THE SYSTEM SHALL display “Secretary” in user-facing role labels while retaining the `DOCTOR_SECRETARY` internal code, account links, and route structure.
- AC9: THE SYSTEM SHALL retain price change audit records, validation, and the existing extra reverification for create and update actions.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Check current doctor assignment at the server on each management and billing request; deny cross-doctor IDs. | Focused authorization integration tests. |
| Privacy | No new patient data or exposure. | Diff review. |
| Accessibility | Price Rules navigation and form remain keyboard usable with visible labels. | UI review. |
| Performance | Doctor-scoped price lookups use indexed doctor and code fields. | Schema review and query checks. |
| Observability | Preserve actor and rule ID in price change audit records. | Integration tests. |
| Rollback | Keep global rates and existing bill references; provide a documented rollback path for the additive schema and copied rows. | Migration review. |

## Follow-ups

- Live deployment and production data migration require a separate authorized rollout.

## Change log

- 2026-10-19: revision 1 approved after the user confirmed D1-D6.
