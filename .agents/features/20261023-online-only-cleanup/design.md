# Online-only retirement design

The cloud application becomes the only runtime. Remove the local browser/server entry points and protocol adapters. Keep the existing PWA shell and require an active API connection for data and actions. Preserve terminal 410 replies for older clients.

Ordinary services call the existing Prisma client and gateway adapter directly, retaining their transactions and policy checks. Remove only local-ownership/evidence interception. Backup restore follows its existing checked restore operation after the outage-specific wrapper is removed.

Retain legacy Offline and LAN tables as sealed evidence, documented in Prisma. An additive transactional migration first rejects any installed local ownership/fence or unresolved work, then disables only the LAN triggers attached to ordinary tables and freezes evidence writes. Do not alter historical SQL, drop tables, delete records, or silently resume a prepared appliance.

The rollback restores ordinary-table enforcement and removes only the new archive seals. Maintenance and the compatible prior application are prerequisites. Offline preparation must be requalified after rollback; restoring code is not evidence that an old appliance is current.

All database verification uses owned disposable loopback databases. Production, local browser vaults, standalone clinic databases and untracked output artifacts remain untouched.
