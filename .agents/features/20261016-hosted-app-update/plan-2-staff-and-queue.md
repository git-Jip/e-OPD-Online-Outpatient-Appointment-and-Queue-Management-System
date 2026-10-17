---
artifact: plan
schema: 1
feature: 20261016-hosted-app-update
revision: 1
status: planned
risk: high-risk
---

# Plan 2: Staff registration, directories, scheduling, and queue

Port the source commits' patient directory, walk-in registration, OPD Staff,
Doctor, Doctor Secretary, appointment, and queue changes as one functional
area in small commits. Retain the hosted patient invitation and verified
record-link path. Resolve shared form and API conflicts by preserving the
newer server authorization and validators while adapting the new UI behavior.

For each changed endpoint, map request and response fields before editing;
verify existing-patient and new-patient paths, appointment/queue transitions,
third-in-line SMS remaining manual, and role permissions. Run lint, build,
schema validation, and relevant staff/operations/queue tests. Independent
review is required before push/deployment.

Acceptance: spec AC2-5 for these modules. No automatic patient-record merge.
