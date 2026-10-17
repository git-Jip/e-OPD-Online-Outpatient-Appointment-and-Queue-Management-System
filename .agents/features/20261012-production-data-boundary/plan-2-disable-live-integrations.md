---
artifact: plan
schema: 1
feature: 20261012-production-data-boundary
revision: 1
status: planned
risk: high-risk
---

# Plan 2: Keep pilot delivery and payments off

- Feature: `.agents/features/20261012-production-data-boundary/spec.md`
- Spec: AC4
- Implements decisions: D1, D4
- Spec revision: 1
- Depends on: Plan 1 and its `design.md`
- Status: planned
- Estimate: about 180-280 lines of code and tests; split point: finish outbound-message guards before the payment configuration guard if the diff approaches 400 lines.

## Goal

Pilot mode must fail closed if live delivery or payment credentials are supplied, and normal pilot workflows must not send invitations through Clerk. The safeguard is server-side, with focused proof that it has no effect outside pilot mode.

## Evidence (checked in the repository)

- `server/src/config/env.js:35-85,151-203`: SMTP, PayMongo, and PhilSMS are environment-controlled; PhilSMS starts when both token and sender are present.
- `server/src/server.js:17-28`: startup starts the SMS dispatcher after data maintenance.
- `server/src/services/patientInvitationService.js:20-43`: patient walk-in invitations use Clerk directly when Clerk is configured, independent of SMTP.
- `server/src/services/adminService.js:407-453`: personnel creation sends a Clerk invitation when no matching verified Clerk user exists.
- `server/scripts/create-admin.js:72-104`: initial Administrator bootstrap also sends an invitation when its Clerk user is absent.
- `server/src/services/paymentService.js:66-77`: PayMongo outbound requests require configured credentials.
- `server/tests/integration/walk-in-invitation-flow.test.js:383-428` and `server/tests/unit/sms-service.test.js:1-129` provide focused delivery test surfaces.

## Phases

### Phase 1: fail-closed configuration

- Extend the pilot-mode design with an outbound integration table and rollback. In pilot mode, reject startup if PhilSMS, PayMongo, or SMTP sending credentials are present. Preserve normal non-pilot configuration behavior.
- Ensure `startSmsDispatcher` cannot send in pilot mode even if called directly. No token, message body, destination, or secret may appear in startup diagnostics.

### Phase 2: Clerk invitation guards

- Make `sendPatientInvitation` return a clear disabled result in pilot mode before the Clerk API call. Guard personnel creation and first-admin bootstrap before a row is created if the action would require sending a Clerk invitation. Allow linking an exact existing verified disposable Clerk account without sending mail.
- Authentication verification codes needed for controlled test sign-in are outside this invitation ban. Do not disable Clerk sign-in or personnel MFA.

### Phase 3: focused proof

- With injected fake clients, prove pilot mode makes zero PhilSMS requests, zero Clerk invitation calls, and zero PayMongo requests or checkout records, even when an operator accidentally supplies a provider credential. Verify no partial personnel row remains after a blocked invitation path.
- Verify normal-mode invitation and payment tests still behave as before. Inspect the pilot outbox and checkout tables before any later public pilot URL.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | Plan 1 | env and SMS startup | AC4 | Startup refusal for forbidden credentials; zero dispatcher call. |
| T2.2 | T2.1 | patient/personnel/bootstrap invitations | AC4 | Mocked Clerk calls stay at zero; no partial personnel User. |
| T2.3 | T2.2 | PayMongo gate and final state | AC4 | Credential-guard test, no checkout attempt or record, read-only outbox check. |

## Tests

- Pilot mode → focused configuration, invitation, dispatcher, and payment tests with fake providers; no real text, invitation, or charge.
- Normal mode → `npm --prefix server run test:walk-in-invitation`, `npm --prefix server run test:sms-unit`, and the smallest relevant payment test on a verified disposable local database.

## Out of scope

- Local/staging data transfer, database provisioning, fixture creation, real messages, real payments, and public deployment.
- Broad changes to billing semantics, the payment state machine, queue ordering, role permissions, or MFA.
- Real-clinic launch, a new schema migration, and commit or push.

## Acceptance

- Spec: AC4.
- Technical: no provider call or local checkout side effect in pilot mode; pilot startup rejects live credentials; no new dependency or Prisma migration; normal mode stays unchanged.

## Verification

- Commands: `git status --short --branch`, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate`, the focused tests above, `scripts/sync-skills.ps1 -CheckOnly`, and `scripts/sdd-doctor.ps1 -Feature 20261012-production-data-boundary -AllowProjectTemplate`. Run database-writing tests only on a verified disposable local database.
- Manual: inspect pilot process configuration without printing secrets; verify no pending/processing SMS and no payment checkout session before a later public URL.

## Expert skills to apply

- `migration`: keep pilot and normal configuration paths separate, with a fail-closed forward path and clean rollback.
- `verify-and-stop`: stop after proof of disabled delivery; do not send a real test message.

## Risks and stop points

- A Clerk invitation can still leave through an alternate path: stop and map that path before proceeding.
- Disabling PayMongo breaks a zero-amount fictional discount flow: keep the approved no-gateway behavior; do not change settlement semantics to make a test pass.
- Any real credential appears in logs or client config: stop and remove the exposure before further testing.
