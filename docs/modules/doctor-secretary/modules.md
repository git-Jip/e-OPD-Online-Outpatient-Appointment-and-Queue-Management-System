# Doctor Secretary Modules

The Doctor Secretary role provides schedule control, appointment request review, same-day walk-in registration for existing registered patients under the assigned doctor, queue monitoring and patient notification actions, priority claim verification, patient directory access, medical request intake review, post-consultation charge entry, payment verification, profile management, and notifications for the assigned doctor. First-time patients are referred to OPD staff for official patient registration. Doctor secretary access uses Doctor Module permission and secretary-only routes for assigned-doctor requests and charge records.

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

The Operational Summary Cards submodule shows Appointments today, Waiting in clinic, Total patients, and Upcoming appointments. Total patients replaces Completed today and counts unique, unarchived patient records with at least one completed consultation under the currently assigned doctor across all dates, matching the secretary's Patients module. Repeat visits count once, and only verified record connections consolidate linked records. The server calculates the full total independently of patient-list pagination. A failed count displays an unavailable value instead of zero. Prepared offline devices show their most recently saved total until connected data refreshes it.

### 1.1.3 Workspace Shortcuts

The Workspace Shortcuts submodule links the secretary to schedule control, appointment monitoring, queue viewing, medical request review, payment verification, and consultation charge entry.

## 1.2 Schedules Module

The Schedules Module allows the secretary to maintain the assigned doctor's weekly clinic hours and cancel scheduled patients for a selected clinic day. The week is shown as seven day sections, each listing that day's booking windows and offering an action to add one. Each window carries a booking method of by schedule, by appointment, or both, which the secretary may set and which alone decides what that day accepts. Adding and editing a window both open a focused dialog named for the window being changed.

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

The Weekly Schedule Form submodule lets the secretary add or edit the assigned doctor's weekly schedule by setting the clinic day, start time, end time, patient booking opening time, effective coverage dates, and active booking state. Add schedule opens with no clinic days selected. The secretary chooses individual days or uses the Weekdays or Full week shortcut before saving.

### 1.2.2 Weekly Schedule List

The Weekly Schedule List submodule displays the assigned doctor's weekly schedules with their clinic day, time range, patient booking opening time, effective coverage, and active or inactive state. Selecting a schedule row opens its edit, clinic date cancellation, and removal actions.

### 1.2.3 Schedule Status Control

The Schedule Status Control submodule allows the secretary to edit a schedule or delete an active schedule while preserving existing appointments.

### 1.2.4 Clinic Day Cancellation

The Clinic Day Cancellation submodule allows the secretary to select a weekly schedule and cancel its clinic date for the assigned doctor. Confirmation requires a cancellation reason. It records a full-day closure that disables both By schedule and By appointment bookings for that date, including when no patients are booked. Remaining visits in both lanes are cancelled and their patients are notified through in-app notices and PhilSMS when a valid Philippine mobile number is available. Consultations already in progress can finish. Other dates retain their recurring hours.

The clinic date picker uses the Walk-ins calendar. It enables upcoming dates matching the selected schedule's weekday and effective coverage, with full-day cancellations disabled.

Closed clinic dates lists current and upcoming date cancellations and their reasons for the assigned doctor. Today's affected weekly row displays Cancelled today. The secretary can confirm Reopen clinic date to allow new registrations under the current weekly hours and booking method. Previously cancelled visits remain cancelled, issued queue numbers are preserved, and other unavailable periods continue to apply. A closed queue session reopens only while the restored clinic has remaining hours.

## 1.3 Appointments Module

The Appointments Module allows the secretary to approve or reject pending by-appointment requests, check in arrived patients and issue their queue numbers, monitor today's active appointments and automatically queued clinic bookings, review appointment history, and cancel eligible appointments for the assigned doctor.

### Figure 3: Hierarchical Diagram of Appointments Module

```mermaid
flowchart TB
    M["Appointments<br/>1.3"]
    M --> A["Appointment Request List<br/>1.3.1"]
    M --> B["Approval and Rejection Review<br/>1.3.2"]
    M --> C["Today and History Views<br/>1.3.3"]
    M --> D["Appointment Cancellation<br/>1.3.4"]
    M --> E["Patient Concerns<br/>1.3.5"]
```

