# OPD staff module entity relationship diagram

The connected ERD below shows the main stored data used by the current OPD staff
module. It includes the links between patient records, walk-in registration,
appointments across all OPD doctors, the daily queue, counter account pairings
and retained record-link requests,
payment monitoring, reports, and the audit trail. It is a **core-data view**,
not a list of every billing-detail or gateway foreign key.

## Connected ERD

```mermaid
erDiagram
    User {
        uuid id PK
    }
    OPDStaff {
        uuid id PK
        uuid userId FK
    }
    Patient {
        uuid id PK
        uuid userId FK
    }
    PatientRecordClaim {
        uuid id PK
        uuid claimantUserId FK
        uuid targetPatientId FK
        uuid reviewedById FK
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
    Appointment {
        uuid id PK
        uuid patientId FK
        uuid doctorId FK
        uuid bookedById FK
        uuid cancelledById FK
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
        uuid createdById FK
    }
    PriorityRequest {
        uuid id PK
        uuid patientId FK
        uuid queueEntryId FK
    }
    MedicalRequest {
        uuid id PK
        uuid patientId FK
        uuid appointmentId FK
    }
    PaymentRecord {
        uuid id PK
        uuid appointmentId FK
        uuid medicalRequestId FK
    }
    Report {
        uuid id PK
        uuid generatedById FK
    }
    AuditTrail {
        uuid id PK
        uuid actorUserId FK
    }
    Notification {
        uuid id PK
        uuid userId FK
    }

    User ||--o| OPDStaff : has_profile
    User ||--o| Patient : has_profile
    User ||--o{ PatientRecordClaim : submits
    Patient ||--o{ PatientRecordClaim : is_claim_target
    User |o--o{ PatientRecordClaim : reviews
    Patient ||--o{ PatientAccountPairing : is_pairing_target
    User ||--o{ PatientAccountPairing : issues_code
    User |o--o{ PatientAccountPairing : redeems_code
    PatientRecordClaim |o--o{ PatientAccountPairing : may_be_completed_by
    Appointment |o--o{ PatientAccountPairing : may_enable_auto_connection
    Patient ||--o{ Appointment : has_visits
    Doctor ||--o{ Appointment : is_assigned
    User ||--o{ Appointment : books
    User |o--o{ Appointment : cancels
    Doctor ||--o{ QueueSession : holds
    QueueSession ||--o{ Queue : contains
    Patient ||--o{ Queue : enters
    User ||--o{ Queue : issues
    Appointment |o--o| Queue : may_link
    Patient ||--o{ PriorityRequest : declares
    Queue |o--o| PriorityRequest : may_carry
    Patient ||--o{ MedicalRequest : submits
    Appointment |o--o{ MedicalRequest : may_link
    Appointment |o--o| PaymentRecord : may_have_bill
    MedicalRequest |o--o| PaymentRecord : may_have_bill
    User ||--o{ Report : generates
    User |o--o{ AuditTrail : acts_in
    User ||--o{ Notification : receives
```

OPD staff work across doctors rather than inside one clinic, so the staff
profile itself carries no operational foreign keys. Their actions are recorded
on other records: the account that booked an appointment, cancelled it, issued a
queue entry, completed a counter account connection or earlier pending request,
or generated a report. `Patient`,
`Doctor`, `OPDStaff`, `Queue`, `PaymentRecord`, `Report`, and `AuditTrail` are
Prisma model names; their database table names are listed below.

### Explanation of the connected ERD

The connected ERD follows a visit from the counter. Every patient record belongs
to one user account, including a record created at the counter for a first-time
walk-in. A retained record-link request names the account that submitted it and
the patient record it targets; staff can finish earlier pending requests during
the counter account connection. `PatientAccountPairing` stores the hashed
single-use code, its patient record, issuing staff account, and optional
receiving account. Its optional `legacyClaimId` links an earlier pending request
that this code completes; a linked walk-in appointment limits automatic
connection to the new same-encounter record. Walk-in
registration creates an appointment booked by the staff account and a queue
entry inside the doctor's session for that date, while a by-appointment patient
receives that entry at check-in. Priority claims hang off the patient and the
queue entry, bills hang off the appointment or the medical request, and reports
and audit entries record who produced them.

## Reference-style relationship figures

Each figure below shows one relationship and has its own explanation. The
figures use the current schema's cardinalities.

[View all sixteen figures on one sheet](./opd-staff-module-relationships.png) or
[open the editable vector sheet](./opd-staff-module-relationships.svg).

### Figure 01. Account and profile

![User has zero or one OPD Staff profile.](./figures/01-account-profile.png)

This figure shows that one user account can have at most one OPD staff profile,
while every staff profile belongs to exactly one account. The profile stores the
employee number, position, name, and contact details shown on the profile page.

### Figure 02. Patient record account

![User has zero or one Patient record.](./figures/02-patient-record-account.png)

This figure shows that every patient record belongs to exactly one user account,
and that an account holds at most one patient record. A record created at the
counter also has an account of its own, which is why the directory can show that
it is not yet linked to an online account.

