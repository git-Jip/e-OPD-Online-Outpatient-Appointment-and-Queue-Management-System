# OPD Staff Modules

The OPD Staff role provides operational control for patient intake, walk-in registration, appointment processing, doctor schedule monitoring, payment monitoring, reports, profile management, and notifications. OPD staff routes require OPD Operations permission and operate across OPD doctors and patients rather than a single assigned doctor.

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

The Operational Metrics submodule shows Visits and In queue for the selected clinic date and Total patients in OPD across all dates and OPD doctors. Total patients in OPD replaces Completed visits and counts unique, unarchived patient records from the OPD patient directory, including registered patients who have not yet completed a visit. A returning patient or a patient seen by multiple doctors counts once. Only verified record connections consolidate linked records; matching names or shared phone numbers alone do not combine different patients. The server calculates the full total independently of list pagination. Failed counts display an unavailable value instead of zero. Prepared offline devices show the most recently saved total.

### 1.1.3 Action Items

The Action Items submodule links staff to appointment monitoring, patient check-in with queue issuance, priority verification, payment monitoring, and report preparation. Approval and rejection of appointment requests remain with the assigned doctor's secretary.

### 1.1.4 Recent Activity Panels

The Recent Activity Panels submodule presents appointment intake and links to patient services. A Reports panel provides a Generate report shortcut to the report preview workflow. Report history and saved-report counts are absent. Operational appointment and patient information refreshes automatically without creating report records.

## 1.2 Patients Module

The Patients Module provides a searchable OPD-wide patient directory, in-person account connection for eligible counter records, and read-only possible-duplicate warnings.

### Figure 2: Hierarchical Diagram of Patients Module

```mermaid
flowchart TB
    M["Patients<br/>1.2"]
    M --> A["Patient Search<br/>1.2.1"]
    M --> B["Patient Name List<br/>1.2.2"]
    M --> C["Patient Record Details<br/>1.2.3"]
    M --> D["Counter Account Connection<br/>1.2.4"]
    M --> E["Possible Duplicates<br/>1.2.5"]
```

This figure illustrates the Patients Module, which consists of Patient Search, Patient Name List, Patient Record Details, Counter Account Connection, and Possible Duplicates submodules.

### 1.2.1 Patient Search

The Patient Search submodule allows staff to search registered patients by name or related patient information.

### 1.2.2 Patient Name List

The Patient Name List submodule displays matching patients by patient name only, keeping the staff directory compact for scanning.

Download List downloads a PDF containing every matching patient across all directory pages, using the current search, Active or Archived view, and doctor filter. All doctors includes the full OPD directory, including registered patients without visits; choosing a doctor limits the list to patients associated with that doctor. The output shows hospital letterhead, filter scope, preparation time, row number, patient name, hospital number, birth date, gender, contact details, and total patient count. Patient type is omitted from PDF lists. Loading a complete list requires a connection, and a failed page prevents a partial download.

### 1.2.3 Patient Record Details

The Patient Record Details submodule opens after selecting a patient name and displays the patient's contact information, online-account state, gender when provided, birth date, hospital patient details, address, total OPD visits, latest checkup concern, doctor's diagnosis when available, and latest appointment status. A record created at the OPD counter that no patient has claimed shows that it is not yet linked to an online account instead of an email address. Directory rows show the new or existing hospital patient type without a Counter record label. It also provides a read-only completed consultation history across all OPD doctors, showing each visit date, checkup concern, diagnosis, and responsible doctor.

After the first completed consultation, the patient is automatically classified as an existing hospital patient. The last hospital visit and previous doctor are populated from the most recent completed consultation across the patient's own and explicitly verified connected records. Existing completed visits follow the same rule.

The patient record dialog provides Print and Download PDF for personal and hospital details and completed consultation history across the OPD. Completed entries show their date, schedule, checkup concern, diagnosis, and attending doctor when recorded. Long history continues across PDF pages with repeated context, and empty history is identified explicitly. Latest OPD visit, unfinished visits, visit status, queue information, booking-restriction controls, and account-connection or invitation controls remain excluded. Patient-list outputs contain no consultation history. Printing and PDF download create no saved report or retained server file.

The booking restriction review shows the qualifying visits and the current restriction expiry in Manila time. Authorized OPD staff can correct an absence or lift an active restriction, with a reason saved in the audit trail.

