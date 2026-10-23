# LAN foundation service (Phase 2)

This service currently serves the built application shell and process health. All local clinical, registration, billing, cash, preparation, authority and sync routes are refused. It is disabled by default. It cannot be used for a real clinic outage yet.

## Separate local setup

Use Node 24+ and a PostgreSQL server bound to loopback on the designated computer. Create a separate `eopd_lan` database and a local restricted account; never reuse the cloud database or cloud service credentials. Keep encrypted database/key backups under clinic custody. A session lock allows one application process per local database; it is not a cloud/local ownership fence.

From the repository, install the existing dependencies, run `npm run build`, then generate the separate client with `npm --prefix server run prisma:lan:generate`. With an explicitly exported `LAN_DATABASE_URL`, apply only `npm --prefix server run prisma:lan:migrate`. This targets `prisma.lan.config.ts` and `prisma/lan/migrations`; the normal `db:migrate`, seed, cloud server and scheduler scripts must not target this database. Migration never falls back to DATABASE_URL. Validation/generation can use an inert URL without connecting.

Provide these settings through a dedicated local service environment or protected environment file; the entry does not auto-load the cloud `.env`:

```text
LAN_RUNTIME=foundation
LAN_ORIGIN=https://clinic.example.internal:8443
LAN_BIND=0.0.0.0
LAN_DATABASE_URL=postgresql://LOCAL_USER:LOCAL_PASSWORD@127.0.0.1:5432/eopd_lan
LAN_TLS_CERT_PATH=C:/clinic-tls/fullchain.pem
LAN_TLS_KEY_PATH=C:/clinic-tls/private-key.pem
```

Use the clinic's actual stable DNS name in place of the example. Configure its LAN DNS/DHCP reservation and a certificate with that exact DNS SAN. The issuing CA must be trusted on every participating device before an outage. Protect the private key with the service-account ACL. Do not bypass certificate warnings or install a development tunnel as the outage entry.

Run `npm --prefix server run start:lan` after exporting the dedicated settings. For an explicitly named protected environment file, Node24 can load it with `node --env-file=C:/clinic/lan.env --import tsx src/lan/server.js` from `server/`. With no LAN_RUNTIME setting the process exits disabled without connecting. `foundation` permits only shell/health, never clinical work.

Allow the selected HTTPS port through the host firewall only from the clinic staff subnet; keep PostgreSQL loopback-only. Do not expose the port through a public router. These are operator setup steps; this implementation changes no DNS, firewall, trust store, service installation or router settings.

Use a clinic-approved service supervisor under a dedicated least-privilege account. Start one instance, disable rapid restart loops, capture only status/error codes, and stop it gracefully before upgrades. HTTPS closes if its local database lock/connection is lost. Preserve the database and keys across restart; never clear the journal to fix startup. Follow `prisma/lan/rollback.md` for retained-evidence rollback. Use power protection for the server and LAN equipment.

`GET /api/lan/v1/health` proves only process liveness. `/api/lan/v1/ready` reports service readiness separately from `writeReady:false`. Later preparation, trusted capability, ownership fencing, domain routes, synchronization and reconciliation phases must pass before a separately authorized clinic pilot. Two simulated clients on a development computer do not establish physical device/DNS/CA or outage qualification.
