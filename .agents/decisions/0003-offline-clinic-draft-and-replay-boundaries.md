# 0003: Offline clinic draft and replay boundaries

- Status: proposed
- Date: 2026-10-19
- Source: `.agents/features/20261019-installed-offline-clinic/spec.md` revision 1 (D3-D5, D7, D10-D21)
- Acceptance: the feature scope is approved; this project-wide ADR remains proposed until Phase 1 records its acceptance and indexes it.

## Context

An installed e-OPD workspace may retain clinical drafts and evidence of cash already collected while the API is unavailable. A local unlock cannot establish a Clerk session, disconnected devices cannot observe each other's new work, and expiry of permission to capture is different from expiry of the duty to preserve an unsent record.

## Decision

- Online Clerk authentication, current local role/permission checks and personnel MFA authorize device preparation and every later sync/recovery request.
- Offline unlock grants only the prepared local scope; it never fabricates online authentication or weakens ordinary live diagnosis/payment guards.
- Stop new capture at grant expiry, but seal and retain unsynced registrations, diagnosis and cash evidence until durable application or an attributable authorized resolution.
- Receipt of a capture is distinct from official completion or financial credit. Doctor diagnosis remains necessary for official completion; cash capture remains immutable even if its credit must wait or be reviewed.
- Use stable action identity plus canonical business deduplication; preserve the identity evidence for as long as delayed replay is accepted.
- Independent devices and partial outages require explicit stale/local labels and conflict handling. A nominated offline queue device does not silently freeze every online actor.
- Resolve records through their owning roles. Do not merge patient clinical histories, overwrite amounts, infer gateway payment or automatically refund during replay.

## Consequences

This requires additive authorization, staging and replay provenance, a recoverable encrypted device vault, and operational reconciliation. It also means some work is received by the server but not yet an official consultation/payment. Users must be shown that distinction. Local storage destruction, compromised devices and instant offline revocation remain explicit limits.

No application code, schema, migration, deployment, commit or push is changed by proposing this ADR.
