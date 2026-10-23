---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 1: architecture and switching proof

- Plan: `plan-1-scope-and-design.md`
- Part: Phase 1 prototype, design, future-scope alignment and verification; operational runtime deferred as planned.
- Date: 2026-10-21; spec revision: 1
- Authorization: user instructed "do 1. focus on code"; Plan 1 approval recorded from that instruction. Plans 2-22 remain unapproved.
- Review status: not independently reviewed. AC01's reviewed-design gate remains open until that review passes.

## Summary

Added a runnable nonclinical switching model with 11 tests, including 20,000 deterministic adversarial delivery/restart steps. It demonstrates why durable standby invalidation must precede cloud write admission and why missing checkpoints, unfinished transactions, clock uncertainty and unresolved reconciliation prevent takeover/handback. A repeatable in-memory HTTPS experiment lets two simulated clients retrieve the built shell/entry assets and verifies certificate/hostname refusal.

This is test code and a proposed implementation contract. It does not provide a local clinic server, authentication, real database fencing, patient preparation, clinical/cash workflows or synchronization. No production path imports the model.

## Files changed

| File | Change |
| --- | --- |
| `server/tests/prototypes/lanAuthorityModel.js` | Explicit cloud/local actor transitions, purpose/identity checks, checkpoint/epoch handling, bounded clock refusal, durable-state simulation, journal/seal/review/handover model |
| `server/tests/unit/lan-ownership-design.test.js` | 11 meaningful partition, retry, stale-message, expiry, conflict, replay and restart cases |
| `server/tests/prototypes/lan-entry-trust.ps1` | Two simulated Node HTTPS clients with ephemeral in-memory certificate; no files/OS trust changes or external requests |
| `server/package.json` | `test:lan-design` and `test:lan-entry-design` commands; no dependency change |
| `package.json` | Existing test chain runs the ownership model before its prior suites |
| Feature `design.md` | Ownership/entry topology, outbound control channel, credential and protocol boundaries, schema/compatibility/rollback design and concrete qualification targets |
| `docs/proposed-project.md` | Clearly separated approved future LAN scope from retired/current behavior |
| Feature planning metadata | Recorded external Plan 1 approval and normalized status/primary-AC fields for the existing checker; no behavioral scope changes |
| `.agents/state/tasks.md` | This feature marked ready for review, with other features untouched |

## Design result and important trade-off

Participating staff use one trusted LAN app origin; cloud remains the normal clinical owner. The appliance initiates an outbound authenticated control channel, so the design requires no public inbound clinic port. Each protected cloud change reserves an intent and requires the local database to durably transition READY to BLOCKED before admission. A cloud-issued intent is a different message purpose from the appliance's acknowledgment.

Normal cloud transactions must therefore wait or fail closed if the prepared appliance cannot acknowledge. An unknown outcome cannot be solved with a timeout/lease or force-cloud button. A quiet READY outage may take over automatically; an outage during an unknown cloud mutation may remain paused until its terminal checkpoint is recovered. This implements D3/D18, not guaranteed availability.

Sealing stops local capture before final application and handover. Required conflicts block release; lost final responses replay a stable handover result. Previously captured operations remain retained after access expiry or handback. The model assumes authentic messages and atomic durable transitions; later phases must implement and test those assumptions against the databases and cryptographic boundaries.

## Deviations from the plan

- No business-scope changes. The user specifically authorized this phase's executable prototype; application runtime and migrations remain deferred.
- Two simulated clients on one machine replace no physical-device qualification. Real browser/CA/DNS/Clerk provisioning remains unverified and explicitly gated; this report does not claim those checks passed.
- Fixed formatting in our preceding planning artifacts: status fields now contain exact checker-recognized values, explanatory notes are separate, and each plan has its primary `Spec: AC...` index. This does not approve Plans 2-22.
- The first attempt to run a temporary certificate-file experiment was rejected before execution by automatic command review. The completed alternative generated its disposable certificate/key entirely in memory, without installing trust or deleting files.

## Checks actually run

