---
artifact: spec
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: spec-approved
risk: high-risk
---

# Shared local-server clinic outage fallback

- Feature id: 20261021-local-clinic-outage
- Revision: 1
- Status: spec-approved
- Approval scope: business scope carried forward from the user's explicit answers and final approval in this chat; implementation approval is recorded per plan.
- Approved by: user, recorded 2026-10-21 from the existing conversation; no new interview or changed business choice is implied.
- Related accepted decisions: `.agents/decisions/0001-payment-release-reverification-exceptions.md` and `0002-account-connection-reverification-exception.md`.
- Supersedes for new work: the independent-browser proposals in `20261016-offline-operation` and cancelled `20261019-installed-offline-clinic`. Those files remain historical.
- Planning baseline: root `offlineModeImplementation` at `fb4b226` plus the current uncommitted retirement changes. Do not rebase, stage or discard those changes or the separate authentication UI edit.
- Authorization: planning artifacts only. A scope approval is not production release approval.

## Problem

The operational browser offline runtime has been removed locally. An installable application shell and a connection-required screen remain; there is currently no shared local clinic service. The user wants actual clinic outage operation on one server computer, with automatic synchronization and cash-only consultation billing.

The difficult boundary is exclusive write ownership: an office network outage does not by itself stop cloud users, background jobs or payment providers. A second boundary is freshness: an old downloaded queue cannot safely become authoritative while missing cloud changes. A third is browser startup: a cached cloud page does not automatically become a trusted local-server application.

Facts checked in the working tree:

- `docs/proposed-project.md:89` and `:93` describe the current online requirement and retired runtime. Phase 1 must document the approved limited future exception without claiming it is implemented.
- `client/src/main.jsx:11` gates the entire application on API health; `client/src/OnlineApplication.jsx:6` starts Clerk and AuthProvider. A separate prepared local bootstrap is necessary.
- `server/src/middleware/auth.js:214` checks active Clerk sessions; `server/src/realtime.js:66` authenticates sockets through Clerk. Neither is already an offline authorization boundary.
- `server/src/server.js:19` starts cloud maintenance, SMS, backup and notification services. Importing this unrestricted entry point on the LAN server would start unintended writers.
- `server/prisma/schema.prisma:637` defines a doctor/day queue session, `:666` starts retained legacy offline tables, `:947` defines queues, `:1148` stores unique per-visit payments and bill/gateway revisions, and `:1430` defines a generic sync row. None proves a shared-server ownership protocol exists.
- `server/src/services/doctorModuleService.js:1026` limits diagnosis to the serving assigned appointment; `:1356` requires diagnosis before completion.
- `server/src/services/walkInService.js:215` combines patient/visit/queue creation. Draft import must not call this unrestricted flow.
- `server/src/services/paymentService.js:485` checks blocking checkouts; `:2384` handles gateway webhooks. A cloud pause cannot simply discard provider events.
- `server/src/common/utils/date.js:1` defines Asia/Manila business time, separate from the computer's local timezone.
- `.agents/state/tasks.md` still records pricing review and production-launch work. No application files are owned by this planning task; Phase 1 establishes a sequential stable baseline before shared files are edited.

## Decisions

