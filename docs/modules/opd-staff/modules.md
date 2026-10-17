# OPD Staff Modules

The OPD Staff role provides operational control for patient intake, walk-in registration, appointment processing, payment monitoring, reports, profile management, and notifications. OPD staff routes require OPD Operations permission and operate across OPD doctors and patients rather than a single assigned doctor.

## 1.1 Staff Dashboard Module

The Staff Dashboard Module gives OPD staff a date-based command view of appointment intake, queue activity, priority claims, payment monitoring, and report output.

### Figure 1: Hierarchical Diagram of Staff Dashboard Module

```mermaid
flowchart TB
    M["Staff Dashboard<br/>1.1"]
    M --> A["Dashboard Date Control<br/>1.1.1"]
    M --> B["Operational Metrics<br/>1.1.2"]
    M --> C["Action Items<br/>1.1.3"]
    M --> D["Recent Activity Panels<br/>1.1.4"]
```

This figure illustrates the Staff Dashboard Module, which consists of Dashboard Date Control, Operational Metrics, Action Items, and Recent Activity Panels submodules.

### 1.1.1 Dashboard Date Control

The Dashboard Date Control submodule lets staff select the operational date used to load appointment, queue, and priority information.

### 1.1.2 Operational Metrics

The Operational Metrics submodule summarizes appointments, active queue entries, pending priority reviews, payment work, and report readiness for the selected date.

### 1.1.3 Action Items

The Action Items submodule links staff to appointment monitoring, patient check-in with queue issuance, priority verification, payment monitoring, and report preparation. Approval and rejection of appointment requests remain with the assigned doctor's secretary.

### 1.1.4 Recent Activity Panels

The Recent Activity Panels submodule presents current appointment rows, queue lanes, priority review items, and recent report records with automatic refresh behavior.

## 1.2 Patients Module

The Patients Module provides a searchable OPD-wide patient directory for staff.

### Figure 2: Hierarchical Diagram of Patients Module

```mermaid
flowchart TB
    M["Patients<br/>1.2"]
    M --> A["Patient Search<br/>1.2.1"]
    M --> B["Patient Name List<br/>1.2.2"]
    M --> C["Patient Record Details<br/>1.2.3"]
```

This figure illustrates the Patients Module, which consists of Patient Search, Patient Name List, and Patient Record Details submodules.

### 1.2.1 Patient Search

The Patient Search submodule allows staff to search registered patients by name or related patient information.

### 1.2.2 Patient Name List

The Patient Name List submodule displays matching patients by patient name only, keeping the staff directory compact for scanning.

### 1.2.3 Patient Record Details

The Patient Record Details submodule opens after selecting a patient name and displays the patient's contact information, online-account state, gender when provided, birth date, hospital patient details, address, total OPD visits, latest checkup concern, doctor's diagnosis when available, and latest appointment status. A record created at the OPD counter that no patient has claimed shows that it is not yet linked to an online account instead of an email address, and is marked as a counter record in the directory list. It also provides a read-only completed consultation history across all OPD doctors, showing each visit date, checkup concern, diagnosis, and responsible doctor.

## 1.3 Walk-ins Module

The Walk-ins Module allows staff to register same-day OPD walk-in visits for existing or new patients. OPD staff are the only personnel role authorized to create the official hospital record of a first-time walk-in patient.

### Figure 3: Hierarchical Diagram of Walk-ins Module

```mermaid
flowchart TB
    M["Walk-ins<br/>1.3"]
    M --> A["Patient Selection Mode<br/>1.3.1"]
    M --> B["New Patient Entry<br/>1.3.2"]
    M --> C["Walk-in Visit Details<br/>1.3.3"]
    M --> D["Immediate Queue Assignment<br/>1.3.4"]
```

This figure illustrates the Walk-ins Module, which consists of Patient Selection Mode, New Patient Entry, Walk-in Visit Details, and Immediate Queue Assignment submodules.

### 1.3.1 Patient Selection Mode

The Patient Selection Mode submodule lets staff choose whether the walk-in visit belongs to an existing patient found through search or a newly entered patient record.

### 1.3.2 New Patient Entry

The New Patient Entry submodule provides the personnel workflow for creating an official hospital record when a first-time walk-in patient is not already registered. It collects required patient identity, contact, address, and birth date information. Before a new record is created the system checks for patients already on file with the same mobile number, or the same name and date of birth, and refuses the registration while showing the matching records so staff can select an existing patient instead. Staff may confirm that the person in front of them is a different patient and register anyway, which is recorded in the audit trail.

### 1.3.3 Walk-in Visit Details

The Walk-in Visit Details submodule captures the doctor, same-day appointment date, start and end time, visit reason, and optional priority category for the walk-in visit.

### 1.3.4 Immediate Queue Assignment

The Immediate Queue Assignment submodule creates the walk-in appointment as checked in and assigns a queue number immediately when the doctor's queue can accept new entries.

