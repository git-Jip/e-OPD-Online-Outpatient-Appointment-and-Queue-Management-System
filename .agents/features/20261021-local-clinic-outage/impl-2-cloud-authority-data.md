---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: cloud authority data

- Plan: `plan-2-cloud-authority-data.md`; spec revision 1; 2026-10-21.
- User approved Phase 2 (Plans 2-4). Phase 1 passed independent review before this schema edit.
- Shared-file baseline: Prisma schema was unchanged from HEAD `fb4b226` before this work; existing doctor-owned pricing and retired Offline models are preserved. No other active builder owns this schema in this run. Existing pricing/launch application behavior is outside this task.
- Reviewable parts: A = authority models/migration; B = isolated harness/fixtures; C = checkpoint model/migration and focused tests. These are sequential database foundations, not active switching/fencing.

## Changes

- New LanServer, unique doctor/day LanClinicScope, immutable attributable LanPreparation and immutable LanCloudCheckpoint models. Existing User/Doctor receive relation fields only, with no column changes.
- New additive migrations `20261021100000_lan_cloud_authority` and `20261021110000_lan_cloud_checkpoints`. Restrictive FKs bind preparation/checkpoints to their exact appliance/scope. Scope identity cannot change; epochs increase at most one step and cannot decrease. Checkpoint allocation locks its scope and advances its counter atomically; gaps/stale epochs fail.
- Preparation provenance cannot be changed. Role/scope/day/hash/protocol/12-hour limits are database checks; actual identity/MFA preparation issuance remains Plan 5.
- Local-only test harness validates scheme, literal loopback/localhost, DNS results and connection options, pins the resolved address, uses the maintenance database only to create a random owned database, verifies its name and drops only that created database. The configured clinic database is never opened.
- `test:lan-authority-data` runs negative harness, populated-preservation/race and fresh-schema tests using synthetic records. Before/after JSON checks preserve users, patient/doctor profiles, appointments, queues, payments and a retained OfflineDevice fixture.
- `rollback.sql` is a non-destructive application rollback guard: it refuses prepared/advanced/owned scopes and retains all tables/evidence even when rollback is allowed.

## Checks actually run

| Check | Result |
| --- | --- |
| `npm --prefix server run test:lan-authority-data` | PASS 3/3; fresh disposable databases on local port 5433, removed after tests |
| `npm run db:validate` | PASS |
| `npm run lint` | PASS before final checkpoint/test additions; final phase checks/reviewer must rerun |
| `git diff --check` | PASS |

The harness reconstructs the pre-LAN schema using a read-only Prisma schema diff. It validates these new migrations against that legacy baseline; it does not claim to replay or prove the entire historical migration chain. A fixture initially named the logical Queue model instead of its mapped QueueEntry table; corrected the fixture, then preservation/race/fresh-schema tests passed. No old migration was edited.

## Limits and next gates

- This does not implement cloud writer admission, cryptographic grants, prepared snapshots or automatic takeover. New scopes default UNPREPARED; no endpoint can prepare/activate them yet.
- No real records, non-local database, role/permission policy, normal auth/payment/queue service, commit, push or deployment changed.
- Database impact is intentional: additive Prisma schema and the two new migrations above; applied only in generated disposable local databases, not the configured clinic database.
- Review AC02 and T2.1/T2.2 independently before dependent Plan 3. Check rollback, FK/identity isolation, monotonic counters, prepared evidence immutability and test cleanup.
- Migration/layout artifacts and harness tests are independently reviewable parts rather than one large operational feature diff.

## Fix round 1

Independent review found three real integrity gaps: scope delete/reinsert could reset epochs; preparation DELETE could erase provenance and bypass the rollback guard; and a BEFORE INSERT checkpoint side effect could advance the counter on ON CONFLICT DO NOTHING. Added DELETE guards for scopes/preparations and moved counter advancement to AFTER successful INSERT, retaining scope serialization in the BEFORE trigger. Regression tests now exercise an unreferenced advanced scope, preparation deletion and changed-content conflicting insert, checking both row count and counter. These are new unapplied migrations, not edits to deployed migration history. Focused tests and lint pass after the first fixes; reviewer must rerun the final exact regression set.

Independent Round2 subsequently passed all exact reproductions and regression checks (`review-2-cloud-authority-data.md`). Final authority suite3/3 also passes after Plan3's additional additive evidence migration. No production database migration was applied.
