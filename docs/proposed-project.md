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

The Sign Up Module uses Clerk as the sole runtime identity provider. Patients may create their own secure identity with a unique username and verified email address through the Clerk password or Google flow, then complete their patient and hospital-history information inside e-OPD. Google registration may ask the patient to choose the required username before account creation finishes. During walk-in registration, OPD staff may offer optional assisted account setup to a patient who wants online access and provides an email address. Staff initiate the invitation, but the patient verifies the email, accepts the required terms, and chooses the username and password privately; staff never set or receive a usable patient password. A patient without an email address or who declines online access still receives a hospital record, visit, and queue place, but cannot activate the online portal under the current verified-email login policy. Authenticator-app MFA is optional for patients and may be enabled later from Account Security. A patient whose record was already created at the OPD counter may request that the existing record be linked to the new account, which OPD staff verify in person before the record is transferred. An invitation or matching email never links the record automatically. Personnel accounts are provisioned by an administrator through a time-limited Clerk invitation instead of an administrator-selected temporary password and must enroll an authenticator app before accessing a personnel workspace or protected API.

### Log In Module

The Log In Module shows the username-or-email and password fields together as the primary sign-in method. Email verification code and Google sign-in are presented as separate alternative methods. A Forgot password option beside the password field sends a Clerk password-reset code to the account's verified email; after the code is verified, the user sets a new password of at least 8 characters, other sessions are signed out, and personnel must still complete authenticator verification before access. Existing patients without a username continue using their verified email and may add a username from Account Security. After Clerk verifies the first-factor identity, e-OPD resolves the linked local role and account status. Patients may continue without an authenticator app. Doctors, doctor secretaries, OPD staff, and administrators must have authenticator-app MFA enrolled and must complete the second factor for the current session before e-OPD allows workspace or protected API access. Application-issued browser JWTs and production local-password endpoints are not part of the runtime authentication path.

### Account Security Module

The Account Security Module lets every signed-in role manage usernames, authenticator-app verification, backup codes, passwords, connected accounts, and active sessions through Clerk. A signed-in password change requires a six-digit Clerk verification code sent to the account's verified primary email before the current password and replacement password are accepted; completing the change revokes the account's other sessions. Authenticator-app verification is optional for patients and required for doctors, doctor secretaries, OPD staff, and administrators, with one-time backup codes available after enrollment for recovery. Passkey and SMS authentication are disabled. SMS notification delivery is separate from authentication. Protected patient actions require recent Clerk reverification using an available verification factor, while protected personnel actions require recent strict multi-factor reverification, except for doctor medical-document release and patient or doctor-secretary payment actions. Those exceptions still require the signed-in role's normal access checks, and payment confirmation and medical-document release rules still apply.

### Appointment Management Module

The Appointment Management Module manages appointment-related activities within the e-OPD system. It supports scheduling, updating, cancellation, and tracking of appointments so patients, doctors, and OPD staff can coordinate consultation schedules.

### Queue Management Module

The Queue Management Module manages the patient queue during consultation hours. It assigns queue numbers, supports organized patient flow, and applies hospital-defined priority guidelines for qualified patients.

### Notification Module

The Notification Module provides system-generated alerts related to appointments, queue status, medical requests, and account activities. In-app alerts remain the main notification channel. PhilSMS sends operational SMS alerts when a waiting patient reaches third place in the active queue and when a doctor cancels an appointment.

### Patient Module

The Patient Module allows patients to manage profile and appointment-related activities. It includes profile management, direct doctor browsing, appointment booking, appointment cancellation, medical request submission, history viewing, queue monitoring, payment-related access, and notification viewing.

### Doctor Module

The Doctor Module allows doctors to manage professional outpatient activities. It includes profile management, schedule management, appointment cancellation, appointment monitoring, patient record review, and medical request management.

### OPD Staff Module

