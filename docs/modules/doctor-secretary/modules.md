# Doctor Secretary Modules

The Doctor Secretary role provides schedule control, appointment request review, queue monitoring and patient notification actions, patient directory access, medical request intake review, post-consultation charge entry, payment verification, profile management, and notifications for the assigned doctor. Doctor secretary access uses Doctor Module permission and secretary-only routes for assigned-doctor requests and charge records.

## 1.1 Secretary Dashboard Module

The Secretary Dashboard Module summarizes the assigned doctor's clinic calendar, queue, appointments, medical requests, and payments, then provides shortcuts into the secretary's daily work areas.

### Figure 1: Hierarchical Diagram of Secretary Dashboard Module

```mermaid
flowchart TB
    M["Secretary Dashboard<br/>1.1"]
    M --> A["Daily Focus Summary<br/>1.1.1"]
    M --> B["Operational Summary Cards<br/>1.1.2"]
    M --> C["Workspace Shortcuts<br/>1.1.3"]
```

This figure illustrates the Secretary Dashboard Module, which consists of Daily Focus Summary, Operational Summary Cards, and Workspace Shortcuts submodules.

### 1.1.1 Daily Focus Summary

The Daily Focus Summary submodule highlights queue visibility, document readiness, and charge entry as the secretary's primary daily responsibilities.

### 1.1.2 Operational Summary Cards

The Operational Summary Cards submodule presents the major secretary work areas, including clinic calendar synchronization, assigned doctor queue visibility, appointment monitoring, medical request intake review, payment verification, and charge entry.

### 1.1.3 Workspace Shortcuts

The Workspace Shortcuts submodule links the secretary to schedule control, appointment monitoring, queue viewing, medical request review, payment verification, and consultation charge entry.

## 1.2 Schedules Module

The Schedules Module allows the secretary to maintain the assigned doctor's weekly clinic hours and cancel scheduled patients for a selected clinic day.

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

The Weekly Schedule Form submodule lets the secretary add or edit the assigned doctor's weekly schedule by setting the clinic day, start time, end time, patient booking opening time, effective coverage dates, and active booking state.

### 1.2.2 Weekly Schedule List

The Weekly Schedule List submodule displays the assigned doctor's weekly schedules with their clinic day, time range, patient booking opening time, effective coverage, and active or inactive state.

### 1.2.3 Schedule Status Control

The Schedule Status Control submodule allows the secretary to edit a schedule or delete an active schedule while preserving existing appointments.

### 1.2.4 Clinic Day Cancellation

The Clinic Day Cancellation submodule allows the secretary to cancel the scheduled patients for the assigned doctor's selected weekly schedule and clinic date. The affected appointments are cancelled and patient notifications are sent.

## 1.3 Appointments Module

The Appointments Module allows the secretary to approve or reject patient appointment requests, monitor today's approved appointments, review appointment history, and cancel eligible appointments for the assigned doctor.

### Figure 3: Hierarchical Diagram of Appointments Module

```mermaid
flowchart TB
    M["Appointments<br/>1.3"]
    M --> A["Appointment Request List<br/>1.3.1"]
    M --> B["Approval and Rejection Review<br/>1.3.2"]
    M --> C["Today and History Views<br/>1.3.3"]
    M --> D["Appointment Cancellation<br/>1.3.4"]
```

This figure illustrates the Appointments Module, which consists of Appointment Request List, Approval and Rejection Review, Today and History Views, and Appointment Cancellation submodules.

### 1.3.1 Appointment Request List

The Appointment Request List submodule displays pending appointment requests and active appointment records for the assigned doctor with patient contact details, appointment date and time, request source, checkup concern, status, and queue information when available. Completed consultations leave the default appointment worklist and continue in Patient Records and Payments.

### 1.3.2 Approval and Rejection Review

The Approval and Rejection Review submodule allows the secretary to approve pending appointment requests into confirmed appointments or reject requests with an optional patient-facing note. The patient is notified of the review result.

### 1.3.3 Today and History Views

The Today and History Views submodule provides views for pending requests, today's active appointments, and appointment history, with date and status filters for appointment monitoring. Completed, cancelled, rejected, and no-show appointments remain available through explicit status filters or history.

