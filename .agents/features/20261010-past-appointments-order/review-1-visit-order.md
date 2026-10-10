---
artifact: review
schema: 1
feature: 20261010-past-appointments-order
revision: 1
status: pass
risk: standard
---

# Review 1: Patient Past visit order

- Plan: `plan-1-visit-order.md`, revision 1; approved for `spec.md` revision 1.
- Reviewer: independent reviewer agent; did not implement this plan.
- Baseline: committed `c3b657b`; reviewed the uncommitted changes in `client/src/pages/patient/AppointmentListPage.jsx`, `docs/proposed-project.md`, and `docs/modules/patient/modules.md`.
- Expert skills: `sdd-review` and `document-module` for the patient module prose. The latter names `.agents/rules/module-documentation.md` and `.agents/rules/documentation-style.md`, which are absent in this checkout; the approved spec and available project/writing rules governed this narrow review.

## Round 1 (2026-10-10)

- Scope reviewed: all of Plan 1.
- Verdict: **pass**. No blocker, major, or minor finding in this feature's diff.

### Independent checks

| Command | Result |
| --- | --- |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, exit 0; existing warning for a chunk above 500 kB. |
| `npm run db:validate` with an inert local schema URL | Passed, exit 0; no database access or mutation. |
| `git diff --check` on this plan's paths and the adjacent payment plan paths | Passed, exit 0; line-ending conversion warnings only. |

### Acceptance and task trace

| Criterion/task | Result and evidence |
| --- | --- |
| AC1 / T1.2 | `AppointmentListPage.jsx:141-153` orders terminal records by `appointmentVisitTime` descending. That helper uses scheduled date and start time at lines 30-34. The implementation report records a signed-in Patient view with 32 Past rows whose visible dates/times descended; I did not repeat that browser check. |
| AC2 / T1.2 | Equal visit timestamps fall through to `pastAppointmentTime` descending at `AppointmentListPage.jsx:150-151`. Closure-time tie behavior was reviewed in code; no distinguishing browser fixture was available. |
| AC3 / T1.3 | The Active comparator still uses scheduled time ascending at `AppointmentListPage.jsx:126-138`; the diff only renames its helper. The disposable Patient account had no Active fixture, so direct browser confirmation remains open. |
| AC4 / T1.3 | `activeStatuses` at `AppointmentListPage.jsx:11-17` and both status filters at lines 129 and 144 are unchanged. |
| AC5 / T1.1 | The authoritative `docs/proposed-project.md:129` and patient module description at `docs/modules/patient/modules.md:94` now state newest scheduled visit with closure-time tie-breaking, matching spec D1-D3. |

### Scope and limits

- Only the Patient Past comparator and two matching prose passages belong to this plan. Doctor, Secretary, and OPD Staff sorting, status definitions, persistence, and API behavior are unchanged.
- The signed-in Patient Past observation and branch-targeted 33/33 browser suite were run by the implementer and are recorded in the implementation report; they are not counted as my checks. The suite does not assert this comparator. I did not rerun browser tests because this worktree's default Playwright config targets the other local checkout and the temporary branch config had been removed.
- Full server integration tests were not rerun against the standing development database. No server/schema change is in this plan; no migration is needed.
- Next step: `/sdd-ship` only with the user's commit/push authorization and explicit path staging.
