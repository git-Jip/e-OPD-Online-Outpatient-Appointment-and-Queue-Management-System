# Appendix C. Evaluation Tool/Test Documents

This appendix holds the instrument used to evaluate the developed project and the documents used to test it. Part I is the evaluation tool: a respondent profile sheet, the rating scale, and two questionnaires built on the software quality characteristics of ISO/IEC 25010:2011, one for the hospital's end users and one for information technology experts. Part II is the test documentation: the test environment, the levels of testing, the inventory of automated test suites with their recorded results, the test cases to be executed with the hospital, the defect log, and the user acceptance sign-off.

A note on the standard: this instrument uses the eight quality characteristics of ISO/IEC 25010:2011. The standard was revised in 2023, which renames Usability as Interaction Capability, replaces Compatibility and Portability with Flexibility, and adds Safety. The 2011 model is retained here because it is the version the evaluation was designed around; if the panel requires the 2023 model, the statements below can be regrouped without rewriting them.

## Part I. Evaluation Tool

### Purpose and Administration

The evaluation tool measures how well e-OPD meets the quality expectations of the people who will use it at Balayan Bayview Hospital and Medical Center. Form A is answered by end users: patients, doctors, doctor secretaries, OPD staff and administrators. Form B is answered by information technology experts, who also rate the characteristics an ordinary user cannot observe. Respondents use the system with sample data in a controlled environment before answering, and participation is voluntary and may be withdrawn at any time.

No actual patient record is used during evaluation. Responses are collected for academic purposes only and are handled in accordance with Republic Act No. 10173, the Data Privacy Act of 2012. The respondent's name is optional.

### Respondent Profile

**Table C-1: Respondent Profile Sheet**

| Item | Response |
| --- | --- |
| Name (optional) |  |
| Date of evaluation |  |
| Respondent group | [ ] Patient  [ ] Doctor  [ ] Doctor Secretary  [ ] OPD Staff  [ ] Administrator  [ ] IT Expert |
| Sex | [ ] Female  [ ] Male  [ ] Prefer not to say |
| Age bracket | [ ] 18-25  [ ] 26-35  [ ] 36-45  [ ] 46-55  [ ] 56 and above |
| Years in the present role / Years of IT experience |  |
| How often do you transact with the OPD? | [ ] First time  [ ] Monthly  [ ] Weekly  [ ] Daily |
| Device used during the evaluation | [ ] Smartphone  [ ] Tablet  [ ] Laptop  [ ] Desktop computer |
| Browser used | [ ] Chrome  [ ] Edge  [ ] Firefox  [ ] Safari |

### Rating Scale and Verbal Interpretation

Each statement is rated on a five-point Likert scale. The weighted mean of each characteristic is interpreted using the ranges below.

**Table C-2: Likert Scale and Verbal Interpretation**

| Scale | Range of Weighted Mean | Verbal Interpretation | Description |
| --- | --- | --- | --- |
| 5 | 4.21 - 5.00 | Strongly Agree | Excellent; the quality is fully met |
| 4 | 3.41 - 4.20 | Agree | Very good; the quality is met with minor exceptions |
| 3 | 2.61 - 3.40 | Neutral | Good; the quality is met but needs improvement |
| 2 | 1.81 - 2.60 | Disagree | Fair; the quality is partly met |
| 1 | 1.00 - 1.80 | Strongly Disagree | Poor; the quality is not met |

The weighted mean of each statement is computed as WM = (5f5 + 4f4 + 3f3 + 2f2 + 1f1) / n, where f is the number of respondents who chose each scale value and n is the total number of respondents. The mean of the statements under one characteristic gives that characteristic's rating, and the mean of all characteristics gives the overall rating of the developed project.

### Form A. End-User Evaluation

Directions: Please rate each statement by putting a check mark under the number that matches your experience, where 5 means Strongly Agree and 1 means Strongly Disagree.

**Table C-3: Functional Suitability**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| The system lets me do the OPD task I came to do, from start to finish. |  |  |  |  |  |
| Booking an appointment, or joining the clinic list for the day, works the way the clinic actually works. |  |  |  |  |  |
| The queue number and the place in line shown by the system match what happens at the clinic. |  |  |  |  |  |
| The charges shown after a consultation are correct and complete. |  |  |  |  |  |
| The system covers the outpatient tasks of my role without needing a separate manual record. |  |  |  |  |  |

