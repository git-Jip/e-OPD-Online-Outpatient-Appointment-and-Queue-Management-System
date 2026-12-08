# Doctor Modules

The Doctor role provides clinic availability setup, appointment monitoring, patient record review for completed consultations, approved medical request document preparation, profile management, and notification review for the authenticated doctor's own OPD work area. Doctor access is protected by Doctor Module permission and is limited to the doctor's own schedules, appointments, patient records, and related medical requests.

Doctor names use `Full Name, MD` throughout operational views, including middle names and personal suffixes. The account menu applies this format only to Doctor accounts; references to doctors use it regardless of the viewer's role. Profile editing retains the separate raw name fields. New certificates and supported offline working copies use the same format, while issued PDFs and verification snapshots remain unchanged.

## 1.1 Doctor Dashboard Module

The Doctor Dashboard Module summarizes the doctor's operational workspace and links the doctor to schedule management, appointment monitoring, and patient records.

### Figure 1: Hierarchical Diagram of Doctor Dashboard Module

```mermaid
flowchart TB
    M["Doctor Dashboard<br/>1.1"]
    M --> A["Clinic Setup Summary<br/>1.1.1"]
    M --> B["Patient Flow Summary<br/>1.1.2"]
    M --> C["Patient Record Summary<br/>1.1.3"]
    M --> D["Workspace Shortcuts<br/>1.1.4"]
```

This figure illustrates the Doctor Dashboard Module, which consists of Clinic Setup Summary, Patient Flow Summary, Patient Record Summary, and Workspace Shortcuts submodules.

### 1.1.1 Clinic Setup Summary

The Clinic Setup Summary submodule presents the doctor's schedule-related work area and reminds the doctor to keep weekly clinic hours and schedule exceptions current.

### 1.1.2 Patient Flow Summary

The Patient Flow Summary submodule summarizes the appointment and queue-facing responsibilities of the doctor, including patient bookings, queue status, and cancellation activity.

### 1.1.3 Patient Record Summary

The Patient Record Summary submodule highlights completed consultations and saved diagnoses as the basis for doctor-side patient record review.

### 1.1.4 Workspace Shortcuts

The Workspace Shortcuts submodule provides direct navigation to schedule management, appointment monitoring, and patient record review so the doctor can move quickly from the dashboard into operational work.

## 1.2 Schedules Module

The Schedules Module allows the doctor to maintain weekly clinic availability, control whether schedules are active for online booking, and cancel scheduled patients for a selected clinic date.

### Figure 2: Hierarchical Diagram of Schedules Module

```mermaid
flowchart TB
    M["Schedules<br/>1.2"]
    M --> A["Weekly Schedule Form<br/>1.2.1"]
    M --> B["Weekly Schedule List<br/>1.2.2"]
    M --> C["Schedule Status Control<br/>1.2.3"]
    M --> D["Clinic Day Cancellation<br/>1.2.4"]
```

This figure illustrates the Schedules Module, which consists of Weekly Schedule Form, Weekly Schedule List, Schedule Status Control, and Clinic Day Cancellation submodules. The module presents the week as seven day sections, each listing that day's booking windows and offering an action to add one, with a day that has no window shown as closed. Each window carries a booking method of by schedule, by appointment, or both, which alone decides what that day accepts. Adding and editing a window both open a focused dialog named for the window being changed.

### 1.2.1 Weekly Schedule Form

The Weekly Schedule Form submodule lets the doctor add or edit a weekly clinic schedule by selecting the clinic day, start time, end time, patient booking opening time, effective coverage dates, and whether the schedule is active for online booking. Add schedule opens with no clinic days selected. The doctor chooses individual days or uses the Weekdays or Full week shortcut before saving.

### 1.2.2 Weekly Schedule List

The Weekly Schedule List submodule displays existing weekly clinic schedules with their day, clinic hours, patient booking opening time, effective coverage, and active or inactive state. Selecting a schedule row opens its edit, clinic date cancellation, and removal actions.

### 1.2.3 Schedule Status Control

The Schedule Status Control submodule allows the doctor to edit an existing schedule or delete an active schedule. Deleting a schedule removes it from online booking while preserving existing appointments.

### 1.2.4 Clinic Day Cancellation

The Clinic Day Cancellation submodule allows the doctor to select a weekly schedule and cancel its clinic date. Confirmation requires a cancellation reason. It records a full-day closure that disables both By schedule and By appointment bookings for that date, including when no patients are booked. Remaining visits in both lanes are cancelled and their patients are notified through in-app notices and PhilSMS when a valid Philippine mobile number is available. Consultations already in progress can finish. Other dates retain their recurring hours.

