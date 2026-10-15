---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 8: Repair the production access seed

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D3, D8
- Spec revision: 2
- Depends on: reviewed Plan 7 preflight and the 42 applied production migrations
- Status: plan-approved (approved by user, 2026-10-14)
- Estimate: about 160 lines of code and focused tests; no split expected

## Goal

Add a guarded, one-time command that brings the empty production project's role-permission seed into exact alignment with the release code, then rerun the read-only preflight. It must not import users, patients, or files.

## Evidence

- `server/src/services/roleService.js:9`: the release defines 11 permissions; production Table Editor showed 9 on 2026-10-14, missing `PATIENT_RECORD_CLAIM_REVIEW` and `ARCHIVE_PATIENT_DIRECTORY`.
- `server/src/services/roleService.js:89`: the release defines 17 default grants; production showed 13, missing the four grants involving those two permissions.
- `server/src/services/roleService.js:107`: the ordinary seed upserts every role and permission in separate statements, including updates to existing descriptions. A narrower repair avoids unrelated writes.
- `server/scripts/lib/productionEmptyPreflight.js:27`: an existing parser pins the production project and enables certificate-verifying TLS.
- `server/scripts/lib/productionEmptyPreflight.js:101`: the preflight checks exact seed membership; its hosted execution stopped at `permission-seed` without a write.
- `server/prisma/schema.prisma:221`: Role, Permission and RolePermission already exist. This is row-data repair, so no schema migration is needed.

## Design and tasks

1. **T8.1 — Guarded repair code (AC2, AC11, AC14, AC15).** Add a server-only command using the pinned production connection parser. Default to a read-only preview; require an explicit `--apply` flag for writes. In one transaction, lock the three seed tables, verify the exact observed 5-role/9-permission/13-grant baseline, and verify that operational tables remain empty. Abort on any unexpected role, permission, grant, or nonempty operational table. Insert only the two missing permissions and four missing grants from the approved code definitions. Re-read and verify the complete 5/11/17 seed before commit. Roll back on failure; never print credentials or record contents.
2. **T8.2 — Offline proof (AC14, AC15).** Test wrong project, baseline drift, nonempty operational data, partial insert failure, preview without writes, and successful exact reconciliation using a fake database client. Run focused tests, lint, build, DB validation, and `git diff --check`.
3. **T8.3 — Hosted execution (AC2, AC11).** Independently review the code and exact diff. With the user's approval for this hosted write, run the preview and apply against `e-opd-production` only; record aggregate counts. Rerun Plan 7's read-only preflight. If any later check fails, stop at that named check and leave public traffic closed.

## Out of scope

No local or staging rows/files, Clerk identities, public traffic, live PayMongo or PhilSMS, hosting choice, backup configuration, deployment, new clinical behavior, role-policy change, or schema migration. All spec revision 2 exclusions continue to apply.

## Verification and rollback

- Commands: focused `node --test`, `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- Manual: compare the hosted preview and post-apply preflight with expected 5 roles, 11 permissions, 17 grants, zero operational rows and zero medical objects.
- Before public traffic, rollback may remove only the four newly inserted grants and two newly inserted permissions in a guarded transaction. Never delete existing seed entries or any patient data.
- Stop if the hosted baseline differs from the observed 5/9/13 snapshot or if a transaction cannot complete safely.

## Expert skill

- `migration`: preserve production state, require rollback and target verification.