**Table C-4: Performance Efficiency**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| Pages open quickly enough for me to keep working without waiting. |  |  |  |  |  |
| The queue display updates soon enough to be trusted at the clinic. |  |  |  |  |  |
| The system stays responsive when several people use it at the same time. |  |  |  |  |  |

**Table C-5: Compatibility**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| The system works on the device I normally use. |  |  |  |  |  |
| The system works on the browser I normally use. |  |  |  |  |  |
| Information entered on one device is the same when I open it on another. |  |  |  |  |  |

**Table C-6: Usability**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| I can find the page I need without being told where it is. |  |  |  |  |  |
| The labels, buttons and messages are written in language I understand. |  |  |  |  |  |
| When I make a mistake, the system tells me what is wrong and how to correct it. |  |  |  |  |  |
| The text is large enough and clear enough to read comfortably. |  |  |  |  |  |
| I could learn to use the part of the system my role needs in a short time. |  |  |  |  |  |

**Table C-7: Reliability**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| The system is available whenever I need to use it. |  |  |  |  |  |
| The system does not lose information I have already saved. |  |  |  |  |  |
| When something goes wrong, the system recovers without my work being lost. |  |  |  |  |  |
| Repeating an action does not create a duplicate appointment, queue number or payment. |  |  |  |  |  |

**Table C-8: Security**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| I am confident that only the right people can open my information. |  |  |  |  |  |
| Signing in, including the authenticator step, protects the account well. |  |  |  |  |  |
| I can see only the records my role is supposed to see. |  |  |  |  |  |
| I am confident that patient information is kept private. |  |  |  |  |  |

**Open-ended questions (Form A)**

1. What are the strengths of the developed project?
2. What are the weaknesses of the developed project?
3. What do you recommend to improve the developed project?

### Form B. Information Technology Expert Evaluation

Directions: Please rate each statement by putting a check mark under the number that matches your assessment, where 5 means Strongly Agree and 1 means Strongly Disagree. Form B covers the same six characteristics as Form A, rated from a technical standpoint, together with the two characteristics below.

**Table C-9: Maintainability**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| The system is organized into modules that can be changed one at a time. |  |  |  |  |  |
| The source code is readable and consistently written. |  |  |  |  |  |
| A defect can be located and corrected without affecting unrelated features. |  |  |  |  |  |
| The system has automated tests that protect its rules from regression. |  |  |  |  |  |
| The documentation is enough for another developer to continue the work. |  |  |  |  |  |

**Table C-10: Portability**

| Statement | 5 | 4 | 3 | 2 | 1 |
| --- | --- | --- | --- | --- | --- |
| The system can be installed in another environment without changing its code. |  |  |  |  |  |
| External services are configured by environment variable rather than hard-coded. |  |  |  |  |  |
| The system runs on common browsers and operating systems without adaptation. |  |  |  |  |  |
| The database schema can be migrated to a hosted service without redesign. |  |  |  |  |  |

**Open-ended questions (Form B)**

1. What are the strengths of the developed project?
2. What are the weaknesses of the developed project?
3. What do you recommend to improve the developed project?

## Part II. Test Documents

### Testing Levels

The developed project is tested at four levels, following the terminology of the ISTQB Certified Tester Foundation Level syllabus. Unit testing checks individual rules in isolation. Integration testing checks that connected modules exchange information correctly. System testing checks the complete application against its requirements. User acceptance testing, performed with the hospital, is the principal measure of the system's suitability for Balayan Bayview Hospital and Medical Center. For every test the expected result, the actual result and any problem found are recorded.

### Test Environment

The results recorded in this appendix were produced in the environment below. A different environment may produce different timings, but the rules under test do not change.

**Table C-11: Test Environment**

| Item | Specification |
| --- | --- |
| Operating system | Windows 11 Pro (build 10.0.26200) |
| Runtime | Node.js v24.11.1 with npm 11.6.2 |
| Database | PostgreSQL on localhost port 5433, database e_opd, accessed through Prisma 7 |
| Application server | Express 5 on http://localhost:4000 |
| Client | React 19 served by Vite on http://localhost:5173 |
| Browser under test | Google Chrome, driven by Playwright (chromium channel: chrome) |
| Identity provider | Clerk development instance (test publishable and secret keys) |
| Payment gateway | PayMongo test keys; no live transaction is performed |
| Text messaging | PhilSMS; unit tests use a stubbed transport and send no live message |
| Test mode | Integration suites run with NODE_ENV=test, which uses the isolated legacy-password harness instead of calling the external identity provider |

### Automated Test Suites and Recorded Results

