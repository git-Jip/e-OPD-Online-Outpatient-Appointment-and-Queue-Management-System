# e-OPD Project Structure

## `client`

- `public` — static files served directly by Vite
- `src/assets` — hospital images and icons
- `src/components` — reusable UI grouped by purpose
- `src/contexts` — shared React state such as authentication
- `src/hooks` — reusable React hooks
- `src/layouts` — role-specific page shells
- `src/pages` — pages grouped by patient, doctor, OPD staff, administrator, authentication, and public access
- `src/routes` — React Router definitions and protected-route handling
- `src/services` — Axios API clients and future real-time or notification clients
- `src/utils` — small frontend helper functions
- `tests` — client unit and integration tests

## `server`

- `prisma` — the validated Prisma schema and future database migrations
- `src/controllers` — Express request and response handlers
- `src/middleware` — authentication, authorization, validation, and error handling
- `src/common` — shared middleware, validators, and utilities
- `src/config` — environment and application configuration
- `src/lib` — shared infrastructure clients such as Prisma
- `src/modules` — business features grouped by approved e-OPD scope
- `src/routes` — top-level Express route registration
- `src/services` — shared backend services and optional integrations
- `storage/backups` — generated database backup files
- `storage/exports` — generated report exports
- `tests` — server unit and integration tests

Each server feature module can later contain its own route, controller, service, validation, and data-access files.

## `docs`

- `api` — API endpoint documentation
- `database` — database notes and data dictionary
- `diagrams` — approved system diagrams
- `requirements` — scope and requirements documents

No EMR, diagnostic record, laboratory result, prescription, teleconsultation, chat, or emergency-care module is included.
