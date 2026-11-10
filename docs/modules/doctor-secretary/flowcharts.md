# Doctor secretary module process flowcharts

One process flowchart per module in [modules.md](./modules.md), drawn in the
manuscript's format: an oval for start and end, a rectangle for a process step,
and a diamond for a decision, with labelled branches that rejoin the main flow.

Each chart shows the normal path through the module as the current system
behaves. Exception handling, validation messages, and automatic refreshes are
left out so the main decision points stay readable. Every chart is scoped to the
secretary's assigned doctor.

### Figure 01: Process Flowchart of Secretary Dashboard Module

![Process flowchart of the Secretary Dashboard module.](./flowcharts/01-secretary-dashboard.png)

The figure shows how the secretary's day opens. The system loads the assigned
doctor's clinic calendar, queue, appointments, medical requests, and payments,
and the workspace shortcuts lead into the queue board, request intake, or charge
entry.

### Figure 02: Process Flowchart of Schedules Module

![Process flowchart of the Schedules module.](./flowcharts/02-schedules.png)

The figure shows schedule control for the assigned doctor. The secretary may add
or edit a booking window with its day, hours, booking method, and coverage,
delete a window so it leaves online booking, or cancel a clinic date, which
cancels that date's appointments and queues an SMS alert for each affected
patient.

### Figure 03: Process Flowchart of Appointments Module

![Process flowchart of the Appointments module.](./flowcharts/03-appointments.png)

The figure shows appointment request review. A by-appointment request arrives
pending, and the secretary approves it, which reserves the time without issuing
a queue number, or rejects it with a note for the patient. The patient is
notified of the result, and arriving patients are checked in separately during
the arrival window. Same-day by-schedule bookings never reach this review,
because the system confirms and queues them automatically.

### Figure 04: Process Flowchart of Queue Module

![Process flowchart of the Queue module.](./flowcharts/04-queue.png)

The figure shows queue operation for a selected date. The board loads the
by-appointment and by-schedule lanes, and the secretary checks in an arrived
patient, marks a waiting entry as called, or sends a queue notification. The
server recomputes the serving order and line positions after each action, and
the session closes automatically after clinic hours once nobody is left waiting,
called, or in service.

### Figure 05: Process Flowchart of Priority Module

![Process flowchart of the Priority module.](./flowcharts/05-priority.png)

The figure shows priority verification. A claim is created automatically when a
patient with a declared lane joins the queue, and it stays pending until the
secretary checks the patient's physical identification or maternal record. An
approved claim moves the patient up the by-schedule lane; a rejection requires a
note. Either outcome notifies the patient and is written to the audit trail.

### Figure 06: Process Flowchart of Patients Module

![Process flowchart of the Patients module.](./flowcharts/06-patients.png)

The figure shows the completed-care patient directory. The list holds only
patients with at least one completed consultation under the assigned doctor, and
selecting a name opens that patient's details with a read-only consultation
history limited to the same doctor.

### Figure 07: Process Flowchart of Medical Requests Module

![Process flowchart of the Medical Requests module.](./flowcharts/07-medical-requests.png)

The figure shows request intake. A patient request connected to the assigned
doctor's appointments reaches the secretary, who either moves it to in review,
which hands it to the doctor for document preparation, or rejects it with a
reason shown to the patient.

### Figure 08: Process Flowchart of Payments Module

![Process flowchart of the Payments module.](./flowcharts/08-payments.png)

The figure shows the billing cycle. A completed consultation or an approved
medical request creates a secretary-only draft bill, which the secretary builds
up with additional services and discounts before posting it. Once posted, the
patient may pay online, scan a QR Ph code the secretary generates for the exact
amount, or pay cash that the secretary records. A fully paid bill becomes
verified and moves to history; a gateway payment is confirmed by PayMongo rather
than by the secretary.

### Figure 09: Process Flowchart of Secretary Profile Module

![Process flowchart of the Secretary Profile module.](./flowcharts/09-secretary-profile.png)

The figure shows profile maintenance. The page shows the secretary's employee
details together with the assigned doctor's context, and the secretary may
update personal contact and position details while locked identifiers remain
with the administrator.

### Figure 10: Process Flowchart of Notifications Module

![Process flowchart of the Notifications module.](./flowcharts/10-notifications.png)

The figure shows in-app notification handling for the secretary. Activity on the
assigned doctor's records creates a notification, which the secretary opens from
the topbar dropdown or the notifications page, and the read state is saved when
one or all are marked as read.

### Figure 11: Process Flowchart of Password and Security Module

![Process flowchart of the Password and Security module.](./flowcharts/11-account-security.png)

The figure shows the account security actions for a secretary. Authenticator
enrollment is required before the personnel workspace opens, passwords change
only after a six-digit code sent to the verified email, and sessions may be
reviewed or revoked. Billing actions such as posting a bill, recording a
received payment, or generating a QR code use the signed-in session and prompt
for no extra verification.

### Figure 12: Process Flowchart of Walk-ins Module

![Process flowchart of the Walk-ins module.](./flowcharts/12-walk-ins.png)

The figure shows same-day walk-in registration. The secretary searches the
registered patient records, and a first-time patient is referred to OPD staff,
who are the only role that may create an official hospital record. For an
existing patient the secretary records the visit time, concern, and optional
priority category, and the system creates the appointment as checked in and
issues the next queue number.