| ID | Area | Approved outcome or necessary constraint | Basis |
| --- | --- | --- | --- |
| D1 | Deployment | One designated clinic computer runs the shared LAN service and its local database. Staff devices connect over the clinic network. | User requested one server device and real clinic operation. |
| D2 | Normal operation | The cloud owns normal operations. The local service becomes the operational owner only during a qualified outage. | User chose outage-only local operation. |
| D3 | Switching | Switch to local operation and back automatically after authority, connectivity and reconciliation checks. Uncertain ownership pauses writes rather than guessing. | User chose automatic switching; duplicate clinical or cash effects are unacceptable. |
| D4 | Cloud restrictions | Pause affected same-day bookings and payment changes during local ownership and reconciliation. Protect other writes that could invalidate that same queue or bill. | User accepted pausing affected cloud actions; unguarded conflicting writers would defeat that pause. |
| D5 | Scope | OPD Staff, assigned Doctor Secretary and Doctor use prepared existing patients, shared queues and diagnoses. Their existing role boundaries remain. | Approved clinic scope; no new personnel permissions. |
| D6 | New patients | OPD Staff save new-patient registration drafts. These cannot create an official patient, visit, queue place or bill until successful online registration and duplicate checks. | User explicitly selected draft-only registration. |
| D7 | Preparation | Prepare the server, participating accounts, devices and needed records online each clinic day using valid Clerk sign-in and current personnel MFA. | User accepted online preparation and bounded daily access. |
| D8 | Access limit | Operational local access ends at the earlier of preparation plus 12 hours or the hospital clinic-day boundary. Expiry locks access without deleting work. | Approved limit; the repository uses Asia/Manila business dates. |
| D9 | Local authority | A prepared, bounded local capability is distinct from a Clerk sign-in. No local password account, stored reusable Clerk bearer, or general offline login is introduced. | Preserves the existing Clerk policy while supporting approved prepared access. |
| D10 | Dataset | Prepare only selected, authorized existing patients, eligible current visits, queue facts, doctor rates and bill/gateway eligibility. Continuously account for cloud changes before takeover. | Approved prepared-record scope; stale snapshots cannot safely become a shared queue. |
| D11 | Clinical rules | The assigned doctor records diagnosis only for the locally serving patient. The secretary completes the visit only after diagnosis is durably saved on the shared server. | Preserves current serving/diagnosis/completion rules. |
| D12 | Billing | Include consultation billing for eligible prepared visits and local completed consultations, preserving doctor-owned rates, line items, discounts and exact bill revisions. | User added billing to the approved scope; existing billing rules apply. |
| D13 | Cash | Accept full positive cash payment only, with collector, collection time, exact amount and a mandatory paper-receipt reference. Distinguish local cash evidence from a cloud-verified receipt. | User approved full cash payments with a paper receipt. |
| D14 | Gateway boundary | No local gateway operations. Active, uncertain or unreconciled online transactions block local cash; incoming provider evidence remains durably retained by the cloud. | Approved updated scope and existing payment integrity rules. |
| D15 | Synchronization | The local server automatically sends durable operations to the cloud on reconnection, with stable identities, dependency ordering and explicit outcomes. | Approved automatic synchronization, with no browser required to remain open. |
| D16 | Conflicts | Keep conflicting original evidence and require an attributable authorized resolution. Do not silently merge patients, overwrite diagnoses, alter captured money or manufacture refunds. | Real clinic records and cash require accountable reconciliation. |
| D17 | Handover | Resume affected cloud writes only after the local writer is sealed, required work is reconciled and the cloud durably acknowledges the new ownership epoch. | User approved automatic resumption after safe synchronization checks. |
| D18 | Failure boundary | A power loss, failed LAN, missing preparation, expired grant or unverifiable clock/authority can stop electronic work. Preserve evidence and show the clinic's manual fallback instructions. | One physical server and bounded authority cannot promise uninterrupted service. |
| D19 | Retirement | Keep the former browser offline runtime retired and its retained evidence untouched. New LAN protocols do not accept legacy offline messages. | User required removal before the replacement. |
| D20 | Current authorization | This request creates specification and phase plans only. It does not implement code, apply migrations, access production data, publish endpoints, commit, push or deploy. | User asked for phase-by-phase development. |
| D21 | Rollout | Qualify with synthetic records, then conduct a separately authorized supervised real-clinic pilot with cash reconciliation and a recovery drill. | Actual clinic use is the target; planning does not itself authorize production access. |

These decisions capture behavior. Lease timing, browser entry topology, credential format, storage schemas and recovery mechanisms are technical proposals to validate in Phase 1, not additional user-approved product choices.

## Out of scope

