---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Review separately: A authenticated clinic/epoch socket transport and post-commit revision notices; B dedicated prepared QueueBoard and snapshot/recovery hook; C browser/authorization evidence. Existing StatusBadge/status presentation and shared ordering are reused. The prepared context avoids mounting the Clerk-dependent online queue pages. Normal online pages remain unchanged. Socket notices contain only scope/epoch/revision; views refetch proof-authorized snapshots and reject older revisions. Scoped polling continues when sockets drop. Session/role/device/CSRF proofs bind subscription; expiry, revocation, newer epoch, sealing and process loss disconnect access.

Files: lan/queue/realtime.js, access socket seam, queue post-commit listeners and runtime attachment; client lan/{QueueBoard,useQueueUpdates,useLocalClinic,LocalApplication}; lan-queue-realtime.test.js and shared-clinic.spec.js. Forms retain only transient memory; committed results require a server receipt. Definitive403/409 failures refresh without resending; unknown outcomes block further commands until lookup. No local completion/diagnosis/billing form is introduced here.

Checks: actual socket integration passes for doctor/secretary revisions, forged room fields, substituted/replayed proofs, wrong origin, revocation and expiry. Built two-browser test passes for shared changes, dropped response, cold reload, no WAN SDK request, draft retention and unprepared/cross-origin denial; final expanded polling/mobile run recorded below. Device browser tests3/3, ordinary cached-PWA tests3/3 and strict TLS runtime tests4/4 pass. Schema work is solely Plan11's migration; this transport/UI slice needs no additional persisted field or migration.

Skills: sdd-implement, lean-build, migration, cavecrew. Independent review remains pending. Physical devices, trusted DNS/TLS installation and real Clerk tenant preparation require later qualification. No release, production data, push or deployment.

Final evidence: expanded built browser1/1 PASS, including forced socket closure followed by polling catch-up, priority propagation,320px no horizontal overflow and keyboard focus order; screenshot artifacts output/lan-phase5/shared-queue{,-mobile}.png visually checked. Unit run138/138 PASS; subsequent focused gateway3/3 PASS includes its added cloud-file-transfer case. Queue integration4/4, policy5/5, access/preparation/journal/controller/lifecycle14/14, strict TLS runtime4/4, device browser3/3 and cached PWA3/3 PASS. Bounded cloud coverage25 PASS /1 restricted-role SKIP; no failed check is counted as a pass. Lint/build/cloud+LAN validation and both migrated schema comparisons PASS. Standard npm test/check and ordinary configured-DB/Clerk E2E were not run; guarded synthetic replacements avoid mutating the user's clinic database or contacting real providers. Socket watchdog checks are serialized so slow validation cannot build an overlapping timer backlog.
