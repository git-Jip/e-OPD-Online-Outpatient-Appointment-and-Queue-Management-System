---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Implemented the missing Phase4 prerequisite under the user's instruction to implement Phase5. Review separately: A main/bootstrap marker and fixed-destination cloud gateway; B prepared-device restore, status, account/logout binding and transient form/operation recovery; C built-browser failure proof. Normal cloud entry keeps its existing authentication. Local startup verifies the device before loading Clerk. Warm online forms remain mounted, hidden and inert during local operation. No browser clinical outbox, patient cache, provider credential storage or cloud-to-local replay was added. Online cloud document transfers retain ordinary upstream authorization and bounded transit-only bodies.

Files: client main/API/realtime/auth seams and lan/{device,OnlineWorkspace,LocalApplication,useLocalClinic,PreparationPanel}; LAN app/config/gateway/server/status seams; playwright.lan.config.js and shared-clinic.spec.js. Cloud issues clinical capabilities only behind the separate disabled queue/controller flags and qualified activation; earlier access-only capabilities remain read-only. Schema changes belong to Plan11's LAN migration; capability/doctor-label additions use existing signed/encrypted JSON fields, not new cloud columns.

Checks: built two-context test passed with real synthetic cloud preparation, device signatures, local transactions, dropped committed response, reload, interruption/draft recovery and no Clerk/CDN request. Device browser tests3/3 and ordinary cached-PWA tests3/3 pass. Expanded socket-loss/mobile checks are recorded in Plan12. Lint/build and both schema validations pass; both migrated disposable schemas have zero Prisma diff. No configured clinic DB, actual patient/provider, production migration, enablement, commit, push or deployment. Skills: sdd-implement, lean-build, migration, cavecrew.

Limits: browser harness uses secure HTTP loopback plus the separate strict HTTPS certificate tests; physical trusted clinic DNS/TLS and the actual Clerk authorized-party/CSP installation are not qualified. No OS trust was changed or browser protection disabled. Final independent review remains pending; this is not clinic release approval.