The OPD Staff Module allows OPD staff to support outpatient operations. It includes profile management, walk-in patient registration, optional assisted patient account setup, appointment processing, schedule monitoring, discount management, queue coordination, payment-related processing, OPD reporting, and in-person verification of patient requests to link a counter-created hospital record to an online account. Link requests and possible duplicate records are reviewed within the OPD Patients module rather than a separate Record links page. OPD staff are the only personnel role that creates an official patient record for a first-time walk-in; a doctor secretary may register a walk-in only after an existing hospital patient record has been selected.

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

### Assisted Patient Account Setup

Optional OPD-initiated patient invitations and the move of record-link review into OPD Patients are approved scope, not completed implementation. The current walk-in flow creates a non-sign-in hospital record, and the existing Record links page remains in use until its review and duplicate-follow-up functions have moved without losing pending requests.

### Installable Web Application

The client is an installable Progressive Web App with e-OPD branding, an application manifest, a versioned application-shell cache, a user-controlled update prompt, and a dedicated offline screen. Limited offline operation is approved scope, not completed implementation: until it is built, offline mode exposes no cached data, queues no action, and shows the offline screen whenever the connection drops. The approved scope lets a session already signed in online continue working without a connection — a signed-in patient may read their own profile, appointments, queue position and document requests from a short-lived cache stamped with the time it was retrieved, and may queue booking, cancellation and document-request actions; OPD staff may capture a new walk-in patient's details; the assigned doctor secretary may record arrivals and consultation outcomes for one clinic on one nominated device, and record onsite cash received for a completed visit; and the doctor may record a diagnosis for a visit that already exists. Signing in always requires a connection, so starting the application offline shows the offline screen, and no account data is stored on the device. Cached data covers the signed-in patient's own records only: the patient directory, diagnoses, payments, documents, reports, backups, account data, and every personnel and administrator surface are never cached, and the cache is cleared when a session ends. Of financial actions only onsite cash may be queued; card, e-wallet, hosted checkout, discount settlement, and refunds require an active connection, and the secretary still cannot mark a QR scan paid without PayMongo confirmation. Queue numbers are not issued offline — a patient who already holds one keeps it, and anyone else is given a provisional label and receives their number when the record reaches the server — and no in-app notification or SMS is sent during an outage or afterwards for a visit that has already finished. Each queued action is applied at most once and kept for a bounded period, shortest for a diagnosis and unlimited for received cash, and an outage ends with a staff review of anything that could not be applied so that nothing is discarded without a decision. Downloads, uploads, Socket.IO updates, and every action outside the approved offline set continue to require an active connection to the e-OPD API and its configured external services.

### SMS Notifications

The application integrates PhilSMS for two operational events: a one-time alert when a waiting patient becomes third in the active queue, and an alert when a doctor cancellation affects the patient's appointment. Queue position follows the secretary queue board order, including the currently serving or called patient and placing approved priority patients ahead of regular waiting patients. SMS events are stored in a database outbox with a unique event key before delivery; provider failure does not roll back the related clinic action. Delivery requires a PhilSMS API token, an approved Sender ID, SMS credits, and a valid Philippine mobile number on the patient profile. Other notification events remain in-app unless another delivery rule is implemented.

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
- Doctor Secretary: manages assigned-doctor schedules, appointment requests, same-day walk-in registration for existing registered patients under the assigned doctor, queue calling/notifications, medical request review, payment verification, and post-consultation charge entry for completed appointments. First-time patients are referred to OPD staff for official patient registration.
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
- An approved by-appointment request should remain confirmed without a queue entry until OPD staff or the assigned doctor's secretary verifies the patient's physical arrival. Check-in is available from thirty minutes before through fifteen minutes after the reserved start time on the appointment date, and the check-in transaction should record the arrival and issue the queue number atomically. A patient arriving after the grace period should be registered as a walk-in for the next available position instead of entering the by-appointment lane using the expired reserved time. Same-day by-schedule bookings should continue to enter the queue immediately, while checked-in legacy records may be assigned automatically as a recovery path.
- Patients may declare a priority lane of senior citizen, person with disability, or pregnancy during sign-up profile completion or later from the profile. Each time a patient with a declaration joins a doctor's queue, the system creates a pending priority claim for that queue entry, which the assigned doctor's secretary verifies against the patient's physical identification or maternal record at the clinic. The queue is split into a by-appointment lane and a by-schedule lane, served as one combined order in which booked patients hold their scheduled time and same-day schedule patients fill the time around them. Inside the by-schedule lane an approved claim takes every third position rather than moving ahead of every regular patient, so the order reads regular, regular, priority, regular, regular, priority. An approved claim in the by-appointment lane does not change that lane's booked-time order. Pending and rejected claims never change queue order. An explicit priority category recorded by OPD staff or the assigned doctor's secretary during walk-in registration takes precedence over the profile declaration. A category recorded by the secretary creates a claim that the same secretary then verifies, so it carries no separation of duties; staff-recorded claims do.
- Queue sessions should close automatically once the clinic's configured end time has passed and no patient remains waiting, called, or in service. Secretaries may pause and resume queue calling during clinic hours but must not manually close a queue session. If no applicable schedule is configured, the latest queued appointment end time is used as the closing-time fallback.

