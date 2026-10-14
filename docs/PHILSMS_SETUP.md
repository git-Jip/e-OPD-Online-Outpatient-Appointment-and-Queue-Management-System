# PhilSMS Setup

e-OPD uses PhilSMS for two patient alerts:

- the assigned doctor secretary requests an alert for the patient currently third in the active queue;
- the doctor cancels the patient's appointment.

## What You Need

1. A PhilSMS account with SMS credits.
2. An approved Sender ID. PhilSMS limits alphanumeric Sender IDs to 11 characters, and telco approval can take several days.
3. A PhilSMS API token.
4. A valid Philippine mobile number on each patient profile. e-OPD accepts `09XXXXXXXXX`, `639XXXXXXXXX`, or `+639XXXXXXXXX` and sends the digits-only `639XXXXXXXXX` format to PhilSMS.

## Server Configuration

Add these values to `server/.env`:

```env
PHILSMS_API_TOKEN="your-private-api-token"
PHILSMS_SENDER_ID="your-approved-sender-id"
PHILSMS_API_BASE_URL="https://dashboard.philsms.com/api/v3"
PHILSMS_REQUEST_TIMEOUT_MS=10000
```

Keep the API token on the server. Do not add it to `client/.env` or any `VITE_` variable. Restart the API after changing the environment file.

No public incoming port is required for SMS delivery because the API server makes an outbound HTTPS request to PhilSMS. The website and e-OPD API still need to be reachable if remote testers will use the system.

## Delivery Behavior

The clinic action is saved first. The SMS dispatcher then sends pending records through `POST /api/v3/sms/send`. Successful deliveries are marked `SENT` with the provider message ID when PhilSMS returns one. Definite or unconfirmed failures are marked `FAILED` with the reason and are not retried automatically because PhilSMS does not document an idempotency key; an automatic retry after an uncertain response could send a duplicate text.

Queue movement alone does not create a third-place SMS. The assigned secretary uses the queue-board action while the patient is waiting in Line 3; the server rechecks the position before queueing a message. Repeated actions or cancellation requests do not create another SMS for the same queue entry or appointment. SMS-only records are excluded from the patient's in-app unread count.

The API host must match the PhilSMS dashboard that issued the token. This project uses the current `dashboard.philsms.com` account. If PhilSMS moves the account to a different dashboard, change only `PHILSMS_API_BASE_URL` and verify `GET /api/v3/balance` before sending a test message.

Provider reference: [PhilSMS API documentation](https://app.philsms.com/developers/documentation).
