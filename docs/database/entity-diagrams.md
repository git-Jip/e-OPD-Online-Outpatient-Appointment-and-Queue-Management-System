# Entity diagrams

One figure per entity, drawn in the manuscript's format: a rectangle for the
entity and an ellipse for each attribute, joined by plain lines. The figures
cover every table in the current schema, grouped by the area of the system they
belong to.

**How to read these figures**

- The rectangle is the entity; the ellipses around it are its attributes.
- Each figure shows the entity's identifier, the foreign keys that place it in
  the system, and the attributes the OPD screens actually work with. Tables with
  many columns are not drawn in full; the line under each figure names the exact
  columns shown, and [the Prisma schema](../../server/prisma/schema.prisma) is
  the complete list.
- Name parts and address parts are drawn as one attribute, as the proposal
  figures do. The line under the figure lists the separate columns behind them.
- Relationships between entities are not drawn here. They are in the module
  ERDs: [patient](../modules/patient/erd.md), [doctor](../modules/doctor/erd.md),
  [doctor secretary](../modules/doctor-secretary/erd.md),
  [OPD staff](../modules/opd-staff/erd.md), and
  [administrator](../modules/admin/erd.md).
- `UserSession` and `PasswordResetToken` are retained for the isolated legacy
  integration-test path. Clerk owns live sessions and password resets.

## Accounts and access

[View these six figures on one sheet](./entity-diagrams-accounts.png) or
[open the editable vector sheet](./entity-diagrams-accounts.svg).

### Figure 01: Entity Diagram of User

![Attributes of the User entity.](./figures/01-user.png)

This figure illustrates the attributes of the User entity. It stores online
identities and counter-created patient shells, along with the role that governs
local access. A counter-created shell has no sign-in identity until the patient
connects the record to an online account. The account origin records how the
row was created.

**Table `User`** — columns shown: `id`, `roleId`, `email`, `status`,
`accountOrigin`, `termsVersion`, `lastLoginAt`, `createdAt`.

### Figure 02: Entity Diagram of Role

![Attributes of the Role entity.](./figures/02-role.png)

This figure illustrates the attributes of the Role entity. It represents the
five system roles, Patient, Doctor, Doctor Secretary, OPD Staff, and
Administrator, each identified by a role code that the application checks.

**Table `Role`** — columns shown: `id`, `code`, `name`, `description`,
`isActive`, `createdAt`.

### Figure 03: Entity Diagram of Permission

![Attributes of the Permission entity.](./figures/03-permission.png)

This figure illustrates the attributes of the Permission entity. It represents
one privilege in the administrator's privilege matrix, such as OPD operations or
backup management, and the permission code is what the application tests before
allowing an action.

**Table `Permission`** — columns shown: `id`, `code`, `name`, `description`,
`createdAt`, `updatedAt`.

### Figure 04: Entity Diagram of Role Permission

![Attributes of the Role Permission entity.](./figures/04-role-permission.png)

This figure illustrates the attributes of the Role Permission entity. It is the
row written when a role is granted a privilege, and it records which
administrator granted it and when. The role and permission pair is the row's own
identifier, so a role holds each privilege at most once.

**Table `RolePermission`** — columns shown: `roleId`, `permissionId`,
`grantedById`, `grantedAt`.

### Figure 05: Entity Diagram of User Session

![Attributes of the User Session entity.](./figures/05-user-session.png)

This figure illustrates the attributes of the legacy User Session entity. It
stores a hashed refresh token for the isolated integration-test path. Live
Clerk sessions are managed by Clerk rather than this table.

**Table `UserSession`** — columns shown: `id`, `userId`, `refreshTokenHash`,
`ipAddress`, `expiresAt`, `revokedAt`.

### Figure 06: Entity Diagram of Password Reset Token

![Attributes of the Password Reset Token entity.](./figures/06-password-reset-token.png)

This figure illustrates the attributes of the legacy Password Reset Token
entity. It stores single-use reset tokens for the isolated integration-test
path. Clerk handles live password resets.

