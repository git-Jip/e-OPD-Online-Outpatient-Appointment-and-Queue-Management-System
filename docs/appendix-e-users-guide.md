# Appendix E. User's Guide

> Figures and tables in this appendix are numbered E-1, E-2 and so on so that they cannot clash with the body of the manuscript. Renumber them to continue the manuscript's own sequence before submission, and insert a screenshot in place of each dashed box.

## User's Guide

The User's Guide explains how to use the developed project, e-OPD, an Online Outpatient Appointment and Queue Management System for the Outpatient Department of Balayan Bayview Hospital and Medical Center. The guide is divided into five manuals, one for each type of user, so that each user reads only the part that applies to their work: the Patient Manual, the Doctor Manual, the Doctor Secretary Manual, the OPD Staff Manual and the Administrator Manual. Each manual begins with the system requirements for its user, followed by the procedures for using the system.

The developed project is not an electronic medical record. It does not hold laboratory results, prescriptions or diagnostic records beyond the diagnosis a doctor writes for a completed consultation, and it has no teleconsultation, chat or emergency-care module.

### Accessing the System

The developed project runs in a web browser, so no software needs to be installed on the user's device. To open the system, the user opens a web browser such as Google Chrome, Microsoft Edge, Mozilla Firefox or Safari, types the e-OPD web address provided by the hospital in the address bar and presses Enter. The landing page of the developed project then appears. Patients may read the public pages immediately, while patients and hospital personnel who already have an account select Sign in.

**Figure E-1: Landing Page**

> _[Insert screenshot: the landing page at /, showing the hospital name, the Book your visit and Sign in buttons, and the How it works section.]_

Figure E-1 shows the landing page of the system. The page introduces the Online OPD service of Balayan Bayview Hospital and Medical Center and explains what a patient can do: book a visit, follow the queue, and pay and collect documents. The Before you visit and What happens after you book sections tell the patient to prepare their patient information and a valid identification document, to use an active contact number for updates, and to bring priority documents if they qualify. Book your visit opens the sign-in page, and Open dashboard appears instead when the visitor is already signed in. The footer links to the Frequently asked questions, the Terms and Conditions and the Privacy Notice, which anyone may read without an account.

After signing in, the system automatically opens the workspace that matches the role of the user: the patient portal, the doctor workspace, the doctor secretary workspace, the OPD staff workspace or the administrator workspace. Each workspace shows only the pages that the role is allowed to use. A doctor secretary sees only the records of the doctor they are assigned to, while OPD staff and administrators work across the whole Outpatient Department.

Sign-in is handled by Clerk, the identity provider of the system. Patients may sign in with a username or email address and password, with a verification code sent to their email address, or with a Google account. Authenticator-application verification is optional for patients but required for every doctor, doctor secretary, OPD staff member and administrator, who cannot open any workspace until it is set up. Passkeys and sign-in by text message are not used.

### Installing e-OPD on a Device

e-OPD is an installable web application, so a patient may add it to the home screen of a phone or tablet and open it like an ordinary application. In Google Chrome or Microsoft Edge on Android, the user opens the e-OPD address, opens the browser menu and selects Install app or Add to Home screen. In Safari on iPhone or iPad, the user selects the Share button and then Add to Home Screen. Once installed, the application keeps its own window and icon. When a newer version is published, an Update ready notice appears and the user selects Update now. If the device loses its internet connection, a Connection required screen appears with a Try again button, because appointment, queue and payment information is always read from the hospital server.

## Patient Manual

The Patient Manual guides patients in using e-OPD to complete their patient profile, browse the doctors of the Outpatient Department, book an appointment or join a same-day clinic list, follow their place in the queue, request medical documents, and pay the charges recorded after a consultation.

### System Requirements

This presents the system requirements for patients. Patients may use their own smartphone, tablet or computer, provided that it has a current web browser and an internet connection.

**Table E-1: System Requirements of the Patient**

| Requirement | Specification |
| --- | --- |
| Device | Smartphone, tablet, laptop or desktop computer |
| Smartphone or tablet | Android 10 or iOS 15 or newer, with at least 2 GB RAM |
| Computer | Windows 10, macOS 12 or a current Linux distribution, with at least 4 GB RAM |
| Web browser | Latest version of Google Chrome, Microsoft Edge, Mozilla Firefox or Safari, with JavaScript enabled and cookies allowed |
| Internet connection | Mobile data or Wi-Fi of at least 3 Mbps |
| Email address | Personal email address, used to create the account, verify sign-in and receive verification codes |
| Mobile number | Active Philippine mobile number in 09XXXXXXXXX or +639XXXXXXXXX form, used for queue and cancellation text messages |
| Payment method | Cash at the OPD desk, or a card, e-wallet or online banking account accepted on the PayMongo payment page |
| Valid identification | A government-issued identification document, presented at the OPD counter when claiming an existing hospital record or a priority lane |

### Registration and Sign-in

**Figure E-2: Registration Page**

