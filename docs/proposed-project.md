# Proposed Project Documentation

Use this document as the main reference for the intended project scope, workflows, rules, and expected behavior.

## Project Overview

Paste or summarize the official proposed project description here.

## Objectives

-

## Scope

The proposed system, entitled e-OPD: Online Outpatient Appointment and Queue Management System, supports the outpatient department operations of Balayan Bayview Hospital and Medical Center. It focuses on improving appointment handling and consultation flow by managing scheduled and walk-in patients, providing real-time queue monitoring, handling doctor cancellations, and applying patient prioritization.

The system is composed of role-based modules with specific submodules for patients, doctors, OPD staff, and administrators. These modules support appointment management, queue monitoring, patient notifications, medical request handling, payment-related workflows, reporting, and administrative utilities within the e-OPD system.

### Sign Up Module

The Sign Up Module allows new patients to create an e-OPD account by entering personal information such as full name, contact number, gender when provided, address, date of birth, email address, and password. The account is used to log in and access appointment booking, queue monitoring, and notification features.

### Log In Module

The Log In Module allows registered users to securely access the e-OPD system using their email address and password. It validates user credentials, identifies the user's role, and directs patients, doctors, OPD staff, and administrators to their respective dashboards and system functions.

### Appointment Management Module

The Appointment Management Module manages appointment-related activities within the e-OPD system. It supports scheduling, updating, cancellation, and tracking of appointments so patients, doctors, and OPD staff can coordinate consultation schedules.

### Queue Management Module

The Queue Management Module manages the patient queue during consultation hours. It assigns queue numbers, supports organized patient flow, and applies hospital-defined priority guidelines for qualified patients.

### Notification Module

The Notification Module provides system-generated alerts related to appointments, queue status, medical requests, and account activities. The proposed scope identifies both SMS and system notifications as intended channels.

### Patient Module

The Patient Module allows patients to manage profile and appointment-related activities. It includes profile management, appointment booking, appointment cancellation, medical request submission, history viewing, queue monitoring, payment-related access, and notification viewing.

### Doctor Module

The Doctor Module allows doctors to manage professional outpatient activities. It includes profile management, schedule management, appointment cancellation, appointment monitoring, patient record review, and medical request management.

### OPD Staff Module

The OPD Staff Module allows OPD staff to support outpatient operations. It includes profile management, walk-in patient registration, appointment processing, schedule monitoring, discount management, queue coordination, payment-related processing, and OPD reporting.

### Utility Module

The Utility Module allows administrators to oversee and maintain system-level operations. It includes system user management, audit trail review, backup and restore, and archive management.

## Limitations

### Electronic Medical Record

The system is not a complete electronic medical record system. It supports outpatient records and appointment-related information only, and it should not be documented as a full hospital EMR.

### Dependence On External Services

The system depends on external services such as internet connectivity, online payment platforms, storage services, and SMS services where those integrations are used. Interruptions, delays, or failures in those services may affect payment processing, document handling, and notification delivery.

## Current Implementation Alignment

This section tracks proposed-scope items that should not be documented as completed implementation until the corresponding system support exists.

### SMS Notifications

The proposed scope includes SMS notifications, but the current implementation evidence shows in-app notifications only. The Prisma schema includes an SMS notification channel value, but the application services currently create notification records using the in-app channel. Documentation for implemented modules should describe notification delivery as in-app unless SMS sending is added.

### Online Payment Platform Processing

The proposed limitation mentions dependence on online payment platforms. The current implementation supports a hosted checkout integration path for posted patient bills, but checkout creation and webhook verification remain inactive until payment gateway API keys and the webhook secret are configured. Onsite cash recording remains available for secretary processing.

### Doctor Medical Request Management

The proposed Doctor Module includes medical request management. The current implementation separates this workflow by role: doctor secretaries approve or reject incoming requests for the assigned doctor, while doctors prepare, upload, update, and release approved documents after secretary payment verification.

### Doctor Patient Record Review

The proposed Doctor Module includes patient record review. The current implementation provides a doctor patient-record route for patients with completed consultations under the authenticated doctor, including completed visit concerns and diagnoses recorded by that doctor.

### OPD Staff Discount Management

The proposed OPD Staff Module includes discount management. The current implementation allows doctor secretaries to enter a discount amount while recording post-consultation charges, and the database includes discount-related models, but there is no separate OPD staff discount-management page or workflow. Documentation should describe discounts as part of charge entry unless a dedicated discount management surface is implemented.

## User Roles

- Administrator: manages system users, audit/utility tools, and centralized price rules where used.
- OPD Staff: supports walk-in operations, queue coordination, reports, and payment record monitoring.
- Doctor: manages professional profile, clinic schedules, appointment monitoring, appointment cancellation workflows, and approved medical request document preparation.
- Doctor Secretary: manages assigned-doctor schedules, appointment requests, queue calling/notifications, medical request review, payment verification, and post-consultation charge entry for completed appointments.
- Patient: manages profile, submits appointment and medical document requests, monitors queue status, and pays existing charges.

## Core Modules

Document each module and its intended workflows.

### Appointments

- The default doctor and secretary appointment worklist should focus on active operational appointments only: pending, confirmed, checked in, in queue, and in consultation.
- Completed consultations should leave the default appointment worklist after completion, appear in the responsible doctor's Patient Records module, and create or update the secretary draft bill in Payments.
- Completed, cancelled, rejected, and no-show appointment records should remain accessible through explicit status filters or appointment history instead of crowding the default worklist.

### Queue Management

- Confirmed and checked-in appointments for today's assigned doctor queue should receive generated queue numbers automatically. The manual assignment action is only a fallback for unusual cases, not the normal secretary workflow.