### 1.3.4 Appointment Cancellation

The Appointment Cancellation submodule allows the secretary to cancel eligible pending, confirmed, checked-in, or queued appointments for the assigned doctor with an optional note for the patient. Cancellation updates the appointment, clears any active queue entry, and sends a patient notification.

## 1.4 Queue Module

The Queue Module gives the secretary operational visibility into the assigned doctor's queue for a selected date and supports patient call and notification actions for queue movement.

### Figure 4: Hierarchical Diagram of Queue Module

```mermaid
flowchart TB
    M["Queue<br/>1.4"]
    M --> A["Queue Date Selector<br/>1.4.1"]
    M --> B["Queue Summary<br/>1.4.2"]
    M --> C["Now Serving Panel<br/>1.4.3"]
    M --> D["Queue Board<br/>1.4.4"]
    M --> E["Queue Call and Notification Actions<br/>1.4.5"]
```

This figure illustrates the Queue Module, which consists of Queue Date Selector, Queue Summary, Now Serving Panel, Queue Board, and Queue Call and Notification Actions submodules.

### 1.4.1 Queue Date Selector

The Queue Date Selector submodule lets the secretary select the queue date to monitor for the assigned doctor's appointments. Today's queue opens on the current date by default and automatically assigns generated queue numbers to confirmed or checked-in appointments that are ready for today's queue.

### 1.4.2 Queue Summary

The Queue Summary submodule displays counts for active line, ready-to-assign fallback items, waiting, and completed queue entries for the selected date.

### 1.4.3 Now Serving Panel

The Now Serving Panel submodule shows the currently serving queue number, patient name, appointment time, checkup concern, and active queue count when a patient is in service.

### 1.4.4 Queue Board

The Queue Board submodule lists queued appointments by queue number with patient details, appointment time, appointment status, queue status, and active line position when available. The board refreshes automatically and performs same-day automatic queue-number assignment for eligible confirmed or checked-in appointments.

### 1.4.5 Queue Call and Notification Actions

The Queue Call and Notification Actions submodule allows the secretary to mark waiting or skipped queue entries as called and to send in-app queue notifications when the patient is near their turn or should proceed for service.

## 1.5 Patients Module

The Patients Module provides a directory of patients connected to the assigned doctor's OPD appointments.

### Figure 5: Hierarchical Diagram of Patients Module

```mermaid
flowchart TB
    M["Patients<br/>1.5"]
    M --> A["Patient Search<br/>1.5.1"]
    M --> B["Patient Name List<br/>1.5.2"]
    M --> C["Patient Record Details<br/>1.5.3"]
```

This figure illustrates the Patients Module, which consists of Patient Search, Patient Name List, and Patient Record Details submodules.

### 1.5.1 Patient Search

The Patient Search submodule allows the secretary to search patients by name or related patient information within the assigned doctor's patient scope.

### 1.5.2 Patient Name List

The Patient Name List submodule displays matching patients by patient name only, keeping the directory compact for scanning.

### 1.5.3 Patient Record Details

The Patient Record Details submodule opens after selecting a patient name and displays the patient's contact information, email address, gender when provided, birth date, hospital patient details, address, total OPD visits, latest checkup concern, doctor's diagnosis when available, and latest appointment status for the assigned doctor.

## 1.6 Medical Requests Module

The Medical Requests Module allows the secretary to review patient medical document requests connected to the assigned doctor's appointments and send approved requests to the doctor for document preparation.

### Figure 6: Hierarchical Diagram of Medical Requests Module

```mermaid
flowchart TB
    M["Medical Requests<br/>1.6"]
    M --> A["Request Summary and Filters<br/>1.6.1"]
    M --> B["Request Review Cards<br/>1.6.2"]
    M --> C["Preparation Handoff<br/>1.6.3"]
    M --> D["Request Status Actions<br/>1.6.4"]
```

This figure illustrates the Medical Requests Module, which consists of Request Summary and Filters, Request Review Cards, Preparation Handoff, and Request Status Actions submodules.

### 1.6.1 Request Summary and Filters

The Request Summary and Filters submodule displays counts for matching, pending, in-review, and ready requests, and filters the list by all, pending, in review, ready, released, or rejected status.

