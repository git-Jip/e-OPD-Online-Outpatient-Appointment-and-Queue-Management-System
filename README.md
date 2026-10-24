# e-OPD

Online Outpatient Appointment and Queue Management System for Balayan Bayview
Hospital and Medical Center.

## Technology

- Client: React, Vite, Tailwind CSS, React Router, Axios, installable PWA
- Server: Node.js, Express.js, Prisma ORM
- Database: PostgreSQL

See [Technology stack](docs/tech-stack.md) for integrations, security, storage, hosting, and development tools.

The application is online-only. Current operational browser-offline and clinic
LAN modes are retired; installation and the connection-required screen remain.
See [Online-only database retirement](docs/ONLINE_ONLY_RETIREMENT.md) before
applying the retirement migration or restoring an older database backup.

## Start development

Make sure PostgreSQL is running, Supabase Auth is configured in `client/.env` and
`server/.env`, and `server/.env` contains the correct `DATABASE_URL`. Then run
from this root folder:

```powershell
npm.cmd run dev
```

The application uses:

- Frontend: <http://localhost:5173>
- Backend API: <http://localhost:4000/api>
- Health check: <http://localhost:4000/api/health>

The backend port does not serve the website. Open port 5173 in the browser.

## Install the PWA

For phone testing, run the production PWA through the HTTPS tunnel:

```powershell
npm.cmd run pwa:tunnel
```

Open the printed HTTPS address, then use the browser's Install app or Add to
Home Screen action. The app shell can reopen without a connection, but
appointments, queues, payments, documents, authentication, and all saved
actions still require the API and internet access. A Cloudflare quick tunnel
has a temporary origin, so an installation belongs only to that tunnel URL and
should be reinstalled if the URL changes. Stop and rerun `pwa:tunnel` after a
code change so it builds the current client before opening the tunnel.

For a local production check, build the client and run its preview server:

```powershell
npm.cmd run build
npm.cmd --prefix client run preview
```

## Useful commands

```powershell
npm.cmd run build
npm.cmd run test
npm.cmd run check
npm.cmd run db:validate
npm.cmd run db:migrate
npm.cmd run db:studio
```

Project documentation is available in:

- `docs/PROJECT_STRUCTURE.md`
- `docs/SUPABASE_AUTH_SETUP.md`
- `docs/SUPABASE_READINESS.md`
