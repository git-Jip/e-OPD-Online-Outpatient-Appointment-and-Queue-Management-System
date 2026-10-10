# Patient module entity relationship diagram

The connected ERD below shows the main stored data used by the current patient module. It includes counter account pairing, visits, queue entries, medical requests, bills, and notifications. It is a **core-data view**, not a list of every staff, audit, or billing-detail foreign key.

## Connected ERD

```mermaid
erDiagram
    User {
        uuid id PK
    }
    Patient {
        uuid id PK
        uuid userId FK
    }
    PatientRecordClaim {
        uuid id PK
        uuid claimantUserId FK
        uuid targetPatientId FK
    }
    PatientAccountPairing {
        uuid id PK
        uuid targetPatientId FK
        uuid initiatedByUserId FK
        uuid claimantUserId FK
        uuid legacyClaimId FK
        uuid registrationAppointmentId FK
    }
    Doctor {
        uuid id PK
    }
    DoctorSchedule {
        uuid id PK
        uuid doctorId FK
    }
    Appointment {
        uuid id PK
        uuid patientId FK
        uuid doctorId FK
        uuid scheduleId FK
        uuid bookedById FK
    }
    QueueSession {
        uuid id PK
        uuid doctorId FK
    }
    Queue {
        uuid id PK
        uuid queueSessionId FK
        uuid patientId FK
        uuid appointmentId FK
    }
    PriorityRequest {
        uuid id PK
        uuid patientId FK
        uuid appointmentId FK
        uuid queueEntryId FK
    }
    MedicalRequest {
        uuid id PK
        uuid patientId FK
        uuid appointmentId FK
    }
    Notification {
        uuid id PK
        uuid userId FK
        uuid appointmentId FK
        uuid queueEntryId FK
        uuid medicalRequestId FK
    }
    PaymentRecord {
        uuid id PK
        uuid appointmentId FK
        uuid medicalRequestId FK
    }

    User ||--o| Patient : has_profile
    User ||--o{ PatientRecordClaim : submits
    Patient ||--o{ PatientRecordClaim : is_claim_target
    Patient ||--o{ PatientAccountPairing : is_pairing_target
    User ||--o{ PatientAccountPairing : issues_code
    User |o--o{ PatientAccountPairing : redeems_code
    PatientRecordClaim |o--o{ PatientAccountPairing : may_be_completed_by
    Appointment |o--o{ PatientAccountPairing : may_enable_auto_connection
    User ||--o{ Appointment : enters_booking
    Doctor ||--o{ DoctorSchedule : has_windows
    Patient ||--o{ Appointment : has_visits
    Doctor ||--o{ Appointment : is_assigned
    DoctorSchedule |o--o{ Appointment : may_support
    Doctor ||--o{ QueueSession : has_sessions
    QueueSession ||--o{ Queue : contains
    Patient ||--o{ Queue : enters
    Appointment |o--o| Queue : may_link
    Patient ||--o{ PriorityRequest : declares
    Appointment |o--o| PriorityRequest : may_link
    Queue |o--o| PriorityRequest : may_link
    Patient ||--o{ MedicalRequest : submits
    Appointment |o--o{ MedicalRequest : may_link
    User ||--o{ Notification : receives
    Appointment |o--o{ Notification : may_contextualize
    Queue |o--o{ Notification : may_contextualize
    MedicalRequest |o--o{ Notification : may_contextualize
    Appointment |o--o| PaymentRecord : may_have_bill
    MedicalRequest |o--o| PaymentRecord : may_have_bill
```

In this view, a `PaymentRecord` can point to an appointment or a medical request. Both foreign keys are nullable in the schema; the schema alone does not enforce that exactly one is set. `Queue`, `Patient`, `Doctor`, and `PaymentRecord` are Prisma model names; their database table names are listed below.

### Explanation of the connected ERD

The connected ERD follows a patient account through counter-code connection,
appointment booking, queue entry, medical requests, billing, and notifications.
`PatientAccountPairing` stores the code hash and ties it to the counter record;
its optional legacy claim links an earlier request completed through the counter;
an optional registration appointment limits automatic connection to the new
same-encounter record. `PatientRecordClaim` retains earlier requests and
dismissals. An appointment belongs to one patient and one doctor; its schedule
and queue entry are optional. Medical requests belong to a patient and may refer
to an appointment. Bills link to an appointment or medical request, while
notifications belong to a user account and may refer to those visit records.

## Reference-style relationship figures

The proposal manuscript presents one relationship per figure. Each figure below follows that format and has its own explanation. The figures use the current schema's cardinalities.

[View all twelve figures on one sheet](./patient-module-relationships.png) or [open the editable vector sheet](./patient-module-relationships.svg).