> _[Insert screenshot: the sign-up page at /signup.]_

Figure E-2 shows the registration page of the system. To create an account, the patient selects Sign in on the landing page and then Sign up. The patient enters a username, an email address and a password, or registers with a Google account, and accepts the Terms and Conditions and the Privacy Notice. The system then sends a verification code to the email address, which the patient enters to complete the registration. Only patients register themselves; accounts for hospital personnel are created by the administrator.

**Figure E-3: Sign-in Page**

> _[Insert screenshot: the sign-in page at /login.]_

Figure E-3 shows the sign-in page. The patient enters their username or email address and password and selects Continue. Sign in with email verification code signs the patient in with a six-digit code sent to their email address instead of a password, and the Google button signs them in with their Google account. If the patient has forgotten their password, they select the forgot-password option, enter their email address, enter the code sent to them, and set a new password of at least eight characters containing an uppercase letter, a lowercase letter and a number.

**Figure E-4: Two-step Verification**

> _[Insert screenshot: the two-step verification step of /login, showing the authenticator code field and the Other methods link.]_

Figure E-4 shows the two-step verification step. If the patient has turned on authenticator-application verification, the system asks for the six-digit code from the authenticator application after the password is accepted. Other methods allows the patient to use a backup code instead. Hospital personnel always pass through this step.

### Completing the Patient Profile

**Figure E-5: Patient Profile Page**

> _[Insert screenshot: /patient/profile with the Patient access and Patient information sections.]_

Figure E-5 shows the patient profile page, which the system opens the first time a patient signs in. Under Patient access, the patient states whether this is their first time registering with the hospital or whether they already have a hospital record; choosing the second option asks for the previous doctor and the last visit date. The patient then completes their first name, middle name, last name, suffix, date of birth, gender, contact number, address, city or municipality, province and postal code, and selects a Priority lane of Senior citizen, Person with disability or Pregnant when it applies. The email address shown is the verified sign-in address and is changed from Account security. The patient selects Save profile to finish. The rest of the patient portal stays unavailable until the profile is saved.

A priority lane recorded on the profile is a claim, not a verified status. Each time the patient joins a doctor's queue, the system raises a priority claim for that visit, which the doctor's secretary verifies against the patient's physical identification document or maternal record at the clinic. No identification images are uploaded or stored.

**Figure E-6: Matching Hospital Record**

> _[Insert screenshot: the matching-record dialog shown after saving a profile that matches a counter-created record.]_

Figure E-6 shows what happens when the details saved by the patient match a record already created for them at the OPD counter. The system refuses to create a second record and shows the matching record in masked form. The patient either asks to claim the record or states that it is not theirs and continues immediately as a new patient.

**Figure E-7: Record Link Request**

> _[Insert screenshot: /patient/link-record showing a pending request.]_

Figure E-7 shows the record link request page, which the patient follows after asking to claim a hospital record. The page states that the patient must bring a valid government identification document to the OPD counter, because an OPD staff member checking that document in person is the only accepted proof of ownership. While the request is waiting for verification the patient has no patient record yet, so Withdraw and continue as a new patient is always available. Approval moves the hospital record and its notifications to the patient's own account; rejection shows the reason recorded by the staff member.

### Finding a Doctor

**Figure E-8: Doctor Directory**

> _[Insert screenshot: /patient/doctors showing the doctor cards and the field filter.]_

Figure E-8 shows the doctor directory, which the patient opens by selecting Doctors in the navigation or Find a doctor on the dashboard. The page lists the doctors of the Outpatient Department who are accepting bookings, with their specialization, department and clinic room. The field filter narrows the list to one medical field, and View profile opens a doctor before booking.

**Figure E-9: Doctor Profile**

> _[Insert screenshot: /patient/doctors/<doctorId> showing Clinic days and patient booking times and the consultation fee.]_

Figure E-9 shows the profile of one doctor. Clinic days and patient booking times lists the weekly windows the doctor has opened and the booking method of each one: By schedule for a same-day clinic list, By appointment for a reserved time, or both. Consultation fee shows the standard fee from the active price rule, with a note that the final charge is recorded after the visit. A doctor who is not accepting bookings, or who has no active window, is shown as Not accepting.

### Booking an Appointment

**Figure E-10: Book by Schedule**

> _[Insert screenshot: /patient/appointments/new/<doctorId> with Booking type set to By schedule.]_

Figure E-10 shows the booking page with Booking type set to By schedule. This method is available on the clinic day itself and only during the patient booking window the doctor has opened. The patient enters what the checkup is for and selects Join today's queue. No secretary approval is needed: the booking is confirmed at once, a queue number is issued in booking order, and the patient is taken to the live queue.

**Figure E-11: Request an Appointment**

> _[Insert screenshot: the same page with Booking type set to By appointment, showing the date and preferred time fields.]_

