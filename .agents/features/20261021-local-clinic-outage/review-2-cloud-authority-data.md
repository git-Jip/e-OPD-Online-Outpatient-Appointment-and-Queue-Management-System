---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
---

# Review 2: cloud authority and checkpoint data

- Plan: `plan-2-cloud-authority-data.md`; spec revision 1.
- Reviewer: independent reviewer agent `/root/phase1_review`, 2026-10-21.
- Independent from implementation: yes. This reviewer changed only this review artifact, not the application, tests, schema, migrations, design or implementation report.
- Baseline: `fb4b226ca71ab243c6798d423400d2f6b30bef04`, plus previously existing retirement/auth UI changes and reviewed Phase 1 work. Only the following Plan 2 additions are reviewed here.
- Parts: A = LanServer/LanClinicScope/LanPreparation schema plus authority migration/rollback guard; B = disposable DB harness and synthetic fixture; C = LanCloudCheckpoint schema/migration, integration tests, server test command and implementation report.
- Expert skills: `sdd-review`, `cavecrew` reviewer contract, `migration` (preservation, rollback and database isolation), `lean-build` (bounded data foundation).

## Round 1 (2026-10-21)

- Verdict: **changes-requested**.
- No current operational runtime is enabled. The three findings concern invariants claimed by this data foundation, not missing future admission, signature, MFA or clinic workflows.

### Checks independently run

