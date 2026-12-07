# Patient Modules

The Patient role provides profile completion, doctor browsing, appointment booking and management, medical request management, payment submission and history, queue monitoring, and notifications for the authenticated patient's own records. Patient routes require Patient Portal permission and profile completion before doctor, appointment, queue, payment, and medical request workflows are available.

During signup, Patient information links to the Privacy Notice before the details fields. The account form opens a Terms and Conditions and Privacy Notice reader automatically, as does password setup for an OPD invitation. After reaching the end, the patient acknowledges reading and returns to the form with the consent box still unchecked. The patient must tick it explicitly to accept and continue account setup.

Sending a signup verification code opens the code-entry step in the same tab without a build flag. The patient can resend after the visible 60-second countdown; reloading retains the remaining wait, and a successful resend restarts it. A confirmed existing account shows "This account is already in use." with a sign-in link, while unfinished invitations can continue verification. The code and password are not stored in the patient draft.

## 1.1 Patient Dashboard Module

The Patient Dashboard Module gives the patient a current overview of queue position, the nearest active appointment, appointment tasks, payments, medical requests, and next steps for OPD visits.

### Figure 1: Hierarchical Diagram of Patient Dashboard Module

```mermaid
flowchart TB
    M["Patient Dashboard<br/>1.1"]
    M --> A["Live Queue Monitor<br/>1.1.1"]
    M --> B["Upcoming Appointment Summary<br/>1.1.2"]
    M --> C["Quick Action Grid<br/>1.1.3"]
    M --> D["Next Step Guide<br/>1.1.4"]
```

This figure illustrates the Patient Dashboard Module, which consists of Live Queue Monitor, Upcoming Appointment Summary, Quick Action Grid, and Next Step Guide submodules.

### 1.1.1 Live Queue Monitor

The Live Queue Monitor submodule displays the patient's active queue number, currently serving number, doctor, specialization, room, queue status, people ahead, and visit date. The dashboard queue view refreshes automatically.

### 1.1.2 Upcoming Appointment Summary

The Upcoming Appointment Summary submodule displays the nearest active appointment with the doctor, specialization, appointment date and time or clinic-queue context, current status, and access to the full Appointments page.

### 1.1.3 Quick Action Grid

The Quick Action Grid submodule links the patient to the doctor directory, appointment management, medical requests, and payments.

### 1.1.4 Next Step Guide

The Next Step Guide submodule gives the patient a concise checklist for booking an appointment, checking queue information, and monitoring the queue number.

## 1.2 Doctors Module

The Doctors Module allows the patient to browse available doctors before beginning a booking, review professional and clinic information, and then choose an available appointment method for the selected doctor.

### Figure 2: Hierarchical Diagram of Doctors Module

```mermaid
flowchart TB
    M["Doctors<br/>1.2"]
    M --> A["Doctor Directory<br/>1.2.1"]
    M --> B["Doctor Profile<br/>1.2.2"]
    M --> C["Clinic and Booking Availability<br/>1.2.3"]
    M --> D["Appointment Booking<br/>1.2.4"]
```

This figure illustrates the Doctors Module, which consists of Doctor Directory, Doctor Profile, Clinic and Booking Availability, and Appointment Booking submodules.

### 1.2.1 Doctor Directory

The Doctor Directory submodule is available directly from the patient's primary navigation. It displays active doctors who accept appointments and allows the patient to filter the directory by medical field before selecting a doctor.

### 1.2.2 Doctor Profile

The Doctor Profile submodule presents the selected doctor's name, specialization, department, room, clinic days, booking opening times, accepted booking methods, and configured consultation prices before the patient starts scheduling.

### 1.2.3 Clinic and Booking Availability

The Clinic and Booking Availability submodule shows the selected doctor's clinic-day information and booking methods. For by-appointment requests, a responsive scheduler card provides month navigation, disables past dates and elapsed times, and presents only complete visit times aligned to the doctor's schedule. Booked times and times affected by a partial absence are unavailable; the secretary must still approve a request. By-schedule booking remains limited to the current clinic day and configured opening time. The doctor profile disables joining today's clinic list until today's schedule is verified and when the doctor has no by-schedule clinic today, using the hospital's date. A full-day cancellation displays a clinic-cancelled message and keeps joining disabled until the doctor or assigned secretary reopens that date; changing weekly booking methods does not remove the cancellation.