Figure E-11 shows the booking page with Booking type set to By appointment. The patient chooses the date, chooses a preferred time inside the hours the doctor has opened for that date, enters what the checkup is for, and selects Submit appointment request. The request is refused immediately if the time falls outside the doctor's appointment hours, if the slot is already taken, or if the time has already passed today. An accepted request stays Pending until the doctor's secretary approves or rejects it, and the patient is notified of the result. An approved request does not yet place the patient in the queue.

**Figure E-12: My Appointments**

> _[Insert screenshot: /patient/appointments showing the Active and Past views.]_

Figure E-12 shows the appointments page, which separates Active from Past. The Active view holds pending, confirmed, checked-in, in-queue and in-consultation appointments, nearest visit first. The Past view holds completed, cancelled, rejected, expired and no-show records, most recently closed first. Selecting a record opens Visit details with the doctor, the date and time, the queue number, the concern and, for a completed visit, the diagnosis recorded by the doctor. Cancel appointment cancels an eligible active appointment after a confirmation, Open live queue follows a visit that is already in the queue, and Find a doctor returns to the directory.

### Following the Queue

**Figure E-13: Live Queue**

> _[Insert screenshot: /patient/queue showing the queue number, people ahead, and the lane and priority labels.]_

Figure E-13 shows the live queue page. The page shows the patient's queue number, the number currently being served, how many people are still ahead of them, and whether they are in the Booked appointment line or the Same-day schedule line. The Priority panel shows the declared category and whether it is Approved, Pending verification at the clinic or Not approved. The information refreshes automatically every fifteen seconds. The system sends one text message when the patient reaches third place in the line, counted on the same order the clinic's queue board shows.

An approved priority claim moves the patient to the next free third position of the same-day schedule line, so regular patients keep moving. In a line shorter than three waiting patients an approved claim may therefore change nothing, and an approved claim never changes the order of the booked appointment line.

### Requesting a Medical Document

**Figure E-14: New Medical Request**

> _[Insert screenshot: the New request form on /patient/medical-requests.]_

Figure E-14 shows the medical request form, which the patient opens with New request on the Medical requests page. The patient chooses the document: Medical certificate, Medical abstract, Laboratory request, Prescription copy or Other request, which asks the patient to specify it. The patient enters the purpose, may link a related appointment, may set a preferred release date that is not in the past, and may add details for the doctor and secretary. The displayed price comes from the active clinic price rule.

**Figure E-15: Medical Request Details**

> _[Insert screenshot: an expanded request on /patient/medical-requests showing Request activity and Billing.]_

Figure E-15 shows the details of one request. Request activity follows the request through Doctor approval, Document prepared and Ready for release, and Billing shows No bill yet, Payment required, Payment under review or Payment verified. A rejected request shows the reason. The doctor prepares and uploads the document only after the secretary approves the request, and the patient may open or download it once it is released. A medical certificate records its issue date and may carry an optional valid-until date; passing that date marks the certificate expired but does not remove it or prevent the patient from downloading it. Cancel request withdraws a request that has not been acted on.

### Paying a Bill

Appointment and clinic-list consultations are paid after the visit, not before booking or approval. When a consultation is completed the system creates a draft bill that only the doctor's secretary can see. The patient sees the bill only after the secretary posts the final charge.

**Figure E-16: Patient Payments**

> _[Insert screenshot: /patient/payments showing the To pay, Under review and Payment history views.]_

Figure E-16 shows the payments page. To pay lists posted bills that are still payable, Under review lists payments waiting for confirmation, and Payment history lists verified payments. Each record shows the doctor, the visit or medical request it belongs to, the total bill, any discount and the amount due. Bill breakdown opens the itemized charges, which show the base consultation fee and any additional service the secretary recorded.

**Figure E-17: Choose How to Pay**

> _[Insert screenshot: the Choose how to pay dialog on /patient/payments.]_

Figure E-17 shows the payment dialog, which opens when the patient selects Pay now. Pay onsite records a request to pay cash at the OPD desk; it does not mark the bill paid, because the bill is settled only when the secretary records the cash received. Pay online opens hosted checkout, where the patient pays by card, e-wallet or online banking. Nothing is charged until the patient confirms on the payment page.

**Figure E-18: Hosted Checkout and Return**

> _[Insert screenshot: the PayMongo checkout page, or /payment-return after checkout.]_

Figure E-18 shows hosted checkout and the screen the patient returns to. Checkout opens in the same browser tab and returns to a public e-OPD result screen with a path back to Payments. The return screen is not proof of payment: the Payments page checks the gateway after the patient returns and keeps the bill pending until the payment is confirmed. A patient who pays a secretary-generated QR Ph code at the clinic sees the same pending state until the gateway confirms the transfer.

**Figure E-19: Payment Receipt**

> _[Insert screenshot: the Payment receipt dialog on /patient/payments.]_

Figure E-19 shows the payment receipt, which the patient opens from a verified payment in Payment history. The receipt shows the payment method, the provider, the external reference where one exists, the itemized charges and the amount received.

### Notifications and Account Security

**Figure E-20: Notifications Page**

> _[Insert screenshot: /notifications with the Show unread only switch.]_

