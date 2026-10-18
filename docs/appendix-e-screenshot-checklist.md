# Appendix E screenshot checklist

Working aid for the 60 figure boxes of [Appendix E](./appendix-e-users-guide.md), and the 6 boxes of [Appendix D](./appendix-d-sample-input-output-reports.md). Not part of the manuscript — do not submit this file.

Capture each shot at a desktop width of about 1366 px (or a phone width for the patient portal, whichever the manual describes), with demo data from `npm run seed:demo` rather than real patient details.


## User's Guide

| Figure | Caption | What to capture | Done |
| --- | --- | --- | :-: |
| E-1 | Landing Page | the landing page at /, showing the hospital name, the Book your visit and Sign in buttons, and the How it works section |  |

## Patient Manual

| Figure | Caption | What to capture | Done |
| --- | --- | --- | :-: |
| E-2 | Registration Page | the sign-up page at /signup |  |
| E-3 | Sign-in Page | the sign-in page at /login |  |
| E-4 | Two-step Verification | the two-step verification step of /login, showing the authenticator code field and the Other methods link |  |
| E-5 | Patient Profile Page | /patient/profile with the Patient access and Patient information sections |  |
| E-6 | Matching Hospital Record | the matching-record dialog shown after saving a profile that matches a counter-created record |  |
| E-7 | Record Link Request | /patient/link-record showing a pending request |  |
| E-8 | Doctor Directory | /patient/doctors showing the doctor cards and the field filter |  |
| E-9 | Doctor Profile | /patient/doctors/<doctorId> showing Clinic days and patient booking times and the consultation fee |  |
| E-10 | Book by Schedule | /patient/appointments/new/<doctorId> with Booking type set to By schedule |  |
| E-11 | Request an Appointment | the same page with Booking type set to By appointment, showing the date and preferred time fields |  |
| E-12 | My Appointments | /patient/appointments showing the Active and Past views |  |
| E-13 | Live Queue | /patient/queue showing the queue number, people ahead, and the lane and priority labels |  |
| E-14 | New Medical Request | the New request form on /patient/medical-requests |  |
| E-15 | Medical Request Details | an expanded request on /patient/medical-requests showing Request activity and Billing |  |
| E-16 | Patient Payments | /patient/payments showing the To pay, Under review and Payment history views |  |
| E-17 | Choose How to Pay | the Choose how to pay dialog on /patient/payments |  |
| E-18 | Hosted Checkout and Return | the PayMongo checkout page, or /payment-return after checkout |  |
| E-19 | Payment Receipt | the Payment receipt dialog on /patient/payments |  |
| E-20 | Notifications Page | /notifications with the Show unread only switch |  |
| E-21 | Account Security | /account/security showing the password and authenticator sections |  |

## Doctor Manual

| Figure | Caption | What to capture | Done |
| --- | --- | --- | :-: |
| E-22 | Personnel Authenticator Setup | /account/mfa-enrollment showing the QR code and backup codes |  |
| E-23 | Doctor Dashboard | /doctor/dashboard |  |
| E-24 | Weekly Schedule | /doctor/schedules showing the weekly windows |  |
| E-25 | Cancelling a Clinic Day | the Cancel a clinic day panel on /doctor/schedules |  |
| E-26 | Appointment Monitoring | /doctor/appointments showing the Requests, Active and History views |  |
| E-27 | Record Diagnosis | the Record diagnosis panel on /doctor/appointments |  |
| E-28 | Patient Records | /doctor/patients |  |
| E-29 | Medical Request Preparation | /doctor/medical-requests showing an approved request ready for preparation |  |
| E-30 | Doctor Profile | /doctor/profile showing the Accepting appointments switch |  |

## Doctor Secretary Manual