The clinic date picker uses the Walk-ins calendar. It enables upcoming dates matching the selected schedule's weekday and effective coverage, with full-day cancellations disabled.

Closed clinic dates lists current and upcoming date cancellations and their reasons. Today's affected weekly row displays Cancelled today. The doctor can confirm Reopen clinic date to allow new registrations under the current weekly hours and booking method. Cancelled visits remain cancelled, issued queue numbers are preserved, and other unavailable periods continue to apply. A closed queue session reopens only while the restored clinic has remaining hours.

## 1.3 Appointments Module

The Appointments Module allows the doctor to review today's by-appointment records by default, filter appointment history or another date when needed, record visit diagnoses, and cancel eligible appointments. By-schedule visits appear in Queue.

### Figure 3: Hierarchical Diagram of Appointments Module

```mermaid
flowchart TB
    M["Appointments<br/>1.3"]
    M --> A["Appointment Worklist<br/>1.3.1"]
    M --> B["Appointment Views<br/>1.3.2"]
    M --> C["Diagnosis Entry<br/>1.3.3"]
    M --> D["Appointment Cancellation<br/>1.3.4"]
```

This figure illustrates the Appointments Module, which consists of Appointment Worklist, Appointment Views, Diagnosis Entry, and Appointment Cancellation submodules.

### 1.3.1 Appointment Worklist

The Appointment Worklist submodule opens on the current business date automatically and displays active operational by-appointment visits with patient contact information, appointment date and time, source, checkup concern submitted by the patient, status, diagnosis when recorded, and queue details when a queue entry exists. The worklist includes pending, confirmed, checked-in, queued, and in-consultation appointments. Completed consultations are also available in Patient Records, while the related draft bill is handled in Payments.

### 1.3.2 Appointment Views

Today's appointments shows active bookings for the clinic date. The Other date calendar enables upcoming days with booked appointments, and Show All displays all upcoming bookings. History lists completed, cancelled, rejected, expired, and no-show appointments, including records closed today and future appointments that were cancelled.

Selecting a patient name in Appointments or in the by-schedule Queue opens read-only patient information, including personal and hospital details and completed consultation history under the doctor. This is available for first visits as well as returning patients.

On a prepared device, patient information opens offline from saved clinic records in both booking views. Finish also works offline with or without a diagnosis, survives a reload, and synchronizes when the connection returns. During an authorized outage, Queue includes arrived patients from both booking paths so the combined clinic order can progress.

### 1.3.3 Diagnosis Entry

While connected, the Diagnosis Entry submodule allows the doctor to save or update the diagnosis for a by-appointment visit only while the linked queue entry is `SERVING` and the patient is shown as Now serving. By-schedule visits provide the same action in the patient's Queue row, together with the saved diagnosis. Completed diagnoses remain read-only in Patient Records.

In Appointments and Queue, Finish appears beside Record diagnosis for the patient currently in consultation. The doctor can finish with or without a saved diagnosis.

During authorized offline Queue work, Record diagnosis and Finish appear for only one eligible arrived patient on the current clinic date. An existing serving or called patient takes precedence; otherwise the next waiting patient follows the saved combined queue order and approved priority placement. No Start consultation button is required. Opening or cancelling the editor does not change the visit. Save diagnosis and finish saves the clinical text and completion; Finish preserves an existing diagnosis. The next patient's actions appear only after the encrypted local save succeeds. A failed save keeps the entered text and queue position. If the connection or eligibility changes while editing, entered text stays visible and saving is disabled until the current rules permit it. A paused session permits finishing an already-serving visit, while beginning the next patient requires an open session. Closed sessions and unarrived, historical, future, or other doctors' visits remain ineligible.

Saved completions survive a reload and synchronize in dependency order. The server rechecks ownership, revisions, clinic date, session status, and the combined order before applying each completion atomically with normal billing, patient history, completion notification, and auditing. Duplicate receipts do not repeat these effects. A rejected completion and its dependent visits remain encrypted on the device. The header shows a small, non-clickable offline, pending, or syncing status, without a saved-changes popup or download/clear controls. Settled online conflicts show no badge; their saved work remains protected. Other devices receive the completed visits after synchronization; they cannot share live queue updates during an outage.

### 1.3.4 Appointment Cancellation