## 1.4 Appointments Module

The Appointments Module allows staff to search and filter appointment records, monitor pending by-appointment requests and automatically queued same-day clinic bookings, check in arrived patients and issue their queue numbers, cancel eligible appointments, and review completed consultations across the OPD. Approval and rejection of by-appointment requests remain with the assigned doctor's secretary.

### Figure 4: Hierarchical Diagram of Appointments Module

```mermaid
flowchart TB
    M["Appointments<br/>1.4"]
    M --> A["Appointment Filters<br/>1.4.1"]
    M --> B["Appointment List<br/>1.4.2"]
    M --> C["Appointment Processing<br/>1.4.3"]
    M --> D["Queue Assignment<br/>1.4.4"]
    M --> E["Completed Consultation History<br/>1.4.5"]
```

This figure illustrates the Appointments Module, which consists of Appointment Filters, Appointment List, Appointment Processing, Queue Assignment, and Completed Consultation History submodules.

### 1.4.1 Appointment Filters

The Appointment Filters submodule allows staff to filter appointments by date, doctor, and appointment status, including expired records that have passed their appointment date.

### 1.4.2 Appointment List

The Appointment List submodule displays appointment records with patient, doctor, appointment time, source, status, checkup concern, queue details, and priority information when present.

### 1.4.3 Appointment Processing

The Appointment Processing submodule allows staff to check in confirmed appointments during the arrival window and cancel eligible appointments with a required reason. By-appointment check-in is available from thirty minutes before through fifteen minutes after the reserved start time and atomically records arrival and issues the queue number. Pending requests remain visible for monitoring, while approval and rejection are restricted to the assigned doctor's secretary. Same-day by-schedule clinic bookings are already confirmed and queued, so they do not require approval. Patient notifications are generated when appointments are updated.

### 1.4.4 Queue Assignment

The Queue Assignment submodule is part of patient check-in. It sends an arrived by-appointment patient into the doctor's queue and returns the assigned number when the queue session is open. Approval alone does not create a queue entry. Checked-in legacy records retain an automatic recovery path, while normal same-day by-schedule patient bookings receive their queue number automatically at booking time.

### 1.4.5 Completed Consultation History

The Completed Consultation History submodule gives OPD staff a read-only chronological view of completed consultations across all OPD doctors and patients. Staff can optionally narrow the history by consultation date or doctor and can review the recorded checkup concern and diagnosis.

## 1.5 Payments Module

The Payments Module allows staff to monitor payment records after charges are posted, including payments pending secretary review and verified payment history.

### Figure 5: Hierarchical Diagram of Payments Module

```mermaid
flowchart TB
    M["Payments<br/>1.5"]
    M --> A["Payment Worklist<br/>1.5.1"]
    M --> B["Payment History<br/>1.5.2"]
```

This figure illustrates the Payments Module, which consists of Payment Worklist and Payment History submodules.

### 1.5.1 Payment Worklist

The Payment Worklist submodule lists payments pending secretary review by payment type and patient-name search text, using compact rows that show patient context, amount due, and verification state. The staff view is read-only and has no row action column.

### 1.5.2 Payment History

The Payment History submodule lists verified payments as read-only records for monitoring and reporting reference through the History control. Selecting a transaction opens the same near-full-screen, read-only receipt modal used by the secretary, including transaction metadata and the itemized charge breakdown.

## 1.6 Reports Module

The Reports Module allows staff to generate and download reports for OPD operations, as a CSV spreadsheet file or as a printable PDF.

### Figure 6: Hierarchical Diagram of Reports Module

```mermaid
flowchart TB
    M["Reports<br/>1.6"]
    M --> A["Report Generation Form<br/>1.6.1"]
    M --> B["Report Register<br/>1.6.2"]
    M --> C["Report Download<br/>1.6.3"]
```

This figure illustrates the Reports Module, which consists of Report Generation Form, Report Register, and Report Download submodules.

### 1.6.1 Report Generation Form

The Report Generation Form submodule lets staff generate reports for appointments, queue, payments, doctor schedules, and completed patient visits, with optional date range filters and a choice of CSV or PDF output.

### 1.6.2 Report Register

The Report Register submodule displays generated report records with type, creation time, status, file information, and error messages when generation fails.

### 1.6.3 Report Download

The Report Download submodule allows staff to download the generated file, CSV or PDF, for reports that are ready. A PDF carries the hospital letterhead and names the staff member who generated it on every page.

## 1.7 Staff Profile Module

The Staff Profile Module lets OPD staff maintain personal and position information used by hospital personnel.

### Figure 7: Hierarchical Diagram of Staff Profile Module

```mermaid
flowchart TB
    M["Staff Profile<br/>1.7"]
    M --> A["Profile Summary<br/>1.7.1"]
    M --> B["Editable Profile Form<br/>1.7.2"]
```

This figure illustrates the Staff Profile Module, which consists of Profile Summary and Editable Profile Form submodules.