### Payments

- Appointment and scheduling payments happen after consultation, not before booking or secretary approval.
- The system creates a secretary-only draft bill with the fixed base consultation fee when a consultation is completed and a matching active consultation price rule exists.
- The doctor secretary reviews the completed visit bill, adds any additional services performed during consultation, applies any discount, and saves the final charge.
- A draft bill becomes visible to the patient only after the doctor secretary posts the final charge.
- A posted bill with a positive subtotal fully offset by discounts is verified as `FULL_DISCOUNT` with PHP 0 received and no gateway charge. This is a discount settlement, not money collected from the patient.
- When the secretary records a payment received by the clinic, the secretary selects the actual payment method and enters the received amount. A fully paid secretary-recorded payment is verified immediately because the secretary is the authorized payment recorder.
- If the patient chooses Cash from the patient payment page, the system records only a pay-onsite request. It does not mark the bill paid until the secretary records the received cash.
- If the patient does not pay onsite, the patient sees the posted amount due and can open online checkout. The assigned doctor's secretary may instead generate a dynamic QR Ph code for that exact posted bill and present it to the patient at the clinic.
- Patient hosted checkout opens in the current browser tab and returns to a public e-OPD result screen with a path back to Payments. The Payments page checks the gateway status after return and keeps an unsettled bill pending until PayMongo confirms it; the return URL itself is not payment proof.
- A secretary-generated payment QR is single-use, valid for 30 minutes, and reused while still active. Once expired, the secretary may generate a replacement QR for the same unpaid bill.
- Hosted checkout and QR payment start only after the secretary posts the final bill. Hosted checkout charges the exact positive net amount due in PHP, and only a PayMongo-confirmed payment for that amount and the unchanged bill can verify it. QR Ph keeps its exact outstanding-amount rule. The application also checks the related checkout session or QR payment intent as a fallback for local tunnel, webhook delivery, or display delays.
- Before cash selection, bill editing, clinic-received payment, or replacement hosted checkout, the system confirms expiry of active hosted checkouts with PayMongo. An uncertain or still-payable checkout blocks the conflicting action. A paid checkout that no longer matches the current bill remains an exception rather than being credited automatically.
- The assigned doctor secretary reviews a paid hosted-checkout exception only after handling it outside e-OPD and recording a required note. The review preserves the gateway evidence and does not automatically refund, credit, or change the current bill.
- The secretary cannot manually mark a QR scan as paid. The status remains payment pending until PayMongo confirms the transaction. An active QR prevents a conflicting hosted checkout or cash selection, and changing the bill or recording clinic-received payment cancels the active QR before the record is changed.
- Medical requests appear in the doctor secretary payment module after the patient submits the request, but the patient can pay only after the secretary posts the final bill.
- The doctor secretary reviews only exceptional payments that cannot be verified automatically, such as an online payment received below the posted amount due.
- Verified paid payments move out of the active worklist and appear in the patient Payments module's Payment history view.
- Administrators manage centralized price rules where fixed fees or standard charges are required, but they do not process patient payments as part of the normal flow.

