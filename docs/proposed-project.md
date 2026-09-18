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

The Sign Up Module uses Clerk as the sole runtime identity provider. New patients create a secure identity with a unique username and verified email address through the Clerk password or Google flow, then complete their patient and hospital-history information inside e-OPD. Google registration may ask the patient to choose the required username before account creation finishes. Authenticator-app MFA is optional for patients and may be enabled later from Account Security. Personnel accounts are provisioned by an administrator through a time-limited Clerk invitation instead of an administrator-selected temporary password and must enroll an authenticator app before accessing a personnel workspace or protected API.

### Log In Module

The Log In Module shows the username-or-email and password fields together as the primary sign-in method. Email verification code and Google sign-in are presented as separate alternative methods. Existing patients without a username continue using their verified email and may add a username from Account Security. After Clerk verifies the first-factor identity, e-OPD resolves the linked local role and account status. Patients may continue without an authenticator app. Doctors, doctor secretaries, OPD staff, and administrators must have authenticator-app MFA enrolled and must complete the second factor for the current session before e-OPD allows workspace or protected API access. Application-issued browser JWTs and production local-password endpoints are not part of the runtime authentication path.

### Account Security Module

The Account Security Module lets every signed-in role manage usernames, authenticator-app verification, backup codes, passwords, connected accounts, and active sessions through Clerk. A signed-in password change requires a six-digit Clerk verification code sent to the account's verified primary email before the current password and replacement password are accepted; completing the change revokes the account's other sessions. Authenticator-app verification is optional for patients and required for doctors, doctor secretaries, OPD staff, and administrators, with one-time backup codes available after enrollment for recovery. Passkey and SMS authentication are disabled. SMS notification delivery is separate from authentication. Protected patient actions require recent Clerk reverification using an available verification factor, while protected personnel actions require recent strict multi-factor reverification.

### Appointment Management Module

The Appointment Management Module manages appointment-related activities within the e-OPD system. It supports scheduling, updating, cancellation, and tracking of appointments so patients, doctors, and OPD staff can coordinate consultation schedules.

### Queue Management Module

The Queue Management Module manages the patient queue during consultation hours. It assigns queue numbers, supports organized patient flow, and applies hospital-defined priority guidelines for qualified patients.

### Notification Module

The Notification Module provides system-generated alerts related to appointments, queue status, medical requests, and account activities. The proposed scope identifies both SMS and system notifications as intended channels.

### Patient Module

The Patient Module allows patients to manage profile and appointment-related activities. It includes profile management, direct doctor browsing, appointment booking, appointment cancellation, medical request submission, history viewing, queue monitoring, payment-related access, and notification viewing.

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

### Authentication And MFA

The application uses Clerk session tokens for production and development authentication. The previous local password and application-JWT flow remains available only to the isolated integration-test harness. The application contains a role-aware personnel MFA enrollment gate, account-security page, role-aware reverification for sensitive actions, administrator-assisted MFA recovery, and Clerk-based personnel invitations. Patients may use username-or-email/password, email-code, or Google sign-in without mandatory authenticator enrollment. Doctors, doctor secretaries, OPD staff, and administrators are blocked from personnel workspaces and protected APIs until authenticator-app MFA is enrolled and verified for the current session. Launch still requires a claimed production Clerk application with authenticator apps, backup codes, allowed origins, and production keys configured. Existing local password accounts must be migrated with the provided migration command or linked through a verified Clerk account before production cutover.

### SMS Notifications

The proposed scope includes SMS notifications, but the current implementation evidence shows in-app notifications only. The Prisma schema includes an SMS notification channel value, but the application services currently create notification records using the in-app channel. Documentation for implemented modules should describe notification delivery as in-app unless SMS sending is added.

### Online Payment Platform Processing

