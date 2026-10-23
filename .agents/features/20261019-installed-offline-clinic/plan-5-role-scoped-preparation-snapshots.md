---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 5: Prepare bounded role datasets and doctor rates

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D2, D3, D6, D8, D9, D10, D12, D15, D16, D18, D20, D22.
- Spec revision: 1
- Depends on: Plan 4 reviewed; reviewed pricing baseline and file ownership from Plan 1. This plan does not repair or ship the separate pricing feature.
- Status: planned
- Estimate: about 650 lines of diff, split at reviewed 5A role projections (~330) and 5B rate/manifest consistency (~320). Add another reviewable part if boundary/race tests push a part beyond about 400 lines.

## Goal

Daily preparation returns an explicit, minimal and complete dataset for the authenticated role. The secretary gets selected existing patients and the assigned clinic's queue/rate facts; the doctor gets eligible prepared visits; staff get patient-registration form prerequisites. A bounded signed manifest prevents partial or stale downloads from appearing ready.

## Evidence (checked in the repository)

- `server/src/routes/staffRoutes.js:43-51`: staff access uses `OPD_OPERATIONS_ACCESS`; its patients endpoint is an online search, not authorization to download the hospital directory.
- `server/src/routes/doctorModuleRoutes.js:62-80`: doctor/secretary share a module gate but diagnosis is doctor-only. Snapshot fields/actions must be explicitly different by role.
- `server/src/services/doctorModuleService.js:406-424`: `getDoctorForUser` resolves the doctor or active secretary assignment server-side. `:862-870` includes user and priority data in live appointment responses; do not cache these broad responses wholesale.
- `client/src/pages/doctor-secretary/SecretaryWalkInPage.jsx:40` disables first-time registration. `server/src/services/doctorModuleService.js:2058` enforces existing-patient selection on the server.
- `server/src/services/staffOperationsService.js:197-214`: secretary prices resolve to `DoctorServicePriceRule`; its serializer at `:187-194` drops revision/doctor identity and converts amounts to numbers, so this is not a complete offline rate snapshot.
- `server/prisma/schema.prisma:954-974`: doctor rates carry `doctorId`, exact Decimal amount and `updatedAt`, but no dedicated integer revision. Use the reviewed revision contract, not a nonexistent field.
- `server/src/services/queueOrderService.js:14`, `:113-126`: shared lane/priority ordering is the existing policy. Prepared facts must support it without changing it.

## Phases

### Part 5A: Explicit role projections

- New `server/src/services/offlineSnapshotService.js` and, if needed to stay below the file limit, `offlineSnapshotProjection.js`. Extend Plan 4's preparation flow/router; use Prisma projections instead of invoking broad live response serializers or generic cache interception.
- Staff: save only permitted registration form prerequisites and approved clinic identity/date metadata. No existing-patient directory or diagnosis history. Newly entered details become local drafts in Plan 10.
- Secretary: allow explicit online patient search/selection through current authorized seams; project only selected active existing-patient identity fields needed at the counter, same-day assigned appointments, queue/session IDs and versions, official numbers, prepared lane/verified-priority facts, schedule prerequisites and permitted current bill/payment facts needed to assess cash eligibility. No historic diagnoses/documents, account ownership credentials or unrelated doctor patients.
- Doctor: project only eligible same-day assigned appointment identities/versions, necessary patient identifiers/visit concerns and current diagnosis conflict/version facts defined in design. Exclude visits known only to another disconnected device and history dumps. Do not widen live diagnosis eligibility.
- Derive role/doctor/session from current authorization and Plan 4's provisional scope; reject arbitrary patient/appointment/doctor IDs, archived users or changed assignments. Treat selections as inputs to validate, not authority.
- Plan 1 must fix concrete record/byte bounds and low-end device targets. Query `limit + 1` or an equivalent verified completeness strategy, returning an explicit too-large error rather than silent truncation. No arbitrary invented hospital maximum in this plan.

### Part 5B: Exact rate snapshot and preparation completeness