This figure illustrates the Appointments Module, which consists of Appointment Request List, Approval and Rejection Review, Today and History Views, Appointment Cancellation, and Patient Concerns submodules.

### 1.3.1 Appointment Request List

The Appointment Request List submodule displays pending by-appointment requests and active appointment records for the assigned doctor with patient contact details, appointment date and time, request source, checkup concern, status, and queue information when available. Same-day by-schedule clinic bookings appear already queued and do not wait for secretary approval. Completed consultations leave the default appointment worklist and continue in Patient Records and Payments.

### 1.3.2 Approval and Rejection Review

The Approval and Rejection Review submodule allows the secretary to approve pending by-appointment requests into confirmed appointments or reject requests with an optional patient-facing note. Approval reserves the selected time but does not create a queue entry or record arrival. Same-day by-schedule clinic bookings bypass this review because the system confirms and queues them automatically. The patient is notified of the review result when review is required.

### 1.3.3 Today and History Views

The Today and History Views submodule opens on Today's appointments for the current clinic date. Other date shows upcoming bookings and provides a calendar for browsing months and selecting days with booked appointments. Show All clears the date filter and displays all upcoming bookings. Booked appointment cards in both views appear in ascending order by visit date and start time. Appointment history opens on all completed consultations for the assigned doctor, including consultations completed today, and provides an optional date selector. Other closed outcomes are available under Other outcomes.

Selecting a patient name in any appointment view opens read-only personal and hospital details and completed consultation history for the assigned doctor. The dialog is also available for first visits.

Patient information is available offline from the clinic records saved on a prepared device, including from Queue and Queue History. Records that have not been saved require a connection.

### 1.3.4 Appointment Cancellation

Cancel appointments appears for today and next to a selected date under Other date when eligible booked visits are available. A nonblank reason is required. The action cancels eligible by-appointment visits for the scoped doctor on that date, clears related active queue entries, and notifies affected patients. Consultations in progress and by-schedule visits remain available. Appointments can still be booked for the date while its clinic hours are open.

### 1.3.5 Patient Concerns

The Patient Concerns submodule opens from the Appointments header and lists the assigned doctor's booking choices alphabetically. The secretary can add a concern or select a row to edit its wording. Removal is available within the editor and requires confirmation. Other concern is always available to patients. Changes apply to future bookings while earlier visits retain their recorded concern text.

An authorized prepared personnel device can add, edit, and remove these choices offline. Saved changes remain encrypted on that device and synchronize when connectivity returns. Concurrent edits, name conflicts, or changes to the secretary's assignment leave the saved changes encrypted on the device. Settled online conflicts show no header badge. The small offline, pending, or syncing header status is non-clickable and has no saved-changes popup, download, or clear controls.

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
    M --> F["Automatic Session Closure<br/>1.4.6"]
