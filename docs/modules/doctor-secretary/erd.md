# Doctor secretary module entity relationship diagram

The connected ERD below shows the main stored data used by the current doctor
secretary module. It includes the links between the secretary profile, the
assigned doctor's schedules and appointments, the daily queue, priority claims,
medical request intake, and the bill records the secretary posts and verifies.
It is a **core-data view**, not a list of every staff, audit, or gateway column.

## Connected ERD

```mermaid
erDiagram
    User {
        uuid id PK
    }
    DoctorSecretary {
        uuid id PK
        uuid userId FK
        uuid assignedDoctorId FK
    }
    Doctor {
        uuid id PK
    }
    DoctorSchedule {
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
        uuid bookedById FK
        uuid reviewedById FK
    }
    QueueSession {
        uuid id PK
        uuid doctorId FK
        uuid openedById FK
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
        uuid verifiedById FK
    }
    MedicalRequest {
        uuid id PK
        uuid patientId FK
        uuid appointmentId FK
        uuid reviewedBySecretaryId FK
    }
    PaymentRecord {
        uuid id PK
        uuid appointmentId FK
        uuid medicalRequestId FK
        uuid recordedById FK
        uuid verifiedById FK
    }
    PaymentLineItem {
        uuid id PK
        uuid paymentId FK
    }
    PaymentDiscount {
        uuid paymentId FK
        uuid discountRuleId FK
    }
    DiscountRule {
        uuid id PK
    }
    PaymentCheckoutSession {
        uuid id PK
        uuid paymentId FK
    }
    Notification {
        uuid id PK
        uuid userId FK
    }

    User ||--o| DoctorSecretary : has_profile
    Doctor ||--o{ DoctorSecretary : is_supported_by
    Doctor ||--o{ DoctorSchedule : has_windows
    User ||--o{ DoctorSchedule : creates
    Patient ||--o{ Appointment : has_visits
    Doctor ||--o{ Appointment : is_assigned
    User ||--o{ Appointment : books
    User |o--o{ Appointment : reviews
    Doctor ||--o{ QueueSession : holds
    User ||--o{ QueueSession : opens
    QueueSession ||--o{ Queue : contains
    User ||--o{ Queue : issues
    Patient ||--o{ Queue : enters
    Appointment |o--o| Queue : may_link
    Patient ||--o{ PriorityRequest : declares
    Queue |o--o| PriorityRequest : may_carry
    User |o--o{ PriorityRequest : verifies
    Patient ||--o{ MedicalRequest : submits
    Appointment |o--o{ MedicalRequest : may_link
    DoctorSecretary |o--o{ MedicalRequest : reviews
    Appointment |o--o| PaymentRecord : may_have_bill
    MedicalRequest |o--o| PaymentRecord : may_have_bill
    User |o--o{ PaymentRecord : records
    User |o--o{ PaymentRecord : verifies
    PaymentRecord ||--o{ PaymentLineItem : itemizes
    PaymentRecord ||--o{ PaymentDiscount : carries
    DiscountRule ||--o{ PaymentDiscount : supports
    PaymentRecord ||--o{ PaymentCheckoutSession : opens
    User ||--o{ Notification : receives
```

Most of the secretary's work is recorded as an actor column on a record owned by
someone else: the secretary's user account appears on the appointment it books
or reviews, the queue session it opens, the queue entry it issues, the priority
claim it verifies, and the bill it records or verifies. Only two rows carry the
secretary profile itself: `DoctorSecretary`, which pins the assigned doctor, and
the medical request it reviewed. `Doctor`, `Patient`, `DoctorSecretary`,
`Queue`, and `PaymentRecord` are Prisma model names; their database table names
are listed below.

### Explanation of the connected ERD

The connected ERD follows the secretary's day for one assigned doctor. The
secretary profile fixes which doctor's records are in scope, and the same user
account maintains that doctor's schedule windows. Appointment requests are
reviewed by that account, walk-ins are booked by it, and arrival is recorded as
a queue entry inside the doctor's queue session for the date. A queue entry may
carry one priority claim, which the secretary approves or rejects. Medical
requests arrive from patients, are reviewed by the secretary profile, and are
billed through a payment record attached either to an appointment or to the
request. A payment carries its line items, its discounts, and its online
checkout attempts.

## Reference-style relationship figures

Each figure below shows one relationship and has its own explanation. The
figures use the current schema's cardinalities.

[View all eighteen figures on one sheet](./doctor-secretary-module-relationships.png)
or [open the editable vector sheet](./doctor-secretary-module-relationships.svg).

### Figure 01. Account and profile

![User has zero or one Doctor Secretary profile.](./figures/01-account-profile.png)

This figure shows that one user account can have at most one secretary profile,
while every secretary profile belongs to exactly one account. The profile stores
the employee number, position, name, and contact details shown on the profile
page.

### Figure 02. Doctor assignment

![Doctor is supported by zero or many Doctor Secretaries.](./figures/02-doctor-assignment.png)

This figure shows that a doctor may be supported by many secretary profiles,
while every secretary profile is assigned to exactly one doctor. The assignment
is required by the database and is what scopes every appointment, queue,
document, and billing screen the secretary opens.

### Figure 03. Schedule maintenance

![User creates zero or many Doctor Schedules.](./figures/03-schedule-maintenance.png)

This figure shows that every weekly schedule window records the user account
that created it, and that one account may create many windows. The secretary and
the assigned doctor write to the same windows, so this column tells them apart.