### 1.2.4 Counter Account Connection

For an eligible active counter record, authorized OPD staff may check the patient's physical ID, issue a five-minute code, and compare the exact signed-in receiving account before confirming the connection. Existing pending requests for that selected record show the submitted identity and counter details; staff may select the requesting account or refuse the request with a reason. Connection preserves the record's visits and queue and requires the separate account-connection permission. Archived records show their details without a connection control.

### 1.2.5 Possible Duplicates

The Possible Duplicates submodule shows recent, read-only warnings about records that may refer to the same person. It states its time and result limits and does not merge patient histories.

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

The New Patient Entry submodule provides the personnel workflow for creating an official hospital record when a first-time walk-in patient is not already registered. It collects required patient identity, contact, address, and birth date information. An optional patient-agreed email requests an account invitation after successful registration; staff do not enter a password. Before a new record is created the system checks for patients already on file with the same mobile number, or the same name and date of birth, and refuses the registration while showing the matching records so staff can select an existing patient instead. Staff may confirm that the person in front of them is a different patient and register anyway, which is recorded in the audit trail.

Patients who open an OPD account invitation review the Terms and Conditions and Privacy Notice during their private password setup. Acknowledging reading leaves the consent box unchecked; the patient ticks it separately to accept both documents and continue setup.

### 1.3.3 Walk-in Visit Details

The Walk-in Visit Details submodule captures the doctor, same-day appointment date, start and end time, optional visit concern, and optional priority category for the walk-in visit. Checkup concern uses the selected doctor's active concern choices as unchecked checkboxes, supports multiple selections, and includes Other concern for free text even when choices are unavailable. Changing the doctor or completing registration clears the concern selection. The server checks each selected choice and its revision, then saves the combined concern as a text snapshot of at most 500 characters; later catalog changes do not alter previous visits.

Staff select Senior citizen, PWD, or Pregnant only after checking the patient's ID or condition at the counter. Registration approves the selected priority immediately, records the registering staff member and verification time, and notifies the patient. A separate secretary review is not required. This applies to new and existing patients for both visit types. By-schedule visits receive their approved queue priority immediately; by-appointment visits retain approval while awaiting physical check-in. Authorized offline registration preserves the same verification and queue-placement behavior when synchronized.

Online device preparation saves each available doctor's concern choices for authorized offline use. Offline registration validates against those saved choices and retains the combined concern in local visit summaries. Reconnection synchronizes the visit once through the encrypted journal; outdated choices become retained conflicts. If a doctor's choices were not saved, Other concern remains available. The small, non-clickable header status reports offline, pending, and syncing states, without a saved-changes popup, download, or clear controls. Settled online conflicts show no badge. Rejected changes remain encrypted on the device.

### 1.3.4 Immediate Queue Assignment

The Immediate Queue Assignment submodule creates the walk-in appointment as checked in and assigns a queue number immediately when the doctor's queue can accept new entries. After a new-record registration, authorized staff can issue a five-minute code from that registration's success state while the patient is present. An eligible signed-in patient who enters it within the registration window receives that new record without another staff review; cancellation or expiry leaves the visit and queue intact.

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

The Visits & Queue date filter uses the shared calendar. Appointments opens across all dates, including when returning from another tab. Appointments and History offer an optional date filter and a Clear date action that restores all dates. Clinic queue uses the selected date or the current hospital date when no date is selected. Only dates with visits matching the selected tab, doctor, specialization, patient search, and applicable visit-type, source, and status filters are selectable. Enabled dates cover all matching records independently of list pagination. Months without matching visits remain browsable with their dates disabled. Prepared offline devices enable dates from their saved visits.

### 1.4.2 Appointment List

The Appointment List submodule displays active by-appointment records across all dates, ordered by visit date and booked time, with ten records per page and Previous and Next page controls. Changing a filter returns the list to the first page. The table shows the booked time, visit date, patient, doctor, and status. Selecting a patient opens read-only visit details, including source, checkup concern, queue details, and priority information when present. Completed and other closed visits remain in History.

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

The Payment Worklist submodule lists paid records and payments pending secretary review together in a read-only list. Staff can combine payment type, method, doctor, and date filters. Date options include All dates, This day, This week, This month, and Custom range. The date filter uses the paid time or, when that is unavailable, the verification time on the hospital calendar. Custom ranges include both selected dates.