Figure E-20 shows the notifications page, which the patient opens from the bell in the header. It collects appointment, queue, doctor cancellation and payment updates. Show unread only hides what the patient has already read, and Mark read clears an item. Two events are also sent as text messages: reaching third place in the queue, and an appointment cancelled by the doctor.

**Figure E-21: Account Security**

> _[Insert screenshot: /account/security showing the password and authenticator sections.]_

Figure E-21 shows the account security page, which the patient opens from their profile menu. The page changes the password after an email-code verification, connects an authenticator application for two-step verification, and shows the backup codes to save somewhere private. Patients may leave two-step verification off; hospital personnel cannot.

## Doctor Manual

The Doctor Manual guides doctors in using e-OPD to keep their clinic hours current, monitor the bookings and queue of their clinic, cancel appointments when they become unavailable, record the diagnosis of a consultation, review completed consultations, and prepare approved medical documents.

### System Requirements

This presents the system requirements for doctors. A doctor may use a hospital computer or their own device, provided that it has a current web browser, an internet connection and an authenticator application.

**Table E-2: System Requirements of the Doctor**

| Requirement | Specification |
| --- | --- |
| Device | Laptop, desktop computer or tablet |
| Computer | Windows 10 or 11, or macOS 12 or newer, with at least 4 GB RAM |
| Web browser | Latest version of Google Chrome, Microsoft Edge, Mozilla Firefox or Safari, with JavaScript enabled |
| Internet connection | Hospital network or broadband of at least 5 Mbps |
| Hospital email address | The address the administrator used to create the account, needed to accept the invitation |
| Authenticator application | Required. An authenticator application such as Google Authenticator or Microsoft Authenticator on a phone, used at every sign-in |
| Documents | Prepared medical documents as PDF, JPG or PNG files of 5 MB or smaller, for upload |

### Accepting the Invitation and Signing In

**Figure E-22: Personnel Authenticator Setup**

> _[Insert screenshot: /account/mfa-enrollment showing the QR code and backup codes.]_

Figure E-22 shows the authenticator setup page. The administrator creates the doctor's account and the system emails an invitation. The doctor opens the invitation, sets a password, and is then required to secure the account: the page shows a QR code to scan with an authenticator application, a manual setup key for devices that cannot scan, and a set of backup codes to save somewhere private. The doctor enters the six-digit code to confirm. No workspace page or protected request opens until this step is finished, and the code is asked for at every later sign-in.

**Figure E-23: Doctor Dashboard**

> _[Insert screenshot: /doctor/dashboard.]_

Figure E-23 shows the doctor dashboard, which opens after signing in. It links to the three parts of the workspace: Manage schedules for weekly clinic hours and exceptions, Monitor appointments for bookings, queue status and cancellation activity, and Review patient records for completed consultations and saved diagnoses.

### Managing Clinic Schedules

**Figure E-24: Weekly Schedule**

> _[Insert screenshot: /doctor/schedules showing the weekly windows.]_

Figure E-24 shows the schedule management page. Add schedule opens a window for one day of the week with a start time, an end time, the slot length, the number of patients per slot, the date the window becomes effective, an optional end date, and whether it is active for online booking. Booking method sets what the window serves: By schedule puts patients on that day's clinic list, By appointment lets patients request a time inside the hours for review, and Both offers each. The window is the only place booking capability is set, so a doctor with no active window accepts no online booking at all. Edit changes a window and Delete removes it, leaving existing appointments untouched.

**Figure E-25: Cancelling a Clinic Day**

> _[Insert screenshot: the Cancel a clinic day panel on /doctor/schedules.]_

Figure E-25 shows how a doctor cancels a clinic day or marks a period unavailable. The doctor selects the clinic date, optionally narrows it to a start and end time, and confirms. Every affected appointment is cancelled with the reason the doctor gives, each affected patient receives one text message and an in-app notification, and the cancelled times stop accepting new bookings.

### Monitoring Appointments

**Figure E-26: Appointment Monitoring**

> _[Insert screenshot: /doctor/appointments showing the Requests, Active and History views.]_

Figure E-26 shows the appointment monitoring page. Requests holds pending by-appointment requests, which the doctor may Approve or Reject; a rejection records a reason and may suggest another date and time, and the patient is notified either way. Active holds today's and the coming operational appointments: pending, confirmed, checked in, in queue and in consultation. History holds completed, cancelled, rejected, expired and no-show records behind explicit status and date filters, so completed visits do not crowd the working list. Check in and issue queue records the arrival of a booked patient and issues the queue number in one step, and is available only on the appointment date. Register walk-in opens walk-in registration for a patient who arrived without a booking.

**Figure E-27: Record Diagnosis**

> _[Insert screenshot: the Record diagnosis panel on /doctor/appointments.]_

Figure E-27 shows how the doctor records the diagnosis. The field becomes available only while the patient's queue entry is being served and the patient is shown as Now serving. The doctor types the diagnosis and selects Save diagnosis; Edit diagnosis changes it while the visit is still open. The diagnosis is required before the secretary can mark the visit completed, and it is what the patient later sees under Visit details.

