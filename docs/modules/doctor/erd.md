# Doctor module entity relationship diagram

The connected ERD below shows the main stored data used by the current doctor
module. It includes the links between the doctor profile, clinic schedules,
appointments, queue sessions, medical document requests, and notifications. It
is a **core-data view**, not a list of every staff, audit, or billing-detail
foreign key.

## Connected ERD

```mermaid
erDiagram
    User {
        uuid id PK
    }
    Doctor {
        uuid id PK
        uuid userId FK
    }
    DoctorSecretary {
        uuid id PK
        uuid userId FK
        uuid assignedDoctorId FK
    }
    DoctorSchedule {
        uuid id PK
        uuid doctorId FK
        uuid createdById FK
    }
    ScheduleException {
        uuid id PK
        uuid doctorId FK
        uuid createdById FK
    }
    Patient {
        uuid id PK
    }
    Appointment {
        uuid id PK
        uuid patientId FK
        uuid doctorId FK
        uuid scheduleId FK
    }
    QueueSession {
        uuid id PK
        uuid doctorId FK
    }
    Queue {
        uuid id PK
        uuid queueSessionId FK
        uuid appointmentId FK
        uuid patientId FK
    }
    MedicalRequest {
        uuid id PK
        uuid patientId FK
        uuid appointmentId FK
        uuid documentUploadedByDoctorId FK
        uuid releasedByDoctorId FK
    }
    PaymentRecord {
        uuid id PK
        uuid appointmentId FK
        uuid medicalRequestId FK
    }
    Notification {
        uuid id PK
        uuid userId FK
    }

    User ||--o| Doctor : has_profile
    Doctor ||--o{ DoctorSecretary : is_supported_by
    Doctor ||--o{ DoctorSchedule : defines
    Doctor ||--o{ ScheduleException : declares
    User ||--o{ DoctorSchedule : creates
    User ||--o{ ScheduleException : creates
    Doctor ||--o{ Appointment : is_assigned
    Patient ||--o{ Appointment : has_visits
    DoctorSchedule |o--o{ Appointment : may_support
    Doctor ||--o{ QueueSession : holds
    QueueSession ||--o{ Queue : contains
    Patient ||--o{ Queue : enters
    Appointment |o--o| Queue : may_link
    Patient ||--o{ MedicalRequest : submits
    Appointment |o--o{ MedicalRequest : may_link
    Doctor |o--o{ MedicalRequest : prepares_document
    Doctor |o--o{ MedicalRequest : releases
    Appointment |o--o| PaymentRecord : may_have_bill
    MedicalRequest |o--o| PaymentRecord : may_have_bill
    User ||--o{ Notification : receives
```

In this view the doctor profile is the hub: schedules, schedule exceptions,
appointments, and queue sessions all hang off it, while medical requests reach
the doctor only through the appointment they refer to and through the two
optional columns that record who prepared and who released the document. A
consultation's diagnosis is a column on `Appointment`, not a separate entity.
`Doctor`, `Patient`, `Queue`, and `PaymentRecord` are Prisma model names; their
database table names are listed below.

### Explanation of the connected ERD

The connected ERD follows the doctor's workspace from account to clinic output.
One account carries one doctor profile, and that profile owns the weekly
schedule windows and dated exceptions that decide what the clinic accepts. Each
appointment names one patient and one doctor and may refer to the schedule
window it was booked from. On the clinic date the doctor's queue session holds
the day's queue entries, and an appointment links to at most one of them at
check-in. Medical requests belong to the patient but pass through the doctor for
document preparation and release, with billing attached to either the
appointment or the request. Notifications belong to a user account and may point
back to an appointment, queue entry, or medical request.

## Reference-style relationship figures

Each figure below shows one relationship and has its own explanation. The
figures use the current schema's cardinalities.

[View all fourteen figures on one sheet](./doctor-module-relationships.png) or
[open the editable vector sheet](./doctor-module-relationships.svg).

### Figure 01. Account and profile

![User has zero or one Doctor profile.](./figures/01-account-profile.png)

This figure shows that one user account can have at most one doctor profile,
while every doctor profile belongs to exactly one account. The profile stores
the license number, specialization, department, room, secretary contact, and the
biography patients see in the doctor directory.

### Figure 02. Weekly clinic hours

![Doctor defines zero or many Doctor Schedules.](./figures/02-weekly-clinic-hours.png)

This figure shows that a doctor may define many weekly schedule windows, while
every window belongs to one doctor. Each window records the clinic day, start
and end time, the patient booking opening time, the booking method it accepts,
and its effective coverage dates.

