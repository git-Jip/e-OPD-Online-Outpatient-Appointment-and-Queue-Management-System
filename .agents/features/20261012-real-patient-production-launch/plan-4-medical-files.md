---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: planned
risk: high-risk
---
# Plan 4: approved medical files

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D2, D3, D8
- Spec revision: 1
- Depends on: Plan 3
- Estimate: about 300 lines of transfer tooling and tests; split before reference updates if larger.

## Goal
Move only files referenced by approved medical requests to a private production Supabase Storage bucket, then change their database paths after integrity is proven.

## Evidence
- `server/src/services/documentStorageService.js:13`: local medical-file directory.
- `server/src/services/documentStorageService.js:96`: Supabase upload and storage-path format.
- `server/src/services/documentStorageService.js:173`: protected download through the server.
- `docs/SUPABASE_READINESS.md:39`: bucket must be private.

## Phases
1. Extend design.md with approved-file mapping, SHA-256 manifest, size/content-type checks, object naming, retry journal, and rollback.
2. Require the Plan 3 approved request set. Upload to a private bucket without public URLs; verify exact hashes and protected readback before updating storagePath references.
3. Make retries idempotent. Delete only objects created by this import if rollback is needed; never delete source files or unrelated bucket objects.

## Tasks and traceability
| Task | Depends on | Area | AC | Evidence |
| --- | --- | --- | --- | --- |
| T4.1 | T3.2 | private bucket and file manifest | AC5 | Bucket policy and matching request IDs |
| T4.2 | T4.1 | transfer and reference update | AC5 | Hash, readback, and retry tests |

## Out of scope
No demo/staging files, public bucket, arbitrary file migration, identity creation, live services, or public traffic. All spec exclusions apply.

## Acceptance and verification
- Spec: AC5.
- Technical: immutable source files, journaled object paths, no public access, no broken reference on partial upload.
- Run focused tests, `npm run lint`, `npm run db:validate`, `git diff --check`, and a controlled private-object read on a disposable target.
- Expert skills: migration (reversibility and preservation).
- Stop on missing source file, checksum mismatch, unknown MIME type, or bucket-policy uncertainty.
