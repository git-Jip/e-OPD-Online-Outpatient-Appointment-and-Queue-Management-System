# Implementation: manual third-in-line SMS

- Plan: `plan-1-manual-trigger.md` (approved 2026-10-14)
- Status: ready for independent review; not committed or deployed
- Expert skill: `surgical-patch` (narrow trigger change and focused regression proof)

## Changes

- Updated the source-of-truth rule and related secretary, patient, FAQ, and PhilSMS wording to describe staff-triggered third-place SMS.
- Removed automatic third-place enqueue calls from queue assignment, queue cancellation, status/session changes, priority review, and appointment expiry. The only application call now sits in `notifySecretaryQueueEntry` for the secretary's near-turn action.
- The near-turn action rechecks third place, atomically refuses a repeated SMS event, returns `PENDING` or `FAILED`, and sends an in-app notice and audit entry only for the accepted action. Doctor-cancellation SMS is unchanged.
- The queue-board button and response distinguish an SMS queued for delivery from a message that could not be queued. No claim of handset delivery is made.
- Updated the SMS integration test for no automatic enqueue, one manual enqueue, stale/repeated refusals, and doctor cancellation.

## Checks run in this session

- `npm run lint`: passed.
- `npm run build`: passed; existing large-chunk warning.
- `npm --prefix server run test:queue-order`: passed.
- `npm --prefix server run test:sms-unit`: first failed because `DATABASE_URL` and `JWT_SECRET` were unset; passed with disposable non-connecting test values.
- `npm run db:validate`: first failed because `DATABASE_URL` was unset; passed with a disposable non-connecting URL.
- Disposable local PostgreSQL on `localhost:5433`: all 42 migrations applied; SMS integration test passed; database removed.
- Second disposable local PostgreSQL database: all 42 migrations applied; doctor, staff, operations, patient, and SMS integration suites passed; database removed. Provider credentials were cleared and `NODE_ENV=test` disabled live PhilSMS.
- `git diff --check`: passed. Source search found only one application call to `enqueueThirdInLineSms`, inside the manual secretary action.

## Limits

- No live PhilSMS, signed-in browser, full test chain, or Playwright run. No hosted staging or production database was touched.
- `.agents/state/tasks.md` already had unrelated uncommitted edits before this work; it was not changed.
- No Prisma schema, permission, role, status, relationship, or persisted-field change was needed; therefore no new migration was created.
