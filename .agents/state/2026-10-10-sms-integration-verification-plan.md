# SMS integration verification work plan

- Date: 2026-10-10
- Branch: `SMSIntegrationPolishing` (local, based on `c4f3fd4`)
- Status: steps 1–7 completed for the controlled Globe test; disposable local fixtures removed, two SENT SMS audit rows retained; provider `voice` metadata discrepancy remains; no product code changed
- Scope: the existing third-in-queue and individual doctor-cancellation alerts only

## Baseline already checked

- `server/src/services/smsService.js` queues each event with a unique key and dispatches pending records through PhilSMS. The dispatcher can send **every** pending SMS when configured and started, so its backlog must be inspected immediately before a live run.
- `server/src/services/queueService.js` and `server/src/services/doctorModuleService.js` contain the two event paths. `server/tests/integration/sms-notifications-flow.test.js` exercises them with a mocked provider.
- `npm --prefix server run test:sms-unit` passed on this branch with inert test environment values.
- The local development database had no SMS outbox rows at the time of the read-only check. Recheck this at execution time.
- The configured PhilSMS account answered its balance endpoint with HTTP 200 and `success`. The available credit amount and approved Sender ID still need confirmation before sending.
- This worktree has no `server/.env`. Provider settings exist in the original checkout; keep secrets out of tracked files and logs.

## Step 1 evidence — 2026-10-10

- The user confirmed that the signed-in Patient account is disposable and its Philippine mobile number is under their control. The profile loads with a valid mobile format and has no open appointment or active queue entry. The account is not marked `isDemo` in the database, so that flag alone must not be used to identify it.
- Two pre-existing `isDemo` Patients were considered as queue fillers but were not used in the live run. Their placeholder mobile numbers were not confirmed user-controlled. The live run instead created two new fictional Patients with non-deliverable contacts, as recorded below, and kept the controlled Patient as the only SMS recipient.
- The user confirmed that the sole active Doctor account linked to sign-in is their disposable Doctor account. It accepts appointments, has no open queue session or active entry, and has no current or upcoming open appointment. Its next regular schedule is Monday, 2026-10-12, 08:00–12:00 local time. A different seeded demo Doctor was not selected because it has no sign-in link.
- The configured database points to local `localhost:5433`. The read-only audit found no pending SMS rows. No fixture, queue, appointment, profile, or outbox record was created or changed during this step.

## Step 2 evidence — 2026-10-10

- Created a separate local database, `localhost:5433/eopd_sms_verification_20261010_01`, with zero users and notifications. `prisma migrate deploy` applied all 42 migrations successfully (exit 0).
- Against that database, `npm.cmd run test:queue-order` passed (exit 0). The first `test:sms-unit` and `test:sms` attempts stopped before assertions because empty values for optional Clerk and PayMongo keys failed environment validation. Those empty keys were removed from the test process; both reruns passed (exit 0). No configured PhilSMS token or Sender ID was supplied to the test process.
- The SMS integration suite used its built-in mock provider. Its success confirms the queue and cancellation flows and simulated provider acceptance, not handset delivery. It emitted a `pg` client deprecation warning without failing.
- After the run, the test database had zero users, appointments, queue entries, notifications, and pending/processing SMS. The standing local development database still had zero pending/processing SMS. The separate test database remains available for inspection; no development record was changed by these tests.

## Step 3 evidence — 2026-10-10

- At 21:37 Singapore time, a read-only query of the local development outbox (`localhost:5433/e_opd`) found **zero SMS records in any status**, including zero `PENDING` or `PROCESSING`. There is no old queued recipient for the dispatcher to contact at that snapshot. Recheck immediately before any later live run because new clinic actions can add rows.
- The server's PhilSMS configuration points to `https://dashboard.philsms.com/api/v3`, has an API token, and sets Sender ID `PhilSMS`. A read-only `GET /balance` returned HTTP 200 and `success` with `remaining_balance: "₱0"`. The signed-in account dashboard independently showed `SMS UNIT 0`.
- The account's Sender ID list contained one row: `PhilSMS`, status `ACTIVE`. Its dashboard advisory says this **default** Sender ID works only for Globe subscribers, not Smart subscribers; a separately registered Sender ID is needed for both networks. `ACTIVE` therefore does not establish cross-network delivery readiness.
- **Live-send gate failed:** no positive credits are available, and the test handset's compatibility with the Globe-only default Sender ID is not established. No provider send request, dispatcher start, top-up, Sender ID request, or database mutation was performed during this check.

## Steps