- O1: Independent browser clinical/financial outboxes or restoration of the retired operational offline workspace.
- O2: Unprepared users, devices or patients; permanent offline login; local password accounts; general patient or administrator offline workspaces.
- O3: Queuing, diagnosing or billing an unsynchronized first-time registration draft; automatic patient merges or account linking/invitations.
- O4: Local QR, hosted checkout, card, e-wallet, provider verification, refunds, partial payments or Full discount/zero-cash settlement.
- O5: Local scheduling/price-rule changes, medical-document workflows, SMS/email delivery, reports, full-directory/history replication or unrelated modules.
- O6: Multiple active local server computers, automatic standby promotion, cross-site federation or a claim of uninterrupted service during LAN/power/server failure.
- O7: Immediate remote revocation during total disconnection, tamper-proof clocks, proof against a compromised unlocked server, or recovery after all durable copies are destroyed.
- O8: Automatic legacy-vault import/deletion, destructive migration, changes to old migrations, production changes, commits, pushes or deployment in this planning task.

## Acceptance criteria

- AC01: WHEN implementation starts, THE SYSTEM SHALL have a reviewed design covering ownership, clocks, checkpoint consistency, authentication, protocol compatibility, rollback and the source-of-truth exception.
- AC02: THE SYSTEM SHALL persist one active designated server and monotonic ownership epoch per protected doctor/clinic-day scope with transactional uniqueness.
- AC03: THE SYSTEM SHALL durably distinguish local operations, dependencies, acknowledgments, review outcomes and canonical mappings without changing retained legacy evidence.
- AC04: WHILE running locally, THE SYSTEM SHALL use the designated local database and deny unauthorized routes and external side effects rather than importing the unrestricted cloud startup.
- AC05: WHEN two prepared devices reopen the local application with WAN access blocked, THE SYSTEM SHALL serve the required application assets and authenticated local API over a trusted clinic HTTPS origin.
- AC06: WHEN staff prepare online, THE SYSTEM SHALL require active permitted accounts, device binding, assigned-doctor scope and current personnel MFA before issuing bounded local authority.
- AC07: WHEN local access reaches the earlier of preparation plus 12 hours or clinic-day end, THE SYSTEM SHALL reject further operational reads/writes while preserving unsynchronized evidence and preventing access by another account.
- AC08: THE SYSTEM SHALL prepare only authorized selected data with exact doctor rates, bill versions, gateway eligibility and a complete manifest.
- AC09: WHEN a snapshot is prepared, THE SYSTEM SHALL bind it to a consistent protected-scope checkpoint rather than combining records from unrelated versions.
- AC10: IF subsequent cloud changes cannot be accounted for through a contiguous checkpoint at takeover, THEN THE SYSTEM SHALL refuse local write readiness.
- AC11: THE SYSTEM SHALL enforce ownership and epoch inside the same transaction as each protected cloud mutation, preventing a request admitted before a fence from committing after its write authority ends.
- AC12: IF lease expiry, drain completion, clock bounds or restart provenance cannot establish exclusive local ownership, THEN THE SYSTEM SHALL pause writes without a force-unlock shortcut.
- AC13: WHILE a scope is local-owned or reconciling, THE SYSTEM SHALL reject conflicting cloud booking, queue, diagnosis, bill, payment, cancellation, schedule, archive and scheduled-job mutations for that scope.
- AC14: WHEN a valid gateway event arrives during local ownership, THE SYSTEM SHALL preserve its provider evidence without discarding it or treating it as local cash confirmation.
- AC15: WHEN a prepared scope loses cloud reachability and all authority and checkpoint checks pass, THE SYSTEM SHALL automatically enter local operation without changing ownership solely from browser online/offline hints.
- AC16: WHEN connectivity flaps, a stale process restarts or a second local process starts, THE SYSTEM SHALL preserve one writer and reject stale epochs and requests.
- AC17: WHEN the cloud or Clerk cannot be reached, THE SYSTEM SHALL open the prepared local workspace without bootstrapping live Clerk and display local, paused, syncing, review or expired state explicitly.
- AC18: WHEN a request loses its response during switching, THE SYSTEM SHALL resolve its stable operation identity before offering resubmission or reporting a successful save.
- AC19: WHEN multiple prepared devices change the same local queue, THE SYSTEM SHALL serialize authorized transitions and show the same committed visit state to all participating devices.
- AC20: THE SYSTEM SHALL retain existing queue numbers, allocate new local numbers only under proven exclusive authority and preserve the existing lane, check-in-window and every-third priority rules.
- AC21: WHEN a local mutation commits, THE SYSTEM SHALL refresh the other devices' queue through scoped realtime or a versioned polling fallback without exposing another doctor's data.
- AC22: WHEN a doctor saves a diagnosis, THE SYSTEM SHALL require that doctor's authorized serving appointment and durably store attributable diagnosis content.
- AC23: WHEN a secretary attempts completion, THE SYSTEM SHALL require the committed diagnosis before completion and bill eligibility can advance.
- AC24: WHEN OPD Staff save a new-patient draft, THE SYSTEM SHALL preserve it durably and keep it out of local queues, diagnoses and billing.
- AC25: WHEN a secretary creates or posts a local consultation bill, THE SYSTEM SHALL validate completed-visit scope, prepared doctor rates, line items, discount arithmetic and immutable billed amounts after cash capture.
- AC26: WHEN cash is recorded, THE SYSTEM SHALL commit the full exact cash amount, collector, collection time and unique scoped paper-receipt reference before reporting saved locally.
- AC27: IF a bill has active, uncertain, stale or unresolved gateway/payment eligibility, THEN THE SYSTEM SHALL refuse local cash and bill changes requiring online gateway cancellation.
- AC28: WHEN the cloud durably accepts a local operation, THE SYSTEM SHALL return a durable receipt distinct from successful canonical application.
- AC29: WHEN the same operation is resent, THE SYSTEM SHALL return its prior outcome; IF its content differs, THEN THE SYSTEM SHALL reject the mismatch without a second effect.
- AC30: WHEN registration drafts synchronize, THE SYSTEM SHALL run current patient duplicate/authorization checks and either create one patient-only record or retain a review item without automatically creating a visit.
- AC31: WHEN clinical operations synchronize, THE SYSTEM SHALL apply each authorized visit, queue transition, diagnosis and completion once with original attribution, dependency order and conflict checks.
- AC32: WHEN bills and cash synchronize, THE SYSTEM SHALL create at most one canonical bill/payment effect and retain the original cash evidence if eligibility or dependency checks fail.
- AC33: IF a late provider event, changed bill revision, duplicate paper reference or already-paid bill conflicts with captured cash, THEN THE SYSTEM SHALL retain both evidence trails for review without marking a second payment or changing the captured amount.
- AC34: WHEN safe synchronization finishes, THE SYSTEM SHALL seal and acknowledge the final local journal sequence before automatically granting cloud writes for a new epoch.
- AC35: WHILE a required conflict is unresolved or the final acknowledgment is lost, THE SYSTEM SHALL keep the affected ownership scope paused and expose an attributable reconciliation action.
- AC36: WHEN a process or device loses power after a committed save, THE SYSTEM SHALL recover that operation and safely retry synchronization without reporting an uncommitted save as durable.
- AC37: WHEN access expires or a clinic day ends before synchronization, THE SYSTEM SHALL stop new local work, retain and later accept authorized evidence for reconciliation without blindly expiring the cloud visit first.
- AC38: BEFORE a real-record pilot, THE SYSTEM SHALL pass a documented multi-device outage, reconnect, cash-total, restart and restore rehearsal on the designated deployment configuration.
- AC39: THE SYSTEM SHALL keep legacy encrypted vaults, old server evidence and migrations unchanged and continue returning retirement responses on the former offline API.
- AC40: THE SYSTEM SHALL exclude sensitive records and credentials from ordinary browser caches, public logs and exports, and demonstrate scoped authorization, storage encryption, key recovery and redacted diagnostics.
- AC41: IF peers have unsupported protocol or schema versions, THEN THE SYSTEM SHALL refuse operation application and preserve pending work for a compatible recovery path.
- AC42: BEFORE release, THE SYSTEM SHALL meet written device-count, dataset-size, recovery-time and durable-save targets measured on the designated clinic hardware.