**Table `PasswordResetToken`** — columns shown: `id`, `userId`, `tokenHash`,
`expiresAt`, `usedAt`, `createdAt`.

## Role profiles

[View these five figures on one sheet](./entity-diagrams-profiles.png) or
[open the editable vector sheet](./entity-diagrams-profiles.svg).

### Figure 07: Entity Diagram of Patient

![Attributes of the Patient entity.](./figures/07-patient.png)

This figure illustrates the attributes of the Patient entity. It represents the
hospital record of one patient, including the identity and contact details used
for booking, the hospital patient number for an existing hospital patient, and
the declared priority category.

**Table `Patient` → `PatientProfile`** — columns shown: `id`, `userId`,
`firstName`, `middleName`, `lastName`, `suffix`, `contactNumber`, `dateOfBirth`,
`addressLine`, `city`, `province`, `postalCode`, `hospitalPatientNumber`,
`priorityCategory`.

### Figure 08: Entity Diagram of Doctor

![Attributes of the Doctor entity.](./figures/08-doctor.png)

This figure illustrates the attributes of the Doctor entity. It represents the
professional record patients see in the doctor directory, including the license
number, specialization, department, and room, and whether the doctor is
currently accepting bookings.

**Table `Doctor` → `DoctorProfile`** — columns shown: `id`, `userId`,
`firstName`, `middleName`, `lastName`, `suffix`, `licenseNumber`,
`specialization`, `department`, `roomNumber`, `isAcceptingAppointments`.

### Figure 09: Entity Diagram of Doctor Secretary

![Attributes of the Doctor Secretary entity.](./figures/09-doctor-secretary.png)

This figure illustrates the attributes of the Doctor Secretary entity. It
represents a secretary's personnel record, and its assigned doctor is what
limits every appointment, queue, document, and billing screen the secretary
opens to one doctor.

**Table `DoctorSecretary` → `DoctorSecretaryProfile`** — columns shown: `id`,
`userId`, `assignedDoctorId`, `employeeNumber`, `firstName`, `middleName`,
`lastName`, `suffix`, `contactNumber`, `position`, `isActive`.

### Figure 10: Entity Diagram of OPD Staff

![Attributes of the OPD Staff entity.](./figures/10-opd-staff.png)

This figure illustrates the attributes of the OPD Staff entity. It represents a
counter staff member's personnel record. Unlike a secretary, it names no
assigned doctor, because OPD staff work across all OPD doctors.

**Table `OPDStaff` → `StaffProfile`** — columns shown: `id`, `userId`,
`employeeNumber`, `firstName`, `middleName`, `lastName`, `suffix`,
`contactNumber`, `position`, `isActive`.

### Figure 11: Entity Diagram of Administrator

![Attributes of the Administrator entity.](./figures/11-administrator.png)

This figure illustrates the attributes of the Administrator entity. It
represents a system administrator's personnel record, used for the governance
screens for accounts, privileges, pricing, audit, archives, and backups.

**Table `Administrator`** — columns shown: `id`, `userId`, `employeeNumber`,
`firstName`, `middleName`, `lastName`, `suffix`, `contactNumber`, `position`,
`isActive`.

## Schedules, visits, and queue

[View these seven figures on one sheet](./entity-diagrams-visits.png) or
[open the editable vector sheet](./entity-diagrams-visits.svg).

### Figure 12: Entity Diagram of Doctor Schedule

![Attributes of the Doctor Schedule entity.](./figures/12-doctor-schedule.png)

This figure illustrates the attributes of the Doctor Schedule entity. It
represents one weekly clinic window for a doctor, with its day, time range, and
effective coverage. The booking method decides whether that window accepts
same-day schedule patients, by-appointment requests, or both, and the booking
opening time decides when patients may start booking it.

**Table `DoctorSchedule`** — columns shown: `id`, `doctorId`, `dayOfWeek`,
`startTime`, `endTime`, `bookingMethod`, `patientBookingOpensAt`,
`effectiveFrom`.

