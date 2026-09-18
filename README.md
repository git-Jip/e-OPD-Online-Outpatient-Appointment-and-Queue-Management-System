# e-OPD

Online Outpatient Appointment and Queue Management System for Balayan Bayview
Hospital and Medical Center.

## Technology

- Client: React, Vite, Tailwind CSS, React Router, Axios
- Server: Node.js, Express.js, Prisma ORM
- Database: PostgreSQL

## Start development

Make sure PostgreSQL is running, Clerk is configured in `client/.env` and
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
- `docs/CLERK_SECURITY_SETUP.md`
- `docs/SUPABASE_READINESS.md`
