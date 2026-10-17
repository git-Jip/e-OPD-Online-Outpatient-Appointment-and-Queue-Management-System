---
artifact: spec
schema: 1
feature: 20261012-production-data-boundary
revision: 1
status: spec-approved
risk: high-risk
---

# Production data boundary and fictional pilot

- Feature id: 20261012-production-data-boundary
- Revision: 1
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, 2026-10-12
- Related decisions: none

## Problem

The first public deployment needs a defined data boundary before anyone provisions a database or copies records. The current local database contains development activity, while Supabase staging contains fictional trials and SMS delivery evidence. Neither is an approved source for a real-clinic production transfer. A public pilot also needs an access restriction: the current app presents patient sign-up whenever Clerk is configured.

Facts found in the repository:

- `docs/SUPABASE_MIGRATION_SCOPE.md` records 40 local users, 18 patient profiles, 45 appointments, 23 queue entries, 22 medical requests, and 25 payments, but no record-level authority assessment. Its two tested backups remain on the source computer; no off-device copy exists.
- `docs/SUPABASE_MIGRATION_SCOPE.md` expressly reserves any real-data transfer for a later decision with an authoritative source, hospital authorization, identity/file mapping, backup recovery, and cutover plan.
- `server/prisma/seed.js` creates system roles and permissions. `server/prisma/demo-seed.js` is a separate script that creates demo operational records and is not an approved migration source.
- `client/src/pages/auth/SignUpPage.jsx` renders Clerk patient sign-up when Clerk is configured; the current app has no demonstrated invite-only pilot gate.
- `docs/proposed-project.md` requires a claimed production Clerk application and production keys before real launch. It also requires verified linking for any pre-existing hospital record brought online.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What is the first public deployment for? | A controlled pilot using fictional records only. | Real clinic launch checks and hospital data authorization remain open. |
| D2 | Should local e-OPD operational records enter the first deployed database? | No. Start clean; copy no local users, patients, appointments, queues, bills, payments, documents, notifications, or audits. | The local database has not been established as an authoritative hospital source and contains development activity. |
| D3 | Where should public pilot records live? | In a fresh, separate pilot database; do not reuse the current Supabase staging database. | Staging contains earlier test records and SMS delivery evidence that should remain private. |
| D4 | What access and integrations are allowed in the pilot? | Only designated disposable test accounts and fictional care records; keep live SMS, patient email invitations, and PayMongo off. Restrict patient sign-up before exposing a public pilot URL. | Prevent accidental real registration, messaging, and charges. |
| D5 | Is a clean start approved for eventual real clinic use? | No. An authorized hospital representative must approve the real-clinic data plan, including how active records and obligations will be handled, before real use. | An empty system could omit active appointments, bills, or patient history. |
| D6 | May fictional pilot data be promoted to real-clinic production? | No. Keep pilot data isolated; start any later real-clinic environment under its own approved cutover plan. | Demo history must not become patient history. |

## Out of scope

- Copying local or staging operational rows, medical files, Clerk development identities, or delivery records into the pilot or a real-clinic database.
- Deploying a public site, provisioning the pilot database, changing sign-up behavior, enabling integrations, or migrating any schema in this specification step. These require an approved plan and separate authorization to execute.
- Selecting the authoritative hospital source or designing a historical-data transfer. The user chose no transfer for the fictional pilot; a real-clinic decision remains gated on hospital approval.
- Declaring the current branch ready for real patient care.

## Acceptance criteria

- AC1: WHEN a pilot database is provisioned, THE SYSTEM SHALL use a fresh database isolated from local development, existing Supabase staging, and any future real-clinic production database.
- AC2: WHEN the pilot schema and system roles are initialized, THE SYSTEM SHALL contain no copied local or staging operational rows, documents, identity links, or delivery records.
- AC3: WHILE the public fictional pilot is available, THE SYSTEM SHALL allow only designated disposable test accounts to enter protected workflows and SHALL prevent public patient registration.
- AC4: WHILE the public fictional pilot is available, THE SYSTEM SHALL not send live operational SMS or patient invitations or create live PayMongo charges.
- AC5: WHEN pilot fixtures are created, THE SYSTEM SHALL label care and billing records as fictional and use non-deliverable contact values.
- AC6: IF real-clinic use or a transfer of existing records is proposed, THEN the launch process SHALL require documented approval from an authorized hospital representative, an authoritative source assessment, disposition of active appointments and financial obligations, and a separately reviewed cutover and recovery plan before patient data is used.
- AC7: THE SYSTEM SHALL not promote fictional pilot records or files into a real-clinic production environment.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Prove the pilot access gate blocks an uninvited new account; keep secrets server-side. | Protected sign-in and registration checks before a public URL. |
| Privacy | Verify no local/staging patient rows or documents are copied and pilot contacts are non-deliverable. | Source/target counts, fixture inventory, and private storage check. |
| Accessibility | Not applicable to the data-boundary decision; any later sign-up/access UI change must meet project UI checks. | Later implementation review. |
| Performance | Not applicable to this decision; load readiness belongs to launch planning. | Later launch review. |
| Observability | Record database identity, row counts, seed actions, and integration-disabled proof without secrets or patient details. | Provisioning report and independent review. |
| Rollback | Keep local and existing staging databases untouched; stop pilot writes and restore the isolated pilot from a tested backup if needed. | Recovery rehearsal in a later plan. |

## Follow-ups

- Plan the pilot's isolated database, private document storage, access gate, safe fixture provisioning, and deployment checks. Do not assume invite-only access already exists.
- Obtain authorized hospital approval and a real-clinic data disposition before any real patient launch. Reassess whether historical records must be transferred or handled outside e-OPD.
- Verify actual production connection security, migration history, independent backup recovery, Clerk production configuration, and remaining launch checks separately.

## Change log

- 2026-10-12: Revision 1 approved by the user for a clean, restricted fictional pilot and a separate hospital-approved real-clinic decision.