Each criterion has exactly one primary plan/task owner in `prompts.md`. Later qualification may exercise it again.

## Non-functional and operational checks

| Area | Requirement | Required evidence |
| --- | --- | --- |
| Security | Separate signed local authority from Clerk; bind staff/device/scope/epoch; preserve existing role/MFA gates; no broad cloud database credentials on the appliance | Threat model, negative HTTP/socket tests, offline cold-start and expiry tests |
| Privacy | Minimize prepared records; encrypt server storage/backups; no patient data or reusable tokens in shell caches/logs | Cache/log inspection, stolen-backup/key recovery drill, cross-role tests |
| Accessibility | Keyboard-accessible queue, clinical and cash forms; states use text/glyphs and existing tokens | Focus/keyboard and narrow-screen checks |
| Consistency | No simultaneous cloud/local protected writers; contiguous preparation checkpoint; idempotent durable journal | Partition/race tests, missing-delta refusal, crash/replay tests |
| Performance | Define a supported device/data bound and measurable save/recovery targets before load tests; these are not measured hospital facts yet | Phase 1 target table and Phase 10 hardware measurements |
| Observability | Show ownership, last complete checkpoint, sequence lag, blocked reason, sync and review totals; omit clinical payloads from logs | Operator screen and redacted failure evidence |
| Availability | LAN/router and designated server must work; fail closed when authority, storage or clock cannot be proved; provide manual fallback | WAN-only, LAN-loss, server-power and storage-failure drills |
| Retention | Access expiry never deletes pending clinical/cash evidence; old evidence is not auto-imported; establish lawful retention and recovery policy before pilot | Retention design and preserved-count/hash checks |
| Rollback | Expand-only schema; disable new capture, drain/reconcile or retain evidence, and hand over safely; never reopen cloud merely by turning off a feature flag | Mixed-version and rollback rehearsal |
| Rollout | Local synthetic testing first; separately authorized real-record pilot with named clinical/cash/support owners | Checklist, exact version/configuration and signed pilot evidence |