### Figure 03. Clinic day exceptions

![Doctor declares zero or many Schedule Exceptions.](./figures/03-clinic-day-exceptions.png)

This figure shows that a doctor may declare many dated exceptions to the weekly
pattern, while every exception belongs to one doctor. An exception stores the
affected date, its type, an optional replacement time range, and the reason.

### Figure 04. Schedule authorship

![User creates zero or many Doctor Schedules.](./figures/04-schedule-authorship.png)

This figure shows that every schedule window records the user account that
created it, and that one account may create many windows. The creator may be the
doctor or the assigned secretary, because both maintain the same weekly
schedule.

### Figure 05. Secretary support

![Doctor is supported by zero or many Doctor Secretaries.](./figures/05-secretary-support.png)

This figure shows that a doctor may be supported by many secretary profiles,
while every secretary profile is assigned to exactly one doctor. That assignment
is what limits a secretary's appointment, queue, document, and billing work to
one doctor.

### Figure 06. Doctor appointments

![Doctor sees zero or many Appointments.](./figures/06-doctor-appointments.png)

This figure shows that a doctor may be assigned many appointments, while every
appointment identifies exactly one doctor. The appointment stores the visit date
and time, the booking path, the patient's checkup concern, the current status,
and the diagnosis field the doctor fills in during the consultation.

### Figure 07. Booking window

![Doctor Schedule supports zero or many Appointments.](./figures/07-booking-window.png)

This figure shows that one schedule window may support many appointments, while
an appointment refers to at most one window. The link is optional in the
database, so an appointment keeps its own date and time even after the window it
was booked from is removed.

### Figure 08. Patient of record

![Patient has zero or many Appointments.](./figures/08-patient-of-record.png)

This figure shows that every appointment belongs to one patient, while a patient
may have many appointments. The doctor's patient records list is built from this
link and is limited to visits that reached completed status under that doctor.

### Figure 09. Daily queue session

![Doctor holds zero or many Queue Sessions.](./figures/09-daily-queue-session.png)

This figure shows that a doctor may hold many queue sessions, while every
session belongs to one doctor. A session covers one clinic date and carries the
session status, the last issued number, and the number currently being served;
the schema allows only one session per doctor and date.

### Figure 10. Queue line

![Queue Session contains zero or many Queue Entries.](./figures/10-queue-line.png)

This figure shows that a queue session contains many queue entries, while every
entry belongs to exactly one session. The entry stores the issued number, the
queue status, and the check-in, called, serving, and completion times, and the
number is unique within its session.

### Figure 11. Consultation check-in

![Appointment and Queue Entry have an optional one-to-one link.](./figures/11-consultation-check-in.png)

This figure shows that an appointment may have one queue entry, and that a queue
entry may belong to at most one appointment. Diagnosis entry depends on this
link, because the doctor can save a diagnosis only while the linked entry is the
one being served.

### Figure 12. Document preparation

![Doctor prepares the document for zero or many Medical Requests.](./figures/12-document-preparation.png)

This figure shows that a medical request records the doctor who uploaded its
prepared document, and that one doctor may have prepared documents for many
requests. The column is optional, because a request carries no document until
the doctor uploads one.

### Figure 13. Document release

![Doctor releases zero or many Medical Requests.](./figures/13-document-release.png)

This figure shows that a medical request also records the doctor who released
it, and that this column stays empty until release. Release is allowed only
after the related payment is verified, which the schema reaches through the
request's payment record rather than through this column.

### Figure 14. Notifications

![User receives zero or many Notifications.](./figures/14-notifications.png)

This figure shows that a user account may receive many notifications, while
every notification has exactly one recipient account. A notification may also
refer to an appointment, queue entry, or medical request to give the doctor
context for the update.

## Notes on scope

- The system has no separate consultation record. The doctor's diagnosis is a
  single column on `Appointment`, and the project is not an electronic medical
  record system.
- The Password and Security module is backed by Clerk. This schema holds no table for
  authenticator enrollment, backup codes, or reverification.
- The doctor module reads payment state but does not own it. Charge entry and
  verification belong to the assigned doctor's secretary; see the
  [doctor secretary ERD](../doctor-secretary/erd.md).

**Schema names:** Prisma `Doctor`, `Patient`, `DoctorSecretary`, `Queue`, and
`PaymentRecord` map to the database tables `DoctorProfile`, `PatientProfile`,
`DoctorSecretaryProfile`, `QueueEntry`, and `Payment`.

Sources: [Prisma schema](../../../server/prisma/schema.prisma) and the
[doctor module description](./modules.md).