### Medical Requests

- The doctor prepares and uploads documents only after the assigned secretary approves the patient's request.
- A medical certificate records its issue date and may optionally include a doctor-controlled valid-until date. Leaving valid-until blank means the system does not impose an expiry date.
- Passing the optional valid-until date marks the certificate as expired but does not remove it, revoke it, or prevent the patient from downloading it. The receiving school, employer, insurer, or agency may still apply its own recency requirements.

### Patient Record Linking

- A patient record created at the counter is a claimable shell: it holds the patient's visit history but no sign-in identity, and nobody can sign into it. An optional account invitation does not change that state. It stays claimable only until an activated online account is explicitly linked after OPD staff verify a physical ID in person.
- When a patient completes their profile and the details match a claimable record, the system must refuse to create a second record and must offer the matching record instead. The patient either asks to claim it or states that it is not theirs and continues immediately.
- The only accepted proof of ownership is an OPD staff member checking the patient's physical identification document at the counter. Matching details, a matching email address, and possession of a mobile number are not proof and must not link a record on their own.
- While a claim is awaiting verification the patient has no patient record, so the rest of the patient portal stays unavailable. Withdrawing the claim must always be available, because that is what keeps the wait from becoming a lockout.
- Approval moves the hospital record and its notifications to the patient's online account and retires the counter-created account. The account the patient activated or signed up with survives, so their session, verified email, and accepted terms are unchanged.
- Two records that both carry clinical history cannot be linked. The system detects and flags them for manual reconciliation by OPD staff; it does not merge them.

### Reports

- OPD staff generate operational reports for appointments, queue activity, payments, doctor schedules, and completed patient visits, with an optional date range.
- A report is generated as a CSV spreadsheet file or as a printable PDF. The format is chosen when the report is generated and is recorded with it.
- A PDF report carries the hospital letterhead in the upper left of every page, the report title with the period it covers and the date it was generated, and a footer on every page naming the staff member who generated it with their position and the page number.
- The completed patient visits report records the diagnosis the doctor saved for each visit. It carries no status column, because the report covers completed visits only.
- Every generated report is registered with its type, format, creation time and status, and remains downloadable from the register. A failed generation is recorded with its error message.

### Administration

-

## Business Rules