### Figure 03. Patient visit history

![Patient has zero or many Appointments.](./figures/03-patient-visit-history.png)

This figure shows that a patient may have many appointments across visits, while
every appointment belongs to one patient. The staff patient details panel counts
total visits and reads the latest concern, diagnosis, and status from these
records.

### Figure 04. Walk-in booking

![User books zero or many Appointments.](./figures/04-walk-in-booking.png)

This figure shows that every appointment records the account that entered the
booking, and that one account may book many appointments. For a walk-in the
booking account is the staff member's, which is how counter registrations are
distinguished from patient-entered bookings.

### Figure 05. Appointment cancellation

![User cancels zero or many Appointments.](./figures/05-appointment-cancellation.png)

This figure shows that an appointment may record the account that cancelled it,
and that one account may cancel many appointments. The column is empty for an
appointment that was never cancelled, and the cancellation reason is stored
beside it.

### Figure 06. Daily queue line

![Queue Session contains zero or many Queue Entries.](./figures/06-daily-queue-line.png)

This figure shows that a queue session contains many queue entries, while every
entry belongs to exactly one session. A session covers one doctor and one clinic
date, and queue numbers are unique within it.

### Figure 07. Check-in issuance

![User issues zero or many Queue Entries.](./figures/07-check-in-issuance.png)

This figure shows that every queue entry records the account that created it,
and that one account may issue many entries. Check-in records arrival and issues
the queue number as one operation, so this column identifies the counter that
admitted the patient.

### Figure 08. Arrival link

![Appointment and Queue Entry have an optional one-to-one link.](./figures/08-arrival-link.png)

This figure shows that an appointment may have one queue entry, and that a queue
entry may belong to at most one appointment. A confirmed by-appointment visit
has no queue number until check-in, while a same-day by-schedule booking is
queued immediately.

### Figure 09. Priority claims

![Patient declares zero or many Priority Requests.](./figures/09-priority-claims.png)

This figure shows that a patient may have many priority claims over time, while
every claim belongs to one patient. A claim is raised when a patient with a
declared category joins the queue or when staff record a category during walk-in
registration; the assigned doctor's secretary verifies it.

### Figure 10. Earlier request decisions

![User reviews zero or many Patient Record Claims.](./figures/10-record-link-review.png)

This figure shows the reviewer relationship retained for requests submitted
before asynchronous requests were retired. An earlier pending request can be
completed or refused from Patients during the counter connection. Staff still
check the patient's physical ID and exact receiving account.

### Figure 11. Retained record claims

![Patient is claimed in zero or many Patient Record Claims.](./figures/11-claimed-counter-record.png)

This figure shows that one patient record may have been the target of many
earlier claims, while every claim names exactly one target record. The claimant
and target pair is unique. New matching records use a counter code rather than
creating another asynchronous request.

### Figure 12. Consultation billing

![Appointment and Payment have an optional one-to-one link.](./figures/12-consultation-billing.png)

This figure shows that an appointment may have one payment record for its
consultation charge. Staff monitoring of this record is read-only; charge entry
and verification belong to the assigned doctor's secretary.

### Figure 13. Document billing

![Medical Request and Payment have an optional one-to-one link.](./figures/13-document-billing.png)

This figure shows that a medical request may have one payment record for its
document charge. Both payment foreign keys are optional in the schema, so the
database alone does not enforce that exactly one source is set.

### Figure 14. Report generation

![User generates zero or many Reports.](./figures/14-report-generation.png)

This figure shows that every report record names the account that generated it,
and that one account may generate many reports. The record stores the report
type, format, filters, status, file name, and any error message.

### Figure 15. Audit record

![User acts in zero or many Audit Trail Entries.](./figures/15-audit-record.png)

This figure shows that an audit entry may name the account that performed the
action, and that one account may appear in many entries. The actor column is
optional so that system-generated entries can be recorded without a linked
account.

### Figure 16. Notifications

![User receives zero or many Notifications.](./figures/16-notifications.png)

This figure shows that a user account may receive many notifications, while
every notification has exactly one recipient account. A notification may also
refer to an appointment, queue entry, or medical request for context.

## Notes on scope

- Approving and rejecting by-appointment requests is not a staff action. Staff
  see pending requests for monitoring; the decision belongs to the assigned
  doctor's secretary.
- The possible-duplicate list in Patients is a read-only
  comparison of existing patient records. The schema has no merged-record entity
  and the system does not merge records that both hold visit history.
- The Password and Security module is backed by Clerk. This schema holds no table for
  authenticator enrollment, backup codes, or reverification.

**Schema names:** Prisma `Patient`, `Doctor`, `OPDStaff`, `Queue`,
`PaymentRecord`, `Report`, and `AuditTrail` map to the database tables
`PatientProfile`, `DoctorProfile`, `StaffProfile`, `QueueEntry`, `Payment`,
`ReportExport`, and `AuditLog`.

Sources: [Prisma schema](../../../server/prisma/schema.prisma) and the
[OPD staff module description](./modules.md).
