# Patient concern selection and secretary management

Prepared November 13, 2026. Proposed implementation plan for review.

## Objective

Replace the patient booking field labelled “What is the checkup for?” with **Patient concern**. Patients select one or more maintained choices and can describe an **Other concern**. The assigned doctor's secretary maintains the choices.

The patient experience applies to both **By appointment** and **By schedule**, which already share the booking details form.

## Recommended location

Place **Patient concerns** inside **Secretary → Appointments**, accessible through a compact action in the page header.

Appointments owns the information collected for a visit. This placement keeps concern setup close to its operational use and adds one management surface within an existing module. Each doctor has a separate list, allowing the wording to suit the doctor's practice.

The secretary page wraps the shared doctor appointments page. Add the management entry through the secretary wrapper or an explicit header-action slot in the shared page so the entry appears in the intended role.

## Patient experience

1. After selecting a doctor and confirming the schedule, the patient opens the existing booking details dialog.
2. A fieldset labelled **Patient concern** presents the doctor's active choices with the instruction **Select all that apply**.
3. All choices start unchecked. The layout uses two columns where space permits and one column on smaller screens. Labels are clickable and keyboard focus is visible.
4. **Other concern** is a permanent final checkbox. Selecting it reveals a text field labelled **Describe your concern**.
5. The patient may combine maintained choices with Other concern. Submission requires at least one maintained choice or a completed Other concern.
6. Selecting Other concern requires nonempty text after trimming. The combined saved concern must fit the existing 500-character field, including separators. Show an inline explanation when the limit is exceeded.
7. A doctor with no configured choices still offers Other concern. If choices fail to load, show Retry and keep Other concern usable.
8. Keep entered choices through ordinary schedule changes, closing and reopening the details dialog for the same doctor, and failed submissions. Changing the doctor clears the selected options so choices cannot cross doctor boundaries.
9. Booking confirmation saves the concern together with the visit. Existing appointment lists, queue screens, completed consultation history, and patient records display the saved concern.

The wording describes the patient's reported symptoms or reason for visiting. The secretary uses wording agreed with the doctor.

## Secretary management experience

The management dialog contains an alphabetical list and one **Add concern** action.

Selecting a row opens a focused editor. The editor contains the concern name and, for an existing item, a Remove action with confirmation. This follows the simplified selectable-row pattern used elsewhere in the secretary workspace.

The secretary can perform the following operations.

| Operation | Result |
| --- | --- |
| Add | Creates a choice for the currently assigned doctor |
| Edit | Updates the wording available for future booking submissions |
| Remove | Deactivates the choice and removes it from future selections |

Trim names and normalize repeated whitespace. Active names must be unique within the doctor's list regardless of letter case. Reserve **Other concern** for the permanent fallback control.

Removal preserves the wording recorded on previous visits. Reusing a removed name creates a future choice without altering those visits.

Every management request derives the doctor from the authenticated secretary's current assignment. Record the actor and change in the audit trail.

## Data and API design

### Doctor concern catalog

Add a doctor-owned concern option model with an identifier, doctor relationship, label, active flag, creator and updater relationships, and timestamps.

Use a database index for doctor and active state, plus a case-insensitive uniqueness constraint for active names within each doctor. Enforce the same normalization on create and update.

Provide secretary-only list, create, update, and removal endpoints using the existing doctor-module access controls. The patient booking endpoint exposes only the selected doctor's active labels, identifiers, and revision values.

### Appointment concern snapshot

Use the existing `Appointment.reasonForVisit` field to store a readable snapshot assembled by the server from the selected labels and Other concern text. This representation supports the current appointment, queue, history, and patient-record readers.

The patient submits selected option identifiers with their displayed revision values. The server validates the following conditions before saving.

- Every option belongs to the selected doctor and is active.
- The displayed option revision still matches, including after a rename.
- The payload contains a valid selection, nonempty Other concern text after trimming, or both.
- Identifiers are unique and the complete rendered snapshot fits 500 characters.

Resolve the labels and create the appointment inside the booking transaction. Return a clear refresh-and-review error if a selected option was removed or renamed while the form was open. Preserve the patient's other entered details when recovering from that error.

Save labels in a stable order and append Other concern text with an explicit label. Existing visits retain their recorded text when catalog entries are edited or removed.

