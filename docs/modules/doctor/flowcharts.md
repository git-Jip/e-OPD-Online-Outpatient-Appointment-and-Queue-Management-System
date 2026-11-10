# Doctor module process flowcharts

One process flowchart per module in [modules.md](./modules.md), drawn in the
manuscript's format: an oval for start and end, a rectangle for a process step,
and a diamond for a decision, with labelled branches that rejoin the main flow.

Each chart shows the normal path through the module as the current system
behaves. Exception handling, validation messages, and automatic refreshes are
left out so the main decision points stay readable.

### Figure 01: Process Flowchart of Doctor Dashboard Module

![Process flowchart of the Doctor Dashboard module.](./flowcharts/01-doctor-dashboard.png)

The figure shows how the doctor's workspace opens. The system loads the clinic
setup, patient flow, and patient record summaries for that doctor, and the
workspace shortcuts carry the doctor into schedule management, the appointment
worklist, or patient records.

### Figure 02: Process Flowchart of Schedules Module

![Process flowchart of the Schedules module.](./flowcharts/02-schedules.png)

The figure shows how clinic availability is maintained. The week is presented as
seven day sections, and the doctor may add or edit a booking window with its
day, hours, booking method, and effective coverage, delete a window so it leaves
online booking, or cancel a clinic date. Cancelling a clinic day cancels that
date's appointments and queues an SMS alert for each affected patient with a
valid mobile number.

### Figure 03: Process Flowchart of Appointments Module

![Process flowchart of the Appointments module.](./flowcharts/03-appointments.png)

The figure shows the consultation worklist. The worklist opens on the current
business date, and whether the doctor can record a diagnosis depends on the
linked queue entry: the diagnosis field is available only while that entry is
being served. The doctor may also cancel an eligible appointment, after which
the system updates the record and notifies the patient.

### Figure 04: Process Flowchart of Patient Records Module

![Process flowchart of the Patient Records module.](./flowcharts/04-patient-records.png)

The figure shows read-only record review. The system lists patients with at
least one completed consultation under the authenticated doctor, and selecting a
patient opens their details together with the completed visit history, including
the checkup concern and the diagnosis the doctor recorded.

### Figure 05: Process Flowchart of Doctor Profile Module

![Process flowchart of the Doctor Profile module.](./flowcharts/05-doctor-profile.png)

The figure shows profile maintenance. Identifiers such as the license number
stay read-only, while the doctor may update professional information such as
department, room, and biography, or change the booking configuration that
decides directory visibility and the accepted booking method.

### Figure 06: Process Flowchart of Medical Requests Module

![Process flowchart of the Medical Requests module.](./flowcharts/06-medical-requests.png)

The figure shows document preparation and release. An approved request reaches
the doctor from the secretary, and uploading or replacing the prepared document
requires recent strict multi-factor reverification. Release is gated on payment:
only a request whose payment is verified can be released to the patient mailbox,
and an unpaid one stays ready until the payment is settled.

### Figure 07: Process Flowchart of Notifications Module

![Process flowchart of the Notifications module.](./flowcharts/07-notifications.png)

The figure shows in-app notification handling for the doctor. A system activity
on the doctor's records creates a notification, which the doctor opens from the
topbar dropdown or the notifications page, and the read state is saved when the
doctor marks one or all as read.

### Figure 08: Process Flowchart of Password and Security Module

![Process flowchart of the Password and Security module.](./flowcharts/08-account-security.png)

The figure shows the account security actions for a doctor. Authenticator
enrollment is required before the personnel workspace opens at all, document
upload, replacement, and deletion prompt for fresh strict reverification, and a
password change is accepted only after a six-digit code sent to the verified
email, which also revokes the doctor's other sessions.
