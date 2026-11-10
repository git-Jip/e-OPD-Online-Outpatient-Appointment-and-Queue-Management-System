# OPD staff module process flowcharts

Process flowcharts for the modules and counter account connection in
[modules.md](./modules.md), drawn in the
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
is created. The system creates the checked-in visit and issues its queue number.
If the patient agreed and supplied an email, successful registration requests a
Clerk invitation. For a brand-new record, authorized staff can hand over a
five-minute code for use during that same encounter. The visit and queue stand
even if the invitation or account connection is not completed.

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

### Figure 09: Process Flowchart of Password and Security Module

![Process flowchart of the Password and Security module.](./flowcharts/09-account-security.png)

The figure shows the account security actions for OPD staff. Authenticator
enrollment is required before the personnel workspace opens, protected personnel
actions normally prompt for fresh strict reverification, except the approved
patient account-connection actions. A password change is accepted only after a
six-digit code sent to the verified email.

### Figure 10: Process Flowchart of Counter Account Connection

![Process flowchart of counter account connection in Patients.](./flowcharts/10-counter-account-connection.png)

The figure shows connection of a pre-existing counter record through Patients.
Staff check the patient's physical ID and issue a five-minute code; the patient
enters it on their own signed-in device. Staff compare the exact receiving
account with the person present before connecting the record, or refuse with a
reason. Earlier pending requests remain visible for this counter workflow. The
action uses the staff member's signed-in MFA session and separate permission,
without another Clerk reverification prompt. Decisions are audited.

### Figure 11: Process Flowchart of Schedules Module

```mermaid
flowchart TD
    A([Start]) --> B[Open Schedules]
    B --> C[Load doctor schedules for the current hospital date]
    C --> D[Choose specialization, doctor, and date filters]
    D --> E[Display doctor names, specializations, and rooms]
    E --> F[Select a doctor row]
    F --> G[Open dialog with selected-date hours, schedule changes, and weekly hours]
    G --> H[Close schedule details]
    H --> I{Review another date or doctor?}
    I -->|Yes| D
    I -->|No| J([End])
```

The figure shows read-only schedule monitoring across OPD doctors. Staff filter
the compact doctor list by specialization, doctor, and date, then select a row
to open the schedule details. The dialog shows clinic hours after recorded
unavailability and additional hours are applied, together with schedule changes
and recurring weekly hours. Doctors who are not accepting online appointments
remain visible. Schedule editing and visit booking are outside this flow.