**Figure E-28: Patient Records**

> _[Insert screenshot: /doctor/patients.]_

Figure E-28 shows the patient records page, which lists the completed consultations of the doctor's own patients with the visit date, the patient and the saved diagnosis. The page is for review: it carries no control that changes a completed record.

### Preparing Medical Documents

**Figure E-29: Medical Request Preparation**

> _[Insert screenshot: /doctor/medical-requests showing an approved request ready for preparation.]_

Figure E-29 shows the medical request preparation page. Only requests the secretary has already approved appear for preparation. View details shows the patient, the document, the purpose, the preferred release date and the related visit. For a medical certificate the doctor enters the certificate issue date, which cannot be in the future, and may enter an optional Valid until date, which cannot be earlier than the issue date or in the past; leaving it blank means the system imposes no expiry. Upload document attaches the prepared file as a PDF, JPG or PNG of 5 MB or smaller, and Upload and notify patient saves it and tells the patient to pay. Replace document uploads a corrected file, Remove document returns the request to preparation, and Release hands the document to the patient once the payment is verified.

**Figure E-30: Doctor Profile**

> _[Insert screenshot: /doctor/profile showing the Accepting appointments switch.]_

Figure E-30 shows the doctor profile page. The doctor keeps their specialization, department, clinic room, contact number and professional bio current, because patients read them in the directory. Accepting appointments is the switch that stops taking new work entirely without deleting any clinic window. Locked identifiers such as the employee number and the licence number can be changed only by an administrator.

## Doctor Secretary Manual

The Doctor Secretary Manual guides doctor secretaries in using e-OPD to run the clinic day of the doctor they are assigned to: approving appointment requests, checking in patients and calling the queue, verifying priority claims, registering same-day walk-ins for existing patients, reviewing medical requests, and posting bills and recording payments after a consultation. A secretary sees only the records of their assigned doctor.

### System Requirements

**Table E-3: System Requirements of the Doctor Secretary**

| Requirement | Specification |
| --- | --- |
| Device | Desktop computer or laptop at the clinic desk |
| Computer | Windows 10 or 11, with at least 4 GB RAM |
| Display | A screen of 1366 by 768 pixels or larger, so the queue board and the payment worklist can be read at a glance |
| Web browser | Latest version of Google Chrome or Microsoft Edge, with JavaScript enabled |
| Internet connection | Hospital network of at least 5 Mbps |
| Hospital email address | The address the administrator used to create the account |
| Authenticator application | Required. An authenticator application on a phone, used at every sign-in |
| Assigned doctor | An active doctor account assigned by the administrator; the workspace is empty without one |

### How to Use the System

**Figure E-31: Doctor Secretary Dashboard**

> _[Insert screenshot: /secretary/dashboard.]_

Figure E-31 shows the doctor secretary dashboard, which gathers everything waiting on the secretary in one place: today's appointments booked for the assigned doctor, appointment requests waiting for approval, the live queue with how many patients are waiting and who is being served, priority claims to verify, medical requests needing review, and payments to review. Refresh reloads the counts.

**Figure E-32: Appointment Requests**

> _[Insert screenshot: /secretary/appointments showing pending requests.]_

Figure E-32 shows the appointment requests page. Each pending by-appointment request shows the patient, the requested date and time and the concern. Approve confirms the request, and Reject records a reason and may suggest another date and time; the patient is notified either way. Approval alone does not place the patient in the queue or record them as arrived: the patient stays confirmed until their arrival is verified at the clinic.

**Figure E-33: Clinic Schedule Control**

> _[Insert screenshot: /secretary/schedules.]_

Figure E-33 shows the clinic schedule control page, where the secretary maintains the assigned doctor's weekly windows and booking methods, and cancels clinic days, on the same rules as the doctor's own schedule page.

#### Running the Queue

**Figure E-34: Queue Board**

> _[Insert screenshot: /secretary/queue showing the Active line with the by-appointment and by-schedule lanes.]_

Figure E-34 shows the queue board for one clinic date. Awaiting check-in lists booked patients who have not arrived yet, and Check in and issue queue records the arrival and issues the queue number in one step. Check-in is open from thirty minutes before through fifteen minutes after the reserved start time; a patient who arrives later is registered as a walk-in for the next available position instead. The Active line shows the combined serving order of the By appointment and By schedule lanes, with Now serving and Next up marked. Call patient calls the next patient, Serve now starts the consultation, and Complete closes it, which is refused until the doctor has recorded a diagnosis. More holds Skip and Cancel. Notify patient and Notify near send the patient a notice from the board. Pause and Resume stop and restart calling during clinic hours; the secretary cannot close a session, because a session closes automatically once the clinic's end time has passed and no patient is still waiting, called or being served.

**Figure E-35: Priority Verification**

> _[Insert screenshot: /secretary/priorities showing a pending claim.]_