### 1.5.2 Payment History

Verified payments in the list show the paid time or, when that is unavailable, the verification time. Rows with neither show Date not recorded. Selecting a verified payment opens a read-only receipt with transaction details and the itemized charge breakdown.

## 1.6 Reports Module

The Reports Module allows staff to preview OPD report data and download the displayed report as Excel (XLSX) or printable PDF without saving report records or files on the server.

### Figure 6: Hierarchical Diagram of Reports Module

```mermaid
flowchart TB
    M["Reports<br/>1.6"]
    M --> A["Report Generation Form<br/>1.6.1"]
    M --> B["Report Preview<br/>1.6.2"]
    M --> C["Report Download<br/>1.6.3"]
```

This figure illustrates the Reports Module, which consists of Report Generation Form, Report Preview, and Report Download submodules.

### 1.6.1 Report Generation Form

The Report Generation Form submodule lets staff select appointments, queue, payments, or doctor schedules. Appointments, queue, and payments offer All dates, This day, This week, This month, and Custom range; custom ranges require both valid dates and include both boundary dates on the hospital calendar. Payments offer all, cash, or online methods and retain record-creation-date filtering, medical-request bills, and unpaid balances. Weekly doctor schedules do not use a date filter. Generate report displays the matching table before staff choose a download format. Completed patient visits is unavailable, and the server rejects new generation of that retired type. Generating a report requires a connection.

### 1.6.2 Report Preview

The Report Preview submodule displays the generated table, selected period, payment channel when applicable, and matching record count. Tables show up to twenty-five records per page, with horizontal scrolling contained within the table on smaller screens. Changing a filter clears the previous preview. The Total row covers all matching records across every preview page: payments show the Amount Paid total, while appointments, queue, and doctor schedules show their record count. Empty results show zero totals. All payment report variants omit Amount Due and Status; appointments retain Status.

Payment method labels use confirmed gateway details such as GCash, Maya, GrabPay, card, or online banking. QR Ph includes the payer's wallet or bank when that institution is supplied by the gateway; otherwise it shows QR Ph. Older payments without sufficient evidence show a not-recorded label. The preview remains in browser memory and is excluded from offline caching and queued report generation. There is no saved report register or Active, Archived, archive, restore, or delete workflow.

### 1.6.3 Report Download

The Report Download submodule provides Download PDF and Download XLSX from the generated preview. Both formats contain the same data, creation time, and totals, including every page of the preview. Downloading creates no retained server file or report record. Export access is limited to the staff member who generated the preview and expires after thirty minutes; generating again renews the preview and refreshes its data. Spreadsheet totals are bold and excluded from the filter range. PDF totals follow the final record, continuing onto a headed page when needed. Each PDF page bears the hospital letterhead, report dates, generating staff member's name and position, and page number. Downloads require a connection.

## 1.7 Staff Profile Module

The Staff Profile Module lets OPD staff maintain personal information and view their assigned position.

### Figure 7: Hierarchical Diagram of Staff Profile Module

```mermaid
flowchart TB
    M["Staff Profile<br/>1.7"]
    M --> A["Profile Summary<br/>1.7.1"]
    M --> B["Editable Profile Form<br/>1.7.2"]
```

This figure illustrates the Staff Profile Module, which consists of Profile Summary and Editable Profile Form submodules.

### 1.7.1 Profile Summary

The Profile Summary submodule uses a centered layout with a name-and-initials identity band and a Your details card grouped into personal and work details. It shows the staff member's employee number, position, full name, email and contact details in responsive definition lists. Edit profile opens grouped editable fields with an unsaved-changes indicator and a footer containing Save and Cancel. The identity band retains saved values while editing. Save returns to the updated summary, Cancel discards unsaved edits, and a failed save keeps the form and entered values. Employee identifiers remain controlled by administrators.

### 1.7.2 Editable Profile Form

The Editable Profile Form submodule allows staff to update personal contact information. Position is displayed as a locked, read-only value and is omitted from profile updates. The profile API also ignores a submitted position and preserves its saved value. Employee identifiers remain controlled by the administrator.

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

The Read Status Management submodule allows staff to mark individual notifications as read or mark all notifications as read. The Clear button removes read notifications from the inbox and keeps unread notifications visible.