### 1.2.4 Appointment Booking

The booking details dialog presents Patient concern as a set of checkboxes for the selected doctor's active choices. Both By appointment and By schedule use these choices. Every choice starts unchecked, multiple choices may be selected, and Other concern reveals a required description field. The patient must select a choice or describe another concern. The combined saved text is limited to 500 characters. An empty or unavailable catalog still allows Other concern. If a selected choice changes before submission, the form requests a review of the updated wording while retaining the patient's other entered details.

The patient receives an in-app warning after the second qualifying no-show in 90 days. A third pauses new online bookings for seven days. The booking page and notification show when booking reopens in Manila time. Existing visits, payments, and staff-assisted booking remain available.

The Appointment Booking submodule becomes available after the patient reviews a doctor. It records the selected doctor, date, time, and checkup concern. A by-appointment patient selects and confirms a preferred date and time in the scheduler before the checkup-concern field and final submission become available. When the patient selects today's by-schedule clinic, the booking is confirmed automatically and receives the next queue number without secretary approval. By-appointment bookings remain pending until the secretary approves or rejects them, and approval reserves the time without issuing a queue number before clinic check-in.

## 1.3 Appointment Management Module

The Appointment Management Module allows the patient to track active appointment requests, open the doctor directory for a new visit, cancel eligible appointments, access live queue details, and review completed or otherwise closed appointment records.

### Figure 3: Hierarchical Diagram of Appointment Management Module

```mermaid
flowchart TB
    M["Appointment Management<br/>1.3"]
    M --> A["Active Appointments<br/>1.3.1"]
    M --> B["Past Appointment Records<br/>1.3.2"]
    M --> C["Queue Access and Status Details<br/>1.3.3"]
    M --> D["Patient Cancellation<br/>1.3.4"]
```

This figure illustrates the Appointment Management Module, which consists of Active Appointments, Past Appointment Records, Queue Access and Status Details, and Patient Cancellation submodules.

### 1.3.1 Active Appointments

The Active Appointments submodule displays pending, confirmed, checked-in, in-queue, and in-consultation appointments with doctor information, appointment date and time or clinic-queue context, checkup concern, current status, and access to the Doctors Module for another booking. The My visits page groups these records into Appointments and Clinic queue views and opens the corresponding view after a successful booking. Each active view initially displays up to five records and offers access to the complete list. A confirmed by-appointment record explains that clinic check-in is available from thirty minutes before through fifteen minutes after the reserved start time and that the queue number is issued after arrival is verified. Active records prioritize the nearest scheduled visit.

### 1.3.2 Past Appointment Records

The Past Appointment Records submodule displays completed, cancelled, rejected, expired, and no-show appointments in the History view as compact read-only rows, with five records per page and controls for moving between pages. On desktop, one shared header labels Date, Doctor, Visit details, and Status instead of repeating labels in every row. Checkup concern and result or diagnosis are grouped under Visit details. The large queue-number panel and live-queue action are reserved for active appointments. An appointment becomes expired when its appointment date has passed without reaching a terminal outcome. Past records show the newest scheduled visit first, using closure time to order records with the same visit date and time.

### 1.3.3 Queue Access and Status Details

The Queue Access and Status Details submodule shows the current appointment status and assigned queue number when available. Same-day by-schedule bookings enter the queue immediately. An approved by-appointment visit remains confirmed without a queue number until OPD staff or the assigned doctor's secretary checks the patient in during the arrival window, at which point the queue number is issued. Active queued appointments provide contextual access to the detailed live Queue page.

### 1.3.4 Patient Cancellation

The Patient Cancellation submodule allows the patient to cancel eligible pending, confirmed, or waiting queue appointments. Cancellation updates the appointment and clears any active queue entry.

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