The proposed limitation mentions dependence on online payment platforms. The current implementation supports both hosted checkout for patients and secretary-generated dynamic QR Ph payment for posted bills. Each QR is tied to the exact outstanding amount, is valid for 30 minutes, and is reused until it expires. PayMongo webhook confirmation is the primary source of payment truth, with direct payment-intent status checks as a fallback. These online paths remain inactive until the payment gateway API keys and webhook secret are configured. Onsite payment recording remains available for secretary processing.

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
- Patient: manages profile, browses available doctors, submits appointment and medical document requests, monitors queue status, and pays existing charges.

## Core Modules

Document each module and its intended workflows.

### Appointments

- The patient Appointments page should separate active appointments from past appointment records. Pending, confirmed, checked-in, in-queue, and in-consultation records belong in the Active view, while completed, cancelled, rejected, expired, and no-show records belong in the Past view.
- Selecting today's by-schedule clinic should confirm the booking and add the patient to the doctor's queue immediately without secretary approval. By-appointment requests should remain pending for secretary approval or rejection.
- Active patient appointments should prioritize the nearest scheduled visit, while past appointment records should show the most recently closed record first.
- Patients should be able to open the Doctors page from the Appointments page, review a doctor before booking, and cancel eligible active appointments from the Appointments view.
- The default doctor and secretary appointment worklist should focus on active operational appointments only: pending, confirmed, checked in, in queue, and in consultation.
- Completed consultations should leave the default appointment worklist after completion, appear in the responsible doctor's Patient Records module, and create or update the secretary draft bill in Payments.
- Completed, cancelled, rejected, expired, and no-show appointment records should remain accessible through explicit status filters or appointment history instead of crowding the default worklist.
- Doctor secretaries should be able to review completed consultation history for every patient seen by their assigned doctor. OPD staff should be able to review completed consultation history across all OPD doctors and patients, with optional date and doctor filters and without controls that change a completed record.

### Queue Management

- Same-day by-schedule patient bookings should receive generated queue numbers during booking. Queue numbers must increase atomically within each doctor and clinic date so ordinary patients retain first-come, first-served booking order.
- Confirmed and checked-in appointments that become eligible for today's assigned doctor queue should also receive generated queue numbers automatically. The manual assignment action is only a fallback for unusual cases, not the normal secretary workflow.
- Patients may declare a priority lane of senior citizen, person with disability, or pregnancy during sign-up profile completion or later from the profile. Each time a patient with a declaration joins a doctor's queue, the system creates a pending priority claim for that queue entry, which the assigned doctor's secretary verifies against the patient's physical identification or maternal record at the clinic. Approved claims place the patient ahead of regular waiting patients; pending and rejected claims do not change queue order. An explicit priority category recorded by OPD staff during walk-in registration takes precedence over the profile declaration.
- Queue sessions should close automatically once the clinic's configured end time has passed and no patient remains waiting, called, or in service. Secretaries may pause and resume queue calling during clinic hours but must not manually close a queue session. If no applicable schedule is configured, the latest queued appointment end time is used as the closing-time fallback.

### Payments

