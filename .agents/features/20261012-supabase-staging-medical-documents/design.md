# Trial design: private medical documents on Supabase staging

## Boundary

Run the existing branch app locally against the exact Supabase staging project `cvztirltawmexeaymcht`. Use its PostgreSQL database and private `e-opd-medical-requests` Storage bucket. No application, schema, role-policy, or bucket-policy change is part of this trial.

The database password and Supabase service-role key enter only a temporary loopback form and the server process memory. The form accepts no project URL or bucket name. The key never enters a `VITE_` variable, source file, command output, browser test fixture, or report. The service key must be confirmed against the fixed staging project through a read-only bucket operation before upload.

## Fixture and state path

Use the existing fictional staging Patient's confirmed appointment with the staged Doctor. If the referenced appointment or identities are missing or have unexpected state, stop before a write. Register the second disposable Patient through the normal app path with a fictional profile only after verifying it is the intended separate identity and has current consent; never connect a counter record by name, email, or phone.

Use one medical-certificate request and three tiny PDFs carrying unique `DEMO` markers. Upload A, replace with B, remove B, then upload C. After each mutation, compare the request's storage path with a private bucket object listing for that request. Before release, confirm the owner cannot download and release is refused while the bill is unpaid. If no active medical-certificate price rule exists, create a canonical `REQUEST_MEDICAL_CERTIFICATE` rule clearly labeled as a staging test at PHP 1. After final upload, the assigned Secretary applies a PHP 1 discount and records PHP 0 received. Verify `FULL_DISCOUNT`, `VERIFIED`, amount due 0, and amount paid 0 before Doctor release. After release, compare the owner's downloaded bytes with PDF C and check another Patient's direct authenticated request returns no bytes or signed URL.

## Isolation and evidence

- Preflight exact target, verified TLS/certificate/hostname, private bucket, migration state, existing fixture identities and appointment, relevant price rule, and zero pending/processing SMS.
- Supply no PhilSMS, SMTP, or PayMongo credentials to the local trial process. Check the process configuration without printing credentials.
- Inspect statuses, aggregate counts, audit events, and bucket object names read-only between mutations. Never assume a timed-out action failed; inspect its exact record/object before retrying.
- Retain the final released fictional request and PDF C. Deactivate only the temporary staging price rule if created. Do not delete released documents or old delivery records.
- Stop the temporary app and destroy the secret-bearing helper after proof. Keep only sanitized result and review artifacts. Leave the existing unrelated Supabase readiness edits untouched.

## Recovery

- Wrong project, unverified TLS/key/bucket, non-private bucket, unexpected real patient detail, pending SMS, consent/MFA failure, or inability to verify the second identity: stop before further hosted mutation.
- Orphaned object or mismatched request metadata: stop; record the exact state privately and request a separate approved fix. Do not silently delete a potentially released file.
- An incomplete request or price-rule write remains labeled as test data. Read exact state before retry; never create a duplicate request or bill merely because the UI timed out.
- The different-Doctor Secretary denial stays unverified until a second disposable pair exists.