```

This figure illustrates the Queue Module, which consists of Queue Date Selector, Queue Summary, Now Serving Panel, Queue Board, Queue Call and Notification Actions, and Automatic Session Closure submodules.

### 1.4.1 Queue Date Selector

The Queue Date Selector submodule lets the secretary select the queue date to monitor for the assigned doctor's appointments. Today's queue opens on the current date by default. Same-day by-schedule patient bookings receive queue numbers immediately. Confirmed by-appointment patients remain outside the queue until the secretary or OPD staff checks them in from thirty minutes before through fifteen minutes after the reserved start time; checked-in legacy records may still be assigned automatically as a recovery path.

### 1.4.2 Queue Summary

The Queue Summary submodule displays counts for the active line, patients awaiting check-in, waiting patients, and completed queue entries for the selected date.

### 1.4.3 Now Serving Panel

The Now Serving Panel submodule shows the currently serving queue number, patient name, appointment time, checkup concern, and active queue count when a patient is in service.

### 1.4.4 Queue Board

The Queue Board submodule separates the by-appointment and by-schedule lanes into labelled sections and lists, within the combined serving order, waiting, called, and serving queue entries, with patient details, appointment time, appointment status, queue status, and the global line position when available. Confirmed by-appointment records appear as awaiting arrival and provide a check-in action on the visit date; successful check-in records arrival and issues the queue number as one operation. Booked patients hold their scheduled time while same-day schedule patients fill the time around them, and inside the by-schedule lane an approved priority claim follows the session's saved interval, which defaults to every third position. The server computes that order and the line position, so the board, the patient's people-ahead count, and the third-in-line SMS all follow one rule. Queue numbers increase atomically within each doctor and clinic date. The board refreshes automatically and limits automatic fallback assignment to records whose check-in was already recorded. The secretary can finish the serving visit on the clinic date with or without a saved diagnosis. Each queue entry with a priority claim shows that claim's category together with its verification state, so a pending claim is visually distinct from an approved one that has already moved the patient up. A pending claim for a waiting or called entry on the current clinic date can be approved or rejected directly from the board entry, with a verification note recording the identification or record checked; rejection requires that note. The board header counts the priority claims still waiting for verification. Waiting or called entries without a priority claim offer an action to add a senior citizen, person with disability, or pregnancy claim for verification.

The Open queue display action opens a separate waiting-room screen for the assigned doctor's current clinic date. Its heading and browser tab title show the doctor's specialization followed by QUEUE, with Clinic queue as the fallback. The screen shows the consultation room, the current by-schedule queue number, and up to three upcoming by-schedule queue numbers.

Selecting a patient name on the by-schedule queue board or in Queue History opens the same read-only patient information dialog as Appointments.

### 1.4.5 Queue Call and Notification Actions

The Queue Call and Notification Actions submodule allows the secretary to mark waiting queue entries as called. Notify patient sends a turn SMS through PhilSMS to the patient's recorded mobile number instead of creating an in-app notice. This action requires a connection and applies only to the assigned doctor's waiting or called patients on the current clinic date in an open or paused session. It leaves the queue state unchanged and requests at most one turn SMS per queue entry; repeat clicks report the existing delivery state. Feedback distinguishes queued, processing, provider-accepted, and failed SMS. Invalid contact numbers and failed delivery show an error while retaining the delivery record. By-appointment messages use doctor and room guidance without an internal ticket number. The server automatically requests a separate PhilSMS alert for the waiting patient currently in Line 3 of today's open combined queue. It checks the shared queue-board order after clinic changes and every five seconds, including verified-priority interleaving. The board identifies the alert as automatic; no manual third-in-line action is required. Repeated checks and later position changes do not send another alert for the same queue entry.

The row menu offers **No show** for a waiting or called patient. Marking no-show removes the entry from the active Queue tab and retains the visit and its queue number in read-only History with a **No show** badge. Existing skipped queue records also appear in History under their saved no-show visit status. For a called patient who joined online, the secretary can confirm the absence to record a booking-policy strike. A temporary skip or a staff-created visit carries no strike. Authorized OPD staff can correct attendance strikes through the existing attendance-policy workflow.

### 1.4.6 Automatic Session Closure

The Automatic Session Closure submodule lets the system close an open or paused queue after the assigned doctor's clinic end time once no patient remains waiting, called, or in service. The secretary can pause or resume queue calling but does not manually close the session. When no applicable clinic schedule exists, the latest queued appointment end time provides the closing-time fallback.

**Cancel clinic day** appears beside **Pause** or **Resume**. After a reason is entered and confirmed, it closes new bookings and walk-ins for the selected date, cancels remaining visits in both lanes, and notifies affected patients. Consultations already in progress can finish. The action requires a connection and applies only to the assigned doctor.

### 1.4.7 Queue Settings

The Queue settings button beside today's queue date displays the saved interval and opens a form for the assigned doctor's priority frequency. The secretary enters a whole number from 2 to 100; the form explains that every N patients means a priority turn after N-1 regular patients. The default is 3. Cancel leaves the setting unchanged. Saving requires a connection and applies to today's and future open or paused sessions and to new sessions for that doctor. Only waiting by-schedule patients are rebalanced; serving and called patients, booked appointment order, ticket numbers, visit states, and consumed regular turns remain intact. Past and closed sessions retain their policy. The saved doctor setting, affected session orders, and audit record commit together; stale edits must be reopened before saving. Cached sessions retain their saved policy for prepared offline work, while changing settings cannot be queued offline. The third-in-line SMS threshold remains third overall.

## 1.5 Priority Module

The Priority Module allows the secretary to verify senior citizen, person with disability, and pregnancy priority claims for the assigned doctor's queue. Patient declarations create pending claims, and the secretary can also add a claim for a waiting or called entry from the Queue Board. A category explicitly selected by OPD staff or the assigned secretary after checking the patient's ID or condition during walk-in registration is approved immediately and appears in Reviewed without another verification step.

### Figure 5: Hierarchical Diagram of Priority Module

```mermaid
flowchart TB
    M["Priority<br/>1.5"]
    M --> A["Priority Request Filters<br/>1.5.1"]
    M --> B["Priority Request List<br/>1.5.2"]
    M --> C["Priority Verification Decision<br/>1.5.3"]