### Request compatibility

Support the existing text-only booking request during the transition. Detect the new representation by field presence and reject ambiguous requests containing both representations.

The legacy free-text request keeps its current five-character minimum. A valid maintained choice can have a shorter label. Validate the new representation directly instead of applying the legacy minimum to its generated snapshot.

Bookings can include an optional priority-ID upload. Explicitly JSON-encode the selection array when constructing multipart requests and validate decoding on the server. The current client directly appends field values to FormData, which requires an update for structured selections.

### Migration and rollback

Create an additive Prisma migration for the concern catalog, ownership relationships, and indexes. Retain current appointment concern values.

Validate the Prisma schema and apply the migration to a disposable local database first. Verify that existing visits remain readable and that an older application version can continue reading their text concerns.

Document rollback by retaining the additive catalog while restoring the previous application version. Preserve catalog data until a later, explicitly authorized cleanup.

## Implementation sequence

| Stage | Work | Completion evidence |
| --- | --- | --- |
| 1. Catalog and migration | Add the model, constraints, scoped management service, endpoints, and audit records | Schema validation, migration rehearsal, and authorization checks |
| 2. Secretary screen | Add Patient concerns under Appointments with list, add, edit, and confirmed removal | Desktop, mobile, keyboard, duplicate-name, and error-state checks |
| 3. Booking contract | Accept structured selections, resolve snapshots, preserve legacy requests, and support multipart encoding | API tests for both booking methods and optional priority-ID upload |
| 4. Patient form | Replace the textarea with Patient concern checkboxes and Other concern | Browser checks for selection, validation, fallback, and stale-option recovery |
| 5. Documentation and final verification | Update the project source of truth and affected patient and secretary module descriptions | Documentation review and passing focused checks |

Stages 2 and 3 can proceed independently after the catalog contract is stable. Integrate the patient form after both are complete.

## Acceptance checks

- By appointment and By schedule display the same doctor's choices.
- A new booking opens with no concerns selected.
- Multiple selections and Other concern save as one readable concern.
- Other concern works when the catalog is empty or temporarily unavailable.
- Add, edit, and remove actions affect only the assigned doctor's future choices.
- Removing or renaming a selected option during booking produces a recoverable error.
- Changing the doctor clears the previous doctor's selections.
- Earlier appointments retain their recorded concern after catalog changes.
- Short valid option labels work, whitespace-only Other concern is rejected, and long combinations receive a clear validation error.
- JSON and multipart submissions produce equivalent snapshots.
- Legacy text-only submissions retain their existing behavior.
- Patient and personnel pages display the complete saved concern without overflow.

Run focused integration and browser checks, `npm run lint`, `npm run build`, `npm run db:validate`, and `git diff --check`.

## Scope decisions for review

This plan assumes a separate list for each doctor, alphabetical display, multiple selections, and a permanently available Other concern.

The first implementation covers patient online booking for both methods. The user additionally confirmed that secretaries can add, edit, and remove concern choices offline and synchronize them after reconnection. The implementation extends the existing encrypted personnel PWA journal, bootstrap, projections, version checks, and replay receipts for this catalog. Patient booking uses the connected server to reserve the visit. Staff-assisted walk-in registration continues using its existing concern input.

The first catalog starts empty. The assigned secretary enters the doctor's chosen wording.

## Repository evidence

| Area | Current implementation |
| --- | --- |
| Secretary navigation | `client/src/components/navigation/dashboardNavigation.js:26` |
| Secretary appointments wrapper | `client/src/pages/doctor-secretary/SecretaryAppointmentsPage.jsx:3` |
| Shared patient booking form | `client/src/pages/patient/BookAppointmentPage.jsx:883` |
| Booking submission for both methods | `client/src/pages/patient/BookAppointmentPage.jsx:427` |
| Existing booking validation | `server/src/common/validators/patientSchemas.js:54` |
| JSON and multipart client | `client/src/services/patientService.js:37` |
| Stored concern text | `server/prisma/schema.prisma:699` |
| Appointment transaction | `server/src/services/appointmentService.js:340` |
| Existing appointment concern readers | `server/src/services/doctorModuleService.js:148`, `client/src/pages/patient/AppointmentListPage.jsx:126` |
