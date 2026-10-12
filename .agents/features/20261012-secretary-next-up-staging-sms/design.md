# Design: dashboard queue highlight and isolated staging SMS

- Feature: `spec.md`, revision 1
- Risk lane: high-risk because a hosted database write and one external message are involved

## Ownership and data flow

1. The server supplies `queue.boardPosition`, computed from the canonical queue board. A small pure client selector orders queued appointments by that field and queue number, then identifies the serving and first waiting entries. The Secretary dashboard uses this selector; the existing Secretary board remains the reference display.
2. The local branch app first runs against the fixed Supabase staging project with PhilSMS disabled. OPD Staff adds one fictional first-time walk-in with the user's controlled Globe number. The existing three entries and old failed SMS are inspected again.
3. Only after strict target/TLS, recipient, pending-outbox, sender-approval, and credit checks, the local staging server restarts with PhilSMS configured. The assigned Secretary skips only `Demo QueueOne` (#1). The server reevaluates the canonical third-place candidate and creates a unique event for the new fourth queue entry; its ordinary dispatcher sends it once.
4. The trial compares the new event key, outbox status/attempt count/provider ID, PhilSMS delivery report, and private handset answer. These are separate evidence layers. No direct SMS API call is used to bypass the application.
5. The staging Patient profile number is replaced in a conditional one-row database transaction because the current staff UI has no edit control for first-time counter Patient contacts. The transaction updates `contactNumber` and `contactNumberNormalized` together and writes a non-sensitive audit entry. The SMS outbox and PhilSMS delivery records retain the sent number by the user's explicit choice. SMS-enabled processes are stopped.

## Guardrails

- Recheck the hospital-local date, clinic session, four-entry board order, and `WAITING` states at each mutation. Never assume the prior report is still current.
- No mutation or live send if the provider sender is unapproved, credit is insufficient, any old SMS is `PENDING`/`PROCESSING`, a different staging contact is deliverable, or the controlled recipient cannot be verified privately.
- Register the fourth entry with PhilSMS absent. Confirm it is fourth and no message to that entry exists before enabling delivery.
- The skip operation is performed once through the assigned Secretary's protected UI. On timeout, read exact queue and outbox state before considering any retry. No reset of the earlier failed event.
- The contact cleanup uses the exact newly created Patient ID and expected normalized contact, requires one affected row, and verifies the replacement is non-deliverable. A failed cleanup leaves the SMS-enabled app stopped and is reported as incomplete.
- No Clerk invitations, SMTP, PayMongo, production database, remote document delivery, schema change, or queued automatic retry is part of this design.
- Secrets and the full recipient number stay in private runtime memory/browser fields, never project files, command output, or reports. Temporary helpers and local processes are removed after the check.

## Failure and rollback

- Before the skip, a failed preflight stops the trial with the fourth record retained and its controlled number removed when safe. No send occurs.
- After the skip, do not reverse or repeat a clinical queue action just to obtain a successful SMS. Inspect the outbox and provider state; report accepted, delivered, failed, or unknown distinctly. Cleanup the profile number regardless.
- The fictional visit, queue transition, audit, and delivery record remain as reviewable staging evidence. Production and local source data have no writer in this flow.