```

This figure illustrates the Priority Module, which consists of Priority Request Filters, Priority Request List, and Priority Verification Decision submodules.

### 1.5.1 Priority Request Filters

The Priority Request Filters submodule opens on today's pending claims for the assigned doctor and offers Pending and Reviewed views with patient-name or contact-number search. The list refreshes automatically.

### 1.5.2 Priority Request List

The Priority Request List submodule displays the patient name, contact number, priority category, linked queue number, queue date, current status, and verification note when available. A pending claim whose patient is no longer waiting is shown as not verified, with a note that the visit has ended or that the patient is no longer waiting.

### 1.5.3 Priority Verification Decision

The Priority Verification Decision submodule opens a review dialog where the secretary approves or rejects a pending claim after checking the patient's physical identification or maternal record. The dialog offers the two decision buttons and an upper-right close control. Decisions are available before consultation on the visit date. Each decision is audited and sends the patient an in-app notification. Approved priority affects the by-schedule lane according to the shared queue rotation. Historical verification notes remain available in reviewed claim details.

## 1.6 Patients Module

The Patients Module provides the same completed-patient directory as the assigned doctor's Patient Records module. A patient appears after completing at least one consultation with that doctor.

### Figure 6: Hierarchical Diagram of Patients Module

```mermaid
flowchart TB
    M["Patients<br/>1.6"]
    M --> A["Patient Search<br/>1.6.1"]
    M --> B["Patient Name List<br/>1.6.2"]
    M --> C["Patient Record Details<br/>1.6.3"]
```

This figure illustrates the Patients Module, which consists of Patient Search, Patient Name List, and Patient Record Details submodules.

### 1.6.1 Patient Search

The Patient Search submodule allows the secretary to search by name or related patient information among patients with at least one completed consultation under the assigned doctor.

### 1.6.2 Patient Name List

The Patient Name List submodule displays matching completed-care patients by patient name only, keeping the directory compact for scanning. Pending, confirmed, queued, cancelled, rejected, expired, and no-show appointments do not add a patient to this directory.

Download List downloads a PDF containing every matching patient across all pages within the assigned doctor's completed-care scope. The current search and Active or Archived view are retained, and the output shows hospital letterhead, preparation time, scope, and total patient count. List columns contain row number, patient name, hospital number, birth date, gender, and contact details, without Patient type. Loading the complete list requires a connection, and a failed or cancelled page prevents a partial output. Downloading creates no saved report or retained server file.

### 1.6.3 Patient Record Details

Finishing a consultation automatically marks the patient as an existing hospital patient and updates the last hospital visit and previous doctor from the most recent completed visit. The same rule applies to visits completed before this update. Hospital summary fields may include explicitly verified connected records, while the displayed consultation history remains limited to the assigned doctor.

The Patient Record Details submodule opens after selecting a patient name and displays the patient's contact information, email address, gender when provided, birth date, hospital patient details, address, total OPD visits, latest checkup concern, doctor's diagnosis when available, and latest appointment status for the assigned doctor. It also provides a read-only completed consultation history limited to visits under the secretary's assigned doctor, showing each visit date, checkup concern, and diagnosis.

The dialog provides Print and Download PDF for personal and hospital details and completed consultation history under the assigned doctor. History includes dates, schedules, checkup concerns, and diagnoses, with attending doctor details when supplied by the authorized response. Long history continues across headed PDF pages, and empty history is identified explicitly. Latest OPD visit, unfinished visits, visit status, queue details, and operational controls remain excluded. Patient information opened from an authorized appointment or queue provides the same actions after its details load. Patient-list outputs remain demographic directories without consultation history.

## 1.7 Medical Requests Module

The Medical Requests Module allows the secretary to review patient medical document requests connected to the assigned doctor's appointments and send approved requests to the doctor for document preparation.

### Figure 7: Hierarchical Diagram of Medical Requests Module

```mermaid
flowchart TB
    M["Medical Requests<br/>1.7"]
    M --> A["Request Summary and Filters<br/>1.7.1"]
    M --> B["Request Review Cards<br/>1.7.2"]
    M --> C["Preparation Handoff<br/>1.7.3"]
    M --> D["Request Status Actions<br/>1.7.4"]