- Appointment and scheduling payments happen after consultation, not before booking or secretary approval.
- The system creates a secretary-only draft bill with the fixed base consultation fee when a consultation is completed and a matching active consultation price rule exists.
- The doctor secretary reviews the completed visit bill, adds any additional services performed during consultation, applies any discount, and saves the final charge.
- A draft bill becomes visible to the patient only after the doctor secretary posts the final charge.
- When the secretary records a payment received by the clinic, the secretary selects the actual payment method and enters the received amount. A fully paid secretary-recorded payment is verified immediately because the secretary is the authorized payment recorder.
- If the patient chooses Cash from the patient payment page, the system records only a pay-onsite request. It does not mark the bill paid until the secretary records the received cash.
- If the patient does not pay onsite, the patient sees the posted amount due and can open online checkout. The assigned doctor's secretary may instead generate a dynamic QR Ph code for that exact posted bill and present it to the patient at the clinic.
- A secretary-generated payment QR is single-use, valid for 30 minutes, and reused while still active. Once expired, the secretary may generate a replacement QR for the same unpaid bill.
- Hosted checkout and QR payment start only after the secretary posts the final bill. A successful PayMongo webhook marks the bill verified automatically when the reported amount covers the posted amount due. The application also checks the related checkout session or QR payment intent as a fallback for local tunnel, webhook delivery, or display delays.
- The secretary cannot manually mark a QR scan as paid. The status remains payment pending until PayMongo confirms the transaction. An active QR prevents a conflicting hosted checkout or cash selection, and changing the bill or recording clinic-received payment cancels the active QR before the record is changed.
- Medical requests appear in the doctor secretary payment module after the patient submits the request, but the patient can pay only after the secretary posts the final bill.
- The doctor secretary reviews only exceptional payments that cannot be verified automatically, such as an online payment received below the posted amount due.
- Verified paid payments move out of the active worklist and appear in the patient Payments module's Payment history view.
- Administrators manage centralized price rules where fixed fees or standard charges are required, but they do not process patient payments as part of the normal flow.

### Medical Requests

- The doctor prepares and uploads documents only after the assigned secretary approves the patient's request.
- A medical certificate records its issue date and may optionally include a doctor-controlled valid-until date. Leaving valid-until blank means the system does not impose an expiry date.
- Passing the optional valid-until date marks the certificate as expired but does not remove it, revoke it, or prevent the patient from downloading it. The receiving school, employer, insurer, or agency may still apply its own recency requirements.

### Reports

-

### Administration

-

## Business Rules

- By-appointment requests require secretary approval, while same-day by-schedule clinic bookings bypass approval and enter the queue immediately.
- Queue numbers should be assigned automatically for same-day clinic bookings and other eligible confirmed or checked-in appointments on the appointment date so patients do not remain in a ready state with a blank number.
- A priority declaration on the patient profile is a claim, not a verified status. Priority applies to a queue entry only after the assigned doctor's secretary approves that visit's claim, and the patient receives an in-app notification of each approval or rejection. No identification images are uploaded or stored for priority verification.
- Queue-session closure is system-controlled after clinic hours and is deferred while any patient is still waiting, called, or being served so an unfinished visit is not stranded in a closed session.
- An appointment that is still pending or operational when its appointment date has passed should become expired at the start of the next business calendar day. Any active queue entry attached to it should be skipped, while no-show remains reserved for an explicit queue outcome.
- Patients should not be charged before consultation for appointment or same-day schedule visits when the clinic policy is payment after consultation.
- Patients submit what the checkup is for as the appointment concern, while doctors may record or update the diagnosis only while that patient's queue entry is serving and the patient is shown as Now serving.
- The doctor's diagnosis is required before the secretary can mark a serving appointment as completed.
- Completed consultations appear in the doctor's Patient Records module for the responsible doctor.
- Completed consultations should not remain in the default appointment operations list; the appointment screen should reserve them for explicit status/history review.
- A completed consultation may receive one active payment record linked to the appointment, starting as a secretary-only draft bill until the secretary posts the final charge.
- A consultation payment record may contain a base consultation fee and additional billable service line items.
- A posted unpaid payment may store the patient's pay-onsite request so the secretary can identify cash payments that still need collection.
- A posted unpaid payment may store hosted checkout details or one active secretary-generated QR Ph payment intent. It may be automatically verified only from a valid paid gateway event or a successful direct gateway status check.
- A medical request may receive a draft payment record for secretary billing review before the bill is posted to the patient.
- A medical certificate must preserve its issue date and may preserve an optional valid-until date. Expiry is informational and must not delete the document or remove it from the patient mailbox.
- Doctor secretaries record consultation charges and clinic-received payments only for appointments under their assigned doctor. Fully paid secretary-recorded payments are verified when recorded; manual review remains limited to exceptional payment states.

## Database Requirements