Figure E-35 shows the priority verification page. Each claim shows the patient, the queue date and the declared category of Senior citizen, Person with disability or Pregnant. The secretary checks the patient's physical identification document or maternal record at the clinic, records what was checked in the verification note, and selects Approve or Reject. A claim can be reviewed only on its queue date while the patient is still waiting or called; a claim left unreviewed stays not verified and no longer changes the queue order. An approved claim takes the next free third position of the by-schedule lane, and the patient is notified of either outcome. Add priority on the queue board records a category for a patient who declared none.

**Figure E-36: Existing Patient Walk-in**

> _[Insert screenshot: /secretary/walk-ins showing the patient search.]_

Figure E-36 shows walk-in registration for the secretary. The secretary searches for the patient by name or contact number, selects the existing record, enters the visit details and any priority claim, and registers the visit, which issues the queue number. A secretary may register only patients who already have a record under the assigned doctor; a first-time patient is referred to OPD staff for official registration.

#### Medical Requests and Payments

**Figure E-37: Medical Request Review**

> _[Insert screenshot: /secretary/medical-requests showing a pending request.]_

Figure E-37 shows the medical request review page. Each pending request shows the patient, the document, the purpose, the preferred release date and the related visit. Approve sends the request to the doctor for preparation, and Reject records a reason that the patient is shown.

**Figure E-38: Payment Worklist and Bill Posting**

> _[Insert screenshot: /secretary/payments showing For billing review and the Edit bill dialog.]_

Figure E-38 shows the payment workspace. A completed consultation arrives as a draft bill holding the base consultation fee from the active price rule, visible only to the secretary. Edit bill adds the services performed during the consultation and any discount, and shows the subtotal, the discount and the amount due. Posting the bill makes it visible to the patient, who can then pay it. A medical request appears here as soon as the patient submits it, but the patient can pay only after the bill is posted.

**Figure E-39: Recording a Payment Received**

> _[Insert screenshot: the Confirm payment received dialog on /secretary/payments.]_

Figure E-39 shows how the secretary records money received at the clinic. The secretary selects the method actually used, enters the amount received, and confirms. An onsite payment must cover the whole amount due. A fully paid secretary-recorded payment is verified immediately, because the secretary is the authorised payment recorder, and a bill reduced to zero by a discount is settled as a full discount with no payment received. Recording a clinic payment cancels any active online checkout or QR code for that bill before the record changes.

**Figure E-40: Generating a Payment QR**

> _[Insert screenshot: the Generate payment QR dialog on /secretary/payments.]_

Figure E-40 shows the dynamic QR Ph code the secretary may present to the patient for a posted bill. The code is single-use, valid for thirty minutes, and reused while it is still active; once it expires the secretary may generate a replacement for the same unpaid bill. The secretary cannot mark a scan as paid: the record stays payment pending until the gateway confirms the transfer. An active code blocks a conflicting online checkout or cash selection. Check payment status asks the gateway again when a confirmation is slow.

**Figure E-41: Checkout Payments Needing Follow-up**

> _[Insert screenshot: the Checkout payments needing follow-up panel on /secretary/payments.]_

Figure E-41 shows the exceptions the secretary reviews by hand. Only payments that could not be verified automatically appear here, such as an online payment received below the posted amount due or a payment that arrived against a bill that had already changed. The secretary records how the payment was handled outside e-OPD in a resolution note and selects Mark reviewed. Verified payments leave the active worklist and appear in the patient's payment history.

**Figure E-42: Doctor's Patients**

> _[Insert screenshot: /secretary/patients.]_

Figure E-42 shows the completed consultation history of every patient seen by the assigned doctor. The page is for review only.

**Table E-4: Counter Quick Reference for the Doctor Secretary**

| Situation at the clinic desk | What to do in e-OPD |
| --- | --- |
| A booked patient arrives on time | Queue, Awaiting check-in, Check in and issue queue |
| A booked patient arrives more than fifteen minutes late | Walk-ins, search the patient, register the visit for the next position |
| A first-time patient arrives | Refer the patient to the OPD counter for official registration |
| A patient claims a priority lane | Priority, check the identification document, record the note, Approve or Reject |
| The doctor is ready for the next patient | Queue, Call patient, then Serve now |
| The consultation is finished | Queue, Complete; if it is refused, ask the doctor to save the diagnosis first |
| The patient does not arrive | Queue, More, Skip |
| The clinic is pausing for a break | Queue, Pause; select Resume to start calling again |
| The visit is completed and needs a bill | Payments, Edit bill, add services and discount, post the bill |
| The patient pays cash at the desk | Payments, Confirm payment received, select the method, enter the amount |
| The patient wants to pay by e-wallet at the desk | Payments, Generate payment QR, present the code, wait for confirmation |
| An online payment is short or does not match | Payments, Checkout payments needing follow-up, add a note, Mark reviewed |

## OPD Staff Manual