```

This figure illustrates the Medical Requests Module, which consists of Request Summary and Filters, Request Review Cards, Preparation Handoff, and Request Status Actions submodules.

### 1.7.1 Request Summary and Filters

The Request Summary and Filters submodule displays counts for matching, pending, in-review, and ready requests, and filters the list by all, pending, in review, ready, released, or rejected status.

### 1.7.2 Request Review Cards

The Request Review Cards submodule displays each medical request with request type, patient contact information, purpose, preferred release date, linked appointment information, details, current status, and rejection reason when present.

### 1.7.3 Preparation Handoff

The Preparation Handoff submodule makes new patient-portal requests available to the assigned doctor only after their own payment is verified. These requests already have posted bills and do not require separate secretary approval. Proof of visit is generated by the hospital system and uses a separately configured price, while Doctor’s certificate requires doctor preparation and signing. A prepared online copy is sent automatically after verification of its own bill and the patient's active account, and the assigned secretary receives a payment notification. Fully paid secretary-recorded cash and full-discount settlements also support automatic online delivery. Hospital pickup requires the secretary to confirm physical handover. A Retry sending action supports a paid online request awaiting successful delivery. Existing requests and independent doctor-created certificates keep their earlier workflow.

### 1.7.4 Request Status Actions

The Request Status Actions submodule allows an eligible unprepared request to be declined with a reason for the patient. A declined paid portal request retains its settled bill while the hospital arranges a full refund. The assigned secretary records the completed refund with a reference and explicit confirmation that the full payment was returned. Recording does not transfer money. Refund details and payment history are retained; a payment requiring reconciliation must be resolved before its refund can be recorded.

## 1.8 Payments Module

The Payments Module allows the secretary to record final consultation charges for completed appointments under the assigned doctor, generate exact-amount QR Ph payment codes for posted unpaid bills, and monitor the resulting payment records.

### Figure 8: Hierarchical Diagram of Payments Module

```mermaid
flowchart TB
    M["Payments<br/>1.8"]
    M --> A["Payment Worklist<br/>1.8.1"]
    M --> B["Charge Entry Form<br/>1.8.2"]
    M --> C["Dynamic QR Payment<br/>1.8.3"]