### 1.7.1 Profile Summary

The Profile Summary submodule displays the staff member's employee number, position, name, email, and contact details.

### 1.7.2 Editable Profile Form

The Editable Profile Form submodule allows staff to update personal contact information and position details, while locked identifiers remain controlled by the administrator.

## 1.8 Notifications Module

The Notifications Module provides in-app notification access for updates associated with the authenticated OPD staff account.

### Figure 8: Hierarchical Diagram of Notifications Module

```mermaid
flowchart TB
    M["Notifications<br/>1.8"]
    M --> A["Notification Dropdown<br/>1.8.1"]
    M --> B["Notification List<br/>1.8.2"]
    M --> C["Read Status Management<br/>1.8.3"]
```

This figure illustrates the Notifications Module, which consists of Notification Dropdown, Notification List, and Read Status Management submodules.

### 1.8.1 Notification Dropdown

The Notification Dropdown submodule displays recent notifications from the top navigation and provides quick access to related records where available.

### 1.8.2 Notification List

The Notification List submodule displays persisted notifications for the staff account, including unread filtering and notification details.

### 1.8.3 Read Status Management

The Read Status Management submodule allows staff to mark individual notifications as read or mark all notifications as read.

## 1.9 Account Security Module

The Account Security Module lets OPD staff manage a Clerk username, sign-in methods, required authenticator-app MFA, backup codes, passwords, connected accounts, and active sessions. OPD staff cannot access the personnel workspace or protected APIs until an authenticator is enrolled and the current session has verified the second factor. Protected personnel actions require recent strict multi-factor reverification. OPD staff retain read-only payment monitoring; payment verification remains with the assigned doctor's secretary.

### Figure 9: Hierarchical Diagram of Account Security Module

```mermaid
flowchart TB
    M["Account Security<br/>1.9"]
    M --> A["MFA and Recovery Codes<br/>1.9.1"]
    M --> B["Sign-in Methods and Sessions<br/>1.9.2"]
    M --> C["Email-Verified Password Change<br/>1.9.3"]
```

This figure illustrates the Account Security Module, which consists of MFA and Recovery Codes, Sign-in Methods and Sessions, and Email-Verified Password Change submodules.

### 1.9.1 MFA and Recovery Codes

The MFA and Recovery Codes submodule provides the required authenticator-app enrollment and one-time backup-code management through Clerk. OPD Staff access remains blocked until authenticator enrollment and second-factor sign-in are complete.

### 1.9.2 Sign-in Methods and Sessions

The Sign-in Methods and Sessions submodule supports password and connected-account management plus active-session review or revocation.

### 1.9.3 Email-Verified Password Change

The Email-Verified Password Change submodule sends a six-digit Clerk code to the staff member's verified primary email before accepting the current and replacement passwords. A successful change revokes the staff member's other sessions.

## 1.10 Record Link Requests Module

The Record Link Requests Module allows staff to verify, in person, whether a hospital record created at the OPD counter belongs to a patient who has since created an online account, and to link it when the patient's identity is confirmed.

### Figure 10: Hierarchical Diagram of Record Link Requests Module

```mermaid
flowchart TB
    M["Record Link Requests<br/>1.10"]
    M --> A["Pending Request List<br/>1.10.1"]
    M --> B["Identity Comparison Panel<br/>1.10.2"]
    M --> C["Approval and Rejection Decision<br/>1.10.3"]
    M --> D["Possible Duplicate Flags<br/>1.10.4"]
```

This figure illustrates the Record Link Requests Module, which consists of Pending Request List, Identity Comparison Panel, Approval and Rejection Decision, and Possible Duplicate Flags submodules.

### 1.10.1 Pending Request List

The Pending Request List submodule shows record link requests awaiting verification, with the longest-waiting request first, and supports filtering by waiting, linked, rejected, or all requests. The list refreshes automatically while the page is open.

### 1.10.2 Identity Comparison Panel

The Identity Comparison Panel submodule presents two identities side by side for each request: the name, date of birth, contact number, and verified account email the patient entered online, frozen at the moment the request was submitted, and the name, date of birth, contact number, address, registration date, and visit count recorded on the counter-created record. Staff compare both against the patient's physical identification document.

### 1.10.3 Approval and Rejection Decision

The Approval and Rejection Decision submodule records the verification outcome. Approval requires recent strict multi-factor reverification and transfers the hospital record to the patient's online account, retiring the counter-created account and carrying its notifications across. Rejection requires a note, which is shown to the patient. Both outcomes notify the patient in-app and write an audit entry that records the staff member, the request, and the accounts involved. A record that has already been linked to another account cannot be approved.

### 1.10.4 Possible Duplicate Flags

The Possible Duplicate Flags submodule lists pairs of records that appear to describe the same person but cannot be linked automatically, because both already belong to live accounts or carry visit history. The list is read-only and exists so staff can reconcile the records manually; the system does not merge records that both hold clinical history.
