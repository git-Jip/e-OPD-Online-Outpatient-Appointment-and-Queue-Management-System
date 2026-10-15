---
artifact: spec
schema: 1
feature: 20261012-real-patient-production-launch
revision: 8
status: spec-approved
risk: high-risk
---

# Real-patient production launch

- Feature id: 20261012-real-patient-production-launch
- Revision: 8
- Status: spec-approved
- Risk lane: high-risk
- Approved by: user, revisions 1-2 on 2026-10-12, revision 3 on 2026-10-14, revisions 4-5 on 2026-10-15, and revisions 6-8 on 2026-10-16
- Related decisions: none

## Problem

The user changed the intended first release from a restricted fictional pilot to a public, real-patient service. On 2026-10-14 the user clarified that every account in the local development database is made up. No local operational row or medical file is therefore eligible for production transfer. The production service starts with an empty operational database and new production identities; real patient records will be created there after launch. Live-integration checks and a reversible cutover remain required.

Facts found in the repository and local read-only inspection:

- `docs/SUPABASE_MIGRATION_SCOPE.md` records a local PostgreSQL source with 40 applied migrations, while this SupabaseMigration baseline has 42 migration directories; its staging project already has 42 applied migrations. The current `fullSystemPolishing` checkout has a different 40-migration schema and cannot safely switch databases by changing a URL.
- A read-only local inventory on 2026-10-14 found 59 users and 329 tracked source rows, including 25 users flagged demo. The user confirmed all local accounts are fictional, including those not flagged demo. The production selection excludes all 329 rows.
- `server/src/services/documentStorageService.js` supports local files and private Supabase Storage. `docs/SUPABASE_MIGRATION_SCOPE.md` records local medical files and backups that currently reside on the source computer.
- `docs/proposed-project.md` requires a claimed production Clerk application, production keys, verified patient record linking, staff identity checks for pre-existing counter records, and the existing role/MFA boundaries. It also requires a complete Privacy Notice and hospital DPO contact before public launch.
- `server/src/config/env.js` requires production configuration for Clerk, Supabase Storage, PayMongo, and PhilSMS. `docs/SUPABASE_READINESS.md` still identifies production TLS and migration preflight as open.
- The existing Supabase staging project contains fictional trials. It is not a production target or a source of production records.
- A read-only check of the dedicated production project on 2026-10-14 found 0 `User` and 0 `PatientProfile` records. The current local source manifest has 329 entries, all excluded from production by the user's fictional-data clarification.
- The production project now has a private, empty `e-opd-medical-requests` bucket restricted to PDF, JPEG, and PNG uploads. Protected application uploads/downloads have not yet been tested against it.
- The paid Render API deployed `e7982de` successfully behind Maintenance Mode after its MFA key was configured. The React client builds locally with the production release flag and the Render API URL, but has not been deployed. Render Static Sites support custom domains and TLS without a site compute charge, but they are publicly reachable after deployment and cannot use the paid web-service Maintenance Mode. The initial site must therefore serve only a closed holding page. Vercel's Hobby plan is restricted to personal or non-commercial use, so it is not the selected real-patient host.
- Clerk's production Hobby plan does not include authenticator-app MFA or backup codes, although its development instance permits testing them. The current server authorizes personnel by Clerk's second-factor age (`server/src/security/mfaPolicy.js`) and uses Clerk `strict_mfa` reverification (`server/src/middleware/auth.js`). The client uses Clerk TOTP/backup-code enrollment and sign-in (`client/src/pages/auth/ClerkSecurityPages.jsx`, `client/src/pages/auth/LoginPage.jsx`). Those checks cannot simply be disabled on Hobby without weakening the existing role boundary.
- The selected production Supabase project is `khqovdlsgzjyfzmuckyy`. A read-only count check on 2026-10-16 found no users, patient profiles, or payments and 44 applied migrations. The user wants this one project and the one public site, with no imported fictional data or separate presentation site.
- PayMongo's test-mode QR Ph can generate a real scannable QR code; its testing guide says scanning and paying the code can process a real transaction and directs testers to use the `test_url` instead. The user chose to retain the localhost QR display and scan workflow on the public site after this warning ([Testing](https://docs.paymongo.com/docs/payment-acceptance-testing)).
- `server/src/services/paymentService.js` applies successful PayMongo checkout or QR events to the corresponding posted bill, including paid status and amount; the client exposes paid history and receipts. `server/scripts/assert-production.js` currently rejects PayMongo test keys. Test hosted checkout moves no real money, while the test-mode QR scan has the exception above. These two paths can therefore create identically paid e-OPD records with different real-money outcomes.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | What is the first public release? | A production service for real patients, replacing the fictional pilot as the first release. | This is the user's confirmed release objective. |
| D2 | Which historical data may move? | None of the local development rows or files move into production. The production database starts without patients or visits. | The user confirmed all local accounts are fictional; `isDemo=false` does not make a row real. |
| D3 | Where will live data reside? | Use the existing, currently empty Supabase project `khqovdlsgzjyfzmuckyy` for the single public service, isolated from local development and fictional staging. | The user selected this exact project; local fictional records do not move there. |
| D4 | How will people sign in? | Keep Clerk as the sole runtime identity provider for passwords, email-code and Google sign-in, and sessions. Create identities in a claimed production Clerk instance. New patients register there; personnel are provisioned from an authorized roster. Never reuse development Clerk IDs or credentials. | No local account or record is being transferred; the user chose to retain Clerk rather than migrate identity to Supabase Auth. |
| D5 | Who may register at launch? | Public patient self-registration is available when the production service opens. | The user wants real patients to join immediately. |
| D6 | Which external services are active on day one? | Use PayMongo test keys for hosted checkout and secretary-generated QR on real posted patient bills. Keep the localhost billing details, QR display/scan, successful-event bill verification, Paid history, and receipt behavior. Hosted test checkout collects no money; a patient who scans and pays a test-mode QR can complete a real transaction. Run normal operational PhilSMS after delivery verification. | The user explicitly chose one real-data site and the localhost payment behavior after the QR warning. Paid status alone cannot establish whether funds were collected. |
| D7 | Where will the public service run? | Use a free Render Static Site for the React client and the existing paid Render web service for the API. Use the owned `eopd-bbhmc.com` domain for the client and the production Clerk application. Keep API Maintenance Mode on and do not open the client to patient registration until the cutover checks pass. | The user chose Render Static Site on 2026-10-16 after Vercel Hobby's non-commercial restriction was identified; this avoids a second subscription while preserving a paid API. |
| D8 | How is the transition protected? | Keep local development isolated, verify the production operational tables are empty before opening traffic, establish production backup and restore evidence, and preserve a rollback path. | There is no source-data transfer to reconcile, but new production data still needs recovery protection. |
| D9 | What happens to the fictional pilot plan? | Do not deploy or promote its data as the real-patient first release. Its earlier approved specification remains historical; this feature supersedes its first-release objective. | The user's later decision changed the launch target. |
| D10 | What establishes launch authority? | The user reports hospital approval for real-patient use. Before opening public traffic, the launch record must name the approving hospital representative, record the cutover decision, and explicitly acknowledge that hosted test success marks bills paid without collecting funds while a scanned test-mode QR can process a real transaction. It must record who will reconcile both kinds of records before any later live-payment switch. | The approval and differing financial outcomes need an auditable owner; a Paid label or receipt alone is not evidence of funds received. |
| D11 | How will required MFA work on Clerk Hobby? | e-OPD will manage authenticator-app verification itself after Clerk authenticates the first factor. Personnel must enroll and verify before any personnel workspace or protected API is available. Clerk Hobby's first-factor session alone never satisfies that gate. | Clerk's native production MFA is paid; the user chose Clerk Hobby with an application-managed second factor. |
| D12 | Which security behavior remains? | Preserve optional patient authenticator MFA, one-time recovery codes, administrator-assisted recovery, and the existing sensitive-action verification requirements and named exceptions. The application-managed factor must be bound to the current Clerk user and session and checked by the server. For assisted recovery, a hospital staff member verifies identity offline; the system records that active staff account and requires it to differ from both the resetting administrator and the target account. | The user chose a separately recorded offline verifier rather than a second administrator approving in the app. The record documents who was named; it cannot independently prove the offline check occurred. |
| D13 | Which privacy contact should the public notice publish? | Use the hospital administration email and telephone already shown in the Privacy Notice, and instruct patients to request routing to the Data Protection Officer through those channels. Do not label them as dedicated DPO contacts. | The user chose the current contact details instead of supplying separate DPO details. |