List required entities, fields, relationships, statuses, enums, permissions, and migration expectations.

- Payment records should preserve bill line items for the base fee and any additional services so staff and patients can review the final charge breakdown.
- Payment records should store whether the bill has been posted to the patient, separate from who recorded the payment.
- Draft consultation and medical request payment records should stay hidden from the patient's payment list until the secretary posts the bill.
- Payment records should store checkout session ID, checkout URL, payment gateway payment ID, payment intent ID, QR payment-method ID, gateway status, webhook event ID, checkout creation time, QR generation time, and QR expiry time separately from secretary-recorded onsite references.
- Demo accounts should be marked separately from real accounts so development/demo data can be seeded, identified, hidden, or removed without relying on visible names.
- Medical request records should store the medical certificate issue date and optional valid-until date separately from upload and release timestamps.

## API Requirements

List expected endpoints, request/response behavior, permissions, and validation rules.

- Protected APIs must accept a valid Clerk session token, map the Clerk user ID to one active local e-OPD user, and continue to enforce local role and permission checks.
- Unknown sign-ins must not create local records. A new local Patient record may be created only through the patient sign-up flow after Clerk verifies the primary email address.
- Sensitive APIs must return a Clerk reverification challenge before any upload, payment, document, permission, account, or backup side effect occurs. Patient actions use the available Clerk verification factor, while personnel actions require strict multi-factor proof.
- Production and development must not expose local email/password sign-up, sign-in, or reset endpoints. Those endpoints are limited to `NODE_ENV=test` for isolated integration fixtures.

## UI Requirements

List expected pages, dashboards, forms, tables, filters, actions, and user flows.