Cancel appointments appears for today and next to a selected date under Other date when eligible booked visits are available. A nonblank reason is required. The action cancels eligible by-appointment visits for the scoped doctor on that date, clears related active queue entries, and notifies affected patients. Consultations in progress and by-schedule visits remain available. Appointments can still be booked for the date while its clinic hours are open.

The Queue board provides a separate upper-right Cancel remaining queue action for the selected clinic date. Confirmation requires a cancellation reason and cancels the doctor's remaining by-schedule visits, preserves the current consultation, completed visits and by-appointment bookings, and queues one in-app notice and one PhilSMS cancellation event per cancelled visit. Past clinic dates cannot be cancelled.

## 1.4 Patient Records Module

The Patient Records Module allows the doctor to review patients with completed consultations under the doctor's care, including completed visit concerns, diagnoses, and related patient details.

### Figure 4: Hierarchical Diagram of Patient Records Module

```mermaid
flowchart TB
    M["Patient Records<br/>1.4"]
    M --> A["Completed Patient List<br/>1.4.1"]
    M --> B["Patient Record Details<br/>1.4.2"]
    M --> C["Completed Consultation History<br/>1.4.3"]
```

This figure illustrates the Patient Records Module, which consists of Completed Patient List, Patient Record Details, and Completed Consultation History submodules.

### 1.4.1 Completed Patient List

The Completed Patient List submodule displays patients who have at least one completed consultation with the authenticated doctor. The list supports search by patient name, contact number, or email address and shows visit counts based on completed consultations in the doctor's scope.

Download List downloads a PDF containing all matching patients across every directory page, retaining the search and Active or Archived view within the authenticated doctor's completed-care scope. The output identifies its scope and total count with hospital letterhead and preparation time. List columns contain row number, patient name, hospital number, birth date, gender, and contact details, without Patient type. Loading the full list requires a connection; a failed or cancelled page prevents a partial output. Downloading generates no saved report or retained server file.

### 1.4.2 Patient Record Details

The hospital patient type becomes Existing hospital patient after the first completed consultation. The last hospital visit and previous doctor are maintained automatically from the patient's most recent completed visit, including explicitly verified connected records; the consultation history below remains limited to the authenticated doctor.

The Patient Record Details submodule opens after selecting a patient and displays personal details, hospital patient details, gender when provided, contact information, address, and latest completed OPD visit information for the authenticated doctor.

Print and Download PDF produce personal and hospital details and completed consultation history under the authenticated doctor, with hospital letterhead. History includes consultation dates, schedules, checkup concerns, and diagnoses, with attending doctor details when included in the authorized response. Long history continues across headed PDF pages, and empty history is identified explicitly. Latest OPD visit, unfinished visits, visit status, queue details, and operational controls remain excluded. The same actions appear when patient information is opened from an authorized appointment or queue entry, after its details load. Patient-list outputs remain demographic directories without consultation history.

### 1.4.3 Completed Consultation History

The Completed Consultation History submodule displays completed consultations for the selected patient under the authenticated doctor, including consultation date, schedule type, checkup concern submitted by the patient, and diagnosis recorded by the doctor.

## 1.5 Doctor Profile Module

The Doctor Profile Module lets the doctor maintain professional and contact information used by patients and hospital personnel.

The doctor can preview, replace, or remove their own profile picture. JPG, PNG, and WebP uploads up to 5 MB are supported. New uploads are saved as square WebP pictures up to 512 × 512 pixels at quality 90, without enlarging smaller originals, and must fit a 256 KB stored-file limit. Pictures that cannot fit at that quality are rejected. Existing pictures continue to display, and uploading the original photo again is necessary to improve a previously compressed picture.

### Figure 5: Hierarchical Diagram of Doctor Profile Module

```mermaid
flowchart TB
    M["Doctor Profile<br/>1.5"]
    M --> A["Profile Summary<br/>1.5.1"]
    M --> B["Professional Information<br/>1.5.2"]
    M --> C["Booking Configuration<br/>1.5.3"]
```

This figure illustrates the Doctor Profile Module, which consists of Profile Summary, Professional Information, and Booking Configuration submodules.

### 1.5.1 Profile Summary

The Profile Summary submodule uses a centered layout with an identity band containing photo controls, the doctor's full name, specialization, room, and accepting-appointments state. A three-dot menu overlaid on the bottom-right edge of the profile picture provides Change photo and, when a picture is saved, Remove photo. Its white circular button uses filled dots, a border, and a shadow to remain visible against the picture. The Your details card groups personal, professional, secretary, booking, and biography information in responsive definition lists. Edit profile opens grouped editable fields and a footer with Save, Cancel, and an unsaved-changes indicator. The identity band continues to show saved profile values during editing. Save returns to the updated summary, Cancel discards unsaved edits, and a failed save keeps the form and entered values. The license number remains controlled by administrators.