The OPD Staff Manual guides OPD staff in using e-OPD to register walk-in patients at the counter, maintain the patient directory, verify requests to link a counter-created record to an online account, check in booked patients, monitor payment records, and generate reports. OPD staff work across every doctor of the Outpatient Department.

### System Requirements

**Table E-5: System Requirements of the OPD Staff**

| Requirement | Specification |
| --- | --- |
| Device | Desktop computer or laptop at the OPD counter |
| Computer | Windows 10 or 11, with at least 4 GB RAM |
| Display | A screen of 1366 by 768 pixels or larger |
| Web browser | Latest version of Google Chrome or Microsoft Edge, with JavaScript enabled |
| Internet connection | Hospital network of at least 5 Mbps |
| Hospital email address | The address the administrator used to create the account |
| Authenticator application | Required. An authenticator application on a phone, used at every sign-in and again before approving a record link request |
| Identification checking | The ability to inspect a patient's physical government-issued identification document at the counter |

### How to Use the System

**Figure E-43: Patient Intake Dashboard**

> _[Insert screenshot: /staff/dashboard.]_

Figure E-43 shows the OPD staff dashboard. Dashboard date selects the day under review. The page counts the patients expected for their visit, the requests awaiting intake review, and the generated report files ready to download, and links to Register walk-in, Review appointments, the Patient directory and Reports.

**Figure E-44: Walk-in Registration**

> _[Insert screenshot: /staff/walk-ins showing the patient search and the New patient form.]_

Figure E-44 shows walk-in registration. The staff member first searches by name, contact number or email to find an existing record, and selects Use this existing patient when one matches. New patient opens the registration form for the patient's name, date of birth, gender, contact number and address. The staff member then chooses the doctor, the visit date, the start and end time, the checkup concern and any priority claim, and selects Register and issue queue number. No email address is asked for and no password is set, so lacking an email address never blocks registration, care or a queue number.

A record created at the counter is a claimable shell: it holds the patient's visit history but carries no sign-in identity, and nobody can sign into it. It is marked Counter record, not linked in the directory. If the patient later wants online access, they register an account themselves on the e-OPD sign-up page and ask to link the record from their profile, which OPD staff verify at the counter on the Record link requests page.

**Figure E-45: Possible Duplicate Warning**

> _[Insert screenshot: the This patient may already be registered panel on /staff/walk-ins.]_

Figure E-45 shows the duplicate guard. Before creating a record the system looks for a patient with the same mobile number, or the same name and date of birth, and refuses the registration while showing the matching records with the last four digits of the contact number and the last visit date. The staff member either uses the existing record or confirms that the person in front of them is a different patient, which is recorded in the audit trail. A contact number is deliberately not unique, because families share one mobile number.

**Figure E-46: Queue Number Issued**

> _[Insert screenshot: the Queue number issued confirmation on /staff/walk-ins.]_

Figure E-46 shows the confirmation after a walk-in is registered. The screen gives the queue number to tell the patient, and offers Open the queue and Register another walk-in.

**Figure E-47: Patient Directory**

> _[Insert screenshot: /staff/patients showing the Active and Archived views.]_

Figure E-47 shows the patient directory, which lists every OPD patient with their contact details and visit count, searchable by name, contact number or email. Archive sets a record aside with a reason recorded against the staff member's name, and Restore brings it back. An archived patient is restored automatically if new clinic work is created for them.

**Figure E-48: Record Link Requests**

> _[Insert screenshot: /staff/record-claims showing a pending request.]_

Figure E-48 shows the record link requests page, where OPD staff decide whether an online account may take over a record created at the counter. The page shows what the hospital record says beside what the person signing up typed, and which fields matched. The staff member checks the patient's physical identification document in person; matching details, a matching email address and possession of a mobile number are never proof on their own. The system asks for authenticator verification again before the decision is accepted. Approval moves the hospital record and its notifications to the patient's account, retires the counter-created account and rejects every other pending claim on the same record. Rejection requires a note, which the patient is shown. Both outcomes notify the patient and write an audit entry naming the staff member and both accounts. Possible duplicates lists records flagged for manual reconciliation, which the system never merges on its own.

**Figure E-49: Appointment Worklist**

> _[Insert screenshot: /staff/appointments showing the Worklist and History views.]_

Figure E-49 shows the appointment worklist across all OPD doctors, filtered by doctor, status and date. Check in and issue queue records the arrival of a booked patient and issues the queue number, on the same arrival window the clinic uses. Cancel cancels an appointment with a recorded reason, and Register walk-in opens registration for a patient without a booking. The History view holds completed consultations across every OPD doctor and patient, with optional date and doctor filters and no control that changes a completed record.

**Figure E-50: Payment Records**

> _[Insert screenshot: /staff/payments.]_

Figure E-50 shows the OPD staff view of payment records, for monitoring. Appointment charges are recorded by the doctor's secretary, so this page reports what has been billed, paid and verified without processing payments.

**Figure E-51: Reports**

> _[Insert screenshot: /staff/reports showing the report type list and the generated files.]_

