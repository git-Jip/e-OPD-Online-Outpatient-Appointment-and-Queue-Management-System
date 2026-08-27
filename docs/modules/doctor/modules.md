# Doctor Modules

The Doctor role provides clinic availability setup, appointment monitoring, profile management, and notification review for the authenticated doctor's own OPD work area. Doctor access is protected by Doctor Module permission and is limited to the doctor's own schedules and appointments.

## 1.1 Doctor Dashboard Module

The Doctor Dashboard Module summarizes the doctor's operational workspace and links the doctor to schedule management and appointment monitoring.

### Figure 1: Hierarchical Diagram of Doctor Dashboard Module

```mermaid
flowchart TB
    M["Doctor Dashboard<br/>1.1"]
    M --> A["Clinic Setup Summary<br/>1.1.1"]
    M --> B["Patient Flow Summary<br/>1.1.2"]
    M --> C["Workspace Shortcuts<br/>1.1.3"]
```

This figure illustrates the Doctor Dashboard Module, which consists of Clinic Setup Summary, Patient Flow Summary, and Workspace Shortcuts submodules.

### 1.1.1 Clinic Setup Summary

The Clinic Setup Summary submodule presents the doctor's schedule-related work area and reminds the doctor to keep weekly clinic hours and schedule exceptions current.

### 1.1.2 Patient Flow Summary

The Patient Flow Summary submodule summarizes the appointment and queue-facing responsibilities of the doctor, including patient bookings, queue status, and cancellation activity.

### 1.1.3 Workspace Shortcuts

The Workspace Shortcuts submodule provides direct navigation to schedule management and appointment monitoring so the doctor can move quickly from the dashboard into operational work.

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

The Appointments Module allows the doctor to review appointment records, filter appointment history, and cancel eligible appointments.

### Figure 3: Hierarchical Diagram of Appointments Module

```mermaid
flowchart TB
    M["Appointments<br/>1.3"]
    M --> A["Appointment Worklist<br/>1.3.1"]
    M --> B["Status and Date Filters<br/>1.3.2"]
    M --> C["Appointment Cancellation<br/>1.3.3"]
```

This figure illustrates the Appointments Module, which consists of Appointment Worklist, Status and Date Filters, and Appointment Cancellation submodules.

### 1.3.1 Appointment Worklist

The Appointment Worklist submodule displays the doctor's appointments with patient contact information, appointment date and time, source, reason for visit, status, and queue details when a queue entry exists.

### 1.3.2 Status and Date Filters

The Status and Date Filters submodule supports filtering appointments by appointment date, history view, and appointment status, including pending, rejected, confirmed, checked in, in queue, in consultation, completed, cancelled, and no show.

### 1.3.3 Appointment Cancellation

The Appointment Cancellation submodule allows the doctor to cancel eligible pending, confirmed, checked-in, or queued appointments with an optional note for the patient. Cancellation updates the appointment, clears any active queue entry, and notifies the patient.

## 1.4 Doctor Profile Module

The Doctor Profile Module lets the doctor maintain professional and contact information used by patients and hospital personnel.

### Figure 4: Hierarchical Diagram of Doctor Profile Module

```mermaid
flowchart TB
    M["Doctor Profile<br/>1.4"]
    M --> A["Profile Summary<br/>1.4.1"]
    M --> B["Professional Information<br/>1.4.2"]
    M --> C["Booking Configuration<br/>1.4.3"]
```

This figure illustrates the Doctor Profile Module, which consists of Profile Summary, Professional Information, and Booking Configuration submodules.

### 1.4.1 Profile Summary

The Profile Summary submodule displays read-only identifiers and key doctor details such as license number, specialization, booking type, and room assignment.

### 1.4.2 Professional Information

The Professional Information submodule allows the doctor to update editable personal, contact, department, specialization, room, secretary contact, and professional biography information.

### 1.4.3 Booking Configuration

The Booking Configuration submodule allows the doctor to set whether patients can see the doctor in the booking list and whether the doctor accepts visits by schedule or by appointment.

## 1.5 Notifications Module

The Notifications Module provides in-app notification access for appointment, queue, payment, and medical request updates associated with the authenticated user.

### Figure 5: Hierarchical Diagram of Notifications Module

```mermaid
flowchart TB
    M["Notifications<br/>1.5"]
    M --> A["Notification Dropdown<br/>1.5.1"]
    M --> B["Notification List<br/>1.5.2"]
    M --> C["Read Status Management<br/>1.5.3"]
```

This figure illustrates the Notifications Module, which consists of Notification Dropdown, Notification List, and Read Status Management submodules.

### 1.5.1 Notification Dropdown

The Notification Dropdown submodule displays recent in-app notifications from the top navigation and provides quick access to related records where available.

### 1.5.2 Notification List

The Notification List submodule displays persisted notifications for the signed-in user, including unread filtering and notification details.

### 1.5.3 Read Status Management

The Read Status Management submodule allows the user to mark individual notifications as read or mark all notifications as read.