- By-appointment requests require secretary approval, while same-day by-schedule clinic bookings bypass approval and enter the queue immediately.
- Booking method is configured per weekly schedule window, so one doctor can run a clinic list on one weekday and accept appointment requests on another. The window is the only place booking capability is set; there is no doctor-wide booking mode beside it, because a second gate could only switch a configured window off invisibly. A doctor with no active window accepts no online booking at all. Both the doctor and the assigned secretary may set a window's method, while the doctor's accepting-appointments switch remains the way to stop taking work entirely.
- An appointment request must fall inside a window whose method serves appointments on that date, and the visit length comes from that window rather than a fixed thirty minutes. Requests for a date or time the doctor has not opened are refused at submission instead of reaching the secretary for manual rejection.
- Queue numbers should be assigned automatically during same-day clinic-list booking and atomically during an approved by-appointment patient's clinic check-in. Approval alone must not create a queue entry or record the patient as arrived. By-appointment check-in is limited to thirty minutes before through fifteen minutes after the reserved start time on the appointment date; a later arrival returns through walk-in registration for the next available position.
- A waiting patient should receive one SMS when the patient reaches third place in the active queue. The server must calculate this position using the same lane split, every-third priority interleaving, and status order shown on the secretary queue board, and repeated recalculation must not send the same queue-entry alert twice. That ordering is defined once and shared by the queue board, the patient's people-ahead count, and this alert so the three cannot disagree.
- Doctor cancellation workflows should create one SMS alert per affected appointment, including an individual cancellation, a clinic-date cancellation, and appointments cancelled by a doctor unavailability period.
- SMS delivery should occur only after the related clinic transaction commits. A provider or network failure must be recorded without undoing the appointment, queue, or schedule action.
- A priority declaration on the patient profile is a claim, not a verified status. Priority applies to a queue entry only after the assigned doctor's secretary approves that visit's claim, and the patient receives an in-app notification of each approval or rejection. An approved claim advances the patient to the next free third position of the by-schedule lane rather than to the front of the line, so regular patients keep moving; in a line shorter than three waiting patients an approved claim may therefore change nothing. A claim can be approved or rejected only on its queue date while the patient is still waiting or called; a claim left unreviewed after that remains not verified and no longer changes queue order. No identification images are uploaded or stored for priority verification.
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
- A patient contact number is not globally unique. Families share one mobile number, and a uniqueness constraint blocked a parent registering a second child. Duplicate patients are prevented in application logic, which also catches matching names and dates of birth that a contact-number constraint never saw.
- Before creating a new walk-in patient record, the system must check for an existing patient with the same mobile number or the same name and date of birth, refuse the registration, and show the matching records. Staff may override the refusal when the person in front of them is a different patient, and the override is recorded in the audit trail.
- Offering online account setup during walk-in registration is optional. OPD staff ask for an email only when the patient wants an account, and declining or lacking an email must not block record creation, care, or queue assignment. Staff do not choose patient usernames or passwords. An invitation alone never grants access to a counter-created record; activation and explicit OPD staff approval after in-person physical-ID verification are both required.
- A patient's request to link a counter-created record may be approved or rejected only by OPD staff, only with recent strict multi-factor reverification, and only while the record remains unclaimed. Rejection requires a note, which the patient is shown. Both outcomes notify the patient in-app and write an audit entry naming the staff member and both accounts.
- Approving one claim rejects every other pending claim on the same record, so a record cannot be promised to two accounts.
- Matching hospital records are surfaced to a patient only in masked form, and only from the profile save that produced the match. The system must never expose a standing endpoint that reports whether a person is a patient of the hospital.

## Database Requirements

List required entities, fields, relationships, statuses, enums, permissions, and migration expectations.

- Payment records should preserve bill line items for the base fee and any additional services so staff and patients can review the final charge breakdown.
- Payment records should store whether the bill has been posted to the patient, separate from who recorded the payment.
- Draft consultation and medical request payment records should stay hidden from the patient's payment list until the secretary posts the bill.
- Payment records should store checkout session ID, checkout URL, payment gateway payment ID, payment intent ID, QR payment-method ID, gateway status, webhook event ID, checkout creation time, QR generation time, and QR expiry time separately from secretary-recorded onsite references.
- Demo accounts should be marked separately from real accounts so development/demo data can be seeded, identified, hidden, or removed without relying on visible names.
- Medical request records should store the medical certificate issue date and optional valid-until date separately from upload and release timestamps.
- User records should distinguish self-signed-up online identities from counter-created, non-sign-in shells and record when a shell was claimed. A staff-started invitation must not turn the shell into a sign-in identity or make its placeholder email an account credential.
- Patient records should store a normalized contact number alongside the number as entered, so the same mobile written as 09171234567 and +639171234567 compares equal. The number as entered is preserved because staff read it back to the patient.
- The patient contact number must be indexed but not unique.
- Record link requests should be stored as one row per patient account and candidate record, carrying the request status, why the record was matched, and a frozen copy of the identity the patient submitted so staff compare the claim against a physical ID rather than a profile the claimant can still edit. A row that only records a dismissal carries no submitted identity. The request should also record the reviewer, the review time, the review note, and the retired account the record was detached from.
- Reviewing record link requests should be a separate permission from general OPD operations access, so an administrator can withdraw it without disabling walk-in registration and the rest of the OPD workspace.
- Suspected duplicate patient records should be recorded in the audit trail rather than as a separate entity, because the requirement is to flag them for manual follow-up and not to run a second review queue.

## API Requirements

List expected endpoints, request/response behavior, permissions, and validation rules.