The 24 automated server suites below were executed in full on 2026-10-10 with the single command npm run test, which stops at the first failure. The command completed with exit code 0, so every suite listed passed. The message in the Recorded Result column is the line the suite itself printed on completion.

**Table C-12: Automated Server Test Suites**

| No. | Level | Test Suite File | Recorded Result |
| --- | --- | --- | --- |
| 1 | Unit | unit/sms-service.test.js | PhilSMS formatting, API contract, and outbox dispatch are correct. |
| 2 | Unit | unit/queue-order-service.test.js | Queue lane derivation, priority interleaving, and board order are correct. |
| 3 | Unit | unit/appointment-check-in-service.test.js | Appointment check-in window rules are correct. |
| 4 | Unit | unit/appointment-intervals.test.js | Appointment interval unit checks passed. |
| 5 | Integration | integration/auth-flow.test.js | Doctor, OPD staff, and admin redirects are correct. |
| 6 | Integration | integration/realtime-security.test.js | Realtime origin and authentication checks passed. |
| 7 | Integration | integration/patient-record-claim-flow.test.js | Counter record claiming, staff verification, duplicate flagging, dismissal, and concurrent profile protection are correct. |
| 8 | Integration | integration/patient-flow.test.js | Patient profile, automatic clinic queueing, appointment expiry, medical requests, cancellation, and queue viewing are correct. |
| 9 | Integration | integration/appointment-slot-integrity-flow.test.js | Appointment slot integrity flow passed. |
| 10 | Integration | integration/doctor-flow.test.js | Doctor schedules, appointment monitoring, cancellation, queue updates, and patient alerts are correct. |
| 11 | Integration | integration/secretary-medical-requests-flow.test.js | Secretary medical request review, doctor document preparation and release, payment verification, and patient download are correct. |
| 12 | Integration | integration/secretary-walk-in-flow.test.js | Secretary existing-patient walk-ins, forced doctor scoping, and the reduced patient search are correct. |
| 13 | Integration | integration/secretary-payment-qr-flow.test.js | Secretary QR generation, reuse, expiry regeneration, gateway confirmation, patient safeguards, and bill-edit cancellation are correct. |
| 14 | Integration | integration/payment-foundation-flow.test.js | Payment foundation and atomic audit flow passed. |
| 15 | Integration | integration/patient-directory-archive-flow.test.js | Patient directory archiving, guards, permissions, directory filtering, and auditing are correct. |
| 16 | Integration | integration/patient-directory-atomicity-flow.test.js | Archive audit rollback, secretary scope, and rejected-bill behavior are correct. |
| 17 | Integration | integration/patient-directory-restore-flow.test.js | Patient directory restore paths - return visit, self-booking, secretary and administrator - are correct. |
| 18 | Integration | integration/patient-directory-active-visit-flow.test.js | Active visits and posted bills restore archived patients correctly. |
| 19 | Integration | integration/patient-directory-access-flow.test.js | Patient directory access control - permission, refusal and anonymous callers - is correct. |
| 20 | Integration | integration/staff-flow.test.js | Staff intake and secretary-owned queue and priority workflows are correct. |
| 21 | Integration | integration/sms-notifications-flow.test.js | Third-in-line and doctor-cancellation SMS notifications are queued once and dispatched through PhilSMS. |
| 22 | Integration | integration/operations-flow.test.js | Notification inbox, payment report data, and CSV reports are correct. |
| 23 | Integration | integration/admin-users-flow.test.js | Administrator user creation, doctor secretary access, role assignment, filtering, RBAC, status control, and auditing are correct. |
| 24 | Integration | integration/admin-utilities-flow.test.js | Administrator privileges, price rules, audit trail, backups, and archive restoration are correct. |

The browser suite was executed on 2026-10-10 with npm run test:e2e, which reported 33 passed checks. It covers the public pages and signed-out access only; the signed-in workspaces are covered by the integration suites above and by the manual test cases that follow.

**Table C-13: End-to-End Browser Checks**

| Specification File | Checks | Recorded Result |
| --- | --- | --- |
| tests/e2e/auth-smoke.spec.js | 8 | All checks passed |
| tests/e2e/faq.spec.js | 9 | All checks passed |
| tests/e2e/landing-layout.spec.js | 16 | All checks passed |
| Total | 33 | Passed |

### System and User Acceptance Test Cases

The test cases below are executed by hand with the hospital, using sample data. The Actual Result and Status columns are filled in during the session. Status is recorded as Passed, Failed or Blocked.

**Table C-14: System and User Acceptance Test Cases**