## Follow-ups and design gates

- Phase 1 selects a browser entry and trust topology, credential bootstrap, durable authority/checkpoint protocol, bounded clock model and supported hardware targets. All are unverified until its design and prototype evidence pass review.
- Recommended for evaluation: a prepared trusted LAN entry serves the app and routes normal operations to the cloud; local domain writes activate only in outage ownership. This does not make the local database the daytime primary. Compare against a separately prepared local origin before choosing; do not promise arbitrary browser cross-origin switching.
- An abrupt partition is the central proof obligation. If the cloud has acknowledged a change not durably replicated locally, automatic takeover cannot invent that missing record. Either readiness/acknowledgment prevents that gap or takeover stays paused.
- Keep cloud gateway evidence ingestion available while deferring incompatible financial application. Existing paid/uncertain transactions can never become cash-eligible just because they were omitted from a snapshot.
- Existing retained legacy evidence has no current unlock/reconciliation UI. Inventory and isolate it; any migration/recovery of that evidence is a separate scoped decision.
- Current hospital/server/device details, certificate distribution, physical receipt series, backup custody, retention, pilot owners and performance targets are not verified. The final qualification plan must record them before real use.
- Current project rules contain older summaries about diagnosis and hosting; `docs/proposed-project.md` and checked implementation take precedence. Planning does not silently rewrite those summaries.

## Change log

- 2026-10-21: recorded previously approved shared-server outage scope after local retirement of the prior browser runtime; new phase plans remain proposals.

