# Project

Every skill reads this. Keep it short and true.

The authoritative scope document is `docs/proposed-project.md`: it holds the
modules, business rules, database/API/UI requirements, and the open questions.
Read it before specifying or planning anything. Per-role module breakdowns live
in `docs/modules/<role>/modules.md`.

## Product

- Name: **e-OPD — Online Outpatient Appointment and Queue Management System**
- What it does, for whom: manages outpatient department operations for Balayan
  Bayview Hospital and Medical Center — appointment booking and approval,
  real-time queue monitoring with priority lanes, doctor cancellations, medical
  document requests, and after-consultation billing. Five roles: Patient,
  Doctor, Doctor Secretary, OPD Staff, Administrator.
- Stage: prototype, pre-launch. Every external integration (Clerk production
  keys, PayMongo, PhilSMS, Supabase) is configured by environment variable and
  inactive until keys are supplied.
- Explicitly **not** an EMR. No diagnostic records, laboratory results,
  prescriptions, teleconsultation, chat, or emergency-care module.

## Stack

- Language: **plain JavaScript, ESM** (`.js` / `.jsx`). There is no TypeScript
  and no typecheck step. `tsx` is only the server's runtime loader.
- Node: `>=24`.
- Client: React 19, Vite 8, React Router 7, Tailwind CSS 4
  (`@tailwindcss/vite`), `vite-plugin-pwa` (installable PWA with an app-shell
  cache, update prompt, and offline screen), `socket.io-client`, `axios`,
  `qrcode.react`.
- Server: Express 5, Prisma 7 (`@prisma/adapter-pg`), Socket.IO 4, Zod 4,
  `helmet`, `cors`, `morgan`, `express-rate-limit`, `multer`, `nodemailer`.
- Data: PostgreSQL through Prisma. Local Postgres for development; Supabase
  Postgres planned for production (`docs/SUPABASE_READINESS.md`).
- Auth: **Clerk is the sole runtime identity provider** (`@clerk/express` on the
  server, `@clerk/react` on the client). Patients may sign in with
  username-or-email/password, email code, or Google; authenticator-app MFA is
  optional for them and **required** for Doctor, Doctor Secretary, OPD Staff,
  and Administrator before any personnel workspace or protected API. Passkeys
  and SMS authentication are disabled. `bcryptjs` and `jsonwebtoken` survive
  only for the `NODE_ENV=test` integration harness — they are not a runtime
  authentication path.
- Files: medical request documents go to local disk or Supabase Storage,
  selected by `STORAGE_DRIVER`. Downloads always stream through the API.
- External services: PayMongo (hosted checkout, dynamic QR Ph, webhook), PhilSMS
  (two operational SMS events only), SMTP via `nodemailer`, Supabase Storage.
- Package manager: **npm**, no workspaces. The root package delegates with
  `npm --prefix client` / `npm --prefix server`; each has its own lockfile-less
  `package.json` and `node_modules`.
- Hosting: undecided. `npm run dev:tunnel` opens a Cloudflare quick tunnel for
  remote testing and PWA checks only — it is not a deployment path.

## Commands (verified)

Run from the repository root. Agents run these before a task can be
`ready-for-review` and during review.

| Check | Command |
| --- | --- |
| Lint | `npm run lint` |
| Build | `npm run build` |
| DB schema | `npm run db:validate` |
| Tests | `npm run test` |
| E2E | `npm run test:e2e` |
| Everything | `npm run check` |
| Local DB migrate | `npm run db:migrate` |
| Prisma client | `npm run db:generate` |

Verified on 2026-09-27 in this repository: `npm run lint` passed,
`npm run build` passed (with a pre-existing >500 kB chunk-size **warning**, not
a failure), `npm run db:validate` passed. Of the seventeen suites in
`npm run test`, `test:sms-unit` and `test:auth` were run and passed; the other
fifteen were not run in that session. `npm run test:e2e` was not run.

Notes:

- There is **no** types command. Do not invent one.
- `npm run test` is a chain of seventeen server suites. Integration suites force
  `NODE_ENV=test` and need a reachable local Postgres from `server/.env`
  `DATABASE_URL`; unit suites (`test:sms-unit`, `test:queue-order`,
  `test:appointment-check-in`) do not.
- `npm run test:e2e` is Playwright against `127.0.0.1:5173` and starts both dev
  servers itself; it needs Clerk keys and an installed Chrome channel.
- Dev: `npm run dev` runs client and server together.

Known pre-existing failures (so agents do not chase them): none observed. The
build's chunk-size warning is expected.

## Structure

- `client/src/pages` — pages by role: `patient`, `doctor`, `doctor-secretary`,
  `opd-staff`, `administrator`, plus `auth`, `public`, `legal`, `common`
- `client/src/components` — `appointments`, `queue`, `patient`, `forms`,
  `navigation`, `notifications`, `common`
- `client/src/routes` — React Router definitions and protected-route handling
- `client/src/services` — Axios API clients and the Socket.IO client
- `client/src/contexts`, `hooks`, `layouts`, `utils`, `config`, `assets`
- `client/src/styles.css` — the single `@theme` colour-token block (see
  Conventions)
- `server/src/modules` — business features: `appointments`, `queues`,
  `schedules`, `payments`, `patients`, `doctors`, `opd-staff`, `users`, `auth`,
  `notifications`, `priority-verification`, `discounts`, `reports`,
  `audit-trail`, `archives`, `backups`, `faqs`, `system-config`, `sync`
- `server/src/routes` — Express registration: `auth`, `dashboard`, `doctors`,
  `doctor`, `patient`, `staff`, `admin`, `notifications`, `payMongoWebhook`
- `server/src/services` — shared services (queue ordering, billing, SMS,
  document storage, patient matching, record claims, expiry, closure, …)
- `server/src/controllers`, `middleware`, `common`, `config`, `security`
- `server/src/realtime.js` — Socket.IO; any successful mutating request
  publishes a data-changed event
- `server/src/generated/prisma` — generated Prisma client, never edited, lint-ignored
- `server/prisma` — `schema.prisma`, `migrations`, `seed.js`, `demo-seed.js`
- `server/storage` — `backups`, `exports` (generated, lint-ignored)
- `server/tests` — `unit/` and `integration/`, run by `run-integration-test.js`
- `tests/e2e` — Playwright specs
- `docs` — `proposed-project.md` (scope of record), `PROJECT_STRUCTURE.md`,
  `CLERK_SECURITY_SETUP.md`, `SUPABASE_READINESS.md`, `PHILSMS_SETUP.md`,
  `modules/<role>/modules.md`
- `scripts` — `dev.mjs`, `tunnel.mjs`, and the SDD helper scripts

## Conventions