- The payment worklist should filter records by all, appointment, by-schedule consultation, or medical request where each role has access to those payment sources, support patient-name search, use compact selectable payment rows instead of a separate action column, and expose verified payments through a single History control. History should use the full available content width instead of reserving space for the active charge panel. Selecting a verified transaction should open a near-full-screen, read-only receipt modal at the page root with a fixed header and action bar and an internally scrollable body only when needed. The receipt should show the transaction ID, patient and visit context, payment date and method, external reference, itemized charges, subtotal, discount, total bill, amount paid, and balance.
- The secretary payment page should open a compact selected-patient review panel from the worklist row, keep the default panel focused on patient context, status, amount due, amount paid, and balance, and hide bill line items behind a bill-breakdown control. An unposted draft should offer Review and post bill as its primary action and should not offer payment recording or QR generation until it has been posted for the patient. Once posted, the panel should state that the patient can pay online, scan a secretary-generated exact-amount QR, or choose pay onsite and may offer Edit bill and Record payment received. Generate payment QR should open a focused dialog containing the QR image, exact amount, countdown, payment state, and refresh or regenerate action. Charge editing and payment-entry fields should open in focused dialogs only when the secretary chooses to edit the bill or record a payment received by the clinic. The payment-entry dialog should not be labelled as onsite because Cash, Card, E-wallet, and Online are selectable methods, and it must clearly warn that confirmation marks the bill paid and verified. Additional service rows should collect service name and amount and update totals automatically. Fully paid secretary-recorded payments should be verified immediately and moved to History, while QR and hosted-checkout payments should move to History only after gateway confirmation. Exceptional online payments that cannot be verified automatically should remain available for secretary review.
- The patient payment page should separate current bills from verified payment history. Its Current view should show active unpaid, pending, and rejected bills, while its Payment history view should present verified payments as compact, selectable rows. Selecting a history row should open a near-full-screen, read-only receipt with the transaction ID, doctor and visit or request context, paid date, method, provider, external reference, itemized charges, subtotal, discount, total bill, amount paid, and balance. Posted unpaid or rejected bills should offer only online checkout and cash/pay-onsite choices through a clear two-card payment-method selector that explains when payment is actually confirmed.
- Patient payment cards should show one primary state only: Unpaid while choosing, Pay onsite after the cash choice is saved, Payment pending after hosted checkout starts, while a secretary-generated QR is active, or while a received payment awaits review, and Paid after verification. Reopening a saved onsite choice should select Cash onsite, while changing it to Online should clear the stored onsite request before checkout begins. While a secretary-generated QR is active, conflicting online-checkout and cash-choice actions should be disabled until that QR is paid, expires, or is cancelled. Paid history and receipts should show the actual payment method recorded by the clinic or payment provider.
- The patient Appointments page should provide Active and Past views. The Active view should show pending, confirmed, checked-in, in-queue, and in-consultation appointments with cancellation controls and live queue access where allowed. The Past view should present completed, cancelled, rejected, expired, and no-show records as compact read-only rows with a single shared desktop header for date, doctor, visit details, and status. Concern and result or diagnosis belong together under visit details, and the large live-queue panel should not be repeated.
- The patient profile, including sign-up profile completion, should offer an optional Priority lane selection with None, Senior citizen, Person with disability, and Pregnant choices and explain that the secretary verifies the claim at each visit. During sign-up, Senior citizen should be suggested automatically when the date of birth indicates an age of sixty or older until the patient makes a different choice. The patient queue view should show the claim category with Pending verification, Approved, or Not approved status, and the secretary Queue board should list approved-priority waiting patients ahead of regular waiting patients.
- The patient Doctors page should be a primary navigation module that lists available doctors before the patient starts booking. It should support field filtering, doctor profile review, clinic and booking information, and access to the selected doctor's booking methods.
- The by-appointment request flow should replace separate browser date and time inputs with one responsive scheduler card. The scheduler should provide month navigation, disable past dates and elapsed times, present clear preferred-time buttons, show the selected date and time, and require the patient to confirm that selection before entering the checkup concern. It must state that the preferred schedule still requires secretary approval.
- The patient dashboard should show the nearest active appointment and a live queue summary. Detailed queue monitoring should remain accessible contextually from the dashboard and queued appointment records without requiring a permanent patient sidebar item.
- The patient primary navigation should include Doctors for browse-first doctor selection, Appointments for active status tracking, cancellation, and past records, and Payments for current bills and verified records. It should avoid separate Book Appointment, Queue, and generic History navigation items.
- The patient topbar mailbox should list every released medical document in a scrollable compact list. Its badge should count only unread documents; selecting a document should mark it as read, reduce the badge immediately, and preserve that read state across sessions while keeping the document available in the mailbox. Selecting a preview should open a focused document-detail modal with the request type, releasing doctor, related appointment, release time, file information, and download action instead of expanding the content inside the dropdown. Medical certificate details should show the issue date and optional valid-until date; an expired certificate should display a clear warning while remaining downloadable. The modal must render at the page root outside the sticky topbar and remain fully inside the visible browser area, with a fixed header and action bar and a scrollable details area when space is limited. The Medical Requests page should show only pending, in-review, ready-for-release, and rejected requests as compact selectable rows; selecting a row should open a page-root dialog with the complete request, related visit, activity, price, billing state, payment link when applicable, and cancellation controls when allowed. Released documents belong in the mailbox, while patient-cancelled requests remain hidden from the patient interface. The complete request-tracking section should be hidden when no request needs attention, and zero-count status filters should not be displayed.
- The patient Medical Requests page should use a wider bounded content area on large displays with a proportional request-form and summary split. When available width is constrained, the summary should stack below the form in a compact responsive grid, and request-status filters should remain visually grouped with the tracking heading.
- The doctor medical request preparation page should use compact request cards by default, showing request type, patient name, appointment, status, document state, payment state, preferred release date, and primary actions. Contact details, purpose, notes, prepared document metadata, and upload or replacement controls should stay behind a View details control. Medical certificate upload should require an issue date defaulted to the current hospital date and offer an optional valid-until date controlled by the doctor. A selected document must remain available immediately after file selection, be validated before submission, and show upload progress while background worklist refresh is paused. Document uploads should use a dedicated longer timeout instead of the short timeout used by normal API requests.
- Patient record details should show patient gender when provided, the latest checkup concern, and the doctor's recorded diagnosis when available.
- The doctor Patient Records module should list only patients with completed consultations under that doctor and show completed consultation history in the patient record details.
- The doctor secretary Patients module should use the same completed-patient set as the assigned doctor's Patient Records module. Patients with only pending, confirmed, queued, cancelled, rejected, expired, or no-show appointments should not appear until they have a completed consultation with that doctor.
- Secretary and OPD staff patient-record details should include the same read-only completed consultation history used by doctor patient records. Secretary history is limited to consultations under the assigned doctor, while OPD staff history spans all OPD doctors and identifies the responsible doctor for each visit.
- The doctor Appointments module should open on today's appointments automatically, with date selection used only when the doctor chooses another date.
- The doctor Appointments module should expose diagnosis entry only for the authenticated doctor's patient whose appointment is in consultation and whose queue entry is serving. All other appointments must keep diagnosis entry unavailable, while completed diagnoses remain read-only in history and patient records.
- The doctor secretary Appointments module should keep Today fixed to the current clinic date without displaying a redundant date picker. Appointment history should open on completed consultations for the assigned doctor and provide the date selector for optionally narrowing records to a selected day.
- The secretary Appointment history view should open on all completed consultations for the assigned doctor, including consultations completed today, and allow optional date filtering. The OPD staff Appointments module should provide a read-only completed-consultation history across the entire OPD with optional date and doctor filters.
- The default Appointments list should show active operational statuses only; completed visits belong in Patient Records and billing work belongs in Payments.
- The landing page should use the real hospital image only in a large upper hero, keep the first viewport focused on the hero headline and primary CTA, place informational cards on the white content surface after the hero, and avoid extending the hospital photo into the rest of the page.
- Page-level success, warning, and system-error messages should appear as fixed toast notifications so they do not push module layouts down. Field-specific validation should remain near the affected field.