| No. | Module | Scenario | Steps or Input | Expected Result | Actual Result | Status |
| --- | --- | --- | --- | --- | --- | --- |
| TC-01 | Registration | A new patient creates an account | Open /signup, enter a username, email address and password, accept the terms, enter the emailed code | The account is created, the email address is verified, and the patient profile page opens |  |  |
| TC-02 | Patient Profile | A patient completes the profile | Fill in name, date of birth, contact number and address, choose a priority lane, select Save profile | The profile is saved and the rest of the patient portal becomes available |  |  |
| TC-03 | Patient Profile | A profile matches a counter-created record | Save a profile whose name, date of birth and mobile number match an existing counter record | A second record is not created; the matching record is offered in masked form with an option to claim it or continue as a new patient |  |  |
| TC-04 | Record Linking | A patient claims a hospital record | Submit a claim, then have OPD staff check the physical identification document and approve it | The hospital record and its notifications move to the patient's account, the counter account is retired, and both parties are notified |  |  |
| TC-05 | Record Linking | A claim is rejected | OPD staff reject a pending claim with a note | The claim is rejected, the patient is shown the note, and an audit entry naming both accounts is written |  |  |
| TC-06 | Booking | A patient joins the same-day clinic list | On the clinic day, inside the booking window, choose By schedule and select Join today's queue | The appointment is confirmed without secretary approval and a queue number is issued in booking order |  |  |
| TC-07 | Booking | A patient requests an appointment time | Choose By appointment, pick a date and a time inside the doctor's appointment hours, submit | The request is recorded as Pending and waits for the secretary; no queue number is issued |  |  |
| TC-08 | Booking | A request outside the doctor's hours is refused | Choose a time that falls outside every appointment window for that date | The request is refused at submission with a message naming the hours offered, and does not reach the secretary |  |  |
| TC-09 | Booking | A taken slot is refused | Two patients submit a request for the same doctor and the same time | Only one booking is accepted; the second is refused as no longer available |  |  |
| TC-10 | Approval | The secretary approves a request | Open Appointment requests and select Approve | The appointment becomes Confirmed, the patient is notified, and no queue entry is created |  |  |
| TC-11 | Check-in | A booked patient checks in on time | Within thirty minutes before to fifteen minutes after the reserved start time, select Check in and issue queue | The arrival is recorded and the queue number is issued in one transaction |  |  |
| TC-12 | Check-in | A late arrival is refused the booked lane | Attempt to check in more than fifteen minutes after the reserved start time | Check-in is refused with a message directing the staff to register the patient as a walk-in for the next position |  |  |
| TC-13 | Walk-in | OPD staff register a new walk-in patient | Search, find no match, open New patient, complete the details, select Register and issue queue number | The patient record and the same-day visit are created and a queue number is issued |  |  |
| TC-14 | Walk-in | A duplicate registration is caught | Register a patient with the same mobile number, or the same name and date of birth, as an existing patient | Registration is refused and the matching records are shown; an override is possible and is written to the audit trail |  |  |
| TC-15 | Queue | Queue order follows the lane rules | Build a line of booked and same-day patients, with some approved priority claims | Booked patients hold their time, same-day patients fill the gaps, and an approved claim takes every third position of the by-schedule lane |  |  |
| TC-16 | Queue | Only one patient is active at a time | Call a second patient while another is Called or Serving | The action is refused with a message naming the queue number that must be finished first |  |  |
| TC-17 | Queue | A visit cannot be completed without a diagnosis | Select Complete for a serving patient whose doctor has not saved a diagnosis | Completion is refused until the diagnosis is recorded |  |  |
| TC-18 | Queue | The third patient in line is alerted | Advance the line until a waiting patient reaches third place | One text message is sent for that queue entry, and recalculating does not send it twice |  |  |
| TC-19 | Queue | A session closes automatically | Let the clinic end time pass with nobody waiting, called or being served | The session closes by itself and records the closure in the audit trail; the secretary has no control to close it |  |  |
| TC-20 | Priority | A priority claim is verified | Open Priority, check the identification document, record the note, select Approve | The claim is approved, the patient is notified, and the queue order is recalculated |  |  |
| TC-21 | Priority | A claim cannot be reviewed after the visit | Attempt to review a claim after the patient has left the waiting or called state | The review is refused and the claim remains not verified |  |  |
| TC-22 | Billing | A completed consultation creates a draft bill | Complete a consultation for a doctor with an active consultation price rule | A draft bill holding the base consultation fee is created and is visible only to the secretary |  |  |
| TC-23 | Billing | The secretary posts the final bill | Add services and a discount, then post the bill | The amount due is recalculated and the bill becomes visible to the patient |  |  |
| TC-24 | Payment | The secretary records cash received | Select Confirm payment received, choose the method, enter the full amount due | The payment is verified immediately and moves to the patient's payment history |  |  |
| TC-25 | Payment | A short onsite payment is refused | Enter a received amount lower than the amount due | The entry is refused with a message that onsite payments must cover the full amount due |  |  |
| TC-26 | Payment | A patient pays online | Select Pay online, complete hosted checkout, return to e-OPD | The bill stays pending until the gateway confirms it; the return screen alone does not mark it paid |  |  |
| TC-27 | Payment | A payment QR expires and is replaced | Generate a QR, let thirty minutes pass, generate another for the same unpaid bill | The expired code is replaced; the secretary cannot mark a scan as paid by hand |  |  |
| TC-28 | Medical Requests | A document request is approved and prepared | Submit a request, have the secretary approve it, have the doctor upload the document | The document is attached only after approval, and the patient is notified to pay |  |  |
| TC-29 | Medical Requests | A certificate records its dates | Prepare a medical certificate with an issue date and an optional valid-until date | Both dates are stored; passing the valid-until date marks the certificate expired without removing it or blocking the download |  |  |
| TC-30 | Cancellation | A doctor cancels a clinic day | Select the clinic date, give a reason, confirm | Every affected appointment is cancelled and each affected patient receives one text message and one in-app notification |  |  |
| TC-31 | Reports | OPD staff generate a report | Choose a report type and a date range, select Generate CSV, then Download CSV | The file is generated with the expected columns and streams through the application |  |  |
| TC-32 | Administration | The last administrator cannot be removed | Attempt to suspend or archive the only active administrator account | The action is refused so that at least one administrator remains active |  |  |
| TC-33 | Access Control | A role cannot open another role's pages | Signed in as one role, open a route belonging to another role | Access is refused and the user is returned to their own workspace |  |  |
| TC-34 | Access Control | Personnel cannot work without the second factor | Sign in as personnel without completing authenticator verification | No workspace page or protected request opens until the authenticator is set up and verified |  |  |
| TC-35 | Offline | The application reports loss of connection | Disconnect the device from the network while the application is open | A Connection required screen appears with a Try again control, and no stale clinic data is presented as current |  |  |