### 1.5.2 Professional Information

The Professional Information submodule allows the doctor to update editable personal, contact, room, secretary contact, and professional biography information. Specialization and sub-specialization remain visible with Locked indicators in the profile summary and editing form and can be changed only by administrators. Doctor profile saves omit both fields, and submitted values cannot replace or clear the current administrator-assigned values.

### 1.5.3 Booking Configuration

The Booking Configuration submodule allows the doctor to set whether patients can see the doctor in the booking list and whether the doctor accepts visits by schedule or by appointment.

## 1.6 Certificates & Requests Module

The Certificates & Requests Module allows the doctor to manage their certificates, prepare approved patient medical document requests, and monitor secretary-posted payment readiness. Prepared online documents are sent automatically after their own bill is verified. The assigned secretary receives a payment notification and completes hospital pickup after physical handover.

### Figure 6: Hierarchical Diagram of Certificates & Requests Module

```mermaid
flowchart TB
    M["Certificates & Requests<br/>1.6"]
    M --> A["Preparation Filters<br/>1.6.1"]
    M --> B["Compact Request Worklist<br/>1.6.2"]
    M --> C["Request Details<br/>1.6.3"]
    M --> D["Document Actions<br/>1.6.4"]
    M --> E["Certificate Records<br/>1.6.5"]
```

This figure illustrates the Certificates & Requests Module, which consists of Preparation Filters, Compact Request Worklist, Request Details, Document Actions, and Certificate Records submodules.

### 1.6.1 Preparation Filters

The Preparation Filters submodule separates requests that need doctor action from completed, rejected, cancelled, or released request history. New patient-portal requests become available only after their own payment is verified. Automatically generated Proof of visit requests do not enter the doctor preparation worklist. Existing requests retain their prior workflow.

### 1.6.2 Compact Request Worklist

The Compact Request Worklist submodule displays each request in a condensed card with request type, patient name, appointment schedule, request status, payment state, document state, preferred release date, and primary actions.

### 1.6.3 Request Details

The Request Details submodule opens only when the doctor selects View details and shows contact information, request purpose, appointment details, request notes, and prepared document metadata. Prepared medical certificates include their issue date and optional valid-until date.

For an unprepared paid patient-portal request, Cannot issue opens a reason form. Confirming informs the patient and records a full-refund obligation when money was received. The document remains closed while the assigned secretary handles the completed hospital refund; its payment history is preserved.

### 1.6.4 Document Actions

The Document Actions submodule allows the doctor to upload or replace a prepared PDF, JPG, or PNG document for in-review or ready requests and remove an editable prepared document. Online documents are released automatically when both preparation and verification of the request's own payment are complete, including payment received before preparation. Medical certificate upload requires an issue date, defaulted to the current hospital date, and provides an optional doctor-controlled valid-until date. File selection is retained immediately, invalid type, size, or certificate date order is reported before upload, progress remains visible during transfer, background worklist refresh pauses until completion, and document uploads use a longer request timeout than ordinary page data.

### 1.6.5 Certificate Records

The certificate editor obtains the doctor's name and specialization automatically and omits their read-only form fields. The selected patient name and automatic issue date stay in their inputs without repeated selected-patient or automatic-fill helper lines. Certificate submission errors and action confirmations appear as upper-right toasts instead of banners inside the form; repeated invalid submissions show the error again. Unsaved-change decisions and signature-specific guidance remain with their controls. Certificate generation retains the same patient and doctor metadata and validation.

Selecting Patient has no hospital record in the system permits a manually entered patient name, optional Birthdate, and optional Address of up to 500 characters. Address replaces the Age (years) field in the editor. Birthdate and address are retained when saving and reopening a draft or changing its layout. The Predefined PDF calculates the recipient's age from birthdate at issuance and includes the entered address. Invalid dates and birthdates after the issue date are rejected. These details belong to the certificate and its request; the certificate does not create a hospital patient record, and delivery remains hospital pickup.