### Figure 13: Entity Diagram of Schedule Exception

![Attributes of the Schedule Exception entity.](./figures/13-schedule-exception.png)

This figure illustrates the attributes of the Schedule Exception entity. It
represents a dated departure from the weekly pattern for one doctor, with its
type, an optional replacement time range, and the reason.

**Table `ScheduleException`** — columns shown: `id`, `doctorId`,
`exceptionDate`, `type`, `startTime`, `endTime`, `reason`.

### Figure 14: Entity Diagram of Appointment

![Attributes of the Appointment entity.](./figures/14-appointment.png)

This figure illustrates the attributes of the Appointment entity. It represents
one OPD visit for one patient with one doctor, optionally tied to the schedule
window it was booked from, and it carries the visit's status from pending
through completed. The diagnosis the doctor records during the consultation is
stored here, on the visit itself.

**Table `Appointment`** — columns shown: `id`, `patientId`, `doctorId`,
`scheduleId`, `appointmentDate`, `startTime`, `endTime`, `status`, `diagnosis`.

### Figure 15: Entity Diagram of Queue Session

![Attributes of the Queue Session entity.](./figures/15-queue-session.png)

This figure illustrates the attributes of the Queue Session entity. It
represents one doctor's queue for one clinic date and holds the counters the
queue board runs on: the last number issued and the number being served.

**Table `QueueSession`** — columns shown: `id`, `doctorId`, `queueDate`,
`status`, `lastIssuedNumber`, `currentlyServingNumber`.

### Figure 16: Entity Diagram of Queue Entry

![Attributes of the Queue Entry entity.](./figures/16-queue-entry.png)

This figure illustrates the attributes of the Queue Entry entity. It represents
one patient's place in a doctor's queue for the day, with the issued number, the
queue status, and the times the patient checked in and finished. It links to the
appointment when the visit came from one.

**Table `Queue` → `QueueEntry`** — columns shown: `id`, `queueSessionId`,
`appointmentId`, `patientId`, `queueNumber`, `status`, `checkedInAt`,
`completedAt`.

### Figure 17: Entity Diagram of Priority Request

![Attributes of the Priority Request entity.](./figures/17-priority-request.png)

This figure illustrates the attributes of the Priority Request entity. It
represents a senior citizen, person with disability, or pregnancy claim for one
visit, and it stays pending until the assigned doctor's secretary checks the
patient's physical evidence and records the decision with a note.

**Table `PriorityRequest`** — columns shown: `id`, `patientId`, `queueEntryId`,
`category`, `status`, `verifiedById`, `verificationNote`.

### Figure 18: Entity Diagram of Patient Record Claim

![Attributes of the Patient Record Claim entity.](./figures/18-patient-record-claim.png)

This figure illustrates the attributes of the Patient Record Claim entity. It
represents one person's request to take over a hospital record created for them
at the OPD counter. The submitted details are frozen at the moment the request
was sent, so staff compare the request against the patient's physical
identification rather than against a profile the claimant can still edit.

**Table `PatientRecordClaim`** — columns shown: `id`, `claimantUserId`,
`targetPatientId`, `status`, `matchReason`, `submittedFullName`,
`submittedContactNumber`, `submittedDateOfBirth`, `reviewedById`, `reviewedAt`.

## Documents and notifications

[View these two figures on one sheet](./entity-diagrams-documents.png) or
[open the editable vector sheet](./entity-diagrams-documents.svg).

### Figure 19: Entity Diagram of Medical Request

![Attributes of the Medical Request entity.](./figures/19-medical-request.png)

This figure illustrates the attributes of the Medical Request entity. It
represents a patient's request for a medical document, such as a certificate or
abstract, optionally tied to the appointment it refers to. The request carries
its own status from pending through released, and the prepared document's file
details once the doctor uploads it.