### Figure 04. Appointment review

![User reviews zero or many Appointments.](./figures/04-appointment-review.png)

This figure shows that an appointment may record the user account that approved
or rejected it, and that one account may review many appointments. The column is
optional because same-day by-schedule bookings are confirmed and queued
automatically and never pass through review.

### Figure 05. Walk-in booking

![User books zero or many Appointments.](./figures/05-walk-in-booking.png)

This figure shows that every appointment records the account that entered the
booking, and that one account may book many appointments. For a walk-in the
booking account is the secretary's; for an online booking it is the patient's.

### Figure 06. Queue session control

![User opens zero or many Queue Sessions.](./figures/06-queue-session-control.png)

This figure shows that every queue session records the account that opened it,
and that one account may open many sessions. The session also has a separate,
optional column for the account that closed it, which stays empty when the
system closes the day automatically.

### Figure 07. Check-in issuance

![User issues zero or many Queue Entries.](./figures/07-check-in-issuance.png)

This figure shows that every queue entry records the account that created it,
and that one account may issue many entries. Check-in records arrival and issues
the queue number in one operation, so this column identifies who admitted the
patient to the line.

### Figure 08. Priority claim

![Queue Entry and Priority Request have an optional one-to-one link.](./figures/08-priority-claim.png)

This figure shows that a queue entry may carry one priority claim for that
visit, and that a claim refers to at most one queue entry. The claim holds the
category and its verification status, which is what moves an approved patient up
the by-schedule lane.

### Figure 09. Priority verification

![User verifies zero or many Priority Requests.](./figures/09-priority-verification.png)

This figure shows that a priority claim may record the account that verified it,
and that one account may verify many claims. The column stays empty while the
claim is pending, and the decision is stored with a verification note describing
the evidence checked.

### Figure 10. Request intake review

![Doctor Secretary reviews zero or many Medical Requests.](./figures/10-request-intake-review.png)

This figure shows that a medical request may record the secretary profile that
reviewed it, and that one secretary may review many requests. This is the only
medical request column that points at the secretary profile rather than at a
user account.

### Figure 11. Consultation billing

![Appointment and Payment have an optional one-to-one link.](./figures/11-consultation-billing.png)

This figure shows that an appointment may have one payment record for its
consultation charge. The record begins as a secretary-only draft, becomes
visible to the patient when it is posted, and stores the amount due, method,
posted state, and verification state.

### Figure 12. Document billing

![Medical Request and Payment have an optional one-to-one link.](./figures/12-document-billing.png)

This figure shows that a medical request may have one payment record for its
document charge. The payment has no direct patient foreign key; the patient is
reached through the medical request.

### Figure 13. Charge entry

![User records zero or many Payments.](./figures/13-charge-entry.png)

This figure shows that a payment may record the account that entered the charge,
and that one account may record many payments. The column is optional because a
patient-initiated online payment is created without a staff member recording it.

### Figure 14. Payment verification

![User verifies zero or many Payments.](./figures/14-payment-verification.png)

This figure shows that a payment may record the account that verified it, and
that one account may verify many payments. A fully paid secretary-recorded
payment is verified when it is recorded, while a gateway payment is confirmed by
PayMongo rather than by a person.

### Figure 15. Bill breakdown

![Payment itemizes zero or many Payment Line Items.](./figures/15-bill-breakdown.png)

This figure shows that a payment may carry many line items, while every line
item belongs to exactly one payment. Each item stores its label, amount, and
sort order, which is what the bill-breakdown control and the receipt modal
display.

### Figure 16. Online checkout

![Payment opens zero or many Payment Checkout Sessions.](./figures/16-online-checkout.png)

This figure shows that a payment may open many checkout sessions over time,
while every checkout session belongs to one payment. Each session records the
expected amount, the gateway identifiers, its lifecycle state, and any
reconciliation outcome, so an expired QR code can be replaced without losing the
earlier attempt.

### Figure 17. Bill discounts

![Payment carries zero or many Payment Discounts.](./figures/17-bill-discounts.png)

This figure shows that a payment may carry many discount rows, while every
discount row belongs to one payment. A row stores the discounted amount, the
approving account, and an optional link to the priority claim that justified it.

### Figure 18. Discount source

![Discount Rule supports zero or many Payment Discounts.](./figures/18-discount-source.png)

This figure shows that every discount row names exactly one discount rule, while
one rule may be applied to many payments. The rule holds the code, value type,
value, and whether verification is required; a payment may use each rule at most
once, because the pair is the row's primary key.

## Notes on scope

- Payment verification for gateway payments is not a secretary decision. The
  record stays pending until PayMongo reports a successful transaction, and the
  verification column then reflects that confirmation.
- The walk-in flow does not create patient records. It reuses an existing
  `Patient` row; first-time patients are registered by OPD staff, as shown in
  the [OPD staff ERD](../opd-staff/erd.md).
- The Password and Security module is backed by Clerk. This schema holds no table for
  authenticator enrollment, backup codes, or reverification.

**Schema names:** Prisma `Doctor`, `Patient`, `DoctorSecretary`, `Queue`, and
`PaymentRecord` map to the database tables `DoctorProfile`, `PatientProfile`,
`DoctorSecretaryProfile`, `QueueEntry`, and `Payment`.

Sources: [Prisma schema](../../../server/prisma/schema.prisma) and the
[doctor secretary module description](./modules.md).