### Payments

- Appointment and scheduling payments happen after consultation, not before booking or secretary approval.
- The system creates a secretary-only draft bill with the fixed base consultation fee when a consultation is completed and a matching active consultation price rule exists.
- The doctor secretary reviews the completed visit bill, adds any additional services performed during consultation, applies any discount, and saves the final charge.
- A draft bill becomes visible to the patient only after the doctor secretary posts the final charge.
- If the patient pays onsite, the doctor secretary records the received amount and payment method as a payment pending secretary verification.
- If the patient chooses Cash from the patient payment page, the system records only a pay-onsite request. It does not mark the bill paid until the secretary records the received cash.
- If the patient does not pay onsite, the patient sees the posted amount due and can open online checkout.
- Online checkout starts only after the secretary posts the final bill. A successful payment webhook marks the bill verified automatically when the reported amount covers the posted amount due. When the patient returns from a successful hosted checkout, the patient payment page also checks the checkout session status directly as a fallback for local tunnel or webhook delivery failures.
- Medical requests appear in the doctor secretary payment module after the patient submits the request, but the patient can pay only after the secretary posts the final bill.
- The doctor secretary verifies or rejects secretary-recorded onsite payments for assigned-doctor consultation and medical request payments.
- Verified paid payments move out of the active worklist and appear in payment history.
- Administrators manage centralized price rules where fixed fees or standard charges are required, but they do not process patient payments as part of the normal flow.

### Medical Requests

-

### Reports

-

### Administration

-

## Business Rules

- Patients should not be charged before an appointment request is approved.
- Queue numbers should be assigned automatically for eligible confirmed or checked-in appointments on the appointment date so patients do not remain in a ready state with a blank number.
- Patients should not be charged before consultation for appointment or same-day schedule visits when the clinic policy is payment after consultation.
- Patients submit what the checkup is for as the appointment concern, while doctors record the diagnosis on the appointment after the visit is approved and checked.
- Completed consultations appear in the doctor's Patient Records module for the responsible doctor.
- Completed consultations should not remain in the default appointment operations list; the appointment screen should reserve them for explicit status/history review.
- A completed consultation may receive one active payment record linked to the appointment, starting as a secretary-only draft bill until the secretary posts the final charge.
- A consultation payment record may contain a base consultation fee and additional billable service line items.
- A posted unpaid payment may store the patient's pay-onsite request so the secretary can identify cash payments that still need collection.
- A posted unpaid payment may store checkout session details when the patient starts online checkout, and it may be automatically verified from a valid paid webhook.
- A medical request may receive a draft payment record for secretary billing review before the bill is posted to the patient.
- Doctor secretaries record consultation charges and review submitted payments only for appointments under their assigned doctor.

## Database Requirements

List required entities, fields, relationships, statuses, enums, permissions, and migration expectations.

- Payment records should preserve bill line items for the base fee and any additional services so staff and patients can review the final charge breakdown.
- Payment records should store whether the bill has been posted to the patient, separate from who recorded the payment.
- Draft consultation and medical request payment records should stay hidden from the patient's payment list until the secretary posts the bill.
- Payment records should store checkout session ID, checkout URL, payment gateway payment ID, payment intent ID, gateway status, webhook event ID, and checkout creation time separately from secretary-recorded onsite references.
- Demo accounts should be marked separately from real accounts so development/demo data can be seeded, identified, hidden, or removed without relying on visible names.

## API Requirements

List expected endpoints, request/response behavior, permissions, and validation rules.

-

## UI Requirements

List expected pages, dashboards, forms, tables, filters, actions, and user flows.

- The payment worklist should filter records by all, appointment, by-schedule consultation, or medical request where each role has access to those payment sources, support patient-name search, use compact selectable payment rows instead of a separate action column, and expose verified payments through a single History control.
- The secretary payment page should open a compact selected-patient review panel from the worklist row, keep the default panel focused on patient context, status, amount due, amount paid, and balance, and hide bill line items behind a bill-breakdown control. Charge editing and onsite payment fields should open in focused dialogs only when the secretary chooses to edit the bill or record an onsite payment. Additional service rows should collect service name and amount, update totals automatically, and pending submitted payments should be verified or rejected from the selected patient panel.
- The patient payment page should show active unpaid, pending, and rejected bills by default, keep verified payments out of the active payment list, expose verified payments only through the patient History module's Payment history tab, and offer only online checkout and cash/pay-onsite choices for posted unpaid or rejected bills using a compact two-option selector.
- The doctor medical request preparation page should use compact request cards by default, showing request type, patient name, appointment, status, document state, payment state, preferred release date, and primary actions. Contact details, purpose, notes, prepared document metadata, and upload or replacement controls should stay behind a View details control.
- Patient record details should show patient gender when provided, the latest checkup concern, and the doctor's recorded diagnosis when available.
- The doctor Patient Records module should list only patients with completed consultations under that doctor and show completed consultation history in the patient record details.
- The doctor Appointments module should open on today's appointments automatically, with date selection used only when the doctor chooses another date.
- The default Appointments list should show active operational statuses only; completed visits belong in Patient Records and billing work belongs in Payments.
- The landing page should use the real hospital image only in a large upper hero, keep the first viewport focused on the hero headline and primary CTA, place informational cards on the white content surface after the hero, and avoid extending the hospital photo into the rest of the page.
- Page-level success, warning, and system-error messages should appear as fixed toast notifications so they do not push module layouts down. Field-specific validation should remain near the affected field.

## Security And Privacy

-

## Acceptance Criteria

-

## Open Questions

-