- Include only the assigned doctor's allowed consultation/charge rates with rule identity, code/category, doctor identity, exact decimal amount/currency and the reviewed revision token. Reuse validated effective doctor-rate ownership logic; never substitute global rates or rewrite existing payment/line-item amounts.
- Preserve the exact captured historical bill amount and revision separately from rate revision. The snapshot supplies immutable price evidence to Plan 14; rate editing and later cash application do not happen here.
- Build a versioned manifest binding preparation/grant/device/user, clinic/date, generated-at time, row identities/versions, sections/counts and content digests. The client checks all required sections; signed grant activation binds the verified manifest.
- Use a consistent database snapshot/version contract to read related data and revalidate current authorization, queue claim and critical source versions at activation. A changed roster/assignment/rate/session during preparation rejects or requests an explicit refresh; do not acknowledge a mixed dataset as Ready.
- No Ready state until all pages/sections are verified, encryption/storage/readiness checks from Plan 6 commit, escrow acknowledgement exists, activation succeeds and the activated signed grant is durably saved locally. An interrupted refresh preserves the previous sealed vault and pending work; it never replaces them with an empty/partial snapshot.
- API responses remain no-store and bounded. Audit preparation identity/counts, never raw patient/diagnosis/rate payloads or selection search text. Retain only the scope/provenance needed by the reviewed server grant contract.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T5.1 | Plan 4 | New snapshot service/projection; existing offline preparation route | AC11 | New `server/tests/integration/offline-snapshot-flow.test.js`: role field allowlists, selected identity checks, foreign doctor/patient and directory/history leakage negatives |
| T5.2 | T5.1; reviewed pricing baseline | New immutable rate projection; existing doctor-owned rate service read seam | AC12 | Snapshot suite: two doctors with different rates; exact decimals/revisions; historical bill unchanged |
| T5.3 | T5.1, T5.2 | New manifest/version/readiness contract and activation integration | AC13 | Snapshot suite plus Plan 7 browser coverage: missing section/page, oversized set, version/assignment race, digest mismatch and partial save all withhold Ready |

## Tests

- Assert exact serialized keys by role so adding fields to a live serializer cannot silently enlarge offline data.
- Race preparation against rate editing, doctor reassignment, patient archive and session changes; assert explicit refresh/refusal with no mixed activated manifest.
- Boundary counts/bytes, incomplete paging, absent required price and interrupted refresh retain pending ciphertext and prior metadata. No fake completed diagnosis or new official queue numbers.

## Out of scope

- O1: native packaging, LAN sharing, cross-device networking and closed-app sync guarantees.
- O2: Patient or Administrator operational offline work.
- O3: secretary first-time patient creation or queueing unsynced staff registrations.
- O4: offline gateways/non-cash/refunds/full discounts, linking/invitations, MFA changes, documents, SMS, reports, backups, schedules or price editing.
- O5: full directories/history, generic API caching or Clerk credentials as offline identity.
- O6: automatic merges, amount corrections/refunds or permission/MFA weakening.
- O7: globally live ordering, instant disconnected revocation or a broad online freeze.
- O8: hardware attestation, tamper-proof clock, compromised-app protection or device/storage-loss recovery guarantees.
- O9: doctor discovery of visits first created on another disconnected device.
- Grant crypto/recovery is Plan 4; encryption/transaction commit is Plan 6; UI preparation/readiness is Plan 7. Actual registration, queue, diagnosis, history and cash workflows belong to Plans 10-15, and reconciliation to Plan 16.

## Acceptance

- Spec: AC11, AC12, AC13.

- Primary criteria AC11-AC13 appear once in the task table. All D1-D22 remain feature constraints; this plan grants no additional actions.
- No database migration is expected here: it reads Plan 2 authority records and existing clinical/pricing data. If reviewed design needs new persisted revision fields, identify them before building and put their additive migration under the owning data plan; do not silently add columns here.

## Verification

- Existing: `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- Add `test:offline-snapshots` to existing `server/package.json` using `tsx tests/run-integration-test.js tests/integration/offline-snapshot-flow.test.js`; new command: `npm --prefix server run test:offline-snapshots`, on verified disposable local PostgreSQL.
- Manual after Plan 7: prepare each personnel role with bounded fixtures, inspect permitted sections, source timestamps and two doctors' distinct rates, and show readiness refusal after interrupted/incomplete preparation. Do not use real patient data in browser traces.

## Expert skills to apply

- `lean-build`: select minimal explicit projections and extend existing rate/role ownership seams; no second patient directory or generic caching framework.
- `migration`: version manifests/readers compatibly, keep prior pending data through refresh and deployment overlap.

## Risks and stop points

- Pricing work still moving, no stable version token, unset bounds or unsettled doctor/clinic end contract: stop the dependent part and resolve in Plan 1/design.
- Independent devices cannot share prepared additions during an outage. Show local source times and keep manual handoffs; do not fabricate electronic cross-device correlation.
- A grant signature alone does not prove dataset completeness. Only verified manifest plus local durable commit and successful activation can create Ready.