## Out of scope

- Copying any local development or staging row, medical file, development Clerk identity, or staging delivery evidence into production.
- Treating `isDemo=false` as proof that a local row is genuine.
- Automatically linking an existing clinical record from an email match, invitation, or development account ID.
- Opening public traffic, sending operational messages, or enabling test checkout before the relevant production checks pass.
- A separate fictional-data presentation site, importing local fictional records, switching hosted checkout to live PayMongo keys during this presentation, changing test payments to leave real bills unpaid, or replacing the secretary's QR with a staff-only simulation.
- Building an electronic medical record, changing the five role workflows, or adding payment/SMS events beyond the documented ones.
- Treating the existing defense preview or its `*.vercel.app` address as the real-patient service.
- Migrating production identities to Supabase Auth, disabling personnel MFA to fit Clerk Hobby, or treating a client-side MFA screen as proof of server authorization.

## Acceptance criteria

- AC1: WHEN a production Supabase target is created, THE SYSTEM SHALL use a fresh project isolated from local development and fictional staging.
- AC2: BEFORE using the production database for real patients, THE LAUNCH PROCESS SHALL verify its schema and migration history against the selected release code without resetting or baselining an ambiguous target.
- AC3: BEFORE public cutover, THE LAUNCH PROCESS SHALL verify that no local operational row or medical file was imported into production.
- AC4: THE LAUNCH PROCESS SHALL exclude every local development row and file without exposing patient details in general logs.
- AC5: THE SYSTEM SHALL use private production storage for newly created medical files and SHALL verify protected downloads.
- AC6: WHEN an existing account is prepared for production, THE SYSTEM SHALL use a production Clerk identity and SHALL not reuse a development Clerk ID as that identity.
- AC7: THE SYSTEM SHALL NOT expose any local development patient record to a production online account; a matching email or invitation alone SHALL NOT link records across environments.
- AC8: WHILE the production service is public, THE SYSTEM SHALL allow new patient registration with verified email and recorded legal consent, and SHALL enforce personnel MFA, role, and permission boundaries.
- AC9: BEFORE public PayMongo test hosted checkout and QR are enabled, THE LAUNCH PROCESS SHALL verify test-key configuration, the test webhook, exact-amount and bill-state reconciliation, callback domain, a controlled successful hosted test transaction, and a controlled QR test using PayMongo's `test_url`; each successful event must mark only its matching posted bill paid and make its receipt available.
- AC10: BEFORE operational PhilSMS is enabled, THE LAUNCH PROCESS SHALL verify approved sender settings, credits, valid recipients, deduplication, and a controlled live delivery.
- AC11: BEFORE public cutover, THE LAUNCH PROCESS SHALL verify an empty production operational baseline, with system roles and permissions allowed, and account for any controlled production test records.
- AC12: BEFORE public cutover, THE LAUNCH PROCESS SHALL prove recoverable production database and medical-file backups and record a tested rollback decision.
- AC13: BEFORE public cutover, THE LAUNCH PROCESS SHALL verify the selected host/domain, TLS, production secrets, Clerk origins, webhook URLs, privacy notice including real billing details sent to PayMongo test mode and the existing hospital channels for routing requests to the DPO, and monitoring.
- AC14: IF any production preflight, reconciliation, authorization, or integration check fails, THEN THE LAUNCH PROCESS SHALL keep public traffic closed and preserve the production state for correction or rollback.
- AC15: THE SYSTEM SHALL never expose Supabase service-role, Clerk secret, PayMongo secret, PhilSMS token, medical files, or identifiable patient logs to the client or repository.
- AC16: WHEN Clerk authenticates a personnel user, THE SYSTEM SHALL withhold every personnel workspace and protected API until that user enrolls and verifies an e-OPD-managed authenticator factor for the current Clerk session.
- AC17: WHEN a patient opts into authenticator MFA, THE SYSTEM SHALL require that factor for the patient's subsequent sessions without making enrollment mandatory for other patients.
- AC18: THE SYSTEM SHALL protect authenticator secrets and one-time recovery codes from client exposure after enrollment, plaintext persistence, reuse, and logging; it SHALL limit failed verification attempts.
- AC19: WHEN an authenticator or recovery code is verified, THE SYSTEM SHALL bind the resulting assurance to the exact Clerk user and session, expire it appropriately, and revoke it after sign-out, factor reset, or account recovery.
- AC20: WHEN a sensitive action requires recent verification, THE SYSTEM SHALL enforce the applicable patient or personnel verification at the API before side effects, while preserving the named exceptions in accepted decisions 0001 and 0002.
- AC21: BEFORE public cutover, THE LAUNCH PROCESS SHALL verify enrollment, sign-in, recovery, session revocation, and protected-action behavior for all five roles under production-equivalent Clerk Hobby settings, including attempts to bypass the client gate.
- AC22: WHEN an administrator resets application-managed MFA, THE SYSTEM SHALL require a named active personnel verifier distinct from the administrator and target, record that verifier and the verification method in success or partial-recovery audit records, and fail closed if these conditions cannot be established before reset.
- AC23: BEFORE public cutover with PayMongo test mode, THE LAUNCH PROCESS SHALL record the named hospital approver's acceptance that hosted test payments yield paid statuses and receipts without funds, while scanned test QR codes can process real transactions, plus a named owner and method for reconciling each kind of record before any later live-payment switch.