### Figure 01. Account and profile

![User has zero or one Patient profile.](./figures/01-account-profile.png)

This figure shows that one user account can have at most one patient profile, while every patient profile belongs to exactly one user. The patient profile stores the person's identifying and contact details used by the portal.

### Figure 02. Earlier record claims

![User may have zero or many earlier Patient Record Claims.](./figures/02-hospital-record-link.png)

This figure shows the retained rows for earlier record-link claims. A user may
have made multiple claims over time, each targeting one existing patient record.
New matches no longer submit asynchronous claims; the patient receives a
counter code, and an older record remains unavailable until OPD staff verify
physical ID and the exact receiving account.

### Figure 03. Patient appointments

![Patient has zero or many Appointments.](./figures/03-patient-appointments.png)

This figure shows that a patient may have multiple appointments across visits, while every appointment belongs to one patient. Each appointment records the assigned doctor, date and time, booking path, and current status. The booking may be entered by the patient or by staff on the patient's behalf.

### Figure 04. Assigned doctor

![Doctor is assigned zero or many Appointments.](./figures/04-assigned-doctor.png)

This figure shows that a doctor can be assigned many appointments, while every appointment identifies one doctor. The assignment lets the system display the correct doctor and manage that doctor's visits and queue.

### Figure 05. Booking window

![Doctor Schedule supports zero or many Appointments; an Appointment may have zero or one Doctor Schedule.](./figures/05-booking-window.png)

This figure shows that a doctor schedule window may support multiple appointments. An appointment may refer to one schedule window, but this link is optional in the database. The schedule specifies the doctor's booking day, time window, and accepted booking method.

### Figure 06. Patient queue history

![Patient has zero or many Queue Entries.](./figures/06-patient-queue-history.png)

This figure shows that a patient can have many queue entries across different visits. Every queue entry belongs to one patient and one dated doctor queue session; it stores the issued number and queue status.

### Figure 07. Appointment check-in

![Appointment and Queue Entry have an optional one-to-one link.](./figures/07-appointment-check-in.png)

This figure shows that an appointment may have one queue entry after the patient joins the queue. An approved by-appointment visit has no queue number until check-in, while a same-day by-schedule booking enters the queue immediately. A queue entry may also exist without an appointment link.

### Figure 08. Priority verification

![Queue Entry and Priority Request have an optional one-to-one link.](./figures/08-priority-verification.png)

This figure shows that a queue entry may have one priority request for that visit. The patient's declared category becomes a pending claim when they join the queue; the assigned secretary verifies it against physical evidence before it changes queue order. Each priority request also belongs to one patient.

### Figure 09. Medical requests

![Patient submits zero or many Medical Requests.](./figures/09-medical-requests.png)

This figure shows that a patient can submit multiple medical-document requests. Every request belongs to one patient and may optionally refer to an appointment. Request status, released-document information, and mailbox read state are stored on the medical request record.

### Figure 10. Notifications

![User receives zero or many Notifications.](./figures/10-notifications.png)

This figure shows that a user account can receive many notifications, while every notification has one user recipient. A notification may also refer to an appointment, queue entry, or medical request to give the patient context for the update.

### Figure 11. Consultation billing

![Appointment and Payment have an optional one-to-one link.](./figures/11-consultation-billing.png)

This figure shows that an appointment may have one associated payment record for consultation charges. The link is optional, so an appointment need not have a bill yet. The payment record stores the bill amount, payment method, posting state, and verification status.

### Figure 12. Document billing

![Medical Request and Payment have an optional one-to-one link.](./figures/12-document-billing.png)

This figure shows that a medical request may have one associated payment record for its document charge. The payment has no direct patient foreign key; the patient is reached through the medical request. The schema also allows a payment to link through an appointment, as Figure 11 shows.

## Differences from the proposal figures

The manuscript is a visual reference, but its figures do not always match the current database:

- A patient can have many queue entries over time, while one appointment has at most one queue entry. A confirmed by-appointment visit does not receive a queue number until check-in.
- The manuscript draws Patient-Payment directly. In the current schema, a payment points to an appointment or medical request; neither foreign key is required by the database, so the schema itself does not enforce exactly one source.
- The manuscript includes a separate Consultation Record entity. The current system has no such table; its limited diagnosis field is on `Appointment`, and the project is not an electronic medical record system.

**Schema names:** Prisma `Patient`, `Doctor`, `Queue`, and `PaymentRecord` map to the database tables `PatientProfile`, `DoctorProfile`, `QueueEntry`, and `Payment`.

Sources: [Prisma schema](../../../server/prisma/schema.prisma), [patient module description](./modules.md), and the proposal manuscript's ERD section (Figures 27-46, printed pages 74-81).