The Medical Request Form submodule lets the patient select their latest completed appointment or clinic visit, request type, purpose, optional details, and online delivery or hospital pickup. Medical Certificate includes a second dropdown with Proof of visit and Doctor’s certificate, short processing explanations, and separate configured fees. An unavailable fee is explained and blocks submission. The page uses a bounded form and summary layout that stacks on smaller screens, with the fee repeated beside the mobile payment action. Continue to payment saves the request and immediately posted bill together and opens that exact bill. New portal requests are processed only after payment verification; selecting cash does not count as payment.

Proof of visit confirms the completed consultation and is generated by the hospital system after verified payment. It uses the attending doctor's saved signature and PRC license number, with a document reference, verification QR, and wording identifying automatic signature application. It contains no clinical findings or fitness declaration. The request is unavailable before payment when the doctor's signature or license is missing. Doctor’s certificate is prepared and signed by the doctor and may include findings, recommendations, and an optional validity date. Both types use the hospital logo, teal strips, diagonal BBHMC watermark, reference and issue-date row, verification box, and doctor signature block. Failed proof generation preserves payment and is retried without charging again. Submission retries retain one request and bill. Previously issued documents retain their original content and signatures.

### 1.4.3 Request Tracking List

The Request Tracking List submodule displays pending, in-review, ready-for-release, and rejected requests as compact selectable rows with request type, purpose, preferred release date, billing state, price, and current status. Its status filters are grouped with the tracking heading instead of being separated across the page. Selecting a row opens a focused page-root dialog with the complete request details, linked appointment, doctor, activity dates, rejection reason when present, billing summary, payment navigation when required, and cancellation controls when allowed. Released documents move to the patient mailbox, and patient-cancelled requests are not shown. When no request needs attention, the complete tracking section is hidden; when requests exist, status filters with zero matching records are omitted.

New request progress distinguishes Awaiting payment, Payment under review, Preparing proof, and Awaiting doctor. A paid request declined by the clinic shows its reason and pending hospital refund. A completed refund shows its reference and remains in payment history. Existing requests retain their previous billing workflow.

### 1.4.4 Document Download and Cancellation

The Document Download and Cancellation submodule lets the patient cancel pending or in-review medical requests when cancellation is still allowed. After cancellation, the request is removed from patient tracking. Prepared online documents move automatically to the patient mailbox once the request's own payment is verified, and the patient receives a document-ready notification. Released documents are downloaded from the patient mailbox using the signed-in session without an additional verification prompt. Downloads remain limited to the patient's own released requests. Medical certificates retain their issue date and optional valid-until date; expired certificates remain available for reference and download unless the patient explicitly removes that entry from the mailbox. Mailbox removal retains the hospital document, request and payment history; cancellation remains a separate action for eligible unfinished requests.

## 1.5 Payments Module

The Payments Module allows the patient to view existing OPD charges, open online checkout when configured, or request cash payment onsite.

### Figure 5: Hierarchical Diagram of Payments Module

```mermaid
flowchart TB
    M["Payments<br/>1.5"]
    M --> A["Current Payment Worklist<br/>1.5.1"]
    M --> B["Amount Due Details<br/>1.5.2"]
    M --> C["Payment Submission<br/>1.5.3"]
    M --> D["Payment History<br/>1.5.4"]
```

This figure illustrates the Payments Module, which consists of Current Payment Worklist, Amount Due Details, Payment Submission, and Payment History submodules.

### 1.5.1 Current Payment Worklist

The Current Payment Worklist submodule displays posted unpaid, pending-verification, and rejected payment records with appointment or medical request context, doctor, service price rule, bill line items, method, provider, reference, hosted-checkout or secretary-generated QR state when present, rejection reason, and verification status. The Current view lists all posted bills awaiting payment or verification. Pay now opens the bill details and payment options for an eligible bill. Consultation and medical request draft bills remain hidden until the secretary posts the final bill.

### 1.5.2 Amount Due Details

The Amount Due Details submodule presents bill breakdown, subtotal, discount, and amount due for each recorded charge so the patient can review the final amount before paying. Its dialog has a large upper-right close control and shows Pay Cash when the cash option is selected. Current bills always provide an action to open their details. A pending clinic QR bill offers View payment, which explains how to scan the secretary's QR and shows its expiry. A bill awaiting verification explains that the patient can contact the secretary to check its progress.