## Non-functional and operational checks

| Area | Requirement | Evidence |
| --- | --- | --- |
| Security | Production Clerk, application-managed personnel MFA with optional patient MFA, server-side session-bound proof, protected factor secrets and recovery codes, least-privilege server secrets, private medical bucket, and protected downloads. | Config inspection, auth/authorization and recovery tests, bucket-policy check. |
| Privacy | No local fictional records in production; notice with the existing hospital contact channels for DPO routing, verified ownership for new records, and disclosure of real billing details sent to PayMongo test mode. | Empty-source selection, production counts, notice review, access checks. |
| Financial records | Hosted test success can produce a Paid bill and receipt without funds; a scanned test QR can process a real transaction. The app's Paid status does not distinguish these outcomes. | Controlled hosted and `test_url` QR events, bill/receipt checks, named approval, and reconciliation record. |
| Accessibility | Public registration and changed linking surfaces must remain usable at supported viewport sizes and by keyboard. | Focused browser checks when UI changes. |
| Performance | Production API, queue updates, and file operations remain responsive under an agreed launch load. | Load threshold chosen in plan and measured preflight. |
| Observability | Trace registration failures, payment/webhook events, and SMS delivery without secrets or patient contents. | Redacted logs and production checks. |
| Rollback | Preserve local development isolation and independently recoverable production backups. | Restore rehearsal and cutover record. |