- Commits: Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`,
  `test:`, `chore:`).
- Diff size: aim under 400 lines per reviewable part.
- File size: aim under 300 lines, hard limit 500.
- **Colour is a token, never a literal.** Every colour is defined once in the
  `@theme` block at the top of `client/src/styles.css`. Components reference
  semantic roles; they must not reference a raw Tailwind colour family.
- **Brand and status are separate palettes, with an approved-priority number cue.**
  Brand green is chrome only (buttons, nav, hero, links). Status carries meaning:
  green = approved/paid/completed, violet = in consultation/being served,
  amber = pending/skipped/needs attention, red = rejected/cancelled,
  blue = confirmed/checked in/queued, grey = no-show/expired/inert. The identity
  orange is allowed on the logo, icons, the public landing page, and
  approved-priority queue-number tiles on the secretary board. Those tiles are
  supplemental to the priority badge's text and glyph; pending and rejected
  claims keep the standard number styling.
- Every status badge carries a **glyph as well as a colour**; colour is never the
  only signal. Status presentation is defined once in
  `client/src/utils/statusTone.js` and `client/src/components/common/StatusBadge.jsx` —
  a status must not look different on one page than on another.
- Modals render at the **page root**, outside the sticky topbar, with a fixed
  header and action bar and an internally scrollable body.
- Page-level success/warning/error messages are fixed **toasts**; field-level
  validation stays beside its field.
- Server validation uses Zod. Protected sensitive endpoints return a Clerk
  reverification challenge **before** a side effect: patient actions normally
  need an available factor, personnel actions normally need strict MFA, within
  a ten-minute window. Doctor medical-request release, patient or doctor-secretary
  payment actions, OPD staff patient account-connection actions, and patient
  counter-code redemption are approved exceptions to the extra challenge.
  Personnel MFA at sign-in remains mandatory. Staff connection actions retain
  their separate permission; patient redemption retains a signed-in account,
  verified email and consent. Older-record ID and exact-account checks, code
  limits, conflict checks, and audit still apply; unrelated sensitive actions
  still reverify.
- Structured API conflicts carry a code the client switches on — e.g.
  `PATIENT_RECORD_MATCH_FOUND`, `PATIENT_RECORD_CLAIM_PENDING`,
  `WALK_IN_DUPLICATE_CANDIDATES`.
- Lint: unused variables are an error unless prefixed `_`; React hook rules are
  errors, `exhaustive-deps` is a warning.

## Skill overrides (optional)

Skills are discovered automatically (see `skill-discovery.md`). This table is
read last and only changes that: force a skill on, turn it off, or change which
steps it applies to. Nothing is overridden today.

| Skill | Override | Steps | Why |
| --- | --- | --- | --- |
| <!-- none --> | <!-- force-on / off / steps --> | <!-- specify, plan, review --> | <!-- reason --> |

## Boundaries

- Never: expose the Clerk secret key, Supabase service-role key, PayMongo secret,
  or PhilSMS token to the client, or put them in any `VITE_` variable. Never link
  a counter-created patient record to an online account by email, phone,
  demographics or invitation alone. The sole automatic exception is the one
  brand-new record created by the current OPD walk-in registration: authorized
  OPD staff with `PATIENT_RECORD_CLAIM_REVIEW` and an authenticator-backed
  personnel session issue a
  five-minute, single-use code from that registration's success state. An
  eligible authenticated patient may redeem it within 15 minutes of the
  registration, without an ID check or later staff approval. Staff cancel the
  handoff if the patient leaves; conflicting requests stop connection. Any
  pre-existing record or later connection still requires OPD staff to check a
  physical ID and the exact authenticated account. Never add a
  standing endpoint that reports whether a person is a patient of the hospital.
  Never re-enable local password sign-up, sign-in, or reset outside
  `NODE_ENV=test`. Never let a secretary mark a QR scan paid without PayMongo
  confirmation. Never delete or revoke an expired medical certificate. Never
  edit `server/src/generated/prisma`.
- Ask first: any change to `server/prisma/schema.prisma` or a new migration, a
  new dependency, a change to role/permission or MFA policy, anything touching
  the queue ordering rules in `queueOrderService.js` (the queue board, the
  patient's people-ahead count, and the third-place SMS all read from it and
  must not disagree), and anything that contradicts `docs/proposed-project.md` —
  that document is updated and approved first.
- The open question in `docs/proposed-project.md` — how to reconcile two patient
  records that both carry clinical history — is unresolved. Do not invent an
  answer in code.

## Change log

- 2026-10-08: Added the approved account-connection exception to the extra
  staff reverification prompt. Impact: authenticated OPD staff with the
  separate permission may issue or decide a connection without a second
  Clerk challenge, and patients may redeem a valid counter code without a
  second email prompt; personnel sign-in MFA and all record-specific checks stay.

- 2026-10-08: Narrowed the counter-record linking boundary for the approved
  assisted-account spec revision 5. Impact: plans and code may allow automatic
  connection only for a new same-registration record with the short-lived code;
  pre-existing records retain the physical-ID and exact-account check.