## 1.9 Password and Security Module

New passwords entered during account setup or password reset require at least eight characters, an uppercase letter, a lowercase letter, a number, and a special character. The forms display a live requirements checklist and password-confirmation status. The matching Supabase Auth policy must also be configured; existing passwords remain accepted for ordinary sign-in.

When an existing OPD staff authenticator session expires or is revoked, e-OPD signs the browser out fully and returns it to sign-in, including after session restoration. A fresh sign-in still requires authenticator verification. No additional inactivity timer is used.

The Password and Security Module lets OPD staff manage a Clerk username, sign-in methods, required authenticator-app MFA, backup codes, passwords, connected accounts, and active sessions. OPD staff cannot access the personnel workspace or protected APIs until an authenticator is enrolled and the current session has verified the second factor. Protected personnel actions generally require recent strict multi-factor reverification; account-code issuance, older-record connection and pending-request refusal use the current authenticator-backed staff session without an extra prompt. OPD staff retain read-only payment monitoring; payment verification remains with the assigned doctor's secretary.

### Figure 9: Hierarchical Diagram of Password and Security Module

```mermaid
flowchart TB
    M["Password and Security<br/>1.9"]
    M --> A["MFA and Recovery Codes<br/>1.9.1"]
    M --> B["Sign-in Methods and Sessions<br/>1.9.2"]
    M --> C["Email-Verified Password Change<br/>1.9.3"]
```

This figure illustrates the Password and Security Module, which consists of MFA and Recovery Codes, Sign-in Methods and Sessions, and Email-Verified Password Change submodules.

### 1.9.1 MFA and Recovery Codes

The MFA and Recovery Codes submodule provides the required authenticator-app enrollment and one-time backup-code management through Clerk. OPD Staff access remains blocked until authenticator enrollment and second-factor sign-in are complete.

### 1.9.2 Sign-in Methods and Sessions

The Sign-in Methods and Sessions submodule supports password and connected-account management plus active-session review or revocation.

### 1.9.3 Email-Verified Password Change

The Email-Verified Password Change submodule sends a six-digit Clerk code to the staff member's verified primary email before accepting the current and replacement passwords. A successful change revokes the staff member's other sessions.

## 1.10 Schedules Module

The Schedules Module provides read-only monitoring of clinic hours and schedule changes across doctors with active accounts. It uses the staff member's existing OPD Operations permission. Doctors and their assigned secretaries retain schedule management.

### Figure 10: Hierarchical Diagram of Schedules Module

```mermaid
flowchart TB
    M["Schedules<br/>1.10"]
    M --> A["Doctor Schedule List<br/>1.10.1"]
    M --> B["Doctor Schedule Details<br/>1.10.2"]
```

This figure illustrates the Schedules Module, which consists of Doctor Schedule List and Doctor Schedule Details submodules.

### 1.10.1 Doctor Schedule List

The Doctor Schedule List submodule opens on the current hospital date and presents doctor names, specializations, and rooms in a compact table. Staff may choose another date, narrow the list by specialization, or select one doctor. The doctor filter follows the selected specialization. Selecting a doctor's row opens the schedule details; the doctor-name control also supports keyboard selection. Changing a filter or date closes those details.

The view reloads when the application receives a live data-change event or the browser window regains focus. A failed load clears the displayed records and details until a successful update. The list does not book visits, change schedules, or modify patient and queue records.

### 1.10.2 Doctor Schedule Details

The Doctor Schedule Details submodule opens a dialog for the selected doctor, showing the specialization, room when recorded, and by-schedule and by-appointment clinic hours for the selected date. Full-day and timed unavailability are removed from the displayed hours, while additional clinic hours are included. Schedule changes show their times and recorded reasons. A doctor who is not accepting online appointments remains visible with that state identified. Clinic hours do not guarantee a free appointment slot and do not indicate that the queue is open.

The same dialog displays weekly clinic hours immediately, including active recurring schedules that have not ended before the selected date and schedules that start later. By schedule appears on the left and By appointment on the right; narrow screens stack those groups in the same order. Sessions supporting both methods appear in both groups. Each group presents the weekday, clinic hours, and effective dates, with online queue registration opening times in By schedule and appointment duration in By appointment. These recurring hours remain separate from the selected date's schedule changes. Staff may close the dialog through Close or Escape to return to the list.