| Command / experiment | Result |
| --- | --- |
| `npm --prefix server run test:lan-design` | PASS, 11/11 tests; final run includes purpose-confusion refusal and 20,000 delivery/restart steps |
| `npm --prefix server run test:lan-entry-design` | PASS after restoring the normal built artifact; 2 simulated clients, 2 entry assets each, strict TLS, unknown certificate and wrong hostname rejected, 0 external requests, 0 physical devices, 0 certificate files |
| `npm run lint` | PASS |
| `npm run build` | PASS; existing >500 kB chunk-size warning remains |
| `npm run db:validate` | PASS; schema syntax validation only, no migration or database data access |
| `npm --prefix server run test:retired-offline` | PASS, 1/1 covering former offline endpoints |
| `node --test tests/unit/*.test.js` | PASS, 23/23 existing root units |
| `npm run test:e2e:pwa` | PASS, 3/3; cached shell remains connection-required and retained vault sentinel survives |
| `pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20261021-local-clinic-outage -AllowProjectTemplate` | PASS, 0 failures / 0 warnings with that explicit flag |
| `git diff --check` | PASS |
| `git diff --exit-code -- server/prisma/schema.prisma server/prisma/migrations` | PASS; no schema/migration changes |
| Preexisting changed-source SHA256 comparison | 142 existing changed paths preserved exactly, including deleted paths and unrelated Clerk security UI; only the two intended package scripts differ from the captured application baseline |

The first packaged TLS experiment run refused an assetless holding page. The existing Render build unit had deliberately replaced ignored `client/dist`; a normal rebuild restored application assets, and the packaged TLS and PWA tests then passed. No application source change or weakened assertion was used.

Full DB-dependent `npm run test` and regular cloud login E2E were not rerun for this isolated model/docs slice: no domain/auth/schema runtime was changed and this plan prohibits integration/migration work merely for design. The previously reproduced baseline staff billing assertion remains unrelated; it was not re-proved or counted as passing in this phase. No non-local database or real patient record was accessed.

## Database impact

No migration is needed: the new state/fields exist only in a nonclinical in-memory test model, and no Prisma schema, persisted role/permission/status, relationship or application field changes. Design specifies future additive cloud and separate LAN migrations owned by Plans 2-3 and later domain slices; none was applied here.

Legacy evidence inventory was schema-only: fourteen retained `Offline*` model definitions and old migration history remain unchanged. No browser vault/database evidence was opened or deleted; actual record counts are unverified.

## Manual checks

- Done: strict-TLS local shell/entry-asset experiment with two isolated simulated clients; unknown trust and hostname negative checks; no external endpoint involved.
- Done: compare model's permitted transitions against the sequence diagram and check bounded identity/clock/refusal cases; preserve retirement and unrelated source changes.
- Not done: two physical clinic devices, actual managed hostname/CA/Clerk configuration, browser cold-start of a future prepared local workspace, real gateway reconciliation, storage encryption/key custody, timed power-loss/restore/load checks. Those require later implementation/hardware evidence.
- Not done: independent design/code review. Do not begin dependent operational implementation until its findings are resolved.

## Notes for the reviewer

- Verify no cloud admission from a WRITE_INTENT without authentic BLOCKED_ACK, no rearming from an unknown outcome and no stale permit revival after abort.
- The model's shared state represents serialized database CAS/transactions; it is not a multi-process database test. JSON restart tests preserve model state, not fsync behavior. Model message identity checks do not implement signatures.
- Check checkpoint completeness, control-channel availability cost, transaction drain without holding locks across WAN, exact origin/capability bootstrap and rollback against the actual future adapters.
- Targets in design.md are proposed support limits, not measured hospital capacity or recovery promises. Pilot approval still requires the hardware/network/cash/retention owners and later evidence.
- Existing pricing/launch work owns shared application files until a stable sequential baseline is confirmed. Phase 1 has not edited those services or their database objects.

## Outcome metrics

- Lead time: not measured.
- Business-scope changes: 0; approval/format metadata corrections only.
- Independent review rounds: 0.
- Automated acceptance evidence: protocol and local TLS experiments support AC01; its independent-review requirement is pending.
- Escaped defects: unknown; not deployed.

Next: independently review `plan-1-scope-and-design.md`, `design.md`, this report and the real prototype/test diff. No commit, push, deployment or operational enablement occurred.