| Command / experiment | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-authority-data` | PASS, 3/3: nonlocal URL refusal, populated legacy preservation/scope race and fresh-schema application. These tests do not cover the three counterexamples below. |
| `npm run lint` | PASS. |
| `npm run build` | PASS, existing >500 kB bundle-size warning. |
| `npm run db:validate` | PASS. |
| `git diff --check` | PASS. |
| Independent SQL counterexamples through `createLanTestDatabase`, `installLegacySchema` and `applyLanMigrations` | Three data-integrity failures reproduced; random local database dropped in `finally`. No configured clinic DB was opened. |

The harness checks scheme/options and literal loopback/localhost, verifies all DNS answers are loopback, pins the selected resolved address and replaces the configured database with `/postgres` before connecting. It creates a UUID-named owned database, checks `current_database()`, and drops that owned database after closing clients. Inspection found no configured-clinic-data access or non-local connection in the reviewed path.

### Findings

| ID | Severity | Location | Problem and exact required fix |
| --- | --- | --- | --- |
| F1 | major | `server/prisma/migrations/20261021100000_lan_cloud_authority/migration.sql:101` | Scope identity/counter protection runs only on UPDATE. Advancing epoch 1 to 2, deleting the row and reinserting the same doctor/day succeeds at epoch 1. This bypasses the AC02 monotonicity guarantee and permits changing the designated server through delete/recreate. Add database protection against deleting a scope whose epoch/provenance must survive (or make scope records append-only); retain any allowed virgin/unprepared cleanup only if it cannot reset used identity. Add a regression showing the delete/recreate sequence cannot reset the epoch or appliance for a used scope. |
| F2 | major | `server/prisma/migrations/20261021100000_lan_cloud_authority/migration.sql:123` | Preparation provenance rejects UPDATE changes but permits DELETE. A valid preparation was deleted, after which `rollback.sql` passed for an otherwise virgin scope. This erases the evidence used to determine whether rollback is safe and contradicts the reported immutable preparation contract. Reject preparation DELETE at the database boundary, preserve revocation as the permitted transition, and test both direct deletion refusal and rollback refusal after an attempted deletion. |
| F3 | major | `server/prisma/migrations/20261021110000_lan_cloud_checkpoints/migration.sql:48` | The BEFORE INSERT trigger advances `LanClinicScope.checkpoint` before uniqueness resolution. Inserting a conflicting checkpoint identity with the next sequence and `ON CONFLICT DO NOTHING` advances the scope counter while no new checkpoint row is stored. Move the allocation side effect to an AFTER successful INSERT trigger, or an equivalent conflict-safe atomic insertion mechanism that preserves scope locking and sequence validation. Add a regression using a conflicting ID/intent and `ON CONFLICT DO NOTHING`; the counter and retained row sequence must remain consistent, with mismatched content refused or ignored without advancing the counter. |

Reproduction results from a fresh synthetic database:

```text
epoch reset through delete/reinsert: 1
preparation provenance deleted and rollback guard allowed
checkpoint after ignored conflicting insert: 2 retained checkpoint rows: 1
```

The last counterexample first inserted committed checkpoint 1, then submitted the same checkpoint ID/intent with previousSequence 1 and sequence 2 using `ON CONFLICT DO NOTHING`. The ignored row left the counter at 2 with only sequence 1 retained. This is a real committed database effect, not an in-memory-model assumption.

### Acceptance and traceability

| Criterion / task | Status | Evidence |
| --- | --- | --- |
| AC02: one appliance per doctor/day with transactional uniqueness | Partial | Composite unique doctor/day key; concurrent inserts result in one winner and SQLSTATE 23505. Restrictive composite FKs bind preparations/checkpoints to their scope/appliance. |
| AC02: monotonic ownership epoch | Not met | UPDATE regression/skip checks pass, but F1 demonstrates deletion bypass. |
| T2.1 authority, preparation and checkpoint foundations | Not met | Additive schema/models and isolation checks exist; F1-F3 must be fixed before dependent schema work relies on their invariants. |
| T2.2 populated and fresh migration preservation | Met for tested baseline | Synthetic User, PatientProfile, DoctorProfile, QueueSession, Appointment, QueueEntry, Payment and OfflineDevice JSON remains equal before/after new migrations. The harness reconstructs the old datamodel; it does not replay the entire historical migration chain. |
| T2.2 rollback refusal / evidence retention | Partial | Prepared/advanced scopes normally refuse rollback and checkpoint DELETE is denied, but F2 removes preparation evidence and bypasses the guard. |
| T2.2 focused negative, uniqueness and freshness checks | Partial | Three existing tests pass; deletion and ignored-conflict regressions are absent. |

### Scope, migration and remaining boundaries

- Schema changes are additive: four new models and one new enum, with relation arrays only in User/Doctor. Old Offline models and previously existing table columns are not repurposed. The two new migrations are exercised only against generated disposable local databases.
- No destructive down migration exists. The rollback script retains tables/evidence; its safety check still requires F2 to be fixed. Deployment/operational rollback remains a later controlled procedure.
- Actual cloud write admission, cryptographic grants, MFA preparation, local takeover, selected-record projections and production rollout are later plan responsibilities. They are not requested as fixes here.
- Full DB-dependent application suites were not run against the configured clinic database. No real patient records, production services, commit, push or deployment were accessed.
- Shared task state is left to the parent implementer, who must record these findings before dependent Plan 3 schema work proceeds.

Next: fix F1-F3 in the bounded foundation and add the exact regression cases, then request Round 2 review. Do not enable operation as a workaround.

## Round 2 (2026-10-21)

- Scope: the F1-F3 database fixes and their regression evidence; the reviewed application/design boundaries are unchanged.
- Verdict: **pass for Plan 2 / AC02**. No remaining blocker or major findings in this bounded data foundation. The same independent reviewer performed this round and changed only this review artifact.

### Fix verification

| Finding | Result | Independent evidence |
| --- | --- | --- |
| F1, scope delete/reinsert epoch reset | Fixed | The scope trigger now rejects DELETE. In a fresh disposable database, a scope with no preparation or checkpoint foreign-key dependents was advanced to epoch 2; deletion failed with the provenance guard, reinsertion failed, and its retained epoch stayed 2. This is not a foreign-key-masked refusal. |
| F2, preparation deletion / rollback evidence loss | Fixed | Preparation DELETE now fails at its own trigger. A first revocation update remains permitted; attempting to clear it fails. The evidence remains retained and the rollback guard refuses the prepared scope. |
| F3, ignored checkpoint insert advances counter | Fixed | The BEFORE trigger now only locks/validates its scope; an AFTER successful INSERT trigger advances the counter. Repeating the exact original conflicting-ID/intent `ON CONFLICT DO NOTHING` counterexample leaves checkpoint 1 and exactly one retained checkpoint row. The suite also tests changed-content intent reuse with a new row ID. |

### Checks rerun by this reviewer

| Command / experiment | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-authority-data` | PASS, 3/3, now including unreferenced advanced scope deletion, preparation deletion and ignored-conflict regressions. |
| Exact independent F1-F3 counterexamples plus sticky revocation check | PASS with the corrected refusal/retention results above; fresh random local database dropped in `finally`. |
| `npm run lint` | PASS. |
| `npm run db:validate` | PASS. |
| `git diff --check` | PASS; only the existing Windows line-ending notice. |

Round 1's independent build still applies: this fix round changed SQL triggers and synthetic tests only, not client source or build configuration. No second build or full application integration/E2E run is counted here.

AC02 and T2.1 are now met for the new database constraints. T2.2's preservation, uniqueness, rollback and newly added regression checks pass. The schema remains additive; only newly created, unapplied migrations were corrected. No existing migration history or configured clinic data was modified.

Plan 3 may now proceed against this reviewed foundation. Actual runtime admission/fencing, cryptographic authorization, operational database permissions, local snapshots, clinical/cash workflows and deployment still require their later implementation and review. A passing data review does not enable clinic outage operation. Shared task state remains owned by the parent implementer.