**Table `MedicalRequest`** — columns shown: `id`, `patientId`, `appointmentId`,
`requestType`, `status`, `purpose`, `preferredDate`, `documentFileName`.

### Figure 20: Entity Diagram of Notification

![Attributes of the Notification entity.](./figures/20-notification.png)

This figure illustrates the attributes of the Notification entity. It represents
one message addressed to one account, sent in-app or by SMS, with its delivery
status and the time the recipient read it.

**Table `Notification`** — columns shown: `id`, `userId`, `type`, `channel`,
`status`, `title`, `message`, `readAt`.

## Billing

[View these six figures on one sheet](./entity-diagrams-billing.png) or
[open the editable vector sheet](./entity-diagrams-billing.svg).

### Figure 21: Entity Diagram of Payment

![Attributes of the Payment entity.](./figures/21-payment.png)

This figure illustrates the attributes of the Payment entity. It represents one
bill, raised either for a completed consultation or for a medical document
request, and it holds the amount due, the amount paid, the method, and the
payment status. The posted state is what makes a secretary's draft bill visible
to the patient.

**Table `PaymentRecord` → `Payment`** — columns shown: `id`, `appointmentId`,
`medicalRequestId`, `amountDue`, `amountPaid`, `method`, `status`, `isPosted`.

### Figure 22: Entity Diagram of Payment Line Item

![Attributes of the Payment Line Item entity.](./figures/22-payment-line-item.png)

This figure illustrates the attributes of the Payment Line Item entity. It
represents one charge line on a bill, with its label, amount, and position in
the printed breakdown.

**Table `PaymentLineItem`** — columns shown: `id`, `paymentId`, `label`,
`amount`, `sortOrder`, `createdAt`.

### Figure 23: Entity Diagram of Payment Discount

![Attributes of the Payment Discount entity.](./figures/23-payment-discount.png)

This figure illustrates the attributes of the Payment Discount entity. It
represents one discount applied to one bill, with the amount deducted and the
account that approved it. It may point to the verified priority claim that
justified the discount.

**Table `PaymentDiscount`** — columns shown: `paymentId`, `discountRuleId`,
`priorityRequestId`, `amount`, `approvedById`, `approvedAt`.

### Figure 24: Entity Diagram of Discount Rule

![Attributes of the Discount Rule entity.](./figures/24-discount-rule.png)

This figure illustrates the attributes of the Discount Rule entity. It
represents a reusable discount, expressed either as a percentage or as a fixed
amount, and records whether it may be applied only after verification.

**Table `DiscountRule`** — columns shown: `id`, `code`, `name`, `valueType`,
`value`, `requiresVerification`, `isActive`.

### Figure 25: Entity Diagram of Service Price Rule

![Attributes of the Service Price Rule entity.](./figures/25-service-price-rule.png)

This figure illustrates the attributes of the Service Price Rule entity. It
represents one centrally maintained OPD service price, such as the consultation
fee or a medical certificate fee, which the billing screens read when a bill is
raised.

**Table `ServicePriceRule`** — columns shown: `id`, `code`, `name`, `amount`,
`isActive`, `createdById`, `updatedById`.

### Figure 26: Entity Diagram of Payment Checkout Session

![Attributes of the Payment Checkout Session entity.](./figures/26-payment-checkout-session.png)

This figure illustrates the attributes of the Payment Checkout Session entity.
It represents one online payment attempt for a bill, holding the amount the
gateway was asked for, the gateway's own identifiers, the lifecycle state of the
attempt, and what was actually paid. Keeping attempts separate from the bill
lets an expired QR code be replaced without losing the earlier attempt.

**Table `PaymentCheckoutSession`** — columns shown: `id`, `paymentId`,
`expectedAmountCentavos`, `gatewaySessionId`, `lifecycle`,
`paidAmountCentavos`, `paidAt`.

## System records

[View these seven figures on one sheet](./entity-diagrams-system.png) or
[open the editable vector sheet](./entity-diagrams-system.svg).