```

This figure illustrates the Payments Module, which consists of Payment Worklist, Charge Entry Form, and Dynamic QR Payment submodules.

### 1.8.1 Payment Worklist

The Payment Worklist submodule lists assigned-doctor payment records by active worklist or history view, payment type, and patient-name search text, using compact rows that show patient context, amount due, posted state, pay-onsite requests, hosted-checkout or QR-pending state when present, and verification state. The table has no separate action column; selecting an eligible active row opens the patient review panel. The single History button switches to a full-width verified-transaction list without the charge panel. Each verified history row shows its paid date and time, or its verification date and time when payment time is unavailable, with an accurate label; a row with neither date says Date not recorded. Selecting a history transaction opens a near-full-screen, read-only payment receipt modal with transaction metadata and a compact itemized charge breakdown so the user does not need to scroll the underlying page to find the result.

The assigned secretary's Payments workspace also lists pending hosted-checkout exceptions with the patient and bill, checkout or payment reference, gateway amount and currency, time, and reason. After handling the money outside e-OPD, the secretary can mark an item reviewed with a required note. This records an audit entry and clears the alert without refunding or crediting the current bill. A reviewed exception no longer blocks an otherwise eligible later bill action.

Payment History adds All payment methods, Cash, and Online payment filters. The online group includes hosted checkout and PayMongo card or e-wallet payments; manually recorded card or e-wallet payments and fully discounted bills remain available under All payment methods. Method, payment type, and patient-name filters combine before pagination, and changing a method returns to the first page.

### 1.8.2 Charge Entry Form

The Charge Entry Form submodule lets the secretary select a completed patient visit or submitted medical request from the payment worklist and review a compact patient and bill summary first. Completed consultations begin as secretary-only draft bills so the secretary can add additional services or discounts before the patient sees the bill. An unposted draft offers Prepare charges and, when a positive bill amount is available, Payment received directly below it. The received-payment confirmation uses the displayed charges and selects Cash by default. After the clinic receives full payment, confirming posts the bill and records the payment together. Opening or cancelling this confirmation makes no changes to the bill or payment. Prepare charges opens the services and discounts editor, and QR generation requires a posted bill. Once posted, the patient can pay online, scan a secretary-generated QR, or choose pay onsite, and the secretary may edit the bill or select Payment received after the clinic receives money. Editing the bill or recording clinic-received payment first cancels any active QR and confirms expiry of any active hosted checkout; an in-progress, paid, or uncertain hosted payment blocks the change until resolved. Bill line items stay behind a bill-breakdown control, while charge editing fields, additional service rows, discount entry, and payment-entry fields open in focused dialogs. The received-payment dialog supports Cash, Card, E-wallet, or Online and warns that confirming a full received payment marks the bill verified. A fully paid secretary-recorded payment moves directly to history. A positive-subtotal bill fully offset by discount instead settles as Full discount with PHP 0 received. Manual verification remains available only for other eligible exceptional payment states; it cannot apply a stale or mismatched hosted payment to the current bill.

The Prepare charges dialog labels its optional service section Additional and shows Amount due in a compact summary. The separate Subtotal display row and the helper banner about saving charges and recording payment separately are omitted.

The charge editor offers the assigned doctor's active named discounts and manual amount entry. A named discount calculates the deduction from the current subtotal and shows the result before the secretary saves the bill. When editing an existing bill, the secretary can keep its saved discount, select an active rule, or enter a manual amount. The bill breakdown and receipt display the saved discount name when one was applied.

### 1.8.3 Dynamic QR Payment

The Dynamic QR Payment submodule lets the assigned doctor's secretary generate a PayMongo QR Ph code for the exact outstanding amount of a posted unpaid bill. The focused QR dialog shows the patient, bill source, amount, QR image, and a 30-minute countdown. Reopening an unexpired QR reuses the same code; after expiry, the secretary can generate a replacement. The system checks payment status while the dialog is open and uses PayMongo webhooks as the primary confirmation path. The secretary cannot manually confirm a QR payment: the record remains pending until PayMongo reports a successful transaction, after which a fully paid bill is verified and moved to History automatically.

## 1.9 Secretary Profile Module

The Secretary Profile Module lets the secretary maintain personal information while viewing the assigned position and doctor context.

### Figure 9: Hierarchical Diagram of Secretary Profile Module

```mermaid
flowchart TB
    M["Secretary Profile<br/>1.9"]
    M --> A["Profile Summary<br/>1.9.1"]
    M --> B["Assigned Doctor Context<br/>1.9.2"]
    M --> C["Editable Profile Form<br/>1.9.3"]
