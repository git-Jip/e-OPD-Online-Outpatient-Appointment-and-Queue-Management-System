# Patient Modules

The Patient role provides profile completion, appointment request submission, appointment history, medical request management, payment submission, queue monitoring, and notifications for the authenticated patient's own records. Patient routes require Patient Portal permission and profile completion before appointment, queue, payment, and medical request workflows are available.

## 1.1 Patient Dashboard Module

The Patient Dashboard Module gives the patient a current overview of queue position, appointment tasks, payments, medical requests, and next steps for OPD visits.

### Figure 1: Hierarchical Diagram of Patient Dashboard Module

```mermaid
flowchart TB
    M["Patient Dashboard<br/>1.1"]
    M --> A["Live Queue Monitor<br/>1.1.1"]
    M --> B["Quick Action Grid<br/>1.1.2"]
    M --> C["Next Step Guide<br/>1.1.3"]
```

This figure illustrates the Patient Dashboard Module, which consists of Live Queue Monitor, Quick Action Grid, and Next Step Guide submodules.

### 1.1.1 Live Queue Monitor

The Live Queue Monitor submodule displays the patient's active queue number, currently serving number, doctor, specialization, room, queue status, people ahead, and visit date. The dashboard queue view refreshes automatically.

### 1.1.2 Quick Action Grid

The Quick Action Grid submodule links the patient to appointment booking, medical requests, payments, appointment history, and the full queue view.

### 1.1.3 Next Step Guide

The Next Step Guide submodule gives the patient a concise checklist for booking an appointment, checking queue information, and monitoring the queue number.

## 1.2 Book Appointment Module

The Book Appointment Module allows the patient to choose a doctor, review availability, select an appointment time, and submit an appointment request for secretary approval.

### Figure 2: Hierarchical Diagram of Book Appointment Module

```mermaid
flowchart TB
    M["Book Appointment<br/>1.2"]
    M --> A["Doctor Selection<br/>1.2.1"]
    M --> B["Availability Calendar<br/>1.2.2"]
    M --> C["Time Slot Selection<br/>1.2.3"]
    M --> D["Appointment Request Submission<br/>1.2.4"]
```

This figure illustrates the Book Appointment Module, which consists of Doctor Selection, Availability Calendar, Time Slot Selection, and Appointment Request Submission submodules.

### 1.2.1 Doctor Selection

The Doctor Selection submodule displays active doctors who accept appointments and allows the patient to filter by doctor field, review clinic details, and select a doctor.

### 1.2.2 Availability Calendar

The Availability Calendar submodule shows monthly availability for the selected doctor and prevents selection of past dates. For by-schedule doctors, patient booking is limited to the scheduled day and the configured booking opening time.

### 1.2.3 Time Slot Selection

The Time Slot Selection submodule displays available appointment times for the selected doctor and date. By-schedule availability uses the doctor's schedule slots, while by-appointment booking accepts a selected appointment time subject to validation.

### 1.2.4 Appointment Request Submission

The Appointment Request Submission submodule records the selected doctor, date, time, and checkup concern. Submitted patient bookings are saved as pending appointment requests and do not enter the active queue until approved.

## 1.3 Appointment History Module

The Appointment History Module allows the patient to review appointment requests, confirmed visits, cancellations, rejections, queue details, appointment status history, and verified payment history.

### Figure 3: Hierarchical Diagram of Appointment History Module

```mermaid
flowchart TB
    M["Appointment History<br/>1.3"]
    M --> A["Appointment List<br/>1.3.1"]
    M --> B["Appointment Status Details<br/>1.3.2"]
    M --> C["Patient Cancellation<br/>1.3.3"]
    M --> D["Payment History<br/>1.3.4"]
```

This figure illustrates the Appointment History Module, which consists of Appointment List, Appointment Status Details, Patient Cancellation, and Payment History submodules.

### 1.3.1 Appointment List

The Appointment List submodule displays the patient's own appointments with doctor information, appointment date and time, source, checkup concern, and current status.

### 1.3.2 Appointment Status Details

The Appointment Status Details submodule shows supporting appointment information such as queue number, queue status, rejection reason, and cancellation reason when those values exist.

### 1.3.3 Patient Cancellation

The Patient Cancellation submodule allows the patient to cancel eligible pending, confirmed, or waiting queue appointments with an optional reason. Cancellation updates the appointment and clears any active queue entry.

### 1.3.4 Payment History

The Payment History submodule lists verified payment records from consultations and medical requests as read-only history. It shows payment source, doctor context when available, amount due, amount paid, method, paid date, and reference details when present.

## 1.4 Medical Requests Module

The Medical Requests Module allows the patient to request medical documents, see the price for each request type, track request status, download released documents, and cancel eligible requests.

### Figure 4: Hierarchical Diagram of Medical Requests Module

```mermaid
flowchart TB
    M["Medical Requests<br/>1.4"]
    M --> A["Request Price Reference<br/>1.4.1"]
    M --> B["Medical Request Form<br/>1.4.2"]
    M --> C["Request Tracking List<br/>1.4.3"]
    M --> D["Document Download and Cancellation<br/>1.4.4"]
```