Figure E-51 shows the reports page. The staff member chooses the report type: Appointments, Completed patient visits, Queue, Payments or Doctor schedules, optionally sets Date from and Date to, and selects Generate CSV. The file is prepared on the server and listed with its type, file name, status and creation time, and Download CSV streams it through the application. A report that fails to generate is listed as failed with the reason rather than disappearing.

## Administrator Manual

The Administrator Manual guides administrators in using e-OPD to create and control the accounts of hospital personnel, tune what each role may open, maintain the centralized price rules used by billing, review the audit trail, create and restore protected data backups, and restore archived accounts and patient records. Administrators do not process patient payments as part of the normal flow.

### System Requirements

**Table E-6: System Requirements of the Administrator**

| Requirement | Specification |
| --- | --- |
| Device | Desktop computer or laptop |
| Computer | Windows 10 or 11, with at least 8 GB RAM |
| Web browser | Latest version of Google Chrome or Microsoft Edge, with JavaScript enabled |
| Internet connection | Hospital network of at least 10 Mbps |
| Hospital email address | The address of the administrator account |
| Authenticator application | Required. An authenticator application on a phone, used at every sign-in |
| Backup storage | A secure location for downloaded backup files, and the backup encryption key, which is required in production |

### How to Use the System

**Figure E-52: Administrator Dashboard**

> _[Insert screenshot: /admin/dashboard.]_

Figure E-52 shows the administrator dashboard, which links to the six administration pages: Manage users for accounts, Access privileges for module access per role, Price rules for the rates used by billing, Audit trail for traceable system actions, Backups for protected data snapshots, and Archives for archived accounts and patient records.

**Figure E-53: User Management**

> _[Insert screenshot: /admin/users showing the account list and the filters.]_

Figure E-53 shows the user management page. The list shows every account with its name, role, email address, contact number, status and creation date, filtered by role and status and searchable by name or email. Patients do not appear here as accounts to create, because patients register themselves.

**Figure E-54: New Personnel Account**

> _[Insert screenshot: the Add personnel form on /admin/users.]_

Figure E-54 shows the form that creates a personnel account. The administrator chooses the role of Doctor, Doctor Secretary, OPD Staff or Administrator and enters the name, email address, contact number and employee number, together with the fields the role needs: a licence number, specialization, department and room number for a doctor, the assigned doctor for a secretary, and the position for OPD staff. Selecting Create account creates the local record and sends a Clerk invitation to the email address, valid for seven days. If the identity provider refuses the address, no local account is kept.

**Figure E-55: Assigning a Role and Changing Status**

> _[Insert screenshot: the Assign role panel and the status controls on /admin/users.]_

Figure E-55 shows how an existing account is changed. Assign role searches for an account by email address and grants it the Doctor, Doctor Secretary or OPD Staff role with the profile fields that role needs. The status controls set an account Active, Inactive or Suspended, and any status other than Active ends the account's sessions at once. Reset MFA clears the authenticator enrolment after the administrator has verified the person's identity, so they can enrol a new device. Archive retires an account with a recorded reason. The system refuses to let an administrator change or archive their own account, and refuses to leave the hospital with no active administrator.

**Figure E-56: Access Privileges**

> _[Insert screenshot: /admin/privileges showing the role and permission grid.]_

Figure E-56 shows the access privileges page, which lists each role against the permissions it holds. The administrator grants or removes a permission and selects Save changes, which tunes what a role may open without changing the application code.

**Figure E-57: Price Rules**

> _[Insert screenshot: /admin/price-rules showing the consultation and medical request rates.]_

Figure E-57 shows the price rules page, which holds the centralized rates used by the billing workspaces: the standard outpatient appointment consultation fee, the by-schedule consultation fee, and the fee for each medical document. New price rule creates a rate with its code, service name, description and amount, and whether it is active for billing. Edit changes a rate, and a rate that is no longer used is set Inactive rather than deleted, so the bills that referenced it stay readable.

**Figure E-58: Audit Trail**

> _[Insert screenshot: /admin/audit-trail showing filtered records.]_

Figure E-58 shows the audit trail, which records the traceable actions of the system with the account that performed each one, the action, the entity type and identifier, and the values before and after the change. The administrator filters by action and entity type and selects Apply filters. Entries written by scheduled work, such as an automatic queue session closure, are shown as System.

**Figure E-59: Backups**

> _[Insert screenshot: /admin/backups showing the backup list.]_

Figure E-59 shows the backups page. Create backup writes a protected snapshot of the application data, listed with its file name, size, status and creation time, and Download saves it to the administrator's own secure storage. Restore replaces the current application data with the contents of a snapshot and asks the administrator to type a confirmation phrase first, because it cannot be undone.

**Figure E-60: Archives**

> _[Insert screenshot: /admin/archives showing archived users and patients.]_

Figure E-60 shows the archives page, the one place where an archive can be seen or undone. It lists archived user accounts and archived patient records with the reason recorded, and Restore returns a record to active use.