- Protected APIs must accept a valid Clerk session token, map the Clerk user ID to one active local e-OPD user, and continue to enforce local role and permission checks.
- Unknown sign-ins must not create local records. Patient self-sign-up or patient-owned activation may create an online identity only after Clerk verifies the primary email address and the patient accepts the required terms; the separate authorized walk-in flow may create a non-sign-in hospital record without an email address.
- Sensitive APIs must return a Clerk reverification challenge before upload, document, permission, account, or backup side effects, except for doctor medical-document release. Patient actions use an available Clerk verification factor, while personnel actions require strict multi-factor proof. Patient and doctor-secretary payment actions do not require an additional Clerk reverification challenge, but still require authenticated, authorized access and the existing payment-state and gateway-confirmation checks.
- Production and development must not expose local email/password sign-up, sign-in, or reset endpoints. Those endpoints are limited to `NODE_ENV=test` for isolated integration fixtures.
- Clerk session sync must refuse to bind an identity to a counter-created record on the strength of a matching email address, so a record can never change hands outside the staff-verified claim flow.
- An OPD-initiated patient invitation must not create a usable staff-known password, grant access to a counter-created record, or bypass the existing in-person record-link approval. A failed, declined, or expired invitation must leave the hospital record and walk-in visit intact.
- Saving a patient profile that matches an unclaimed hospital record must fail with a structured conflict carrying a `PATIENT_RECORD_MATCH_FOUND` code and masked candidates, and must not create a patient record. A save attempted while a claim is under review must fail with a `PATIENT_RECORD_CLAIM_PENDING` code.
- Registering a walk-in patient who matches an existing record must fail with a structured conflict carrying a `WALK_IN_DUPLICATE_CANDIDATES` code and the matching records, unless the request carries an explicit different-person confirmation.
- Masked candidates returned to a patient may carry only the record identifier, a masked name, the last four digits of the contact number when the number matched, the birth year, the month of registration, the month of the last visit, and the match reason. Address, email, hospital number, doctor, diagnosis, visit count, full date of birth, and exact visit dates must not be returned.
- Patient record-claim endpoints must sit before the complete-profile gate, because a patient waiting on a claim has no patient record yet.
- Profile saves must be rate limited per account, and every surfaced match must be audited by count only, never by the submitted search terms, so the match check cannot be used to discover whether a person is a patient of the hospital.
- Approving or rejecting a record link request requires the OPD staff record-claim permission and recent strict multi-factor reverification.

## UI Requirements

List expected pages, dashboards, forms, tables, filters, actions, and user flows.