The Predefined and Blank layouts use the reference stationery with segmented teal strips, the upper-left hospital logo and Outpatient Department label, centered serif heading, reference and issue-date row, diagonal BBHMC watermark, lower-left verification box, and lower-right saved signature, doctor name, and PRC license number. The Predefined body retains patient name, age at issuance calculated from the full birth date, recorded address, linked examination date, Findings and diagnosis, rest instructions, and optional validity date. Newly generated predefined PDFs and offline working copies omit the Remarks and Recommendations section and automatic request-purpose paragraph. Saved purposes and recommendations remain in the record. Unknown details remain identified as not recorded; the Blank body retains its separate editor. Offline working copies share the letterhead with pending-sync identification and receive verification only after synchronization and issuance. Existing issued documents and snapshots remain unchanged.

Proof of visit uses the attending doctor's saved signature automatically after verified payment, together with consultation-confirmation wording rather than a separate medical assessment. A saved signature and license number are required before a patient can request this option. The issuance snapshot retains the signature revision and image used for that document. These proofs do not enter the doctor's preparation worklist.

The Certificate Records submodule groups the doctor's certificates into Drafts, With secretary, and Sent / completed. The More actions menu offers Delete for sent or completed certificates and Delete draft for eligible unfinished drafts. Deleting a sent or completed entry requires a connection and confirmation. It removes the entry from the doctor's list and preserves the signed PDF, patient access, payment history, and verification. Previously archived entries stay out of the list.

## 1.7 Notifications Module

The Notifications Module provides in-app notification access for appointment, queue, payment, and medical request updates associated with the authenticated user.

### Figure 7: Hierarchical Diagram of Notifications Module

```mermaid
flowchart TB
    M["Notifications<br/>1.7"]
    M --> A["Notification Dropdown<br/>1.7.1"]
    M --> B["Notification List<br/>1.7.2"]
    M --> C["Read Status Management<br/>1.7.3"]
```

This figure illustrates the Notifications Module, which consists of Notification Dropdown, Notification List, and Read Status Management submodules.

### 1.7.1 Notification Dropdown

The Notification Dropdown submodule displays recent in-app notifications from the top navigation and provides quick access to related records where available.

### 1.7.2 Notification List

The Notification List submodule displays persisted notifications for the signed-in user, including unread filtering and notification details.

### 1.7.3 Read Status Management

The Read Status Management submodule allows the user to mark individual notifications as read or mark all notifications as read. The Clear button removes read notifications from the inbox and keeps unread notifications visible.

## 1.8 Password and Security Module

New passwords entered during account setup or password reset require at least eight characters, an uppercase letter, a lowercase letter, a number, and a special character. The forms display a live requirements checklist and password-confirmation status. The matching Supabase Auth policy must also be configured; existing passwords remain accepted for ordinary sign-in.

When an existing doctor authenticator session expires or is revoked, e-OPD signs the browser out fully and returns it to sign-in, including after session restoration. A fresh sign-in still requires authenticator verification. No additional inactivity timer is used.

The Password and Security Module lets the doctor manage a Clerk username, sign-in methods, required authenticator-app MFA, backup codes, passwords, connected accounts, and active sessions. The doctor cannot access the personnel workspace or protected APIs until an authenticator is enrolled and the current session has verified the second factor. Uploading, replacing, or deleting a patient medical document requires recent strict multi-factor reverification. Releasing a prepared document uses the signed-in session without an extra challenge and still requires verified payment.

### Figure 8: Hierarchical Diagram of Password and Security Module

```mermaid
flowchart TB
    M["Password and Security<br/>1.8"]
    M --> A["MFA and Recovery Codes<br/>1.8.1"]
    M --> B["Sign-in Methods and Sessions<br/>1.8.2"]
    M --> C["Document-Action Reverification<br/>1.8.3"]
    M --> D["Email-Verified Password Change<br/>1.8.4"]
```

This figure illustrates the Password and Security Module, which consists of MFA and Recovery Codes, Sign-in Methods and Sessions, Document-Action Reverification, and Email-Verified Password Change submodules.

### 1.8.1 MFA and Recovery Codes

The MFA and Recovery Codes submodule provides the required authenticator-app enrollment and one-time backup-code management through Clerk. Doctor access remains blocked until authenticator enrollment and second-factor sign-in are complete.

### 1.8.2 Sign-in Methods and Sessions

The Sign-in Methods and Sessions submodule supports password and connected-account management plus active-session review or revocation.

### 1.8.3 Document-Action Reverification

The Document-Action Reverification submodule prompts the doctor for fresh multi-factor proof before document upload, replacement, or deletion and retries the original operation only after successful verification. Document release does not request this additional challenge.

### 1.8.4 Email-Verified Password Change

The Email-Verified Password Change submodule sends a six-digit Clerk code to the doctor's verified primary email before accepting the current and replacement passwords. A successful change revokes the doctor's other sessions.
