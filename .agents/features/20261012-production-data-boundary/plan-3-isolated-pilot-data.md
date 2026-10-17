---
artifact: plan
schema: 1
feature: 20261012-production-data-boundary
revision: 1
status: planned
risk: high-risk
---

# Plan 3: Prepare isolated fictional pilot data

- Feature: `.agents/features/20261012-production-data-boundary/spec.md`
- Spec: AC1, AC2, AC5, AC6, AC7
- Implements decisions: D1, D2, D3, D5, D6
- Spec revision: 1
- Depends on: Plans 1 and 2 independently reviewed; no public URL
- Status: planned
- Estimate: about 100-200 lines of a narrow fixture/check script and runbook, plus separately authorized hosted setup; split point: stop after empty schema/seed proof before creating a fictional fixture.

## Goal

Prepare a fresh pilot-only database and private document bucket without copying local or staging records. Add one explicitly fictional Patient fixture with a non-deliverable contact, verify the pilot access and integration gates privately, and record a real-clinic launch hold. This plan stops before a public deployment.

## Evidence (checked in the repository)

- `docs/SUPABASE_MIGRATION_SCOPE.md:20-31`: schema and system roles were moved to staging without local rows; local or real-data transfer needs a separate decision.
- `docs/SUPABASE_MIGRATION_SCOPE.md:33-56`: local database and medical-file backups are verified but remain on the same source computer.
- `docs/SUPABASE_READINESS.md:48-83`: hosted migrations require a fixed target and certificate/hostname verification; the earlier proof applies to staging only.
- `docs/SUPABASE_READINESS.md:18-46`: deployed medical files require a private Supabase Storage bucket with a server-only service-role key.
- `server/prisma/seed.js:1-9`: normal seed initializes system roles only.
- `server/prisma/demo-seed.js:600-700`: demo seed creates operational data and is not the pilot source.
- `server/prisma/schema.prisma:256-315`: User has `isDemo`; `server/src/common/validators/patientSchemas.js:19-23` requires a 10-15 digit contact value.
- `docs/proposed-project.md:83,309`: real launch needs a claimed production Clerk application and production keys.

## Phases

### Phase 1: target and cost preflight

- Before any hosted write, obtain explicit execution approval, confirm a new pilot Supabase project is available without an unapproved payment or upgrade, and identify its exact project reference. Do not reuse the existing staging project or the unrelated paused project.
- Verify the new target's schema and migration table are empty, establish certificate and hostname validation on its actual connection route, and keep credentials in a secure server-only store. If target, cost, TLS, or history is ambiguous, stop.
- Confirm a distinct pilot Clerk application/test identity strategy without copying staging Clerk IDs. Keep the app private while the designated disposable test account is enrolled and its required consent is completed.

### Phase 2: empty pilot baseline

- Apply the reviewed Prisma migration history to the fixed fresh pilot target using `prisma migrate deploy`, not `migrate dev`, `db push`, or reset. Seed only system roles/permissions with `npm run seed`. Do not run `seed:demo`.
- Create one private `e-opd-medical-requests` bucket, with Data API exposure disabled where applicable. Read back exact migration count, role/permission count, bucket privacy, and zero operational-row and document-object counts. Record only aggregate counts and a project reference in a new pilot runbook; never log a password or full connection URL.
- Stop for independent review of the empty baseline before creating a fixture.

### Phase 3: one fictional fixture and launch hold

- Through the private pilot app and a designated disposable Patient identity, create only one clearly named DEMO Patient profile with a validator-accepted non-deliverable number. Mark its User as `isDemo` through a narrow, idempotent, exact-ID pilot fixture action if the normal flow does not; do not create care, queue, bill, or medical-file data merely to populate the pilot.
- Turn on the approved pilot admission and provider guards. Verify the one allowlisted account can enter, a distinct unlisted valid identity cannot create an e-OPD User or access a protected API, no direct sign-up widget appears, and there are zero pending/processing SMS and zero payment checkout sessions. Use previous five-role staging evidence for general workflows.
- Save `docs/PILOT_DATA_BOUNDARY.md` with the non-secret target manifest, empty-baseline and fixture counts, private-storage state, disabled-provider proof, backup/recovery result, and explicit gates: no public URL until access and configuration review; no real-clinic use until authorized hospital data disposition and a separate cutover/recovery plan. Never export pilot fixtures to a future real-clinic target.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | Plans 1-2 reviewed | fresh pilot target and private Storage | AC1 | Exact project identity, empty preflight, isolated bucket. |
| T3.2 | T3.1 | migration/seed and aggregate counts | AC2 | Migration status; roles present; operational rows/files zero. |
| T3.3 | T3.2 | one DEMO Patient fixture | AC5 | Exact fictional profile, `isDemo` true, non-deliverable contact; no other operational data. |
| T3.4 | T3.3 | runbook and go/no-go | AC6 | Written hospital-approval and active-record disposition gate; no claim of real launch readiness. |
| T3.5 | T3.3 | source/target isolation and runbook | AC7 | No import/export path from pilot to real clinic; unchanged local and staging counts. |

## Tests

- Target isolation → fixed project reference, TLS/hostname check, empty schema preflight, migration/seed readback, and unchanged local/staging counts.
- Fictional fixture → one exact Patient readback and safe contact check; no general role-flow replay.
- Pilot boundary → one allowed and one unlisted Clerk test identity, no new User on denial, private bucket, provider/outbox/checkout readback.
- Recovery → encrypted backup with a separate key and one disposable restore/readback; do not restore into the pilot, staging, or local source database.

## Out of scope

- Copying any local or staging operational rows, documents, identities, or delivery records; running `seed:demo`.
- Public frontend/backend deployment, DNS, live integration enablement, real patient registration or care, and hospital production cutover.
- Resolving the historical-record source, changing Prisma schema or permissions, and committing or pushing.

## Acceptance

- Spec: AC1, AC2, AC5, AC6, AC7.
- Technical: fixed-target verified TLS before hosted write, private bucket, system-only empty baseline, one bounded fictional fixture, no real contact or delivery, independently tested recovery, no new schema migration, and local/staging preservation.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate`, `scripts/sync-skills.ps1 -CheckOnly`, and `scripts/sdd-doctor.ps1 -Feature 20261012-production-data-boundary -AllowProjectTemplate`. Record actual exits.
- Hosted commands after explicit execution approval: fixed-target read-only preflight, `npx prisma validate`, `npx prisma migrate status`, one `npx prisma migrate deploy`, `npm run seed`, and read-only counts. Never use shared/staging credentials by accident.
- Manual: inspect private bucket, provider configuration, exact fictional fixture, access denial, backup restore result, and no public URL.

## Expert skills to apply

- `migration`: fixed source and target, reversible setup, preservation proof, retry stop points, and explicit no-promotion boundary.
- `verify-and-stop`: one fictional fixture and a clear end condition; do not expand into role workflow replay.

## Risks and stop points

- A new project requires payment or an upgrade: stop for a separate cost decision; do not substitute existing staging.
- Unexpected tables, history, users, documents, or outbox rows exist before migration: stop and identify the target; do not reset it.
- A test identity lacks verified ownership or current consent: stop before linking it.
- A public URL or real patient use is requested: return to the launch plan and hospital authorization gate; this plan does not deploy.