- The payment worklist should filter records by all, appointment, by-schedule consultation, or medical request where each role has access to those payment sources, support patient-name search, use compact selectable payment rows instead of a separate action column, and expose verified payments through a single History control. History should use the full available content width instead of reserving space for the active charge panel. Selecting a verified transaction should open a near-full-screen, read-only receipt modal at the page root with a fixed header and action bar and an internally scrollable body only when needed. The receipt should show the transaction ID, patient and visit context, payment date and method, external reference, itemized charges, subtotal, discount, total bill, amount paid, and balance.
- The secretary payment page should open a compact selected-patient review panel from the worklist row, keep the default panel focused on patient context, status, amount due, amount paid, and balance, and hide bill line items behind a bill-breakdown control. An unposted draft should offer Review and post bill as its primary action and should not offer payment recording or QR generation until it has been posted for the patient. Once posted, the panel should state that the patient can pay online, scan a secretary-generated exact-amount QR, or choose pay onsite and may offer Edit bill and Record payment received. Generate payment QR should open a focused dialog containing the QR image, exact amount, countdown, payment state, and refresh or regenerate action. Charge editing and payment-entry fields should open in focused dialogs only when the secretary chooses to edit the bill or record a payment received by the clinic. The payment-entry dialog should not be labelled as onsite because Cash, Card, E-wallet, and Online are selectable methods, and it must clearly warn that confirmation marks the bill paid and verified. Additional service rows should collect service name and amount and update totals automatically. Fully paid secretary-recorded payments should be verified immediately and moved to History, while QR and hosted-checkout payments should move to History only after gateway confirmation. Exceptional online payments that cannot be verified automatically should remain available for secretary review.
- The patient payment page should separate current bills from verified payment history. Its Current view should show active unpaid, pending, and rejected bills, while its Payment history view should present verified payments as compact, selectable rows. Selecting a history row should open a near-full-screen, read-only receipt with the transaction ID, doctor and visit or request context, paid date, method, provider, external reference, itemized charges, subtotal, discount, total bill, amount paid, and balance. Posted unpaid or rejected bills should offer only online checkout and cash/pay-onsite choices through a clear two-card payment-method selector that explains when payment is actually confirmed.
- Patient payment cards should show one primary state only: Unpaid while choosing, Pay onsite after the cash choice is saved, Payment pending after hosted checkout starts, while a secretary-generated QR is active, or while a received payment awaits review, and Paid after verification. Reopening a saved onsite choice should select Cash onsite, while changing it to Online should clear the stored onsite request before checkout begins. While a secretary-generated QR is active, conflicting online-checkout and cash-choice actions should be disabled until that QR is paid, expires, or is cancelled. Paid history and receipts should show the actual payment method recorded by the clinic or payment provider.
- The patient Appointments page should provide Active and Past views. The Active view should show pending, confirmed, checked-in, in-queue, and in-consultation appointments with cancellation controls and live queue access where allowed. The Past view should present completed, cancelled, rejected, expired, and no-show records as compact read-only rows with a single shared desktop header for date, doctor, visit details, and status. Concern and result or diagnosis belong together under visit details, and the large live-queue panel should not be repeated.
- The patient profile, including sign-up profile completion, should offer an optional Priority lane selection with None, Senior citizen, Person with disability, and Pregnant choices and explain that the secretary verifies the claim at each visit. During sign-up, Senior citizen should be suggested automatically when the date of birth indicates an age of sixty or older until the patient makes a different choice. The patient queue view should show the claim category with Pending verification, Approved, or Not approved status. The secretary Queue board should present the by-appointment and by-schedule lanes as separate labelled sections, each entry carrying its global line position so the single combined serving order stays readable across both, with the next patient marked and an empty lane stating that it is empty rather than disappearing. It should place approved-priority waiting patients at every third position of the by-schedule lane, show each claim's category and verification state on the queue entry so a pending claim is distinguishable from an approved one, count the claims still awaiting verification, and let the secretary approve or reject a reviewable pending claim without leaving the board. The patient queue view should name the lane the patient is waiting in beside the people-ahead count.
- The patient Doctors page should be a primary navigation module that lists available doctors before the patient starts booking. It should support field filtering, doctor profile review, clinic and booking information, and access to the selected doctor's booking methods.
- The booking options offered to a patient depend on the date they select rather than on the doctor alone. The scheduler should disable dates the doctor does not accept requests on, offer only the times inside that date's appointment windows, and state plainly when a selected date accepts no requests.
- The schedules page should present the week as seven day sections from Monday to Sunday, each listing that day's booking windows with their times, method, and effective dates, and each offering an action to add a window to that day. A day with no window should say it is closed rather than render nothing. Adding and editing a window should both happen in a focused dialog named for what is being edited, so the control being changed is never separated from the row it belongs to.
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
- The public pages (landing, Terms, Privacy) should share one fixed header. It stays a single row at every width: below the desktop breakpoint the section links collapse into a hamburger disclosure panel, while Sign In remains visible in the bar at all widths so the smallest phones keep an account entry point. On the landing page the header starts transparent behind a brand-coloured readability scrim so the hero photo reads full-bleed, then turns solid once the page scrolls; pages without a hero render it solid immediately and omit the section links. Header height is defined once as a CSS variable and drives both the hero top padding and every anchor scroll offset.
- The patient profile form should present the account email address as read-only, because it is the address verified at sign-in and is changed from Account Security. A matched hospital record should open in a page-root dialog offering, per candidate, a confirmation that the record is theirs and a statement that it is not, and should say plainly that confirming only starts an in-person check at the OPD counter. The form's entered values must survive either answer.
- The patient pending-link screen should explain what to bring to the OPD counter, update itself when staff decide without the patient reloading, and always offer to withdraw the request and continue as a new patient.
- The OPD Patients module should contain record-link requests, ordered longest-waiting first and filterable by status, with two identity columns side by side: what the patient entered online, frozen at submission, and what the counter recorded. Rejection should require a note before the control is usable. The same module should list suspected duplicate records as a read-only follow-up view. The separate Record links navigation item and page may be removed only after these functions and existing pending requests remain accessible in Patients.
- Walk-in registration should present possible duplicate patients as a persistent panel above the form rather than a dismissible message, offering both selection of an existing record and an explicit different-person confirmation, and keeping the entered details intact either way.
- The staff patient directory should show that a counter-created record is not yet linked to an online account instead of showing its placeholder email address, and should mark such records in the list.
- Every colour in the client is defined once, as a semantic token, in the theme block at the top of the client stylesheet. Components reference roles such as brand, success, pending, danger and info; they must not reference a raw colour family. Changing the hospital's palette should be an edit to that one block.
- The interface separates BRAND from STATUS. Brand is the hospital green from the logo and is used only for chrome: buttons, navigation, hero fields and links. Status colours carry meaning a patient or clerk reads off the screen: green for approved, paid and completed; violet for happening right now, meaning in consultation and being served; amber for pending, skipped and needs-attention; red for rejected and cancelled; blue for confirmed, checked in and queued; grey for no-show, expired and inert.
- The brand green must never be used as a status colour. It sits close enough in hue to the green that means approved and completed that their pale badge fills cannot be told apart, so a record that is merely checked in would look finished. Chrome is chrome and status is status; the two palettes do not borrow from each other in either direction.
- The hospital logo is reproduced as vector artwork traced from the supplied file, with the hospital name set as real text beside it rather than baked into an image, so it stays sharp at every size and can be read by a screen reader. The identity orange appears on the logo mark, the favicon and app icons, and the public landing page. On the doctor-secretary queue board, queue-number tiles for approved priority claims may also use orange, including the Now serving tile; pending and rejected claims retain the standard number styling. Orange must not appear on status badges, toasts, buttons, alerts, or other queue, payment or appointment row surfaces, because amber already means pending there. Orange and green can be difficult to distinguish for colour-blind readers, so the adjacent priority badge must also state the status with text and a glyph.
- Every status badge carries a glyph as well as a colour, and the glyph agrees with the tone. Colour must never be the only thing distinguishing one status from another: about one man in twelve cannot separate the red and green ends of the status range, and the queue board is read at a glance.
- Status presentation is defined once and shared. A status must not be given a different colour on one page than it has on another.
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
- Ownership of a counter-created hospital record is proven only by an OPD staff member checking a physical identification document in person. Email ownership, possession of a mobile number, and knowledge of a name and date of birth are not accepted as proof, and no automatic linking path may exist.
- OPD staff may initiate optional patient account setup but must not ask the patient to disclose a password or set a temporary password for them. The patient completes credential creation and legal consent privately through Clerk. Invitation delivery and account activation are not proof of ownership of an existing hospital record.
- Telling a patient that a matching record exists is unavoidable for the link flow to work, so the disclosure is bounded rather than removed: candidates are masked, capped at three, reachable only from the patient's own profile save, rate limited per account, and audited by count.
- Every record link decision must be attributable. Approvals and rejections record the reviewing staff member, the request, both accounts, the IP address, and the user agent.

## Acceptance Criteria

-

## Open Questions

- How should two patient records that both carry clinical history be reconciled? The system detects and flags them but cannot merge them, so a patient who sets up a new record before claiming their counter record keeps two. Resolving this needs a decision on which record survives and what happens to the appointments, queue entries, medical requests, and payments attached to the other.