### Figure 27: Entity Diagram of Report

![Attributes of the Report entity.](./figures/27-report.png)

This figure illustrates the attributes of the Report entity. It represents one
generated OPD report, with the filters it was run with, its generation status,
and the file produced for download.

**Table `Report` → `ReportExport`** — columns shown: `id`, `type`, `format`,
`status`, `filters`, `fileName`, `generatedById`, `generatedAt`.

### Figure 28: Entity Diagram of Audit Trail

![Attributes of the Audit Trail entity.](./figures/28-audit-trail.png)

This figure illustrates the attributes of the Audit Trail entity. It represents
one traceable action: who performed it, what was done, which record was
affected, and the stored before-and-after values. The actor is optional so that
system-generated entries can be recorded without an account.

**Table `AuditTrail` → `AuditLog`** — columns shown: `id`, `actorUserId`,
`action`, `entityType`, `entityId`, `oldValues`, `newValues`, `createdAt`.

### Figure 29: Entity Diagram of Archive Record

![Attributes of the Archive Record entity.](./figures/29-archive-record.png)

This figure illustrates the attributes of the Archive Record entity. It
represents an archived record together with a snapshot of its values and the
reason given, and it records who archived it and, if it was brought back, who
restored it and when.

**Table `Archive` → `ArchiveRecord`** — columns shown: `id`, `entityType`,
`entityId`, `snapshot`, `reason`, `archivedById`, `restoredById`, `restoredAt`.

### Figure 30: Entity Diagram of Backup Record

![Attributes of the Backup Record entity.](./figures/30-backup-record.png)

This figure illustrates the attributes of the Backup Record entity. It
represents one database backup, with its file name, size, and checksum, its
status, and the accounts that created and later restored it.

**Table `BackupRecord`** — columns shown: `id`, `fileName`, `fileSize`,
`checksum`, `status`, `createdById`, `restoredById`, `completedAt`.

### Figure 31: Entity Diagram of System Config

![Attributes of the System Config entity.](./figures/31-system-config.png)

This figure illustrates the attributes of the System Config entity. It
represents one stored application setting as a key and a JSON value, with a flag
for whether the setting may be read publicly.

**Table `SystemConfig`** — columns shown: `id`, `key`, `value`, `description`,
`isPublic`, `updatedById`.

### Figure 32: Entity Diagram of FAQ

![Attributes of the FAQ entity.](./figures/32-faq.png)

This figure illustrates the attributes of the FAQ entity. It represents one
published question and answer, with its category and the order it appears in.

**Table `Faq`** — columns shown: `id`, `question`, `answer`, `category`,
`isPublished`, `displayOrder`.

### Figure 33: Entity Diagram of Sync Operation

![Attributes of the Sync Operation entity.](./figures/33-sync-operation.png)

This figure illustrates the attributes of the Sync Operation entity. It
represents one operation submitted by a client device for later synchronization,
identified by the client's own operation identifier so the same operation is not
applied twice.

**Table `SyncOperation`** — columns shown: `id`, `clientOperationId`, `userId`,
`deviceId`, `entityType`, `operation`, `status`.

## Patient account connection

### Figure 34: Entity Diagram of Patient Account Pairing

![Attributes of the Patient Account Pairing entity.](./figures/34-patient-account-pairing.png)

This figure illustrates the counter-code handoff. The row binds a hashed,
single-use code to one counter record and the staff member who issued it. It
records the receiving account and Clerk session when the patient redeems the
code. The appointment and automatic-window columns distinguish the new-record
same-encounter path from an older-record connection that requires staff checks.

**Table `PatientAccountPairing`** — columns shown: `id`, `codeHash`,
`targetPatientId`, `initiatedByUserId`, `claimantUserId`,
`registrationAppointmentId`, `automaticUntil`, `expiresAt`, `consumedAt`,
`cancelledAt`.

Sources: [Prisma schema](../../server/prisma/schema.prisma) and the module
descriptions under [docs/modules](../modules).
