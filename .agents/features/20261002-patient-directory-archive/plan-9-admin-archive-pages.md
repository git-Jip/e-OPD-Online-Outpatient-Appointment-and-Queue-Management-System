---
artifact: plan
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 9: Reach every administrator archive

- Feature: `.agents/features/20261002-patient-directory-archive/spec.md`
- Design: `.agents/features/20261002-patient-directory-archive/design.md`
- Spec revision: 5
- Implements decisions: D11
- Depends on: plan 5 implemented and reviewed; can follow plans 6-8
- Status: plan-approved (user, 2026-10-03)
- Estimate: about 220 lines of API, UI, and test diff

## Goal

An administrator can page through all USER and PATIENT archives and restore an older record beyond the former 200-row limit.

## Evidence (checked in the repository)

- `server/src/services/adminService.js:1037-1064` lists both entity types but uses `take: 200` with no next-page mechanism.
- `server/src/controllers/adminController.js:184-190` returns one `archives` array.
- `client/src/services/adminService.js:98-103` and `client/src/pages/administrator/AdminArchivePage.jsx:13-88` expect one unpaged array.

## Phases

### Phase 1: Stable server pages

- Add a capped page size and stable descending order by `archivedAt` plus unique `id`. Use an opaque cursor or validated archive id, fetch one extra row for `nextCursor`, and return `{ archives, nextCursor }`. Preserve both entity types and existing serialized fields. Reject invalid cursor/size without leaking archive data.

### Phase 2: Navigation and evidence

- Add Next and Previous controls with a cursor stack and clear loading/empty states. After restoring an item, refresh the current page or step to the prior page if it becomes empty. Keep the existing entity label and restore wording accurate.
- Seed more than 200 mixed archives in a local integration test. Traverse pages to an older PATIENT and USER archive, check deterministic order/no duplicates, and restore each. Manually check keyboard navigation and accessible labels.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T9.1 | plan 5 | admin list service/controller | AC18 | >200 mixed-record pagination test |
| T9.2 | T9.1 | admin client and page | AC18 | navigation and older restore check |

## Tests

- Focused administrator integration pagination test and protected page/manual check; do not add a costly full-table load.

## Out of scope

- The spec's account deletion, clinical-data deletion, per-doctor archive state, bulk/inactivity archival, patient-facing messages, and unrelated UI cleanup.

## Acceptance

- Spec: AC18; prior AC13-AC14 still hold for both entity types.
- Technical: bounded pages, stable tie-break order, reachable older archive, accurate restore labeling.

## Verification

- Run lint, build, db validation, admin integration and archive suites; record actual results.

## Expert skills to apply

- None beyond the SDD workflow in this repository.

## Risks and stop points

- If restoring an archive changes the page boundary, refresh from the saved cursor and prevent skipped or repeated rows before review.
