# Design: isolated personnel sign-in trial

## Boundaries

- Run the `SupabaseMigration` branch app locally. Only its server process connects to `e-opd-staging`; the client has an API address and Clerk publishable key, never a database URL or server secret.
- Use the existing disposable Clerk development instance and its verified Administrator and OPD Staff identities. Stage only new fictional e-OPD personnel records. Do not copy local rows or send Clerk invitations.
- The first Administrator uses the repository's `admin:create` path. The Administrator then uses User Management to add OPD Staff. The service's existing-user path must be proven before each write, because its other branch sends an invitation.
- The database URL uses certificate- and hostname-verified TLS. The runtime preflight uses the same `PrismaPg` adapter as the app. PhilSMS, SMTP, PayMongo, and Supabase document Storage remain unconfigured.
- Current legal consent is a prerequisite, not an inference from the timestamp that either creation path writes. If the exact identity, verified email, or current acceptance cannot be proved, stop before that account's creation and seek a separate decision.

## Forward path

1. Record baseline local and staging aggregate counts, the staging project reference and schema history, the private bucket state, and a secret-free environment inventory.
2. Verify both reusable Clerk identities privately, including exact email, role, verified status, MFA availability, and acceptance of the current Terms and Privacy Notice. Do not print or save identity values in tracked artifacts.
3. Prove the staging connection and hostname through the app adapter. Start the isolated local app. Check its health and service-disabled state.
4. Create the fictional Administrator by the first-admin command only after its existing-Clerk-user branch is certain. Sign in privately, complete authenticator MFA, and check its dashboard and protected User Management read.
5. From User Management, add one fictional OPD Staff profile using the confirmed existing Clerk identity. Sign out, sign in as OPD Staff with authenticator MFA, and check its dashboard and protected profile read.
6. Recheck staging and local aggregates, invitation absence, and Git status. Stop the trial processes and retain the two fictional staging records for the later queue plan.

## Stop, retry, and recovery

- Stop before a hosted write if the project, TLS certificate, Clerk identity, consent, MFA readiness, or inactive integration flags cannot be verified.
- After a partial hosted write, query exact row state before any retry. Never rerun the first-admin command or submit User Management twice without confirming that a duplicate cannot be created.
- Do not reset the hosted project, delete staging records, or alter Clerk metadata as an automatic rollback. A cleanup or consent repair needs an explicit separate decision.
- Application-code, schema, role, or MFA changes discovered during this trial become separate reviewed work.
