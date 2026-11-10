# Patient module process flowcharts

### Figure 00: Patient Appointment and Clinic Visit Process

![Patient appointment and clinic visit process flowchart.](./flowcharts/00-patient-visit.png)

The overview follows a patient from account and profile readiness through doctor
selection, booking, queue monitoring, consultation, and any posted bill. A
by-schedule booking for today's clinic is confirmed and receives a queue number
immediately. A by-appointment request requires secretary approval and clinic
check-in before the queue number is issued. A declined request ends that booking
attempt; the patient may select another slot. The chart uses a terminator for
start and end, a diamond for decisions, a manual-input shape for entered
details, parallelograms for information shown or submitted, a cylinder for the
saved profile, rectangles for actions, and double-sided rectangles for detailed
workflows. Medical requests, notifications, and account security can be used
independently of this visit sequence and are shown in their module charts below.

[Open the vector chart](./flowcharts/00-patient-visit.svg).

The following module charts provide more detail for each area in
[modules.md](./modules.md). They use the manuscript's core symbols: a terminator
for start and end, a rectangle for a process step, and a diamond for a decision,
with labelled branches that rejoin the main flow.

Each chart shows the normal path through the module as the current system
behaves. Exception handling, validation messages, and automatic page refreshes
are left out so the main decision points stay readable.

### Figure 01: Process Flowchart of Patient Dashboard Module

![Process flowchart of the Patient Dashboard module.](./flowcharts/01-patient-dashboard.png)

The figure shows how the dashboard assembles the patient's current state. When
the patient opens it, the system loads the queue, appointment, payment, and
medical request summaries for that account. If the patient has an active queue
entry, the live queue monitor is shown; otherwise the dashboard presents the
next step guide, and the quick action grid is displayed either way.

### Figure 02: Process Flowchart of Doctors Module

![Process flowchart of the Doctors module.](./flowcharts/02-doctors.png)

The figure shows how a patient reaches a booking. The patient filters the
directory by medical field, selects a doctor, and reviews that doctor's profile,
clinic days, and configured prices. What the patient may do next depends on the
booking method the clinic window accepts: today's clinic for by-schedule
booking, a date and time scheduler for by-appointment requests, or a choice
between the two when the window accepts both.

### Figure 03: Process Flowchart of Appointment Management Module

![Process flowchart of the Appointment Management module.](./flowcharts/03-appointment-management.png)

The figure shows what the patient can do with an existing appointment. The page
lists active and past records, and the patient may open the live queue details,
cancel an eligible appointment, or start another booking. Cancelling also clears
any active queue entry before the list refreshes.

### Figure 04: Process Flowchart of Medical Requests Module

![Process flowchart of the Medical Requests module.](./flowcharts/04-medical-requests.png)

The figure shows the patient's side of a medical document request. The patient
submits the request type, purpose, and preferred release date, and the system
records it as pending for the secretary to review. The request is then tracked
until the document is released to the patient mailbox, where it can be
downloaded; while it is still pending or in review it may be cancelled.

### Figure 05: Process Flowchart of Payments Module

![Process flowchart of the Payments module.](./flowcharts/05-payments.png)

The figure shows how a patient settles a bill. A bill appears only after the
secretary posts it, and the patient reviews the breakdown before choosing a
method: online hosted checkout, a QR code the secretary presents at the clinic,
or a pay-onsite request for cash. The bill stays unpaid until the gateway
confirms the payment or the secretary records the cash received, after which the
verified payment moves to history.

### Figure 06: Process Flowchart of Queue Module

![Process flowchart of the Queue module.](./flowcharts/06-queue.png)

The figure shows live queue monitoring. The system loads the patient's active
queue entries and displays the queue number, the people ahead, and the number
being served. When a priority claim exists for the entry, its category and
verification status are shown as well, and the view keeps refreshing on its own.

### Figure 07: Process Flowchart of Patient Profile Module

![Process flowchart of the Patient Profile module.](./flowcharts/07-patient-profile.png)

The figure shows profile completion. The patient states whether they are a new
patient or an existing hospital patient, which decides whether the hospital
history fields are collected, and may declare a priority lane. Before the
profile is saved the system checks for an unclaimed record created at the OPD
counter; when one matches, the flow continues in the Hospital Record Link
module instead of saving a second record.

### Figure 08: Process Flowchart of Notifications Module

![Process flowchart of the Notifications module.](./flowcharts/08-notifications.png)

The figure shows the process of notification handling within the system. The
process begins when a system activity occurs, such as an appointment update, a
queue status change, or a medical request update. The system prepares the
message for that activity, sends the notification, and the patient receives and
reads it in the dropdown or the notifications page.

### Figure 09: Process Flowchart of Password and Security Module

```mermaid
flowchart TD
    A["Open Password and Security"] --> B{"Choose an action"}
    B --> C["Request a password reset link"]
    C --> D["Receive a Supabase link at the verified email"]
    D --> E["Set a replacement password"]
    E --> F["Revoke application sessions and sign out Supabase sessions"]
    B --> G["Review active sessions"]
    G --> H{"Revoke another session?"}
    H -->|Yes| I["Revoke the selected session"]
    H -->|No| J["Continue using the account"]
    I --> J
    F --> K["Return to sign in"]
```

The figure shows the password and session actions available to a patient.
Supabase sends a password-reset link to the verified email address. A successful
password change revokes locally tracked sessions and signs out Supabase
sessions. Patients may also review and revoke other active sessions. Patient
authenticator enrollment and verification are unavailable.

### Figure 10: Process Flowchart of Hospital Record Link Module

![Process flowchart of the Hospital Record Link module.](./flowcharts/10-hospital-record-link.png)

The figure shows how a signed-in patient uses a five-minute code from OPD staff
to connect a counter-created record. A masked profile match may direct the
patient to the counter or be dismissed as another person; it does not submit a
new asynchronous review request. A code for the new record from that same
registration connects it immediately within the encounter window. For an older
record, staff first check the patient's physical ID and exact receiving
account. Earlier pending requests can still be completed or refused through
the counter workflow. No extra Clerk email-code prompt is required to redeem
the counter code.