### 1.5.3 Payment Submission

The Payment Submission submodule allows the patient to choose online payment or cash onsite from a two-card payment-method selector for unpaid or rejected posted bills. The selector explains that online methods continue through secure hosted checkout and that choosing Cash records only a pay-onsite request; the payment remains unpaid until the secretary records the received cash. The assigned doctor's secretary may also present a dynamic QR Ph code for the exact bill amount at the clinic. While that QR is active, the patient page shows Payment pending and temporarily disables conflicting hosted-checkout and cash-choice actions. The payment card shows only one primary state: Unpaid while choosing, Pay onsite after the cash choice is saved, Payment pending after online checkout begins, while a secretary-generated QR is active, or while a received payment awaits review, and Paid after verification. Reopening a saved onsite request preselects Cash onsite, while switching to Online clears the stored onsite request before checkout. A fully paid onsite payment is verified when the secretary records it. Hosted checkout charges the discounted amount due in PHP. A signed paid webhook or authenticated status check verifies it only when the retained checkout session, bill revision, PHP currency, and exact amount match the current posted bill. Late, legacy, and mismatched hosted payments remain pending for secretary reconciliation without crediting the current bill. QR confirmation follows its separate exact-amount payment-intent rules. The application re-checks the relevant checkout session or payment intent when webhook delivery is delayed. Switching from an active hosted checkout to Cash requires confirmed gateway expiry; an uncertain or in-progress payment blocks the switch. A positive-subtotal bill fully offset by a discount settles with the Full discount method and PHP 0 received.

Hosted checkout navigates the current browser tab to PayMongo. On return, a public result screen links back to the patient's Payments page, which reconciles the bill and continues checking while gateway confirmation is pending. Returning from checkout alone never marks a bill paid.

### 1.5.4 Payment History

The Payment History submodule lists verified appointment and medical request payments as compact, read-only rows ordered by the most recent verification or payment time. Selecting a row opens a near-full-screen receipt dialog with the transaction ID, doctor and visit or request context, paid date, payment method, provider, external reference, itemized charges, subtotal, discount, total bill, amount paid, and balance. The dialog keeps its header and action bar visible and scrolls only its body when the receipt exceeds the available screen height.

## 1.6 Queue Module

The Queue Module provides detailed live queue monitoring for the patient's active queue entries. Patients reach this detailed view contextually from the dashboard queue monitor or an active queued appointment.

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

The Priority Status Display submodule shows the priority category and verification status when a priority claim exists for the patient's queue entry, such as a senior citizen claim that is pending verification at the clinic, approved, or not approved. A claim is created automatically when a patient with a declared priority lane joins a doctor's queue, and the patient receives an in-app notification when the assigned doctor's secretary approves or rejects it, including the secretary's note for a rejected claim.

## 1.7 Patient Profile Module

The Patient Profile Module allows the patient to complete or update the personal, contact, address, hospital record, and priority lane information required for patient portal use.

### Figure 7: Hierarchical Diagram of Patient Profile Module

```mermaid
flowchart TB
    M["Patient Profile<br/>1.7"]
    M --> A["Patient Type Selection<br/>1.7.1"]
    M --> B["Patient Information Form<br/>1.7.2"]
    M --> C["Hospital History Fields<br/>1.7.3"]
    M --> D["Priority Declaration<br/>1.7.4"]
```

This figure illustrates the Patient Profile Module, which consists of Patient Type Selection, Patient Information Form, Hospital History Fields, and Priority Declaration submodules.

### 1.7.1 Patient Type Selection

The Patient Type Selection submodule appears when profile completion is required and asks whether the user is a new patient or an existing hospital patient. Completing the profile may surface a hospital record already created for the patient at the OPD counter, which is handled by the Hospital Record Link Module.

### 1.7.2 Patient Information Form