### 1.6.2 Request Review Cards

The Request Review Cards submodule displays each medical request with request type, patient contact information, purpose, preferred release date, linked appointment information, details, current status, and rejection reason when present.

### 1.6.3 Preparation Handoff

The Preparation Handoff submodule sends approved requests to the assigned doctor for document upload, replacement, removal, and release. Secretary-side payment verification is still required before the doctor can release a prepared document.

### 1.6.4 Request Status Actions

The Request Status Actions submodule supports moving pending requests to in review or rejected. Rejection requires a reason for the patient.

## 1.7 Payments Module

The Payments Module allows the secretary to record final consultation charges for completed appointments under the assigned doctor and monitor the resulting payment records.

### Figure 7: Hierarchical Diagram of Payments Module

```mermaid
flowchart TB
    M["Payments<br/>1.7"]
    M --> A["Payment Worklist<br/>1.7.1"]
    M --> B["Charge Entry Form<br/>1.7.2"]
```

This figure illustrates the Payments Module, which consists of Payment Worklist and Charge Entry Form submodules.

### 1.7.1 Payment Worklist

The Payment Worklist submodule lists assigned-doctor payment records by active worklist or history view, payment type, and patient-name search text, using compact rows that show patient context, amount due, posted state, pay-onsite requests, checkout state when present, and verification state. The table has no separate action column; selecting an eligible worklist row opens the patient review panel. The single History button switches to verified payment records.

### 1.7.2 Charge Entry Form

The Charge Entry Form submodule lets the secretary select a completed patient visit or submitted medical request from the payment worklist and review a compact patient and bill summary first. Completed consultations begin as secretary-only draft bills so the secretary can add additional services or discounts before the patient sees the bill. Saving the final charge posts the bill to the patient. Bill line items stay behind a bill-breakdown control, while charge editing fields, additional service rows, discount entry, and onsite payment fields open in focused dialogs only when the secretary chooses to edit the bill or record an onsite payment. Pending secretary-recorded onsite payments open in the same selected patient panel with reference details so the secretary can verify or reject them before verified payments move to history. Online paid records may enter history automatically after a valid paid webhook verifies the posted amount.

## 1.8 Secretary Profile Module

The Secretary Profile Module lets the secretary maintain personal and position information while showing the assigned doctor context.

### Figure 8: Hierarchical Diagram of Secretary Profile Module

```mermaid
flowchart TB
    M["Secretary Profile<br/>1.8"]
    M --> A["Profile Summary<br/>1.8.1"]
    M --> B["Assigned Doctor Context<br/>1.8.2"]
    M --> C["Editable Profile Form<br/>1.8.3"]
```

This figure illustrates the Secretary Profile Module, which consists of Profile Summary, Assigned Doctor Context, and Editable Profile Form submodules.

### 1.8.1 Profile Summary

The Profile Summary submodule displays the secretary's employee number, position, name, email, and contact details.

### 1.8.2 Assigned Doctor Context

The Assigned Doctor Context submodule displays the doctor supported by the secretary, including the doctor's name, specialization, and room when available.

### 1.8.3 Editable Profile Form

The Editable Profile Form submodule allows the secretary to update personal contact information and position details, while locked identifiers remain controlled by the administrator.

## 1.9 Notifications Module

The Notifications Module provides in-app notification access for updates associated with the authenticated secretary account.

### Figure 9: Hierarchical Diagram of Notifications Module

```mermaid
flowchart TB
    M["Notifications<br/>1.9"]
    M --> A["Notification Dropdown<br/>1.9.1"]
    M --> B["Notification List<br/>1.9.2"]
    M --> C["Read Status Management<br/>1.9.3"]
```

This figure illustrates the Notifications Module, which consists of Notification Dropdown, Notification List, and Read Status Management submodules.

### 1.9.1 Notification Dropdown

The Notification Dropdown submodule displays recent notifications from the top navigation and provides quick access to related records where available.

### 1.9.2 Notification List

The Notification List submodule displays persisted notifications for the secretary account, including unread filtering and notification details.

### 1.9.3 Read Status Management

The Read Status Management submodule allows the secretary to mark individual notifications as read or mark all notifications as read.
