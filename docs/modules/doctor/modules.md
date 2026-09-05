# Doctor Modules

The Doctor role provides clinic availability setup, appointment monitoring, patient record review for completed consultations, approved medical request document preparation, profile management, and notification review for the authenticated doctor's own OPD work area. Doctor access is protected by Doctor Module permission and is limited to the doctor's own schedules, appointments, patient records, and related medical requests.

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

This figure illustrates the Schedules Module, which consists of Weekly Schedule Form, Weekly Schedule List, Schedule Status Control, and Clinic Day Cancellation submodules.

### 1.2.1 Weekly Schedule Form

The Weekly Schedule Form submodule lets the doctor add or edit a weekly clinic schedule by selecting the clinic day, start time, end time, patient booking opening time, effective coverage dates, and whether the schedule is active for online booking.

### 1.2.2 Weekly Schedule List

The Weekly Schedule List submodule displays existing weekly clinic schedules with their day, clinic hours, patient booking opening time, effective coverage, and active or inactive state.

### 1.2.3 Schedule Status Control

The Schedule Status Control submodule allows the doctor to edit an existing schedule or delete an active schedule. Deleting a schedule removes it from online booking while preserving existing appointments.

### 1.2.4 Clinic Day Cancellation

The Clinic Day Cancellation submodule allows the doctor to select a weekly schedule and clinic date, then cancel the scheduled patients for that doctor on that date. Affected patient appointments are cancelled and patient notifications are generated.

## 1.3 Appointments Module

The Appointments Module allows the doctor to review today's appointment records by default, filter appointment history or another date when needed, record visit diagnosis after approval, and cancel eligible appointments.

### Figure 3: Hierarchical Diagram of Appointments Module

```mermaid
flowchart TB
    M["Appointments<br/>1.3"]
    M --> A["Appointment Worklist<br/>1.3.1"]
    M --> B["Status and Date Filters<br/>1.3.2"]
    M --> C["Diagnosis Entry<br/>1.3.3"]
    M --> D["Appointment Cancellation<br/>1.3.4"]
```

This figure illustrates the Appointments Module, which consists of Appointment Worklist, Status and Date Filters, Diagnosis Entry, and Appointment Cancellation submodules.

### 1.3.1 Appointment Worklist

The Appointment Worklist submodule opens on the current business date automatically and displays active operational appointments with patient contact information, appointment date and time, source, checkup concern submitted by the patient, status, diagnosis when recorded, and queue details when a queue entry exists. By default, the worklist includes pending, confirmed, checked-in, queued, and in-consultation appointments. Completed consultations leave the default worklist and are reviewed in Patient Records, while the related draft bill is handled in Payments.

### 1.3.2 Status and Date Filters

The Status and Date Filters submodule supports returning to today's active appointments, choosing another appointment date, opening history, and filtering by appointment status, including pending, rejected, confirmed, checked in, in queue, in consultation, completed, cancelled, and no show. Completed, cancelled, rejected, and no-show records appear through explicit filters or history rather than the default active worklist.

### 1.3.3 Diagnosis Entry

The Diagnosis Entry submodule allows the doctor to save or update the diagnosis for approved OPD visits. Diagnosis is stored on the appointment record and appears in the Patient Records module after the consultation is completed.

### 1.3.4 Appointment Cancellation

The Appointment Cancellation submodule allows the doctor to cancel eligible pending, confirmed, checked-in, or queued appointments with an optional note for the patient. Cancellation updates the appointment, clears any active queue entry, and notifies the patient.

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

### 1.4.2 Patient Record Details

The Patient Record Details submodule opens after selecting a patient and displays personal details, hospital patient details, gender when provided, contact information, address, and latest completed OPD visit information for the authenticated doctor.

### 1.4.3 Completed Consultation History

The Completed Consultation History submodule displays completed consultations for the selected patient under the authenticated doctor, including consultation date, schedule type, checkup concern submitted by the patient, and diagnosis recorded by the doctor.

## 1.5 Doctor Profile Module

The Doctor Profile Module lets the doctor maintain professional and contact information used by patients and hospital personnel.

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

The Profile Summary submodule displays read-only identifiers and key doctor details such as license number, specialization, booking type, and room assignment.

### 1.5.2 Professional Information

The Professional Information submodule allows the doctor to update editable personal, contact, department, specialization, room, secretary contact, and professional biography information.

### 1.5.3 Booking Configuration

The Booking Configuration submodule allows the doctor to set whether patients can see the doctor in the booking list and whether the doctor accepts visits by schedule or by appointment.

## 1.6 Medical Requests Module

The Medical Requests Module allows the doctor to prepare approved patient medical document requests, monitor secretary-posted payment readiness, and release prepared documents after secretary payment verification.

### Figure 6: Hierarchical Diagram of Medical Requests Module

```mermaid
flowchart TB
    M["Medical Requests<br/>1.6"]
    M --> A["Preparation Filters<br/>1.6.1"]
    M --> B["Compact Request Worklist<br/>1.6.2"]
    M --> C["Request Details<br/>1.6.3"]
    M --> D["Document Actions<br/>1.6.4"]
```

This figure illustrates the Medical Requests Module, which consists of Preparation Filters, Compact Request Worklist, Request Details, and Document Actions submodules.

### 1.6.1 Preparation Filters

The Preparation Filters submodule separates approved requests that need doctor action from completed, rejected, cancelled, or released request history.

### 1.6.2 Compact Request Worklist

The Compact Request Worklist submodule displays each request in a condensed card with request type, patient name, appointment schedule, request status, payment state, document state, preferred release date, and primary actions.

### 1.6.3 Request Details

The Request Details submodule opens only when the doctor selects View details and shows contact information, request purpose, appointment details, request notes, and prepared document metadata.

### 1.6.4 Document Actions

The Document Actions submodule allows the doctor to upload or replace a prepared PDF, JPG, or PNG document for in-review or ready requests, remove an editable prepared document, and release a prepared document only after the related payment is verified by the secretary.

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

The Read Status Management submodule allows the user to mark individual notifications as read or mark all notifications as read.