This figure illustrates the Medical Requests Module, which consists of Request Price Reference, Medical Request Form, Request Tracking List, and Document Download and Cancellation submodules.

### 1.4.1 Request Price Reference

The Request Price Reference submodule displays the active price associated with each medical request type, including medical certificate, medical abstract, prescription copy, laboratory request, and other request categories when configured.

### 1.4.2 Medical Request Form

The Medical Request Form submodule lets the patient create a request by selecting a request type, linking an appointment when applicable, entering the purpose, adding details, and choosing a preferred release date.

### 1.4.3 Request Tracking List

The Request Tracking List submodule displays the patient's medical requests with request type, purpose, preferred release date, linked appointment information, price, current status, review or release timestamps, and rejection reason when present.

### 1.4.4 Document Download and Cancellation

The Document Download and Cancellation submodule lets the patient download a prepared document after release and cancel pending or in-review medical requests when cancellation is still allowed.

## 1.5 Payments Module

The Payments Module allows the patient to view existing OPD charges, open online checkout when configured, or request cash payment onsite.

### Figure 5: Hierarchical Diagram of Payments Module

```mermaid
flowchart TB
    M["Payments<br/>1.5"]
    M --> A["Payment List<br/>1.5.1"]
    M --> B["Amount Due Details<br/>1.5.2"]
    M --> C["Payment Submission<br/>1.5.3"]
```

This figure illustrates the Payments Module, which consists of Payment List, Amount Due Details, and Payment Submission submodules.

### 1.5.1 Payment List

The Payment List submodule displays only payment records posted by the secretary, with appointment, walk-in, or medical request context, doctor, service price rule, bill line items, method, provider, reference, checkout state when present, rejection reason, and verification status. The default payment list shows active unpaid, pending, and rejected bills only; verified payments are excluded from the Payments page and appear only through the patient History module's Payment history tab. Consultation and medical request draft bills remain hidden until the secretary posts the final bill.

### 1.5.2 Amount Due Details

The Amount Due Details submodule presents bill breakdown, subtotal, discount, and amount due for each recorded charge so the patient can review the final amount before paying.

### 1.5.3 Payment Submission

The Payment Submission submodule allows the patient to choose online payment or cash onsite from a compact two-option selector for unpaid or rejected posted bills. If the patient chooses Cash, the system records a pay-onsite request only; the payment remains unpaid until the secretary records the received cash. Onsite payments recorded by a secretary move to pending secretary verification, while valid paid webhooks verify online payments automatically when the amount covers the posted bill. After a successful hosted checkout redirect, the patient payment page also asks the server to re-check the checkout session status so local tunnel or webhook delivery delays do not leave paid bills marked unpaid.

## 1.6 Queue Module

The Queue Module provides detailed live queue monitoring for the patient's active queue entries.

### Figure 6: Hierarchical Diagram of Queue Module

```mermaid
flowchart TB
    M["Queue<br/>1.6"]
    M --> A["Queue Cards<br/>1.6.1"]
    M --> B["Queue Position Details<br/>1.6.2"]
    M --> C["Priority Status Display<br/>1.6.3"]
```

This figure illustrates the Queue Module, which consists of Queue Cards, Queue Position Details, and Priority Status Display submodules.

### 1.6.1 Queue Cards

The Queue Cards submodule displays each active queue entry for the patient with queue number, queue status, doctor, and specialization.

### 1.6.2 Queue Position Details

The Queue Position Details submodule shows people ahead and the currently serving number so the patient can monitor progress before and during the visit.

### 1.6.3 Priority Status Display

The Priority Status Display submodule shows priority verification status when a priority request exists for the patient's queue entry.

## 1.7 Patient Profile Module

The Patient Profile Module allows the patient to complete or update the personal, contact, address, and hospital record information required for patient portal use.

### Figure 7: Hierarchical Diagram of Patient Profile Module

```mermaid
flowchart TB
    M["Patient Profile<br/>1.7"]
    M --> A["Patient Type Selection<br/>1.7.1"]
    M --> B["Patient Information Form<br/>1.7.2"]
    M --> C["Hospital History Fields<br/>1.7.3"]
```

This figure illustrates the Patient Profile Module, which consists of Patient Type Selection, Patient Information Form, and Hospital History Fields submodules.

### 1.7.1 Patient Type Selection

The Patient Type Selection submodule appears when profile completion is required and asks whether the user is a new patient or an existing hospital patient.

### 1.7.2 Patient Information Form

The Patient Information Form submodule collects and updates the patient's name, email, contact number, gender when provided, date of birth, address, city, province, and postal code.

### 1.7.3 Hospital History Fields

The Hospital History Fields submodule appears for existing hospital patients and captures prior hospital visit information such as last visit date and previous doctor.

## 1.8 Notifications Module

The Notifications Module provides in-app notification access for appointment, queue, payment, and medical request updates for the patient.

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

The Notification Dropdown submodule displays recent notifications from the top navigation and includes patient-specific mailbox access for medical request updates.

### 1.8.2 Notification List

The Notification List submodule displays persisted notifications for the patient account, including unread filtering and notification details.

### 1.8.3 Read Status Management

The Read Status Management submodule allows the patient to mark individual notifications as read or mark all notifications as read.
