---
artifact: implementation
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: local source selection

- Plan: `plan-1-source-selection.md` (approved by the user in this session, though its metadata still says `planned`)
- Part: all
- Date: 2026-10-14
- Spec revision: 1

## Result

Added a local-only PostgreSQL inventory, strict review-manifest validation, a redacted aggregate report, and focused synthetic tests. The command uses a read-only repeatable-read transaction and rejects non-loopback or option-overridden source URLs. It has no import mode and no hosted-service integration.

## Files

- `design.md`: versioned manifest contract.
- `server/scripts/lib/sourceSelection.js`: snapshot digest, demo/dependency/role assessment, fail-closed approval validation.
- `server/scripts/production-source-inventory.js`: read-only source scan and private manifest output.
- `server/tests/unit/production-source-inventory.test.js`: nine focused tests.
- Private local output outside the repository: `C:/Users/JeffPogi/Desktop/e-opd-source-review-2026-10-14.json`.

## Checks run

- Focused unit tests: 9 passed.
- Local read-only scan: passed; 289 manifest entries, 0 approved, 25 demo users excluded. The generated manifest validated against a second scan with the same digest.
- `npm run lint`: passed.
- `npm run build`: passed (existing chunk-size warning).
- `npm run db:validate`: passed with a local placeholder URL. The first attempt failed because this worktree has no `DATABASE_URL`.
- `git diff --check`: passed.
- Full integration and E2E suites: not run; they write fixtures or require live services and are outside this read-only plan.

## Review notes

The first scan reported PaymentLineItem (29), PaymentCheckoutSession (8), and PriorityRequest (3) as omitted; Fix round 1 includes them. Role/profile conflicts are intentionally blocked. The source's earlier migration-checksum discrepancy remains a separate Plan 2 concern.

The preexisting dirty `.agents/state/tasks.md` was not edited. No database migration is needed for this read-only code. No commit, push, production write, or patient-data import occurred. Independent SDD review remains.

## Fix round 1 — related rows and file verification

The scan now includes PaymentLineItem (29), PaymentCheckoutSession (8), and PriorityRequest (3). Payment approval requires its inventoried line items and checkout sessions. With an explicit local storage root, all 21 referenced medical files passed path, size, and SHA-256 checks; an unverified file blocks both its document and medical request approval. A new private 329-entry manifest was written to `C:/Users/JeffPogi/Desktop/e-opd-source-review-2026-10-14-v2.json`; the old 289-entry manifest is rejected as stale. No entries were approved by the developer.

Focused unit tests: 12 passed. Lint, build, schema validation, and `git diff --check` passed. Full integration/E2E suites remain unrun because they may write fixtures or require live services.

The private-path guard now rejects network-share paths, and `localhost` source URLs are normalized to the IPv4 loopback address. Focused tests, the local manifest-validation scan, and lint passed after that change. An independent reviewer was dispatched but its session hit a usage limit before returning a verdict; the review is still outstanding.

## Fix round 2 — usable private record review

Added an optional local-only reviewer packet with allowlisted identifying and status fields, row relationships, disposition, and blocking reasons. Credentials, gateway payloads, medical narrative, and document paths are excluded at both the SQL projection and packet boundary. The packet is written only to an explicit local path outside this checkout; ordinary output remains aggregate-only. It aids hospital verification but does not approve any record.

The read-only source scan produced `C:/Users/JeffPogi/AppData/Local/e-opd-source-review/review-packet-2026-10-14.json`, tied to the existing 329-entry manifest by the same snapshot digest. It contains 70 excluded and 0 approved rows. A local structural check found no forbidden credential, path, or narrative keys. The source database and production project were not changed.

Focused tests: 14 passed. `npm run lint`, `npm run build` (existing chunk-size warning), `npm run db:validate`, `node --check`, and `git diff --check` passed. Full integration/E2E suites were not run because they write fixtures or require live services. Expert skills: migration (source preservation and explicit transfer boundary), sdd-implement (Plan 1 verification and report). Independent review remains outstanding.

## Fix round 3 — fictional-only source

The user clarified that every local account is fictional. A private manifest at `C:/Users/JeffPogi/AppData/Local/e-opd-source-review/production-empty-source-2026-10-14.json` marks all 329 current source entries excluded. A fresh local read-only scan accepted its unchanged snapshot digest and reported 0 approved / 329 excluded. The production Supabase Table Editor separately showed 0 `User` and 0 `PatientProfile` records. No local row or file was transferred. A synthetic all-excluded selection test was added; focused tests: 15 passed, lint and `git diff --check` passed. Other Plan 1 checks passed in Fix round 2 and were not repeated after this test-only change. Specification revision 2 records the empty-start decision; historical import plans targeting revision 1 are stale.
