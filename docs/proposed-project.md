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

The Sign Up Module allows new patients to create an e-OPD account by entering personal information such as full name, contact number, address, date of birth, email address, and password. The account is used to log in and access appointment booking, queue monitoring, and notification features.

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

The proposed limitation mentions dependence on online payment platforms, but the current implementation records payment provider names and external reference numbers for staff verification. It does not currently process payments through a payment gateway checkout or provider API. Documentation for implemented modules should describe payment reference submission and verification, not automated online payment processing.

### Doctor Medical Request Management

The proposed Doctor Module includes medical request management, but the current implementation restricts medical request review, document upload, release, and rejection workflows to Doctor Secretary routes. Doctor documentation should not claim direct doctor medical request management unless a doctor-facing page and API permission are implemented.

### Doctor Patient Record Review

The proposed Doctor Module includes patient record review. The current doctor appointment worklist displays patient contact and appointment information, but there is no dedicated doctor patient-record review module or route. Documentation should describe the implemented appointment-level patient details rather than a separate patient record review module.

### OPD Staff Discount Management

The proposed OPD Staff Module includes discount management. The current implementation allows doctor secretaries to enter a discount amount while recording post-consultation charges, and the database includes discount-related models, but there is no separate OPD staff discount-management page or workflow. Documentation should describe discounts as part of charge entry unless a dedicated discount management surface is implemented.

## User Roles

- Administrator: manages system users, audit/utility tools, and centralized price rules where used.
- OPD Staff: supports walk-in operations, queue coordination, reports, and final verification of patient-submitted payment references.
- Doctor: manages professional profile, clinic schedules, appointment monitoring, and appointment cancellation workflows.
- Doctor Secretary: manages assigned-doctor schedules, appointment requests, queue calling/notifications, medical requests, and post-consultation charge entry for completed appointments.
- Patient: manages profile, submits appointment and medical document requests, monitors queue status, and pays existing charges.

## Core Modules

Document each module and its intended workflows.

### Appointments

-

### Queue Management

-

### Payments

- Appointment and scheduling payments happen after consultation, not before booking or secretary approval.
- The doctor secretary records the final consultation charge after the appointment is completed.
- The patient sees the posted amount due and submits payment details or a payment reference.
- OPD staff verifies or rejects the submitted payment reference.
- Administrators manage centralized price rules where fixed fees or standard charges are required, but they do not process patient payments as part of the normal flow.

### Medical Requests

-

### Reports

-

### Administration

-

## Business Rules

- Patients should not be charged before an appointment request is approved.
- Patients should not be charged before consultation for appointment or same-day schedule visits when the clinic policy is payment after consultation.
- A completed consultation may receive one active payment record linked to the appointment.
- Doctor secretaries record consultation charges only for appointments under their assigned doctor.
- OPD staff performs final verification of submitted appointment payment references.

## Database Requirements

List required entities, fields, relationships, statuses, enums, permissions, and migration expectations.

-

## API Requirements

List expected endpoints, request/response behavior, permissions, and validation rules.

-

## UI Requirements

List expected pages, dashboards, forms, tables, filters, actions, and user flows.

-

## Security And Privacy

-

## Acceptance Criteria

-

## Open Questions

-
