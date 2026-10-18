# OPD staff module process flowcharts

One process flowchart per module in [modules.md](./modules.md), drawn in the
manuscript's format: an oval for start and end, a rectangle for a process step,
and a diamond for a decision, with labelled branches that rejoin the main flow.

Each chart shows the normal path through the module as the current system
behaves. Exception handling, validation messages, and automatic refreshes are
left out so the main decision points stay readable.

### Figure 01: Process Flowchart of Staff Dashboard Module

![Process flowchart of the Staff Dashboard module.](./flowcharts/01-staff-dashboard.png)

The figure shows the date-based command view. Staff choose the operational date,
the system loads appointment, queue, priority, and payment metrics for it, and
the action items lead into appointment monitoring, patient check-in, or report
preparation.

### Figure 02: Process Flowchart of Patients Module

![Process flowchart of the Patients module.](./flowcharts/02-patients.png)

The figure shows the OPD-wide patient directory. Staff search by name or related
details, the list shows matching patient names only, and selecting one opens the
patient's details together with a consultation history across all OPD doctors.

### Figure 03: Process Flowchart of Walk-ins Module

![Process flowchart of the Walk-ins module.](./flowcharts/03-walk-ins.png)

The figure shows counter registration. Staff either select an existing patient
record or enter a new one, and a new record is checked against patients already
on file with the same mobile number or the same name and date of birth before it
is created. The visit's doctor, same-day time, concern, and priority category
are then recorded, and the system creates the appointment as checked in and
issues the queue number.

### Figure 04: Process Flowchart of Appointments Module

![Process flowchart of the Appointments module.](./flowcharts/04-appointments.png)

The figure shows appointment processing across OPD doctors. Staff filter by
date, doctor, and status, then check in a confirmed patient during the arrival
window, which records arrival and issues the queue number in one operation,
cancel an eligible appointment with a required reason, or review completed
consultations. Approving and rejecting requests is not part of this flow; it
belongs to the assigned doctor's secretary.

### Figure 05: Process Flowchart of Payments Module

![Process flowchart of the Payments module.](./flowcharts/05-payments.png)

The figure shows read-only payment monitoring. Staff open either the worklist of
payments pending secretary review or the history of verified transactions, where
selecting a row opens the receipt. No staff action changes a payment's state.

### Figure 06: Process Flowchart of Reports Module

![Process flowchart of the Reports module.](./flowcharts/06-reports.png)

The figure shows report generation. Staff choose the report type and an optional
date range, and the system generates the CSV file. A successful run is marked
ready for download, while a failure stores its error message on the record;
either way the record appears in the report register.

### Figure 07: Process Flowchart of Staff Profile Module

![Process flowchart of the Staff Profile module.](./flowcharts/07-staff-profile.png)

The figure shows profile maintenance. The page shows the staff member's employee
number and position, and the staff member may update personal contact and
position details while locked identifiers remain with the administrator.

### Figure 08: Process Flowchart of Notifications Module

![Process flowchart of the Notifications module.](./flowcharts/08-notifications.png)

The figure shows in-app notification handling for OPD staff. Activity on OPD
records creates a notification, which staff open from the topbar dropdown or the
notifications page, and the read state is saved when one or all are marked as
read.

### Figure 09: Process Flowchart of Account Security Module

![Process flowchart of the Account Security module.](./flowcharts/09-account-security.png)

The figure shows the account security actions for OPD staff. Authenticator
enrollment is required before the personnel workspace opens, protected personnel
actions prompt for fresh strict reverification, and a password change is
accepted only after a six-digit code sent to the verified email.

### Figure 10: Process Flowchart of Record Link Requests Module

![Process flowchart of the Record Link Requests module.](./flowcharts/10-record-link-requests.png)

The figure shows in-person record verification. Staff open the waiting list and
compare the details the patient submitted online against the counter-created
record and the patient's physical identification. Approval requires recent
strict multi-factor reverification and transfers the record to the patient's
account, retiring the counter-created account; rejection requires a note. Both
outcomes notify the patient and write an audit entry.