### Defect Log

Every problem found during testing is recorded below, with the action taken and the result of the retest.

**Table C-15: Defect and Issue Log**

| Defect No. | Test Case | Description of the Defect | Severity | Date Found | Action Taken | Date Resolved | Retest Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |  |

### User Acceptance Testing

Each participant performs the tasks of their own role with sample data. The observer records whether the task was completed, how long it took, and where the participant needed help.

**Table C-16: User Acceptance Task Sheet**

| Role | Task | Completed (Yes/No) | Time Taken | Remarks |
| --- | --- | --- | --- | --- |
| Patient | Create an account, complete the profile, and book a visit with a chosen doctor |  |  |  |
| Patient | Follow the live queue and read the place in line |  |  |  |
| Patient | Request a medical certificate and open the released document |  |  |  |
| Patient | Open a posted bill, choose a payment method, and view the receipt |  |  |  |
| Doctor | Set a weekly clinic window and change its booking method |  |  |  |
| Doctor | Approve and reject an appointment request |  |  |  |
| Doctor | Record a diagnosis for a patient who is being served |  |  |  |
| Doctor | Prepare and upload an approved medical document |  |  |  |
| Doctor Secretary | Check in a booked patient and issue the queue number |  |  |  |
| Doctor Secretary | Call, serve and complete a patient from the queue board |  |  |  |
| Doctor Secretary | Verify a priority claim against an identification document |  |  |  |
| Doctor Secretary | Post a consultation bill and record a payment received at the clinic |  |  |  |
| OPD Staff | Register a walk-in patient and handle a possible duplicate |  |  |  |
| OPD Staff | Review and decide a record link request |  |  |  |
| OPD Staff | Generate and download a report |  |  |  |
| Administrator | Create a personnel account and assign a role |  |  |  |
| Administrator | Maintain a service price rule |  |  |  |
| Administrator | Review the audit trail and create a backup |  |  |  |

### Acceptance

The hospital representative records the outcome as accepted, accepted with conditions, or requires further correction.

- Evaluated by (signature over printed name): ______________________________
- Position / Designation: ______________________________
- Date: ______________________________