## Follow-ups

- Verify `eopd-bbhmc.com` on the Render Static Site, configure TLS, backup destination, and secret-management settings before public deployment. The paid API service already exists but remains in Maintenance Mode.
- Identify the hospital launch approver and record the cutover scope; the user's authorization statement is recorded here but the artifact was not inspected.
- Do not run the historical row/file import plans. Replace them with an empty-start production preflight and new-record checks. Plans targeting spec revision 1 are stale until rewritten for this decision.
- Reconcile this feature with the still-uncommitted staging-reliability work and independently review its auth/upload fixes before including them in a release baseline.
- Confirm PayMongo test webhook and PhilSMS sender readiness with controlled events. Use PayMongo's `test_url` rather than scanning a test QR during preflight. Record the hospital's acceptance and reconciliation owner for both payment paths before opening public payment access.
- Revise `docs/proposed-project.md` to describe the approved presentation payment behavior before changing payment code or launching; its current payment rules describe verified paid status as a valid gateway payment without distinguishing simulated funds.
- Replace Clerk-native MFA and `strict_mfa` assumptions with reviewed application-managed factor checks before activating Clerk Hobby production; do not bypass the current gates as an interim release shortcut. Reconcile `docs/proposed-project.md` and the security setup guide with this revision in the implementation plan.
- Treat every plan based on Clerk-native MFA as stale until it is revised for D11-D12 and AC16-AC21. A separate security review must verify the new factor boundary before public traffic.
- Write and approve revised empty-start implementation and cutover plans before public launch.

## Change log

- 2026-10-12: Revision 1 approved by the user for a real-patient first release, reviewed local-data transfer, new production identities, public registration, and live payment/SMS checks.
- 2026-10-14: Revision 2 follows the user's clarification that all local accounts are made up. No local data or files will transfer; production starts empty. D2, D4, D8, D10, AC3-5, AC7, AC11-12, and related plans are affected.
- 2026-10-14: Revision 3 records the user's Vercel/Render hosting choice and replacement of the defense preview with a real-patient release. D7 and Plan 6 are affected; an owned domain remains a public-launch prerequisite.
- 2026-10-15: Revision 4 keeps Clerk on the free Hobby plan and requires e-OPD-managed authenticator MFA for personnel, with optional patient MFA and existing recovery and sensitive-action behavior preserved. D4, D11-D12, AC16-AC21, authentication plans, and security documentation are affected. This revision does not authorize removing the existing MFA gate before its replacement passes review.
- 2026-10-15: Revision 5 records the user's choice of a separate offline hospital staff verifier for assisted MFA recovery. D12 and AC22 replace Plan 11's ambiguous dual-admin language; the server must validate and audit the named staff account before reset.
- 2026-10-16: Revision 6 replaces the Vercel client host with Render Static Site at the user's request. D7 and the host/domain verification in AC13 are affected. Any plan that deploys the client to Vercel is stale for the real-patient release; the API remains closed in Maintenance Mode until cutover checks pass.
- 2026-10-16: Revision 7 selects the existing empty Supabase project and one public site, operational PhilSMS, and PayMongo test checkout and secretary QR with the localhost billing behavior. The user retained the scannable QR path after PayMongo's test-mode QR warning. D3, D6, D10, AC9, AC13, and AC23 are affected. Payment and live-cutover plans assuming live PayMongo are stale; completed hosting and MFA infrastructure reviews remain historical evidence.
- 2026-10-16: Revision 8 uses the hospital email and telephone already in the Privacy Notice as the route to its DPO. D13, AC13, and the privacy check are affected. The contacts are hospital administration channels, not represented as dedicated DPO details.