## Security And Privacy

- The public Terms and Conditions and Privacy Notice must remain available without signing in and must be linked from the landing, sign-in, and sign-up pages. Patient registration must present Clerk's express legal-consent control before account creation, with the local user record retaining the accepted terms version and time.
- The Privacy Notice must describe the personal, health, appointment, queue, payment, document, and security information actually processed by e-OPD; identify relevant categories of recipients and configured service providers; explain retention, safeguards, and data-subject rights; and publish the hospital Data Protection Officer's dedicated contact details before public launch.
- Clerk is the sole runtime identity provider. Client code must contain only the publishable key; the Clerk secret key must remain on the server.
- Authenticator-app multi-factor authentication is optional for patients and required for Doctor, Doctor Secretary, OPD Staff, and Administrator accounts before personnel workspace or protected API access. One-time backup codes support recovery after authenticator enrollment. Passkey and SMS authentication are disabled.
- SMS is reserved for operational notifications and must not be treated as the preferred authentication factor.
- Sensitive patient actions require recent Clerk reverification using an available verification factor within the configured window, currently designed for ten minutes. Sensitive personnel actions require strict multi-factor reverification within the same window.
- Administrator-assisted MFA recovery requires prior identity verification, a recorded reason, a different administrator's recent strict MFA verification, full target-session revocation, and an audit entry. Administrators cannot reset their own MFA through e-OPD. A patient may sign in without reenrolling an authenticator after recovery, while personnel access remains blocked until authenticator enrollment and second-factor sign-in are completed again.
- A suspended, inactive, archived, unlinked, or role-disabled local account must be rejected even when its Clerk session is otherwise valid.
- Production must use Clerk production keys and a claimed Clerk application. Development keys and unclaimed applications are not launch-ready.

## Acceptance Criteria

-

## Open Questions

-