The Patient Information Form submodule collects and updates the patient's name, contact number, gender when provided, date of birth, address, city, province, and postal code. The account email address is shown but not editable here, because it is the address verified at sign-in and is managed from Password and Security. A contact number may be shared with a family member, so it is not required to be unique.

### 1.7.3 Hospital History Fields

The Hospital History Fields submodule initially captures the last visit date and previous doctor for patients who report an earlier hospital visit. After the first completed consultation, the patient automatically becomes an existing hospital patient. The most recent completed consultation supplies the visit date and doctor's full name, and these fields become read-only in the patient profile. Profile edits preserve the automatic history. Pending, cancelled and other unfinished visits do not update it.

### 1.7.4 Priority Declaration

The Priority Declaration submodule allows the patient to declare a priority lane of senior citizen, person with disability, or pregnancy during sign-up profile completion and to change or remove it later. During sign-up, the senior citizen lane is suggested automatically when the date of birth indicates an age of sixty or older until the patient makes a different choice. The declaration does not grant priority by itself; each time the patient joins a doctor's queue, it becomes a pending priority claim that the assigned doctor's secretary verifies against the patient's physical identification or maternal record at the clinic.

## 1.8 Notifications Module

The Notifications Module provides in-app notification access for appointment, queue, payment, and medical request updates for the patient. The assigned doctor's secretary can use Notify patient to request a turn SMS to the recorded Philippine mobile number; that action creates no in-app notice. Repeated requests do not create another turn SMS for the same queue entry. The server also automatically queues one PhilSMS alert when the patient is waiting in third place in today's open active queue, using the shared combined queue order. Doctor cancellation queues a separate PhilSMS alert. Delivery depends on the configured sender, SMS credits, provider availability, and a valid contact number. SMS delivery records do not appear in the in-app unread list.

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

The Notification Dropdown submodule displays recent notifications from the top navigation. The separate patient mailbox lists released online medical documents not removed by the current account in a scrollable compact list and displays a badge for visible unread documents only. Opening a document immediately marks it as read, decreases the badge, and saves its read state while keeping it available in the mailbox. Checkboxes select documents without marking them as read. Patients may select individual entries or up to the first 100 documents, then choose Delete and confirm. Removal updates the list and counts immediately, persists across sessions for that document version, and retains hospital copies, requests and payments. Failed removal leaves the confirmation open with an error and preserves the selection for retry. A newly released version appears again. The selected document opens in a focused modal with its request type, releasing doctor, related appointment, release time, file information, and download action. Medical certificate details show the issue date and optional valid-until date. When that date has passed, the modal warns that the certificate is expired but keeps its download available because external recipients determine whether a newer certificate is required. The modal renders outside the sticky topbar and stays within the visible browser height by keeping its header and actions fixed while only its details area scrolls. Prepared documents that have not yet been released do not appear in the patient mailbox.

### 1.8.2 Notification List

The Notification List submodule displays persisted notifications for the patient account, including unread filtering and notification details.

### 1.8.3 Read Status Management

The Read Status Management submodule allows the patient to mark individual notifications as read or mark all notifications as read. The Clear button removes read notifications from the inbox and keeps unread notifications visible.

## 1.9 Password and Security Module

New passwords entered during account setup or password reset require at least eight characters, an uppercase letter, a lowercase letter, a number, and a special character. The forms display a live requirements checklist and password-confirmation status. The matching Supabase Auth policy must also be configured; existing passwords remain accepted for ordinary sign-in.

The compact two-column checklist sits below Confirm password. Each requirement receives a green check immediately when met and returns to neutral when the matching character is removed. Password confirmation updates separately. Signup password-policy errors are shown in plain language within the checklist. Both password-reset fields are masked by default and have independent eye buttons to show or hide their values.

The Password and Security Module lets the patient request a verified-email password-reset code and review or revoke active application sessions. Patients sign in with verified email/password or Google and use their active session for authenticated actions. Patient accounts do not enroll or verify an e-OPD authenticator, including accounts with historical authenticator enrollment. Role, permission, ownership, document-release, and payment checks continue to apply.

### Figure 9: Hierarchical Diagram of Password and Security Module