1. **Confirm the test boundary.** Use a clearly labeled demo Patient whose profile contains a Philippine mobile number controlled by the user. Identify a controlled doctor and two other demo patients for a three-person queue. Confirm that no real patient or unrelated queue will be affected. Keep the number, token, and message contents out of chat and reports.
2. **Run focused automated checks.** Re-run `test:sms-unit` and `test:queue-order`. Run `test:sms` only against an isolated disposable local database, because that integration script creates and deletes users, appointments, queues, and notifications. Its provider call is mocked; do not describe it as handset delivery. If an isolated database is unavailable, record that check as pending.
3. **Gate live delivery.** Read all `PENDING` and `PROCESSING` SMS outbox rows, not only demo rows. Stop if any recipient is outside the controlled test set. Verify the configured API host, token response, approved Sender ID, and positive SMS credits. Do not start a configured dispatcher until this gate passes.
4. **Verify the queue alert.** In a controlled open queue, make the demo Patient third in the active queue order according to `orderQueueBoard`. Confirm exactly one `sms:queue-near:<queueId>` record, the expected sanitized message, and one PhilSMS acceptance with a provider ID. Recalculate the queue and confirm the same entry does not create a second alert.
5. **Verify doctor cancellation.** Create or select a separate future demo appointment with no active queue, then use the Doctor's **individual** cancellation path. Confirm the appointment change and in-app notice commit, exactly one `sms:doctor-cancellation:<appointmentId>` record, and PhilSMS acceptance. Do not use clinic-date or unavailability cancellation, which can contact multiple patients.
6. **Confirm the outcome.** Ask the user to confirm privately whether both texts arrived on the controlled handset. Treat an outbox `SENT` state as provider acceptance, not proof of handset delivery. Record failures without retrying an uncertain send, because a retry could duplicate a text.
7. **Report and close the test.** Record command results, masked outbox evidence, provider acceptance, handset confirmation, and any pending cases. Clean up only disposable local fixtures after checking their relationships; preserve any evidence needed for review. Do not commit or push without a separate request.

## Stop conditions

- The demo number or ownership is unconfirmed.
- The database or provider account cannot be identified as the intended test environment.
- An old pending SMS could reach a non-demo recipient.
- Sender ID approval or positive credits cannot be confirmed.
- A live send has an uncertain result; do not send it again automatically.

If verification exposes a behavior change, use the repository's Spec → Plan → Implement → Review flow before editing application code. The current verification work needs no database migration because it changes no schema or persisted fields.

## Live run evidence — 2026-10-10

- The controlled Patient confirmed the current number saved in the local profile is a Globe number they control. A read-only PhilSMS balance check returned HTTP 200, success, and ₱286 before the live run. The configured `PhilSMS` Sender ID was active in the account dashboard at the earlier check. The local development database `localhost:5433/e_opd` had zero SMS outbox rows before the run; the isolated database used for automated tests remained separate.
- Created two fictional local walk-ins for the confirmed disposable Doctor on October 10. Their `User.isDemo` flags are true and contact fields are intentionally non-deliverable. The first two queue entries were WAITING and board positions 1 and 2. No SMS was queued by creating them.
- The Patient's first staff walk-in was accidentally registered under Module Doctor as queue #1. The individual Patient cancellation path cancelled that appointment and queue entry before any SMS was created. The corrected staff registration selected the confirmed disposable Doctor explicitly.
- The corrected Patient entry received the disposable Doctor's queue #3 and board position 3. Its one `sms:queue-near:<queueId>` row was SENT after one attempt, with a provider message ID. PhilSMS message lookup returned HTTP 200, success, status `Delivered`. Re-running `enqueueThirdInLineSms` inserted zero rows; the queue-alert count remained one. The user confirmed the queue text arrived on the Globe handset.
- Created a separate fictional October 14, 08:00 appointment for the same Patient with the disposable Doctor. It had status PENDING and no queue entry. The Doctor's individual cancellation path changed it to CANCELLED and created one in-app notice and one `sms:doctor-cancellation:<appointmentId>` row. The SMS row was SENT after one attempt with a provider message ID; PhilSMS lookup returned HTTP 200, success, status `Delivered`. Repeating the cancellation returned HTTP-style 409 and left the cancellation SMS count at one. The user confirmed the separate cancellation text arrived on the Globe handset.
- The live run made two provider send attempts, both to the user-controlled demo Patient number; no unrelated SMS outbox rows were present. It made no product code, schema, or migration change. After handset confirmation, the controlled queue appointment was cancelled first, followed by the two fictional demo walk-ins. All three queue entries and appointments were CANCELLED before fixture removal.
- PhilSMS's All Messages report shows exactly two Delivered rows. Their provider IDs match the queue and doctor-cancellation outbox rows respectively, and the provider API also reports Delivered for each. The queue row used one billable SMS unit; the cancellation row used two. Both the dashboard and provider API label the rows `voice`, although this branch's send code specifies `plain` or `unicode` for text messages and the user confirmed receiving both as texts. The reason for this provider metadata discrepancy remains unresolved.

## Step 7 cleanup — 2026-10-10

- Before deletion, verified that the two fictional `isDemo` Patient accounts were created for this run and each had only one CANCELLED test appointment and queue entry. The reusable signed-in Patient account had older appointments and was retained. Both test queue sessions were CLOSED and contained only the four CANCELLED test entries, including the accidental Module Doctor entry. None of the five test appointments had a payment or medical request; the two test priority requests had no discounts.
- In one local database transaction, removed 10 test IN_APP notifications, two test priority requests, four CANCELLED queue entries, five CANCELLED appointments, two CLOSED queue sessions, and the two fictional Patient profiles and Users. The transaction returned the expected deletion counts. A read-only check found zero remaining rows for those appointment, queue, session, and demo-user IDs.
- Preserved the two SMS outbox rows as delivery and duplicate-prevention evidence. Both remain SENT with one attempt and a provider message ID; neither has a live appointment or queue link after fixture deletion. No pending or processing SMS was created by cleanup. The isolated automated-test database remains empty and available for review.