| Figure | Caption | What to capture | Done |
| --- | --- | --- | :-: |
| E-31 | Doctor Secretary Dashboard | /secretary/dashboard |  |
| E-32 | Appointment Requests | /secretary/appointments showing pending requests |  |
| E-33 | Clinic Schedule Control | /secretary/schedules |  |
| E-34 | Queue Board | /secretary/queue showing the Active line with the by-appointment and by-schedule lanes |  |
| E-35 | Priority Verification | /secretary/priorities showing a pending claim |  |
| E-36 | Existing Patient Walk-in | /secretary/walk-ins showing the patient search |  |
| E-37 | Medical Request Review | /secretary/medical-requests showing a pending request |  |
| E-38 | Payment Worklist and Bill Posting | /secretary/payments showing For billing review and the Edit bill dialog |  |
| E-39 | Recording a Payment Received | the Confirm payment received dialog on /secretary/payments |  |
| E-40 | Generating a Payment QR | the Generate payment QR dialog on /secretary/payments |  |
| E-41 | Checkout Payments Needing Follow-up | the Checkout payments needing follow-up panel on /secretary/payments |  |
| E-42 | Doctor's Patients | /secretary/patients |  |

## OPD Staff Manual

| Figure | Caption | What to capture | Done |
| --- | --- | --- | :-: |
| E-43 | Patient Intake Dashboard | /staff/dashboard |  |
| E-44 | Walk-in Registration | /staff/walk-ins showing the patient search and the New patient form |  |
| E-45 | Possible Duplicate Warning | the This patient may already be registered panel on /staff/walk-ins |  |
| E-46 | Queue Number Issued | the Queue number issued confirmation on /staff/walk-ins |  |
| E-47 | Patient Directory | /staff/patients showing the Active and Archived views |  |
| E-48 | Record Link Requests | /staff/record-claims showing a pending request |  |
| E-49 | Appointment Worklist | /staff/appointments showing the Worklist and History views |  |
| E-50 | Payment Records | /staff/payments |  |
| E-51 | Reports | /staff/reports showing the report type list and the generated files |  |

## Administrator Manual

| Figure | Caption | What to capture | Done |
| --- | --- | --- | :-: |
| E-52 | Administrator Dashboard | /admin/dashboard |  |
| E-53 | User Management | /admin/users showing the account list and the filters |  |
| E-54 | New Personnel Account | the Add personnel form on /admin/users |  |
| E-55 | Assigning a Role and Changing Status | the Assign role panel and the status controls on /admin/users |  |
| E-56 | Access Privileges | /admin/privileges showing the role and permission grid |  |
| E-57 | Price Rules | /admin/price-rules showing the consultation and medical request rates |  |
| E-58 | Audit Trail | /admin/audit-trail showing filtered records |  |
| E-59 | Backups | /admin/backups showing the backup list |  |
| E-60 | Archives | /admin/archives showing archived users and patients |  |

## Appendix D

| Figure | Caption | What to capture | Done |
| --- | --- | --- | :-: |
| D-1 | Patient Profile Input Form | /patient/profile filled in with the sample values below |  |
| D-2 | Appointment Booking Input Form | the booking form with Booking type set to By appointment |  |
| D-3 | Medical Document Request Input Form | the New request form on /patient/medical-requests |  |
| D-4 | Walk-in Registration Input Form | /staff/walk-ins with the New patient form completed |  |
| D-5 | Consultation Bill and Payment Input Form | the Edit bill and Confirm payment received dialogs |  |
| D-6 | Report Generation Input Form | /staff/reports with a report type and date range chosen |  |
| D-7 | Queue Number Issued | the Queue number issued confirmation on /staff/walk-ins |  |
| D-8 | Secretary Queue Board | /secretary/queue showing the combined serving order |  |
| D-9 | Patient Live Queue | /patient/queue showing the queue number and people ahead |  |
| D-10 | Patient Appointment Record | Visit details on /patient/appointments for a completed visit |  |
| D-11 | Payment Receipt | the Payment receipt dialog on /patient/payments |  |
| D-12 | Released Medical Document | a released request on /patient/medical-requests with the document available |  |