```

This figure illustrates the Secretary Profile Module, which consists of Profile Summary, Assigned Doctor Context, and Editable Profile Form submodules.

### 1.9.1 Profile Summary

The Profile Summary submodule uses a centered layout with a name-and-initials identity band and a Your details card grouped into personal, work, and assigned-doctor details. It shows the secretary's employee number, position, full name, email, contact details and assigned doctor. Edit profile opens grouped editable fields with an unsaved-changes indicator and a footer containing Save and Cancel. The identity band retains saved values while editing. Save returns to the updated summary, Cancel discards unsaved edits, and a failed save keeps the form and entered values. Employee and assigned-doctor identifiers remain controlled by administrators.

### 1.9.2 Assigned Doctor Context

The Assigned Doctor Context submodule displays the doctor supported by the secretary, including the doctor's name, specialization, and room when available.

### 1.9.3 Editable Profile Form

The Editable Profile Form submodule allows the secretary to update personal contact information. Position is displayed as a locked, read-only value and is omitted from profile updates. The profile API also ignores a submitted position and preserves its saved value. Employee and assigned-doctor identifiers remain controlled by the administrator.

## 1.10 Notifications Module

The Notifications Module provides in-app notification access for updates associated with the authenticated secretary account.

### Figure 10: Hierarchical Diagram of Notifications Module

```mermaid
flowchart TB
    M["Notifications<br/>1.10"]
    M --> A["Notification Dropdown<br/>1.10.1"]
    M --> B["Notification List<br/>1.10.2"]
    M --> C["Read Status Management<br/>1.10.3"]
```

This figure illustrates the Notifications Module, which consists of Notification Dropdown, Notification List, and Read Status Management submodules.

### 1.10.1 Notification Dropdown

The Notification Dropdown submodule displays recent notifications from the top navigation and provides quick access to related records where available.

### 1.10.2 Notification List

The Notification List submodule displays persisted notifications for the secretary account, including unread filtering and notification details. A new pending priority request sends an in-app alert to each active secretary assigned to the doctor. The alert identifies the patient, category, and visit date. Opening the inbox also recovers missed pending requests. Each request produces one alert per secretary, including after a read alert is cleared.

### 1.10.3 Read Status Management

The Read Status Management submodule allows the secretary to mark individual notifications as read or mark all notifications as read. The Clear button removes read notifications from the inbox and keeps unread notifications visible.

## 1.11 Password and Security Module

New passwords entered during account setup or password reset require at least eight characters, an uppercase letter, a lowercase letter, a number, and a special character. The forms display a live requirements checklist and password-confirmation status. The matching Supabase Auth policy must also be configured; existing passwords remain accepted for ordinary sign-in.

When an existing secretary authenticator session expires or is revoked, e-OPD signs the browser out fully and returns it to sign-in, including after session restoration. A fresh sign-in still requires authenticator verification. No additional inactivity timer is used. An external queue monitor remains on its number-only unavailable screen after sign-out.

The Password and Security Module lets the doctor secretary manage a Clerk username, sign-in methods, required authenticator-app MFA, backup codes, passwords, connected accounts, and active sessions. The secretary cannot access the personnel workspace or protected APIs until an authenticator is enrolled and the current session has verified the second factor. Posting or changing bills, recording clinic-received payment, reviewing exceptional payments, and generating a payment QR use the signed-in session without an extra reverification prompt. Assigned-doctor, payment-state, and gateway-confirmation rules still apply.

### Figure 11: Hierarchical Diagram of Password and Security Module

```mermaid
flowchart TB
    M["Password and Security<br/>1.11"]
    M --> A["MFA and Recovery Codes<br/>1.11.1"]
    M --> B["Sign-in Methods and Sessions<br/>1.11.2"]
    M --> C["Payment Access Control<br/>1.11.3"]
    M --> D["Email-Verified Password Change<br/>1.11.4"]
