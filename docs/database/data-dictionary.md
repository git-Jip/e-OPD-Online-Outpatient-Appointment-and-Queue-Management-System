# Data dictionary

One table per stored table in the current schema, in the manuscript's format: the
table name, what it stores, its contents expression, and a row for every column
with its data type and description.

**Notes on the data types**

- The database is PostgreSQL, so the types below are the PostgreSQL types the
  schema declares (`uuid`, `varchar(n)`, `date`, `timestamp`, `numeric(10, 2)`,
  `jsonb`, `boolean`, `integer`, `bigint`), not MySQL types.
- An `enum` type lists the fixed set of values the column accepts; the values
  themselves are in [the Prisma schema](../../server/prisma/schema.prisma).
- **Null** says whether the column may be empty. A column marked No is required
  by the database.
- Several Prisma model names differ from the table name in the database; each
  entry below gives the table name as it exists in PostgreSQL.
- `UserSession` and `PasswordResetToken` remain in the schema for the isolated
  legacy integration-test path. Clerk owns live sessions and password resets.
- The matching entity diagrams are in [entity-diagrams.md](./entity-diagrams.md).

## Accounts and access

### Table 1: Data Dictionary for User

| | |
| --- | --- |
| **Name:** | `User` |
| **Description:** | This table stores each online identity or counter-created patient shell and the role that governs its local access. |
| **Contents:** | User = (id + roleId + email + passwordHash + firebaseUid + status + isDemo + accountOrigin + claimedAt + emailVerifiedAt + termsAcceptedAt + termsVersion + lastLoginAt + deletedAt + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the account (Primary Key) |
| roleId | uuid | No | Reference to the assigned role (Foreign Key) |
| email | varchar(255) | No | Unique sign-in email for an online identity, or an internal placeholder for a counter-created patient shell |
| passwordHash | varchar(255) | Yes | Hashed password for legacy local sign-in |
| firebaseUid | varchar(128) | Yes | Clerk user identifier for an online identity (unique; legacy column name) |
| status | enum UserStatus | No | Account status: active, inactive, suspended or archived |
| isDemo | boolean | No | Whether the account is a demonstration account |
| accountOrigin | enum AccountOrigin | No | Whether the account was self-created or created at the OPD counter |
| claimedAt | timestamp | Yes | Date and time a counter-created account was claimed |
| emailVerifiedAt | timestamp | Yes | Date and time the email address was verified |
| termsAcceptedAt | timestamp | No | Date and time the terms were accepted |
| termsVersion | varchar(30) | No | Version of the terms the user accepted |
| lastLoginAt | timestamp | Yes | Date and time of the last successful sign-in |
| deletedAt | timestamp | Yes | Date and time the account was marked deleted |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores the account layer of the system. Every patient and personnel member has a row here, but a counter-created patient shell has no sign-in identity until the record is connected. The role reference controls local access. The table also records origin, email verification, and last sign-in when applicable.

### Table 2: Data Dictionary for Role

| | |
| --- | --- |
| **Name:** | `Role` |
| **Description:** | This table stores the system roles that group users and carry the privileges granted to them. |
| **Contents:** | Role = (id + code + name + description + isActive + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the role (Primary Key) |
| code | enum RoleCode | No | Role code used by the application (unique) |
| name | varchar(100) | No | Display name of the role |
| description | varchar(500) | Yes | Short description of the role |
| isActive | boolean | No | Whether the role is available for assignment |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores the five roles used by the system: Patient, Doctor, Doctor Secretary, OPD Staff, and Administrator. The role code is what the application checks when it decides which workspace to open, and privileges are attached to the role rather than to individual accounts.

### Table 3: Data Dictionary for Permission

| | |
| --- | --- |
| **Name:** | `Permission` |
| **Description:** | This table stores the privileges that can be granted to a role through the administrator's privilege matrix. |
| **Contents:** | Permission = (id + code + name + description + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the privilege (Primary Key) |
| code | varchar(100) | No | Privilege code tested by the application (unique) |
| name | varchar(150) | No | Display name of the privilege |
| description | varchar(500) | Yes | Short description of what the privilege allows |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores one row for each privilege in the system, such as OPD operations or backup management. The privilege code is tested by the application before a protected action is allowed, and the name and description are what the administrator reads in the privilege matrix.

### Table 4: Data Dictionary for Role Privilege Grant

| | |
| --- | --- |
| **Name:** | `RolePermission` |
| **Description:** | This table stores which privileges each role holds, together with the administrator who granted them. |
| **Contents:** | RolePermission = (roleId + permissionId + grantedById + grantedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| roleId | uuid | No | Reference to the role (Primary Key, Foreign Key) |
| permissionId | uuid | No | Reference to the privilege (Primary Key, Foreign Key) |
| grantedById | uuid | Yes | Reference to the account that granted the privilege (Foreign Key) |
| grantedAt | timestamp | No | Date and time the privilege was granted |

This table joins roles to privileges. The role and privilege pair is the primary key, so a role holds each privilege at most once, and saving the privilege matrix writes or removes rows here. The granting account is recorded for traceability and is empty for rows created by the project's own seeding.

### Table 5: Data Dictionary for User Session

| | |
| --- | --- |
| **Name:** | `UserSession` |
| **Description:** | This legacy table stores hashed refresh tokens for the isolated integration-test authentication path. Clerk manages live sessions. |
| **Contents:** | UserSession = (id + userId + refreshTokenHash + ipAddress + userAgent + expiresAt + revokedAt + createdAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the session (Primary Key) |
| userId | uuid | No | Reference to the signed-in account (Foreign Key) |
| refreshTokenHash | varchar(255) | No | Hashed refresh token for the session (unique) |
| ipAddress | varchar(45) | Yes | IP address recorded at sign-in |
| userAgent | varchar(500) | Yes | Browser or device agent recorded at sign-in |
| expiresAt | timestamp | No | Date and time the session expires |
| revokedAt | timestamp | Yes | Date and time the session was revoked |
| createdAt | timestamp | No | Date and time the record was created |

This table supports the isolated legacy test path only. It is not the store of live Clerk sessions, which are managed by Clerk.

### Table 6: Data Dictionary for Password Reset Token

| | |
| --- | --- |
| **Name:** | `PasswordResetToken` |
| **Description:** | This legacy table stores single-use reset tokens for the isolated integration-test path. Clerk manages live password resets. |
| **Contents:** | PasswordResetToken = (id + userId + tokenHash + expiresAt + usedAt + createdAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the token (Primary Key) |
| userId | uuid | No | Reference to the account the token was issued for (Foreign Key) |
| tokenHash | varchar(255) | No | Hashed reset token (unique) |
| expiresAt | timestamp | No | Date and time the token expires |
| usedAt | timestamp | Yes | Date and time the token was used |
| createdAt | timestamp | No | Date and time the record was created |

This table remains for the isolated legacy test path. Live password-reset codes and state are managed by Clerk.

## Role profiles

### Table 7: Data Dictionary for Patient

| | |
| --- | --- |
| **Name:** | `PatientProfile` (Prisma model `Patient`) |
| **Description:** | This table stores the hospital record of a patient, including identity, contact, address, hospital history, and declared priority lane. |
| **Contents:** | PatientProfile = (id + userId + firstName + middleName + lastName + suffix + contactNumber + contactNumberNormalized + gender + addressLine + city + province + postalCode + dateOfBirth + isExistingHospitalPatient + hospitalPatientNumber + lastHospitalVisitDate + previousHospitalDoctor + priorityCategory + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the patient record (Primary Key) |
| userId | uuid | No | Reference to the linked user account (Foreign Key, unique) |
| firstName | varchar(100) | No | Patient first name |
| middleName | varchar(100) | Yes | Patient middle name |
| lastName | varchar(100) | No | Patient last name |
| suffix | varchar(20) | Yes | Name suffix such as Jr or III |
| contactNumber | varchar(30) | No | Patient contact number as entered |
| contactNumberNormalized | varchar(10) | Yes | Last ten digits of the contact number, used for matching |
| gender | varchar(30) | Yes | Patient gender when provided |
| addressLine | varchar(255) | No | Street address of the patient |
| city | varchar(100) | Yes | City of the patient address |
| province | varchar(100) | Yes | Province of the patient address |
| postalCode | varchar(20) | Yes | Postal code of the patient address |
| dateOfBirth | date | No | Patient date of birth |
| isExistingHospitalPatient | boolean | No | Prior hospital attendance reported at registration; automatically true after a completed consultation |
| hospitalPatientNumber | varchar(50) | Yes | Hospital patient number for an existing patient |
| lastHospitalVisitDate | date | Yes | Most recent completed visit date once consultation history exists; prior reported visit date before then |
| previousHospitalDoctor | varchar(350) | Yes | Full name of the doctor for that completed visit, including middle name and suffix; prior reported doctor before then |
| priorityCategory | enum PriorityCategory | Yes | Declared priority lane: senior citizen, person with disability or pregnancy |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores records of patients served by the outpatient department, whether they registered online or were registered at the OPD counter. It holds the identity and contact details used for booking and queueing, the hospital patient number for an existing hospital patient, and the priority lane the patient declared. It supports patient identification, appointment booking, queue entry, and document requests within the system.

### Table 8: Data Dictionary for Doctor

| | |
| --- | --- |
| **Name:** | `DoctorProfile` (Prisma model `Doctor`) |
| **Description:** | This table stores the professional record of a doctor, used by the doctor directory and by every clinic workflow. |
| **Contents:** | DoctorProfile = (id + userId + firstName + middleName + lastName + suffix + contactNumber + licenseNumber + specialization + department + roomNumber + secretaryName + secretaryContactNumber + bio + isAcceptingAppointments + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the doctor record (Primary Key) |
| userId | uuid | No | Reference to the linked user account (Foreign Key, unique) |
| firstName | varchar(100) | No | Doctor first name |
| middleName | varchar(100) | Yes | Doctor middle name |
| lastName | varchar(100) | No | Doctor last name |
| suffix | varchar(20) | Yes | Name suffix such as Jr or III |
| contactNumber | varchar(30) | No | Doctor contact number (unique) |
| licenseNumber | varchar(100) | No | Professional license number (unique) |
| specialization | varchar(150) | No | Medical field of the doctor |
| department | varchar(150) | No | Hospital department of the doctor |
| roomNumber | varchar(50) | Yes | Clinic room assignment |
| secretaryName | varchar(150) | Yes | Contact name of the doctor's secretary |
| secretaryContactNumber | varchar(30) | Yes | Contact number of the doctor's secretary |
| bio | varchar(1000) | Yes | Professional biography shown to patients |
| isAcceptingAppointments | boolean | No | Whether the doctor appears in the booking directory |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores records of doctors who hold outpatient clinics. It holds the professional details patients see before booking, such as license number, specialization, department, and room, together with the flag that decides whether the doctor appears in the booking directory at all.

### Table 9: Data Dictionary for Doctor Secretary

| | |
| --- | --- |
| **Name:** | `DoctorSecretaryProfile` (Prisma model `DoctorSecretary`) |
| **Description:** | This table stores doctor secretary personnel records and the doctor each secretary is assigned to. |
| **Contents:** | DoctorSecretaryProfile = (id + userId + assignedDoctorId + employeeNumber + firstName + middleName + lastName + suffix + contactNumber + position + isActive + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the secretary record (Primary Key) |
| userId | uuid | No | Reference to the linked user account (Foreign Key, unique) |
| assignedDoctorId | uuid | No | Reference to the doctor supported by this secretary (Foreign Key) |
| employeeNumber | varchar(50) | No | Hospital employee number (unique) |
| firstName | varchar(100) | No | Secretary first name |
| middleName | varchar(100) | Yes | Secretary middle name |
| lastName | varchar(100) | No | Secretary last name |
| suffix | varchar(20) | Yes | Name suffix such as Jr or III |
| contactNumber | varchar(30) | No | Secretary contact number (unique) |
| position | varchar(100) | No | Position title of the secretary |
| isActive | boolean | No | Whether the secretary record is active |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores records of doctor secretaries who manage one doctor's clinic. The assigned doctor reference is the key column: it limits every appointment, queue, medical request, and billing screen the secretary opens to that doctor's records.

### Table 10: Data Dictionary for OPD Staff

| | |
| --- | --- |
| **Name:** | `StaffProfile` (Prisma model `OPDStaff`) |
| **Description:** | This table stores OPD staff information used for operational management of patient registration, appointments, queue, payments, and reports. |
| **Contents:** | StaffProfile = (id + userId + employeeNumber + firstName + middleName + lastName + suffix + contactNumber + position + isActive + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for OPD staff (Primary Key) |
| userId | uuid | No | Reference to linked user account (Foreign Key, unique) |
| employeeNumber | varchar(50) | No | Hospital employee number (unique) |
| firstName | varchar(100) | No | Staff first name |
| middleName | varchar(100) | Yes | Staff middle name |
| lastName | varchar(100) | No | Staff last name |
| suffix | varchar(20) | Yes | Name suffix such as Jr or III |
| contactNumber | varchar(30) | No | Staff contact number (unique) |
| position | varchar(100) | No | Position title of the staff member |
| isActive | boolean | No | Whether the staff record is active |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores records of OPD staff responsible for handling outpatient operational tasks. These tasks include counter registration, appointment processing, patient check-in, payment monitoring, record link verification, and report generation. Unlike a secretary record, it names no assigned doctor, because OPD staff work across all OPD doctors.

### Table 11: Data Dictionary for Administrator

| | |
| --- | --- |
| **Name:** | `Administrator` |
| **Description:** | This table stores administrator personnel records used for system governance. |
| **Contents:** | Administrator = (id + userId + employeeNumber + firstName + middleName + lastName + suffix + contactNumber + position + isActive + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the administrator record (Primary Key) |
| userId | uuid | No | Reference to the linked user account (Foreign Key, unique) |
| employeeNumber | varchar(50) | No | Hospital employee number (unique) |
| firstName | varchar(100) | No | Administrator first name |
| middleName | varchar(100) | Yes | Administrator middle name |
| lastName | varchar(100) | No | Administrator last name |
| suffix | varchar(20) | Yes | Name suffix such as Jr or III |
| contactNumber | varchar(30) | No | Administrator contact number (unique) |
| position | varchar(100) | No | Position title of the administrator |
| isActive | boolean | No | Whether the administrator record is active |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores records of system administrators. The account linked to this record reaches the governance screens for user accounts, role privileges, service pricing, the audit trail, archives, and database backups.

## Schedules, visits, and queue

### Table 12: Data Dictionary for Doctor Schedule

| | |
| --- | --- |
| **Name:** | `DoctorSchedule` |
| **Description:** | This table stores the weekly clinic windows that decide when a doctor can be booked and by which method. |
| **Contents:** | DoctorSchedule = (id + doctorId + dayOfWeek + startTime + endTime + patientBookingOpensAt + bookingMethod + slotDurationMinutes + maxPatients + effectiveFrom + effectiveUntil + isActive + createdById + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the schedule window (Primary Key) |
| doctorId | uuid | No | Reference to the doctor who owns the window (Foreign Key) |
| dayOfWeek | enum DayOfWeek | No | Clinic day of the week |
| startTime | varchar(5) | No | Clinic start time in 24-hour form |
| endTime | varchar(5) | No | Clinic end time in 24-hour form |
| patientBookingOpensAt | varchar(5) | No | Time of day patient booking opens for this window |
| bookingMethod | enum ScheduleBookingMethod | No | Accepted booking method: by schedule, by appointment or both |
| slotDurationMinutes | integer | No | Length of one booking slot in minutes |
| maxPatients | integer | No | Maximum patients allowed per slot |
| effectiveFrom | date | No | First date the window applies |
| effectiveUntil | date | Yes | Last date the window applies |
| isActive | boolean | No | Whether the window is active for online booking |
| createdById | uuid | No | Reference to the account that created the window (Foreign Key) |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores one row for each weekly clinic window a doctor keeps. The booking method on the window alone decides whether that day accepts same-day schedule patients, by-appointment requests, or both, and the booking opening time decides when patients may start booking it. Effective dates bound the period in which the window applies.

### Table 13: Data Dictionary for Schedule Exception

| | |
| --- | --- |
| **Name:** | `ScheduleException` |
| **Description:** | This table stores dated departures from a doctor's weekly clinic pattern. |
| **Contents:** | ScheduleException = (id + doctorId + exceptionDate + type + startTime + endTime + reason + createdById + createdAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the exception (Primary Key) |
| doctorId | uuid | No | Reference to the affected doctor (Foreign Key) |
| exceptionDate | date | No | Date the exception applies to |
| type | enum ScheduleExceptionType | No | Type of exception recorded for the date |
| startTime | varchar(5) | Yes | Replacement start time when applicable |
| endTime | varchar(5) | Yes | Replacement end time when applicable |
| reason | varchar(500) | Yes | Reason for the exception |
| createdById | uuid | No | Reference to the account that recorded the exception (Foreign Key) |
| createdAt | timestamp | No | Date and time the record was created |

This table stores exceptions to the weekly schedule for a single date, such as a cancelled clinic or a changed time range. Each row records the reason so staff and patients can be told why the usual window does not apply.

### Table 14: Data Dictionary for Appointment

| | |
| --- | --- |
| **Name:** | `Appointment` |
| **Description:** | This table stores outpatient visits, from booking through review, check-in, consultation, and closure. |
| **Contents:** | Appointment = (id + patientId + doctorId + scheduleId + appointmentDate + startTime + endTime + reasonForVisit + diagnosis + source + bookingPath + status + bookedById + reviewedById + cancelledById + cancellationReason + rejectionReason + cancelledAt + reviewedAt + confirmedAt + checkedInAt + completedAt + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the appointment (Primary Key) |
| patientId | uuid | No | Reference to the patient (Foreign Key) |
| doctorId | uuid | No | Reference to the assigned doctor (Foreign Key) |
| scheduleId | uuid | Yes | Reference to the schedule window booked from (Foreign Key) |
| appointmentDate | date | No | Date of the visit |
| startTime | varchar(5) | No | Reserved start time in 24-hour form |
| endTime | varchar(5) | No | Reserved end time in 24-hour form |
| reasonForVisit | varchar(500) | Yes | Checkup concern submitted by the patient |
| diagnosis | varchar(1000) | Yes | Diagnosis recorded by the doctor during the consultation |
| source | enum AppointmentSource | No | Where the booking came from |
| bookingPath | enum AppointmentBookingPath | No | Whether the visit is by appointment or by schedule |
| status | enum AppointmentStatus | No | Current appointment status |
| bookedById | uuid | No | Reference to the account that entered the booking (Foreign Key) |
| reviewedById | uuid | Yes | Reference to the account that approved or rejected the request (Foreign Key) |
| cancelledById | uuid | Yes | Reference to the account that cancelled the visit (Foreign Key) |
| cancellationReason | varchar(500) | Yes | Reason given for cancellation |
| rejectionReason | varchar(500) | Yes | Reason given for rejecting the request |
| cancelledAt | timestamp | Yes | Date and time the visit was cancelled |
| reviewedAt | timestamp | Yes | Date and time the request was reviewed |
| confirmedAt | timestamp | Yes | Date and time the visit was confirmed |
| checkedInAt | timestamp | Yes | Date and time arrival was recorded |
| completedAt | timestamp | Yes | Date and time the consultation was completed |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores one row for each outpatient visit between a patient and a doctor. It records how the visit was booked, the reserved date and time, the patient's checkup concern, and the status the visit has reached. The diagnosis the doctor records during the consultation is stored here as well, together with the accounts that booked, reviewed, or cancelled the visit.

### Table 15: Data Dictionary for Queue Session

| | |
| --- | --- |
| **Name:** | `QueueSession` |
| **Description:** | This table stores one doctor's queue for one clinic date, with the counters the queue board runs on. |
| **Contents:** | QueueSession = (id + doctorId + queueDate + status + lastIssuedNumber + currentlyServingNumber + openedById + closedById + openedAt + closedAt + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the queue session (Primary Key) |
| doctorId | uuid | No | Reference to the doctor whose queue this is (Foreign Key) |
| queueDate | date | No | Clinic date covered by the session |
| status | enum QueueSessionStatus | No | Session status: open, paused or closed |
| lastIssuedNumber | integer | No | Last queue number issued in the session |
| currentlyServingNumber | integer | Yes | Queue number currently being served |
| openedById | uuid | No | Reference to the account that opened the session (Foreign Key) |
| closedById | uuid | Yes | Reference to the account that closed the session (Foreign Key) |
| openedAt | timestamp | No | Date and time the session was opened |
| closedAt | timestamp | Yes | Date and time the session was closed |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores the daily queue for a doctor. Only one session may exist per doctor and date. It holds the last number issued, so numbers increase without collision, and the number currently being served, which the queue board and the patient's live view both read.

### Table 16: Data Dictionary for Queue Entry

| | |
| --- | --- |
| **Name:** | `QueueEntry` (Prisma model `Queue`) |
| **Description:** | This table stores a patient's place in a doctor's queue for the day, with the issued number and the times the visit moved. |
| **Contents:** | QueueEntry = (id + queueSessionId + appointmentId + patientId + queueNumber + status + createdById + checkedInAt + calledAt + serviceStartedAt + completedAt + skippedAt + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the queue entry (Primary Key) |
| queueSessionId | uuid | No | Reference to the queue session (Foreign Key) |
| appointmentId | uuid | Yes | Reference to the linked appointment (Foreign Key, unique) |
| patientId | uuid | No | Reference to the patient in the queue (Foreign Key) |
| queueNumber | integer | No | Queue number issued to the patient |
| status | enum QueueEntryStatus | No | Queue status such as waiting, called, serving or completed |
| createdById | uuid | No | Reference to the account that issued the entry (Foreign Key) |
| checkedInAt | timestamp | No | Date and time arrival was recorded |
| calledAt | timestamp | Yes | Date and time the patient was called |
| serviceStartedAt | timestamp | Yes | Date and time the consultation started |
| completedAt | timestamp | Yes | Date and time the queue entry was completed |
| skippedAt | timestamp | Yes | Date and time the entry was skipped |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores one row for each patient admitted to a doctor's queue. The queue number is unique inside its session, and the timestamps record when the patient checked in, was called, began service, and finished or was skipped. The appointment reference links the entry to the booking it came from and is empty when no appointment is involved.

### Table 17: Data Dictionary for Priority Request

| | |
| --- | --- |
| **Name:** | `PriorityRequest` |
| **Description:** | This table stores priority lane claims raised for a visit and the secretary's verification decision. |
| **Contents:** | PriorityRequest = (id + patientId + appointmentId + queueEntryId + category + status + requestedAt + verificationNote + verifiedById + verifiedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the priority claim (Primary Key) |
| patientId | uuid | No | Reference to the patient making the claim (Foreign Key) |
| appointmentId | uuid | Yes | Reference to the related appointment (Foreign Key, unique) |
| queueEntryId | uuid | Yes | Reference to the related queue entry (Foreign Key, unique) |
| category | enum PriorityCategory | No | Claimed priority category |
| status | enum VerificationStatus | No | Verification status: pending, approved or rejected |
| requestedAt | timestamp | No | Date and time the claim was raised |
| verificationNote | varchar(500) | Yes | Note recording the evidence checked |
| verifiedById | uuid | Yes | Reference to the account that verified the claim (Foreign Key) |
| verifiedAt | timestamp | Yes | Date and time the claim was verified |

This table stores senior citizen, person with disability, and pregnancy claims for a single visit. A claim is created when a patient with a declared lane joins the queue or when staff record a category during walk-in registration, and it stays pending until the assigned doctor's secretary checks the patient's physical evidence. Only an approved claim changes the order of the queue.

### Table 18: Data Dictionary for Patient Record Claim

| | |
| --- | --- |
| **Name:** | `PatientRecordClaim` |
| **Description:** | This table stores requests to link a hospital record created at the OPD counter to a patient's online account. |
| **Contents:** | PatientRecordClaim = (id + claimantUserId + targetPatientId + status + matchReason + submittedFullName + submittedContactNumber + submittedDateOfBirth + submittedAt + reviewedById + reviewedAt + reviewNote + resolvedAt + previousPatientUserId + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the claim (Primary Key) |
| claimantUserId | uuid | No | Reference to the account submitting the claim (Foreign Key) |
| targetPatientId | uuid | No | Reference to the patient record being claimed (Foreign Key) |
| status | enum PatientRecordClaimStatus | No | Claim status: pending, linked, rejected or dismissed |
| matchReason | enum PatientMatchReason | Yes | Why the record was offered as a possible match |
| submittedFullName | varchar(255) | Yes | Full name entered by the claimant at submission |
| submittedContactNumber | varchar(30) | Yes | Contact number entered by the claimant at submission |
| submittedDateOfBirth | date | Yes | Date of birth entered by the claimant at submission |
| submittedAt | timestamp | No | Date and time the claim was submitted |
| reviewedById | uuid | Yes | Reference to the staff account that reviewed the claim (Foreign Key) |
| reviewedAt | timestamp | Yes | Date and time the claim was reviewed |
| reviewNote | varchar(500) | Yes | Note shown to the patient for the decision |
| resolvedAt | timestamp | Yes | Date and time the claim reached its final outcome |
| previousPatientUserId | uuid | Yes | Account the record was detached from, kept for the audit trail |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table preserves record-link requests and dismissals, including requests submitted before new asynchronous requests were retired. The submitted columns freeze the claimant's details for staff to compare with a physical ID during the counter connection. Only one row may exist per claimant and target record; new matches do not create a review request.

## Documents and notifications

### Table 19: Data Dictionary for Medical Request

| | |
| --- | --- |
| **Name:** | `MedicalRequest` |
| **Description:** | This table stores patient requests for medical documents and the prepared document released in return. |
| **Contents:** | MedicalRequest = (id + patientId + appointmentId + reviewedBySecretaryId + releasedByDoctorId + requestType + status + purpose + details + preferredDate + documentFileName + documentMimeType + documentFileSize + documentStoragePath + documentUploadedAt + documentUploadedByDoctorId + documentIssuedDate + documentValidUntil + rejectionReason + reviewedAt + approvedAt + releasedAt + mailboxReadAt + cancellationReason + cancelledAt + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the request (Primary Key) |
| patientId | uuid | No | Reference to the requesting patient (Foreign Key) |
| appointmentId | uuid | Yes | Reference to the related appointment (Foreign Key) |
| reviewedBySecretaryId | uuid | Yes | Reference to the secretary who reviewed intake (Foreign Key) |
| releasedByDoctorId | uuid | Yes | Reference to the doctor who released the document (Foreign Key) |
| requestType | enum MedicalRequestType | No | Type of document requested |
| status | enum MedicalRequestStatus | No | Request status from pending through released |
| purpose | varchar(500) | No | Purpose of the request given by the patient |
| details | varchar(1000) | Yes | Additional details supplied by the patient |
| preferredDate | date | Yes | Preferred release date chosen by the patient |
| documentFileName | varchar(255) | Yes | File name of the prepared document |
| documentMimeType | varchar(100) | Yes | File type of the prepared document |
| documentFileSize | bigint | Yes | Size of the prepared document in bytes |
| documentStoragePath | varchar(500) | Yes | Storage path of the prepared document |
| documentUploadedAt | timestamp | Yes | Date and time the document was uploaded |
| documentUploadedByDoctorId | uuid | Yes | Reference to the doctor who uploaded the document (Foreign Key) |
| documentIssuedDate | date | Yes | Issue date printed on the certificate |
| documentValidUntil | date | Yes | Date the certificate remains valid until |
| rejectionReason | varchar(500) | Yes | Reason the request was rejected |
| reviewedAt | timestamp | Yes | Date and time intake review happened |
| approvedAt | timestamp | Yes | Date and time the request was approved |
| releasedAt | timestamp | Yes | Date and time the document was released |
| mailboxReadAt | timestamp | Yes | Date and time the patient opened the released document |
| cancellationReason | varchar(500) | Yes | Reason the request was cancelled |
| cancelledAt | timestamp | Yes | Date and time the request was cancelled |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores requests for documents such as medical certificates, abstracts, prescription copies, and laboratory requests. It carries the request through intake review by the secretary, preparation and upload by the doctor, and release to the patient mailbox. The document columns hold the stored file's details, and a medical certificate keeps its issue date and optional validity date.

### Table 20: Data Dictionary for Notification

| | |
| --- | --- |
| **Name:** | `Notification` |
| **Description:** | This table stores in-app and SMS messages addressed to one account, with their delivery and read state. |
| **Contents:** | Notification = (id + userId + appointmentId + queueEntryId + medicalRequestId + type + channel + status + title + message + recipient + deduplicationKey + providerMessageId + attemptCount + lastAttemptAt + sentAt + readAt + dismissedAt + failureReason + createdAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the notification (Primary Key) |
| userId | uuid | No | Reference to the recipient account (Foreign Key) |
| appointmentId | uuid | Yes | Reference to the related appointment (Foreign Key) |
| queueEntryId | uuid | Yes | Reference to the related queue entry (Foreign Key) |
| medicalRequestId | uuid | Yes | Reference to the related medical request (Foreign Key) |
| type | enum NotificationType | No | Type of notification sent |
| channel | enum NotificationChannel | No | Delivery channel, in-app or SMS |
| status | enum NotificationStatus | No | Delivery status of the notification |
| title | varchar(200) | No | Notification title |
| message | varchar(1000) | No | Notification message text |
| recipient | varchar(255) | Yes | Address or number the message was sent to |
| deduplicationKey | varchar(255) | Yes | Key preventing the same alert from being sent twice (unique) |
| providerMessageId | varchar(255) | Yes | Message identifier returned by the SMS provider |
| attemptCount | integer | No | Number of delivery attempts made |
| lastAttemptAt | timestamp | Yes | Date and time of the last delivery attempt |
| sentAt | timestamp | Yes | Date and time the message was sent |
| readAt | timestamp | Yes | Date and time the recipient read the message |
| dismissedAt | timestamp | Yes | Date and time the recipient removed the read notification from the inbox |
| failureReason | varchar(500) | Yes | Reason delivery failed |
| createdAt | timestamp | No | Date and time the record was created |

This table stores one row for each message the system sends to a user. The context columns point at the appointment, queue entry, or medical request the message is about, so the recipient can open the related record. Delivery columns record the channel, the provider's message identifier, the attempt count, and any failure reason, while the read column records when the recipient opened it.

## Billing

### Table 21: Data Dictionary for Payment

| | |
| --- | --- |
| **Name:** | `Payment` (Prisma model `PaymentRecord`) |
| **Description:** | This table stores the bill raised for a consultation or a medical document request, with its amounts, method, and verification state. |
| **Contents:** | Payment = (id + appointmentId + medicalRequestId + servicePriceRuleId + subtotal + totalDiscount + amountDue + amountPaid + method + status + isPosted + paymentProvider + externalReference + paymongoCheckoutSessionId + paymongoCheckoutUrl + paymongoPaymentId + paymongoPaymentIntentId + paymongoQrPaymentMethodId + paymongoStatus + paymongoWebhookEventId + paymongoCheckoutCreatedAt + billRevision + gatewayOperationToken + gatewayOperationKind + gatewayOperationStartedAt + paymongoQrGeneratedAt + paymongoQrExpiresAt + paidAt + onsitePaymentRequestedAt + recordedById + verifiedById + verifiedAt + rejectionReason + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the payment (Primary Key) |
| appointmentId | uuid | Yes | Reference to the billed appointment (Foreign Key, unique) |
| medicalRequestId | uuid | Yes | Reference to the billed medical request (Foreign Key, unique) |
| servicePriceRuleId | uuid | Yes | Reference to the service price rule used (Foreign Key) |
| subtotal | numeric(10, 2) | No | Total of the bill's charge lines |
| totalDiscount | numeric(10, 2) | No | Total discount applied to the bill |
| amountDue | numeric(10, 2) | No | Amount payable after discount |
| amountPaid | numeric(10, 2) | No | Amount received so far |
| method | enum PaymentMethod | No | Payment method: cash, card, e-wallet or online |
| status | enum PaymentStatus | No | Payment status such as unpaid, pending or paid |
| isPosted | boolean | No | Whether the bill has been posted to the patient |
| paymentProvider | varchar(100) | Yes | Name of the payment provider used |
| externalReference | varchar(150) | Yes | Provider reference for the payment (unique) |
| paymongoCheckoutSessionId | varchar(100) | Yes | PayMongo checkout session identifier (unique) |
| paymongoCheckoutUrl | varchar(1000) | Yes | Hosted checkout address for the patient |
| paymongoPaymentId | varchar(100) | Yes | PayMongo payment identifier (unique) |
| paymongoPaymentIntentId | varchar(100) | Yes | PayMongo payment intent identifier |
| paymongoQrPaymentMethodId | varchar(100) | Yes | PayMongo QR Ph payment method identifier (unique) |
| paymongoStatus | varchar(50) | Yes | Latest status reported by PayMongo |
| paymongoWebhookEventId | varchar(100) | Yes | Webhook event identifier that confirmed payment (unique) |
| paymongoCheckoutCreatedAt | timestamp | Yes | Date and time hosted checkout was created |
| billRevision | integer | No | Revision number increased each time the bill changes |
| gatewayOperationToken | varchar(100) | Yes | Token guarding a gateway operation in progress (unique) |
| gatewayOperationKind | varchar(30) | Yes | Kind of gateway operation in progress |
| gatewayOperationStartedAt | timestamp | Yes | Date and time the gateway operation started |
| paymongoQrGeneratedAt | timestamp | Yes | Date and time the QR code was generated |
| paymongoQrExpiresAt | timestamp | Yes | Date and time the QR code expires |
| paidAt | timestamp | Yes | Date and time payment was completed |
| onsitePaymentRequestedAt | timestamp | Yes | Date and time the patient chose to pay onsite |
| recordedById | uuid | Yes | Reference to the account that recorded the charge (Foreign Key) |
| verifiedById | uuid | Yes | Reference to the account that verified the payment (Foreign Key) |
| verifiedAt | timestamp | Yes | Date and time the payment was verified |
| rejectionReason | varchar(500) | Yes | Reason the payment was rejected |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores one bill per completed consultation or medical document request. It begins as a secretary-only draft and becomes visible to the patient once it is posted. The amount columns hold the subtotal, total discount, amount due, and amount paid, while the gateway columns hold the PayMongo checkout, QR, and webhook identifiers used to confirm an online payment. Verification columns record who accepted the payment, or why it was rejected.

### Table 22: Data Dictionary for Payment Line Item

| | |
| --- | --- |
| **Name:** | `PaymentLineItem` |
| **Description:** | This table stores the individual charge lines that make up a bill. |
| **Contents:** | PaymentLineItem = (id + paymentId + label + amount + sortOrder + createdAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the line item (Primary Key) |
| paymentId | uuid | No | Reference to the payment it belongs to (Foreign Key) |
| label | varchar(150) | No | Name of the charge line |
| amount | numeric(10, 2) | No | Amount charged on this line |
| sortOrder | integer | No | Position of the line in the breakdown |
| createdAt | timestamp | No | Date and time the record was created |

This table stores the itemized breakdown of a payment. Each row carries a label, an amount, and the position it occupies in the printed breakdown shown in the bill panel and the receipt dialog.

### Table 23: Data Dictionary for Applied Discount

| | |
| --- | --- |
| **Name:** | `PaymentDiscount` |
| **Description:** | This table stores the discounts applied to a bill and the account that approved each one. |
| **Contents:** | PaymentDiscount = (paymentId + discountRuleId + priorityRequestId + ruleName + amount + approvedById + approvedAt + notes) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| paymentId | uuid | No | Reference to the discounted payment (Primary Key, Foreign Key) |
| discountRuleId | uuid | No | Reference to the discount rule applied (Primary Key, Foreign Key) |
| priorityRequestId | uuid | Yes | Reference to the priority claim that justified the discount (Foreign Key) |
| ruleName | varchar(150) | Yes | Name recorded on the bill when a secretary applied a doctor-scoped rule |
| amount | numeric(10, 2) | No | Amount deducted from the bill |
| approvedById | uuid | No | Reference to the account that approved the discount (Foreign Key) |
| approvedAt | timestamp | No | Date and time the discount was approved |
| notes | varchar(500) | Yes | Note recorded with the discount |

This table joins a payment to its applied discount rules. The payment and rule pair is the primary key. The secretary's charge editor applies at most one named rule per bill and saves the rule name with the amount. The priority claim reference is optional.

### Table 24: Data Dictionary for Discount Rule

| | |
| --- | --- |
| **Name:** | `DiscountRule` |
| **Description:** | This table stores reusable discount definitions expressed as a percentage or a fixed amount. |
| **Contents:** | DiscountRule = (id + doctorId + code + name + description + valueType + value + requiresVerification + isActive + effectiveFrom + effectiveUntil + createdById + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the discount rule (Primary Key) |
| doctorId | uuid | Yes | Reference to the doctor who owns the rule (Foreign Key) |
| code | varchar(50) | No | Discount code used by the application (unique) |
| name | varchar(150) | No | Display name of the discount |
| description | varchar(500) | Yes | Short description of the discount |
| valueType | enum DiscountValueType | No | Whether the value is a percentage or a fixed amount |
| value | numeric(10, 2) | No | Discount value applied to the bill |
| requiresVerification | boolean | No | Whether proof must be verified before the discount applies |
| isActive | boolean | No | Whether the rule is available for billing |
| effectiveFrom | date | Yes | First date the rule applies |
| effectiveUntil | date | Yes | Last date the rule applies |
| createdById | uuid | No | Reference to the administrator who created the rule (Foreign Key) |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores reusable fixed or percentage discounts. Active doctor-scoped rules have unique names per doctor, regardless of letter case. Removal deactivates the rule and retains existing bill references.

### Table 25: Data Dictionary for Service Price Rule

| | |
| --- | --- |
| **Name:** | `ServicePriceRule` |
| **Description:** | This table stores the centrally maintained prices for OPD services and document types. |
| **Contents:** | ServicePriceRule = (id + code + name + description + amount + isActive + createdById + updatedById + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the price rule (Primary Key) |
| code | varchar(50) | No | Service price code used by the application (unique) |
| name | varchar(150) | No | Service name shown on the bill |
| description | varchar(500) | Yes | Short description of the service |
| amount | numeric(10, 2) | No | Price charged for the service |
| isActive | boolean | No | Whether the rate is active for billing |
| createdById | uuid | No | Reference to the administrator who created the rule (Foreign Key) |
| updatedById | uuid | No | Reference to the administrator who last updated the rule (Foreign Key) |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores the price list the administrator maintains, covering the consultation fee and each medical request type. The billing screens read these rates when a bill is raised, and a bill keeps its stored amounts even after the rate behind it is changed or deactivated.

### Table 26: Data Dictionary for Payment Checkout Session

| | |
| --- | --- |
| **Name:** | `PaymentCheckoutSession` |
| **Description:** | This table stores each online payment attempt made against a bill, with the gateway identifiers and the reconciliation outcome. |
| **Contents:** | PaymentCheckoutSession = (id + paymentId + expectedAmountCentavos + expectedCurrency + billRevision + idempotencyKey + requestPayload + gatewaySessionId + gatewayCheckoutUrl + lifecycle + gatewayPaymentId + gatewayEventId + paidAmountCentavos + paidCurrency + paidAt + reconciliationReason + reconciliationStatus + reviewNote + reviewedById + reviewedAt + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the checkout session (Primary Key) |
| paymentId | uuid | No | Reference to the bill being paid (Foreign Key) |
| expectedAmountCentavos | integer | Yes | Amount requested from the gateway, in centavos |
| expectedCurrency | varchar(3) | Yes | Currency requested from the gateway |
| billRevision | integer | Yes | Bill revision the attempt was created for |
| idempotencyKey | varchar(100) | Yes | Key preventing a duplicate checkout from being created (unique) |
| requestPayload | jsonb | Yes | Request sent to the gateway, stored for reference |
| gatewaySessionId | varchar(100) | Yes | Gateway checkout session identifier (unique) |
| gatewayCheckoutUrl | varchar(1000) | Yes | Hosted checkout address returned by the gateway |
| lifecycle | varchar(30) | No | Lifecycle state of the attempt |
| gatewayPaymentId | varchar(100) | Yes | Gateway payment identifier (unique) |
| gatewayEventId | varchar(100) | Yes | Gateway webhook event identifier (unique) |
| paidAmountCentavos | integer | Yes | Amount actually paid, in centavos |
| paidCurrency | varchar(3) | Yes | Currency actually paid |
| paidAt | timestamp | Yes | Date and time the gateway reported payment |
| reconciliationReason | varchar(100) | Yes | Why the attempt needed reconciliation |
| reconciliationStatus | varchar(20) | Yes | Outcome of reconciliation |
| reviewNote | varchar(1000) | Yes | Note recorded when the exception was reviewed |
| reviewedById | uuid | Yes | Reference to the account that reviewed the exception (Foreign Key) |
| reviewedAt | timestamp | Yes | Date and time the exception was reviewed |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table keeps payment attempts separate from the bill itself, so an expired QR code or an abandoned checkout can be replaced without losing the earlier attempt. Each row records the amount the gateway was asked for, the gateway's own identifiers, the lifecycle state of the attempt, and what was actually paid. Reconciliation columns hold the outcome when the paid amount and the posted bill do not agree.

## System records

### Table 27: Data Dictionary for Report

| | |
| --- | --- |
| **Name:** | `ReportExport` (Prisma model `Report`) |
| **Description:** | This table stores generated OPD reports, their filters, and the file produced for download. |
| **Contents:** | ReportExport = (id + type + format + status + filters + fileName + storagePath + errorMessage + generatedById + generatedAt + expiresAt + createdAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the report (Primary Key) |
| type | enum ReportType | No | Type of report generated; PATIENT_VISITS is retained only for historical exports and cannot be newly generated |
| format | enum ReportFormat | No | File format of the report |
| status | enum ReportStatus | No | Generation status of the report |
| filters | jsonb | Yes | Filters the report was generated with |
| fileName | varchar(255) | Yes | File name of the generated report |
| storagePath | varchar(500) | Yes | Storage path of the generated file |
| errorMessage | varchar(500) | Yes | Message recorded when generation failed |
| generatedById | uuid | No | Reference to the account that generated the report (Foreign Key) |
| generatedAt | timestamp | Yes | Date and time generation finished |
| expiresAt | timestamp | Yes | Date and time the generated file expires |
| createdAt | timestamp | No | Date and time the record was created |

This table stores one row for each report run from the staff Reports module. It records the report type, the filters it was run with, and the generation status, so a finished report can be downloaded and a failed one shows why it did not complete.

### Table 28: Data Dictionary for Audit Entry

| | |
| --- | --- |
| **Name:** | `AuditLog` (Prisma model `AuditTrail`) |
| **Description:** | This table stores traceable system actions, actor snapshots, results, request correlation, and privacy-filtered change values. |
| **Contents:** | AuditLog = (id + actorUserId + actorRole + actorLabel + outcome + reason + changedFields + requestId + eventKey + action + entityType + entityId + oldValues + newValues + ipAddress + userAgent + createdAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the audit entry (Primary Key) |
| actorUserId | uuid | Yes | Reference to the account that performed the action (Foreign Key) |
| actorRole | varchar(50) | Yes | Role recorded at the time of the action; absent for older or unidentified events |
| actorLabel | varchar(350) | Yes | Actor name or account label recorded at the time of the action |
| outcome | enum AuditOutcome | No | SUCCESS, FAILED, DENIED, or UNKNOWN when historical evidence is unavailable |
| reason | varchar(500) | Yes | Privacy-filtered reason recorded for the action |
| changedFields | text[] | No | Names of changed fields; an empty array when no field list was recorded |
| requestId | uuid | Yes | Server-generated identifier linking entries from one HTTP request |
| eventKey | varchar(100) | Yes | Unique secret-keyed fingerprint used to suppress repeated session and sensitive-read entries |
| action | varchar(100) | No | Action that was performed |
| entityType | varchar(100) | No | Type of record the action affected |
| entityId | varchar(100) | Yes | Identifier of the record the action affected |
| oldValues | jsonb | Yes | Privacy-filtered values recorded before the change |
| newValues | jsonb | Yes | Privacy-filtered values recorded after the change |
| ipAddress | varchar(45) | Yes | IP address the action came from |
| userAgent | varchar(500) | Yes | Browser or device agent the action came from |
| createdAt | timestamp | No | Date and time the record was created |

This table records traceable changes, authentication events, denied or failed actions, and selected sensitive reads and downloads. Actor snapshots preserve attribution when an account's current details change. The audit-coverage migration retains existing rows with UNKNOWN outcomes and empty or absent new metadata; it does not infer historical roles or results. New application writes populate actor and request metadata and sanitize change values. Unique non-null event keys prevent duplicate session and repeated-read records, and compound date-and-identifier indexes support stable pagination with result and role filters. Browser database roles cannot read or change this table directly; the administrator API enforces audit-viewing permission and sanitizes older change values on read.

### Table 29: Data Dictionary for Archive Record

| | |
| --- | --- |
| **Name:** | `ArchiveRecord` (Prisma model `Archive`) |
| **Description:** | This table stores archived records together with a snapshot of their values and the reason for archiving. |
| **Contents:** | ArchiveRecord = (id + entityType + entityId + snapshot + reason + archivedById + archivedAt + restoredById + restoredAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the archive record (Primary Key) |
| entityType | varchar(100) | No | Type of archived record or PATIENT_MAILBOX_DOCUMENT visibility marker |
| entityId | varchar(100) | No | Archived record identifier; mailbox markers combine the account and request identifiers |
| snapshot | jsonb | No | Record snapshot; mailbox markers store the request identifier and document-version fingerprint |
| reason | varchar(500) | Yes | Reason the record was archived |
| archivedById | uuid | No | Reference to the user who archived the record or removed the mailbox entry (Foreign Key) |
| archivedAt | timestamp | No | Date and time the record was archived |
| restoredById | uuid | Yes | Reference to the administrator who restored it (Foreign Key) |
| restoredAt | timestamp | Yes | Date and time the record was restored |

This table stores one row per archived record, holding a snapshot of the record's values so it can be reviewed later. The administrator screens currently archive user accounts. The restore columns stay empty while the record remains archived and are filled when it is brought back.

Patient mailbox removals also use this table with the PATIENT_MAILBOX_DOCUMENT entity type. Each marker belongs to one account and one request, and its fingerprint identifies the released document version that account removed. These entries are excluded from the administrative archive list and preserve the medical request, stored document and payment records. A new document version remains visible until separately removed. This use requires no new columns, enums or migration.

### Table 30: Data Dictionary for Backup Record

| | |
| --- | --- |
| **Name:** | `BackupRecord` |
| **Description:** | This table stores database backups, their integrity information, and their restore history. |
| **Contents:** | BackupRecord = (id + fileName + storagePath + fileSize + checksum + status + errorMessage + createdById + createdAt + completedAt + restoredById + restoredAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the backup (Primary Key) |
| fileName | varchar(255) | No | File name of the backup |
| storagePath | varchar(500) | No | Storage path of the backup file |
| fileSize | bigint | Yes | Size of the backup file in bytes |
| checksum | varchar(128) | Yes | Checksum validated before a restore |
| status | enum BackupStatus | No | Backup status: pending, completed, restored or failed |
| errorMessage | varchar(500) | Yes | Message recorded when the backup failed |
| createdById | uuid | No | Reference to the administrator who created the backup (Foreign Key) |
| createdAt | timestamp | No | Date and time the record was created |
| completedAt | timestamp | Yes | Date and time the backup completed |
| restoredById | uuid | Yes | Reference to the administrator who restored from it (Foreign Key) |
| restoredAt | timestamp | Yes | Date and time the database was restored from it |

This table stores one row per database backup. It records the stored file, its size, and its checksum, which is validated before a restore replaces the database. The status column separates pending, completed, restored, and failed backups in the backup register.

### Table 31: Data Dictionary for System Setting

| | |
| --- | --- |
| **Name:** | `SystemConfig` |
| **Description:** | This table stores application settings as keys with JSON values. |
| **Contents:** | SystemConfig = (id + key + value + description + isPublic + updatedById + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the setting (Primary Key) |
| key | varchar(100) | No | Setting key (unique) |
| value | jsonb | No | Setting value stored as JSON |
| description | varchar(500) | Yes | Short description of the setting |
| isPublic | boolean | No | Whether the setting may be read publicly |
| updatedById | uuid | No | Reference to the account that last updated it (Foreign Key) |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores configurable settings for the application. Each row is a key with a JSON value and a flag that states whether the setting may be read publicly, and the account that last updated it is recorded.

### Table 32: Data Dictionary for FAQ Entry

| | |
| --- | --- |
| **Name:** | `Faq` |
| **Description:** | This table stores published questions and answers shown to users. |
| **Contents:** | Faq = (id + question + answer + category + isPublished + displayOrder + createdById + updatedById + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the entry (Primary Key) |
| question | varchar(500) | No | Question text |
| answer | text | No | Answer text |
| category | varchar(100) | Yes | Category the entry belongs to |
| isPublished | boolean | No | Whether the entry is visible to users |
| displayOrder | integer | No | Position of the entry in the list |
| createdById | uuid | No | Reference to the account that created the entry (Foreign Key) |
| updatedById | uuid | No | Reference to the account that last updated the entry (Foreign Key) |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table stores the frequently asked questions of the system, each with its answer, an optional category, and the order it appears in. The published flag decides whether the entry is visible.

### Table 33: Data Dictionary for Sync Operation

| | |
| --- | --- |
| **Name:** | `SyncOperation` |
| **Description:** | This table stores operations submitted by a client device for later synchronization. |
| **Contents:** | SyncOperation = (id + clientOperationId + userId + deviceId + entityType + entityId + operation + payload + status + errorMessage + clientCreatedAt + syncedAt + createdAt + updatedAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique identifier for the sync operation (Primary Key) |
| clientOperationId | varchar(100) | No | Operation identifier assigned by the client (unique) |
| userId | uuid | Yes | Reference to the account that submitted it (Foreign Key) |
| deviceId | varchar(150) | No | Identifier of the submitting device |
| entityType | varchar(100) | No | Type of record the operation affects |
| entityId | varchar(100) | Yes | Identifier of the record the operation affects |
| operation | enum SyncOperationType | No | Kind of operation: create, update or delete |
| payload | jsonb | No | Operation data submitted by the client |
| status | enum SyncStatus | No | Synchronization status of the operation |
| errorMessage | varchar(500) | Yes | Message recorded when synchronization failed |
| clientCreatedAt | timestamp | No | Date and time the client created the operation |
| syncedAt | timestamp | Yes | Date and time the operation was synchronized |
| createdAt | timestamp | No | Date and time the record was created |
| updatedAt | timestamp | No | Date and time the record was last updated |

This table is retained in the schema for earlier synchronization work. The current PWA does not queue clinical or financial actions offline or replay them when connectivity returns. The client's operation identifier is unique, and status records any historical operation outcome.

## Patient account connection

### Table 34: Data Dictionary for Patient Account Pairing

| | |
| --- | --- |
| **Name:** | `PatientAccountPairing` |
| **Description:** | This table stores a single-use counter code, its patient record and issuing staff member, and the outcome of the account-connection handoff. |
| **Contents:** | PatientAccountPairing = (id + codeHash + targetPatientId + initiatedByUserId + claimantUserId + clerkUserId + clerkSessionId + legacyClaimId + legacyClaimUpdatedAt + registrationAppointmentId + automaticUntil + createdAt + expiresAt + boundAt + consumedAt + cancelledAt) |

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique pairing identifier (Primary Key) |
| codeHash | varchar(64) | No | Hash of the single-use counter code (unique); the usable code is not stored here |
| targetPatientId | uuid | No | Counter-created patient record being connected (Foreign Key) |
| initiatedByUserId | uuid | No | OPD staff account that issued the code (Foreign Key) |
| claimantUserId | uuid | Yes | Online account that redeemed the code (Foreign Key) |
| clerkUserId | varchar(128) | Yes | Clerk identity bound to the redemption |
| clerkSessionId | varchar(128) | Yes | Clerk session bound to the redemption |
| legacyClaimId | uuid | Yes | Earlier record-link request handled through this connection (Foreign Key) |
| legacyClaimUpdatedAt | timestamp | Yes | Request version captured before the connection decision |
| registrationAppointmentId | uuid | Yes | Walk-in registration that permits the same-encounter automatic path (Foreign Key) |
| automaticUntil | timestamp | Yes | End of the new-record automatic-connection window |
| createdAt | timestamp | No | Date and time the pairing row was created |
| expiresAt | timestamp | No | Expiry of the five-minute counter code |
| boundAt | timestamp | Yes | Time the code was bound to a signed-in claimant |
| consumedAt | timestamp | Yes | Time the connection completed |
| cancelledAt | timestamp | Yes | Time staff cancelled the handoff |

The code can connect a brand-new record automatically only when it belongs to
the same walk-in registration and is redeemed within the registration window.
Older records remain subject to the staff physical-ID and exact-account check.
An invitation or matching email alone cannot consume the code or transfer a record.

## Doctor booking setup

### Table 35 — Data Dictionary for Doctor Concern Option

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique concern option identifier |
| doctorId | uuid | No | Doctor who owns the choice |
| label | varchar(100) | No | Patient-visible concern wording |
| isActive | boolean | No | Whether the choice is available for future bookings |
| createdById | uuid | No | Account that created the choice |
| updatedById | uuid | No | Account that last changed the choice |
| createdAt | timestamp | No | Creation time |
| updatedAt | timestamp | No | Revision used to detect stale booking selections and concurrent offline changes |

DoctorConcernOption stores reusable booking concerns maintained by the assigned secretary. Active labels are unique within each doctor regardless of letter case. Removal deactivates the option. The appointment stores a readable snapshot in its existing reasonForVisit field, preserving the concern after catalog edits.

## Patient attendance

### Table 36 — Patient Attendance Policy

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | integer | No | Singleton identifier fixed to 1 |
| activatedAt | timestamp | No | Policy rollout time, set when the migration runs |

Absences before activation carry no booking-policy strike.

### Table 37 — Patient No-show Strike

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| appointmentId | uuid | No | Unique visit that established the absence |
| patientId | uuid | No | Patient record attached to the visit |
| restrictionId | uuid | Yes | Restriction to which the qualifying absence contributes |
| reason | enum PatientNoShowReason | No | Missed arrival grace period or explicitly confirmed queue absence |
| occurredAt | timestamp | No | Absence time, including the captured time for synchronized offline work |
| excusedAt | timestamp | Yes | Time the absence was corrected or the patient was recalled |
| excuseReason | varchar(500) | Yes | Retained correction reason |

Each visit counts once. Corrections preserve the recorded absence and its audit history.

### Table 38 — Patient Booking Restriction

| Field Name | Data type | Null | Description |
| --- | --- | --- | --- |
| id | uuid | No | Unique restriction identifier |
| patientId | uuid | No | Patient whose new online bookings are paused |
| startsAt | timestamp | No | Start of the seven-day restriction |
| endsAt | timestamp | No | Automatic reopening time |
| liftedAt | timestamp | Yes | Earlier release after correction or staff review |
| liftReason | varchar(500) | Yes | Reason for releasing the restriction early |

Restrictions preserve their contributing visits. New restrictions require qualifying absences after the previous restriction ended or was lifted.

Sources: [Prisma schema](../../server/prisma/schema.prisma) and the module
descriptions under [docs/modules](../modules).
