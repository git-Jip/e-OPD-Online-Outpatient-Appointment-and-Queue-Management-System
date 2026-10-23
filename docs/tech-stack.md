# e-OPD Technology Stack

Reviewed against the repository on 22 October 2026. This describes the technologies used by the implemented application and its deployment configuration. Configuration files do not establish that a service is currently deployed or enabled. Project scope remains governed by [proposed-project.md](proposed-project.md).

## Core application

| Layer | Technology | Use in e-OPD |
| --- | --- | --- |
| Languages and markup | JavaScript ES modules, JSX, HTML, CSS | Application logic, React interfaces, page structure, and styling. |
| Frontend | React 19 and React DOM | Patient, doctor, doctor secretary, OPD staff, and administrator interfaces. |
| Frontend build | Vite 8 | Development server and production frontend builds. |
| Styling | Tailwind CSS 4 and custom CSS | Responsive layouts, shared theme tokens, and interface styling. |
| Navigation | React Router 7 | Browser routing and role-specific application pages. |
| API client | Axios | Requests to the Express API with Supabase access tokens. |
| Server runtime | Node.js 24 or later | Runs backend services and development scripts. |
| Backend framework | Express 5 | HTTP API routes, middleware, and business workflows. |
| Database | PostgreSQL | Stores application users, roles, permissions, appointments, queues, payments, document metadata, and audit records. |
| Database access | Prisma ORM 7, `@prisma/adapter-pg`, and `pg` | Database queries, transactions, generated clients, and schema migrations. |
| Live updates | Socket.IO 4 and `socket.io-client` | Notifies connected clients of changes so queue and other operational views can refresh. |
| Installable web app | `vite-plugin-pwa`, Workbox, and a web app manifest | Installation, application-shell caching, update prompts, and the offline screen. |

Version numbers above identify the major versions declared in the package manifests; Node.js 24+ is the root package's minimum runtime requirement. Exact resolved package versions are recorded in the root, client, and server `package-lock.json` files.

## Authentication and security

| Technology | Use in e-OPD |
| --- | --- |
| Supabase Auth with `@supabase/supabase-js` | Runtime identity, verified email, password or Google sign-in, sessions, password recovery, and invitations. Local e-OPD roles and permissions determine application access. |
| e-OPD authenticator implementation with Node.js `crypto` | Time-based one-time passwords, protected authenticator secrets, one-time recovery codes, and session-bound MFA checks. Personnel must use MFA; patient enrollment is optional. |
| `qrcode.react` | Renders authenticator enrollment QR codes in the browser. |
| Zod | Validates request inputs and server environment configuration. |
| Helmet, CORS, and `express-rate-limit` | HTTP security headers, permitted browser origins, and request limits on protected flows. |

Supabase Auth is the runtime identity provider. Installed legacy dependencies such as `bcryptjs`, `jsonwebtoken`, and Nodemailer support the isolated local authentication test path and must not be described as the normal production login stack.

## Integrations, storage, and hosting

| Technology or service | Use and configuration status |
| --- | --- |
| PayMongo API | Patient hosted checkout and secretary-generated dynamic QR Ph payments, with webhook confirmation and direct status checks. Requires gateway keys and a webhook secret. The approved public presentation release uses PayMongo test mode as described in the project source of truth. |
| PhilSMS API | Queue-position alerts and doctor-cancellation SMS messages through a database outbox and server worker. Requires an API token, approved Sender ID, credits, and a valid recipient number. |
| Supabase Storage | Private medical-document storage when the Supabase storage driver is selected. The production Render configuration selects this driver; local development defaults to filesystem storage. |
| Multer | Receives medical-document uploads on the server. |
| PDFKit and CSV generation | Produces printable OPD report PDFs and CSV report exports. |
| Backblaze B2 through the AWS SDK for S3 | Implements encrypted offsite backup storage using B2's S3-compatible API. This is Backblaze storage; the SDK dependency does not establish use of Amazon S3 hosting. The production configuration disables offsite backups by default. |
| Render | Repository deployment definitions for the Node.js API and static React frontend. Public release remains controlled by the configured release gates. |
| Cloudflare quick tunnel | Development and device-preview access provided by the repository's tunnel scripts. |

## Development and verification tools

| Tool | Purpose |
| --- | --- |
| npm | Dependency installation and project scripts. |
| Git | Source control. |
| ESLint and React lint plugins | JavaScript and React static checks. |
| Playwright | Browser and end-to-end verification, including PWA checks. |
| Node.js test runner and repository integration scripts | Unit and integration checks for backend and shared application behavior. |
| `tsx` | Runs backend code and generated TypeScript Prisma clients. Its presence does not mean the application is written entirely in TypeScript. |
| Prisma CLI | Schema validation, client generation, migration management, and Prisma Studio. |

## Scope boundaries

The installed PWA caches the application shell and displays an offline screen. It does not provide offline access to clinical or financial data or replay saved clinical actions. The previous browser-based operational offline workspace is retired.

Operational browser-offline and clinic LAN runtimes are removed. The application has one online runtime. Retained database models and migration history preserve old operational evidence; they do not provide a local server, preparation, switching, or synchronization capability. Any replacement offline mode requires a new specification after the online-only baseline is verified.

This document changes no database schema, roles, permissions, statuses, enums, relationships, or persisted fields. No database migration is required.

## Repository evidence

- [Root package manifest](../package.json), [client package manifest](../client/package.json), and [server package manifest](../server/package.json).
- [Frontend build and PWA configuration](../client/vite.config.js), [styles](../client/src/styles.css), and [API client](../client/src/services/api.js).
- [Express application](../server/src/app.js), [Prisma schema](../server/prisma/schema.prisma), and [database adapter](../server/src/config/prisma.js).
- [Live updates](../server/src/realtime.js), [authenticator cryptography](../server/src/security/applicationMfaCrypto.js), and [authenticator service](../server/src/services/applicationMfaService.js).
- [Payment service](../server/src/services/paymentService.js), [SMS service](../server/src/services/smsService.js), and [document storage](../server/src/services/documentStorageService.js).
- [PDF report generation](../server/src/services/reportPdfService.js), [offsite backup storage](../server/src/services/offsiteBackupStore.js), and [production deployment configuration](../render.yaml).