```

This figure illustrates the Password and Security Module, which consists of MFA and Recovery Codes, Sign-in Methods and Sessions, Payment Access Control, and Email-Verified Password Change submodules.

### 1.11.1 MFA and Recovery Codes

The MFA and Recovery Codes submodule provides the required authenticator-app enrollment and one-time backup-code management through Clerk. Doctor Secretary access remains blocked until authenticator enrollment and second-factor sign-in are complete.

### 1.11.2 Sign-in Methods and Sessions

The Sign-in Methods and Sessions submodule supports password and connected-account management plus active-session review or revocation.

### 1.11.3 Payment Access Control

The Payment Access Control submodule relies on the signed-in secretary session, personnel MFA at sign-in, and assigned-doctor permissions. Billing and payment actions do not prompt for fresh Clerk verification; existing payment-state and gateway-confirmation checks continue to apply.

### 1.11.4 Email-Verified Password Change

The Email-Verified Password Change submodule sends a six-digit Clerk code to the secretary's verified primary email before accepting the current and replacement passwords. A successful change revokes the secretary's other sessions.

## 1.12 Walk-ins Module

The Walk-ins Module allows the secretary to place an existing registered patient into the assigned doctor's same-day queue. It does not create official patient records; first-time patients are referred to OPD staff before queue registration.

### Figure 12: Hierarchical Diagram of Walk-ins Module

```mermaid
flowchart TB
    M["Walk-ins<br/>1.12"]
    M --> A["Existing Patient Lookup<br/>1.12.1"]
    M --> B["Walk-in Visit Details<br/>1.12.2"]
    M --> C["Immediate Queue Assignment<br/>1.12.3"]
```

This figure illustrates the Walk-ins Module, which consists of Existing Patient Lookup, Walk-in Visit Details, and Immediate Queue Assignment submodules.

### 1.12.1 Existing Patient Lookup

The Existing Patient Lookup submodule searches registered hospital patient records by name or contact number and presents limited identity details for selection. When no record matches, the secretary is directed to refer the first-time patient to OPD staff.

### 1.12.2 Walk-in Visit Details

The Walk-in Visit Details submodule records the same-day visit time, optional checkup concern, and optional priority category for the assigned doctor. The doctor assignment is fixed by the secretary's account. Checkup concern uses that doctor's active concern choices as unchecked checkboxes, allows multiple selections, and includes Other concern for free text even when choices are unavailable. Completing registration clears the concern selection. The server validates the choices and revisions against the assigned doctor and saves their combined text, including Other concern when entered, in the existing visit-concern field with a 500-character limit. Earlier visits retain their saved wording after a choice is changed or removed.

Prepared devices can use the assigned doctor's saved concern choices and Other concern while offline. The encrypted journal retains the visit concern and waits for earlier local concern additions or edits before synchronizing the walk-in with the confirmed concern ID and revision. Changes from another device produce a reviewable conflict instead of replacing the saved visit wording.

### 1.12.3 Immediate Queue Assignment

The Immediate Queue Assignment submodule creates the walk-in appointment for the selected existing patient, records arrival, and issues the next queue number when the assigned doctor's queue can accept an entry.

## 1.13 Price Rules Module

The Price Rules Module lets an authorized secretary manage future charges and reusable discounts for the assigned doctor.

### Figure 13 — Hierarchical Diagram of Price Rules Module

```mermaid
flowchart TB
    M["Price Rules<br/>1.13"]
    M --> A["Prices<br/>1.13.1"]
    M --> B["Discounts<br/>1.13.2"]
```

### 1.13.1 Prices

The Prices submodule lists the assigned doctor's existing consultation and medical request services. Selecting a service opens a focused dialog to set its first price or update its amount and billing availability. Service names, codes, categories, and descriptions cannot be edited. Secretaries cannot add or remove services; the server also rejects those operations. Previously hidden request items stay hidden, and existing doctor-specific services remain available for price updates. Price changes affect future bills while existing bills retain their saved charges. The workflow requires the Price Rules permission and cannot change another doctor's prices.

### 1.13.2 Discounts

The Discounts submodule lists active rules with their names and values. The secretary can add a named percentage or fixed peso amount. Selecting a row opens the editor, which also offers removal with confirmation. Removed rules are unavailable for future selections. Bills that used a rule retain the saved name and amount for review.
