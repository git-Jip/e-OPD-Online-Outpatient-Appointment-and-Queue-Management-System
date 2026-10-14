# Design: isolated Patient staging trial

## Boundaries

- The application code stays on `SupabaseMigration` at the pinned baseline. Only a local server and client process use the staging configuration; no public deployment is created.
- The server's `DATABASE_URL` names only `e-opd-staging` through the project's session-pooler endpoint. A read-only query through the same Prisma adapter proves certificate and hostname validation and target identity before the app server starts.
- The staging password and Clerk secret remain in process-only or ignored local settings. Client settings contain only the API address and Clerk publishable key. The primary checkout's `.env` is never copied wholesale.
- PhilSMS, SMTP, PayMongo, and Supabase document Storage credentials are absent from the staging process. The private bucket remains unused.
- The existing disposable Clerk identity is registered in staging through the app's registration path. Its local e-OPD user/profile rows are never copied.

## Data flow

1. Record aggregate local and staging pre-state without reading names, email addresses, phone numbers, or document contents.
2. Prove the staging connection with the server's Prisma adapter and verified TLS. Stop if the target or empty operational pre-state differs from the reviewed rehearsal.
3. Start the local branch server and client with separate ports and isolated settings. Confirm the client API target and server startup before sign-in.
4. Use the disposable Clerk Patient account in staging registration mode. Confirm one Patient user row is created, with no Patient profile yet.
5. Save a clearly fictional new-patient profile through the UI after the user handles Clerk reverification. Reload it and compare the displayed fields.
6. Check aggregate staging and local counts, empty document bucket, and absent delivery attempts. Keep the fictional staging fixture for later approved checks.

## Stop and recovery

- Stop before startup on unverified TLS, wrong project, unexpected staging rows, or secrets appearing in client/tracked files.
- Stop after a failed registration or save; record the current staging row state and non-secret error. Do not retry blindly, reset the hosted project, or delete rows automatically.
- Shut down only the trial processes. Do not modify the primary checkout, its local database, or another running app.
- Any application defect found during the trial becomes a separate reviewed fix. No product code is changed within this validation plan.