```mermaid
flowchart TB
    M["Password and Security<br/>1.9"]
    M --> A["Active Sessions<br/>1.9.1"]
    M --> B["Verified-Email Password Reset<br/>1.9.2"]
```

This figure illustrates the Password and Security Module, which consists of Active Sessions and Verified-Email Password Reset submodules.

### 1.9.1 Active Sessions

The Active Sessions submodule identifies the current device and other locally tracked sessions. The patient may revoke another session or sign out of the current session without an authenticator challenge.

### 1.9.2 Verified-Email Password Reset

Recovery verification uses a separate Supabase client with memory-only session storage. It does not sign the patient into the ordinary application or replace a saved sign-in. Leaving or cancelling the form discards this temporary session, even if a pending verification completes afterwards, and reloading requires verification again. Password saving and session revocation use the verified recovery identity explicitly.

The Verified-Email Password Reset submodule sends a Supabase recovery code to the verified email. The user enters its 6–10 digits in the original e-OPD tab, preserving leading zeros, and receives the new-password form only after Supabase verifies a matching recovery session. The recovery email contains no reset link. Resend code is a text-only action without a background, including during its countdown. Previously issued links remain supported by the compatibility route. After the user sets a replacement password, e-OPD revokes locally tracked sessions and Supabase signs out its sessions.

From sign-in, Forgot password opens a choice of an email recovery code or returning to password sign-in. Google sign-in and the editable email field are removed from this choice screen. The valid email address entered on sign-in appears under the email option and is reused without appearing in the URL. If the address is missing or invalid, Continue opens a separate email-entry step. No email is sent until Continue is pressed with a valid address. A successful request uses the same private response for every address and offers code entry, a 60-second resend countdown, inbox guidance, and a way to choose another method. The new password and verification code remain out of URLs and browser storage. Password saving and session-revocation retry remain in this tab. The screen does not reveal saved account details or offer SMS or WhatsApp recovery.

## 1.10 Hospital Record Link Module

The Hospital Record Link Module lets an eligible signed-in patient enter a five-minute code supplied at the OPD counter. A code for the record created in that same walk-in registration connects it immediately. A code for an older counter record waits for OPD staff to check physical ID and the exact receiving account before connecting its history.

### Figure 10: Hierarchical Diagram of Hospital Record Link Module

```mermaid
flowchart TB
    M["Hospital Record Link<br/>1.10"]
    M --> A["Existing Record Match Prompt<br/>1.10.1"]
    M --> B["Counter Code Entry<br/>1.10.2"]
    M --> C["Earlier Request Status<br/>1.10.3"]
    M --> D["Not-Me Dismissal<br/>1.10.4"]
```

This figure illustrates the Hospital Record Link Module, which consists of Existing Record Match Prompt, Counter Code Entry, Earlier Request Status, and Not-Me Dismissal submodules.

### 1.10.1 Existing Record Match Prompt

The Existing Record Match Prompt submodule appears when details entered during profile completion match a hospital record created at the OPD counter that no account has claimed. The entered form values remain available while the patient decides whether to visit the counter or state that the candidate is another person. Each match is shown with a partially masked name, birth year, the last four digits of the contact number when the number matched, the month the record was registered, and the month of the last visit.

### 1.10.2 Counter Code Entry

The Counter Code Entry submodule accepts a single-use code from OPD staff on the patient's own signed-in device. The account must have a verified email and accepted terms. A valid same-registration code connects its new record immediately; an older-record code only presents the account to staff for an in-person identity check. Entering the code does not request an extra email or authenticator prompt.

### 1.10.3 Earlier Request Status

The Earlier Request Status submodule shows any request submitted before new asynchronous requests were closed. A pending request directs the patient to the OPD counter with physical ID and remains withdrawable by that same account. The page checks for staff decisions while open. On connection the record's existing visits, queue and notifications become available; a refusal shows the staff reason. New matching records are handled through counter connection without submitting another review request.

### 1.10.4 Not-Me Dismissal

The Not-Me Dismissal submodule lets the patient state that a matched record is not theirs and continue setting up their own record right away. A dismissed record is not offered again.
