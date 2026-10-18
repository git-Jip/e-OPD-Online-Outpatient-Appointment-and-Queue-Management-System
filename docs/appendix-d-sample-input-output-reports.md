# Appendix D. Sample Input/Output/Reports

This appendix shows what the developed project accepts as input, what it gives back as output, and what its reports contain. Part I lists the main input forms with the fields each one accepts and the rule the system enforces on every field. Part II shows the outputs the system produces in response. Part III reproduces the five reports the system generates, with their exact columns and a sample of their contents.

Every patient name, contact number, address and amount in this appendix is invented sample data used for testing and demonstration. No record belonging to a patient of Balayan Bayview Hospital and Medical Center is reproduced here.

## Part I. Sample Inputs

Each table lists the fields of one form, the rule the system applies to each field, and a sample value. A field marked Required must be supplied before the form can be submitted.

### Patient Profile

The form a patient completes on first sign-in, at /patient/profile. The rest of the patient portal stays unavailable until it is saved.

**Figure D-1: Patient Profile Input Form**

> _[Insert screenshot: /patient/profile filled in with the sample values below.]_

Figure D-1 is the patient profile as the user completes it. The form opens at /patient/profile on the patient's first sign-in, as a single step headed Patient information, with the note that the details are used for hospital records and appointment verification. The first name and the last name are required, and the middle name and the suffix are optional. The email address is the verified Google address the patient signed in with, so it is shown already filled in and cannot be edited here, only from Account security. The fields below it take the contact number, gender, date of birth, address, city or municipality, province and postal code. A patient who answered Old patient to the earlier question is also asked for the last visit date and the previous doctor, which the hospital uses to match the existing record. The last control is the priority lane, where the patient declares a senior citizen, person with disability or pregnancy claim that the doctor's secretary verifies at each visit before priority applies. The button at the foot reads Complete profile until the profile is saved for the first time and Save profile afterwards. The rules in Table D-1 are applied when the form is submitted, and a field that fails one is reported above the form and nothing is saved.

**Table D-1: Input Fields of the Patient Profile Form**

| Field | Rule Applied by the System | Sample Value |
| --- | --- | --- |
| First name | Required, 2 to 100 characters | Maria |
| Middle name | Optional, up to 100 characters | Santos |
| Last name | Required, 2 to 100 characters | Dela Cruz |
| Suffix | Optional, up to 20 characters |  |
| Date of birth | Required, must be in the past | 1958-04-12 |
| Gender | Optional, up to 30 characters | Female |
| Contact number | Required, 10 to 15 digits, optional leading plus | 09171234567 |
| Address | Required, 5 to 255 characters | 123 Rizal Street |
| City / Municipality | Optional, up to 100 characters | Balayan |
| Province | Optional, up to 100 characters | Batangas |
| Postal code | Optional, up to 20 characters | 4213 |
| Existing hospital patient | Optional, yes or no | Yes |
| Last visit date | Optional, must be in the past | 2026-02-03 |
| Previous doctor | Optional, up to 100 characters | Dr. Reyes |
| Priority lane | Optional; Senior citizen, Person with disability or Pregnant | Senior citizen |

### Appointment Booking

The form a patient submits at /patient/appointments/new/<doctorId>. The booking path decides which other fields apply.

**Figure D-2: Appointment Booking Input Form**

> _[Insert screenshot: the booking form with Booking type set to By appointment.]_

Figure D-2 is the appointment booking as the user completes it. The patient reaches it from the doctor's page in the directory, which carries the department, the clinic room, the booking type the doctor accepts and the consultation fee for each type. Two buttons start the booking: Join today's clinic list for a by-schedule visit, and Request an appointment for a by-appointment visit. The path chosen decides what the form asks for next. A by-appointment booking opens a calendar that offers only the dates the doctor accepts, with the times that fall inside the doctor's hours, and the chosen date and time have to be confirmed before the form continues. A by-schedule booking shows today's date instead, with a badge reading Open or Unavailable, and needs no secretary approval because queue numbers follow booking order. The last field, What is the checkup for?, takes 5 to 500 characters, and the button below it reads Submit appointment request on the appointment path and Join today's queue on the schedule path. Table D-2 lists the rule applied to each field.

**Table D-2: Input Fields of the Appointment Booking Form**

| Field | Rule Applied by the System | Sample Value |
| --- | --- | --- |
| Doctor | Required, an identifier chosen from the directory | Dr. Elena Reyes, Internal Medicine |
| Appointment date | Required, a calendar date, not in the past | 2026-10-15 |
| Booking type | Required when the date offers both; By schedule or By appointment | By appointment |
| Preferred time | Required for By appointment; 24-hour time inside the doctor's hours | 10:30 |
| Checkup concern | Required, 5 to 500 characters | Follow-up for high blood pressure |

### Medical Document Request

The form a patient submits at /patient/medical-requests.

**Figure D-3: Medical Document Request Input Form**

> _[Insert screenshot: the New request form on /patient/medical-requests.]_

Figure D-3 is the medical document request as the user completes it. The form is headed Request details and marked Doctor approval, with a summary beside it that shows the fee taken from the active clinic price rule. The patient chooses the request type, which is a medical certificate, a medical abstract, a prescription copy, a laboratory request or Other request, and then the related appointment, which is chosen from the patient's own visits, so a document can never be requested without a visit behind it. Choosing Other request adds a Please specify field of 2 to 200 characters. The purpose is required and takes 5 to 500 characters, the preferred release date is optional and cannot be earlier than today, and the additional details box is optional. Submit request sends the request to the doctor's secretary, who approves it before the doctor attaches the document. Table D-3 lists the rule applied to each field.

**Table D-3: Input Fields of the Medical Document Request Form**

| Field | Rule Applied by the System | Sample Value |
| --- | --- | --- |
| Related appointment | Required, a completed or active visit | 2026-10-02, Dr. Elena Reyes |
| Document | Required; Medical certificate, Medical abstract, Prescription copy, Laboratory request or Other | Medical certificate |
| Purpose | Required, 5 to 500 characters | School requirement |
| Additional details | Optional, up to 1000 characters | Needed before the end of the month |
| Preferred release date | Optional, a calendar date, not in the past | 2026-10-20 |

### Walk-in Registration

The form OPD staff complete at the counter, at /staff/walk-ins. A doctor secretary reaches the same visit fields but may only select a patient who already has a record under the assigned doctor.

**Figure D-4: Walk-in Registration Input Form**

> _[Insert screenshot: /staff/walk-ins with the New patient form completed.]_

Figure D-4 is the walk-in registration as the counter completes it, in two sections. Patient information begins with the choice between Existing patient and New patient. OPD staff see both, while a doctor's secretary sees only the search, with a note that OPD staff must register a first-time patient before the secretary can add the visit. The search matches an existing record and lists the candidates with the date of birth and the masked contact number so the right one can be picked, and New patient collects the name, contact number, gender, date of birth and address of a patient who has no record yet. Below the patient fields the counter may tick Offer this patient an online account and give an email address, after which the patient receives a link and chooses their own username and password, which the counter never sees. Visit details takes the doctor, which is fixed to the signed-in secretary's doctor when a secretary registers the visit, the visit date, which can only be today, the start and end time, an optional priority claim and the checkup concern. A priority claim stays pending until the doctor's secretary verifies the supporting ID or condition. The button reads Register and issue queue number, and what it produces is Figure D-7. Table D-4 lists the rule applied to each field.

**Table D-4: Input Fields of the Walk-in Registration Form**

| Field | Rule Applied by the System | Sample Value |
| --- | --- | --- |
| First name | Required, 2 to 100 characters | Jose |
| Middle name | Optional, up to 100 characters | Platon |
| Last name | Required, 2 to 100 characters | Mercado |
| Suffix | Optional, up to 20 characters | Jr. |
| Contact number | Required, 10 to 15 digits, optional leading plus | 09281234567 |
| Date of birth | Required, must be in the past | 1991-09-30 |
| Gender | Optional, up to 30 characters | Male |
| Address | Required, 5 to 255 characters | 45 Mabini Street |
| City / Municipality | Optional, up to 100 characters | Calaca |
| Province | Optional, up to 100 characters | Batangas |
| Postal code | Optional, up to 20 characters | 4212 |
| Doctor | Required, any active OPD doctor | Dr. Elena Reyes |
| Visit date | Required, must be today | 2026-10-10 |
| Start time / End time | Required, 24-hour times | 09:00 / 09:30 |
| Checkup concern | Optional | Cough for one week |
| Priority claim | Optional; Senior citizen, Person with disability or Pregnant | None |

### Consultation Bill and Payment

The form the doctor secretary completes at /secretary/payments after a consultation is completed.

**Figure D-5: Consultation Bill and Payment Input Form**

> _[Insert screenshot: the Edit bill and Confirm payment received dialogs.]_

Figure D-5 is the consultation bill and payment as the doctor's secretary completes it, in the two dialogs the page uses. The first is headed Post bill for a bill that has not been posted yet and Edit bill once it has. It carries the base consultation fee, which is either taken from an active clinic price rule or entered by hand as a manual charge, the subtotal, the discount, and a list of additional services in which each line has a service name and an amount. A running subtotal and amount due sit at the foot of the dialog, with a reminder that posting only makes the bill visible on the patient's Payments page without marking it paid, and a warning that saving changes cancels an active payment QR. The second dialog, Record received payment, is used only after the clinic has the money in hand. It repeats the amount due and then takes the amount paid, the method, which is cash, card, e-wallet or online, a provider that is asked for only when the method is not cash, and an optional reference. Confirm payment received marks the bill paid and verified and cancels any active QR, and a partial amount is refused. Table D-5 lists the rule applied to each field.

**Table D-5: Input Fields of the Consultation Bill and Payment Form**

| Field | Rule Applied by the System | Sample Value |
| --- | --- | --- |
| Subtotal | Required, zero or more, up to 1,000,000 | 700.00 |
| Service line items | Up to 20 items; each needs a label of 2 to 150 characters and a positive amount | Dressing change - 200.00 |
| Total discount | Optional, cannot exceed the subtotal | 140.00 |
| Amount due | Computed as subtotal minus discount | 560.00 |
| Amount received | Zero, or the full amount due; a partial onsite payment is refused | 560.00 |
| Method | Required; Cash, Card, E-wallet or Online | Cash |
| Payment provider | Optional; must be empty when the method is Cash |  |
| External reference | Optional, up to 150 characters, must be unique |  |

### Report Generation

The form OPD staff complete at /staff/reports.

**Figure D-6: Report Generation Input Form**

> _[Insert screenshot: /staff/reports with a report type and date range chosen.]_

Figure D-6 is the report generation form as OPD staff complete it. Four controls sit in one row: the report type, the output format, and the Date from and Date to that bound the report. The report type decides what the file contains, and the five choices are appointments, the queue, payments, doctor schedules and completed patient visits, which are the five reports reproduced in Part III. The date range is optional, and leaving both dates empty returns everything the report covers. Generate report adds a row to the table below the form, which lists each report with its type, format, the time it was created and its status. A download link appears on the row once the status is READY, and the reason is shown in its place when generation failed. Table D-6 lists the rule applied to each field.

**Table D-6: Input Fields of the Report Generation Form**

| Field | Rule Applied by the System | Sample Value |
| --- | --- | --- |
| Report type | Required; Appointments, Completed patient visits, Queue, Payments or Doctor schedules | Payments |
| Format | Fixed at CSV | CSV |
| Date from | Optional calendar date | 2026-10-01 |
| Date to | Optional calendar date, not earlier than Date from | 2026-10-10 |

## Part II. Sample Outputs

The outputs below are what the system returns once the inputs in Part I are accepted.

**Figure D-7: Queue Number Issued**

> _[Insert screenshot: the Queue number issued confirmation on /staff/walk-ins.]_

Figure D-7 is the confirmation the counter sees after a walk-in is registered. It gives the queue number to tell the patient and offers Open the queue and Register another walk-in. The same number is issued when a booked patient is checked in, and when a patient joins a same-day clinic list from their own device.

**Figure D-8: Secretary Queue Board**

> _[Insert screenshot: /secretary/queue showing the combined serving order.]_

Figure D-8 is the clinic's queue board. It shows the combined serving order of the by-appointment and by-schedule lanes, with Now serving and Next up marked, the priority status of each entry, and the controls that call, serve, complete or skip a patient.

**Figure D-9: Patient Live Queue**

> _[Insert screenshot: /patient/queue showing the queue number and people ahead.]_

Figure D-9 is what the patient sees on their own device. It shows the queue number, the number currently being served, the number of people still ahead, the lane the patient is in, and whether the priority claim has been approved. It refreshes every fifteen seconds.

**Figure D-10: Patient Appointment Record**

> _[Insert screenshot: Visit details on /patient/appointments for a completed visit.]_

Figure D-10 is the record of one visit. For a completed consultation it shows the date and time, the doctor, the queue number, the concern the patient entered and the diagnosis the doctor recorded.

**Figure D-11: Payment Receipt**

> _[Insert screenshot: the Payment receipt dialog on /patient/payments.]_

Figure D-11 is the receipt for a verified payment. It shows the payment method, the provider, the external reference where one exists, the itemized charges, the discount, the amount due and the amount received.

**Figure D-12: Released Medical Document**

> _[Insert screenshot: a released request on /patient/medical-requests with the document available.]_

Figure D-12 is a released medical document as the patient receives it. The document is attached by the doctor only after the secretary approves the request, and is released to the patient only after the payment is verified.

### Notification and Message Text

The system writes an in-app notification for each event below, and sends a text message for the two operational events the project supports. The text reproduced here is the text the system generates, with sample names and numbers filled in.

**Table D-7: Sample Notification and Message Text**

| Event | Channel | Message as the Patient Receives It |
| --- | --- | --- |
| Queue number assigned | In-app | Your OPD queue number is 24. |
| Appointment request received | In-app | Your appointment request for 2026-10-15 at 10:30 has been received and is waiting for approval. |
| Queue status updated | In-app | Queue number 24 is now called. |
| Priority approved | In-app | Your senior citizen priority was verified. You are now placed ahead of regular waiting patients. |
| Priority not approved | In-app | Your senior citizen priority could not be verified: no identification document was presented. |
| Consultation billing review | In-app | Your consultation is completed. The secretary is reviewing the final bill before payment. |
| Onsite payment verified | In-app | Your onsite payment of PHP 560.00 was recorded and verified. |
| Your turn is near | SMS | e-OPD: Queue #24, you are now 3rd in line for Dr. Elena Reyes. Please be ready near room 7. |
| Appointment cancelled by doctor | SMS | e-OPD: Your appointment on 2026-10-15 at 10:30 was cancelled by your doctor. Reason: The doctor is unavailable on this date. Please use e-OPD or contact the clinic to reschedule. |

## Part III. Sample Reports

OPD staff generate reports at /staff/reports. Every report is produced as a comma-separated values file, written with carriage-return and line-feed line endings, with the column headings on the first line. A value containing a comma, a double quotation mark or a line break is enclosed in double quotation marks, and a double quotation mark inside a value is doubled. The columns below are the columns the system actually writes; the rows are sample data.

### Appointments Report

Every appointment whose appointment date falls inside the chosen range, ordered by date and start time.

**Table D-8: Sample Appointments Report**

| Date | Time | Patient | Doctor | Source | Status |
| --- | --- | --- | --- | --- | --- |
| 2026-10-09 | 08:00-08:30 | Maria Santos Dela Cruz | Elena Reyes | ONLINE | COMPLETED |
| 2026-10-09 | 08:30-09:00 | Jose Platon Mercado Jr. | Elena Reyes | WALK_IN | COMPLETED |
| 2026-10-10 | 09:00-09:30 | Ana Lim Bautista | Elena Reyes | ONLINE | IN_QUEUE |
| 2026-10-10 | 10:30-11:00 | Pedro Cruz Aguilar | Noel Villanueva | ONLINE | CONFIRMED |
| 2026-10-10 | 11:00-11:30 | Rosa Tan Mendoza | Noel Villanueva | ONLINE | PENDING |

As the generated file is written:

```text
Date,Time,Patient,Doctor,Source,Status
2026-10-09,08:00-08:30,Maria Santos Dela Cruz,Elena Reyes,ONLINE,COMPLETED
2026-10-09,08:30-09:00,Jose Platon Mercado Jr.,Elena Reyes,WALK_IN,COMPLETED
2026-10-10,09:00-09:30,Ana Lim Bautista,Elena Reyes,ONLINE,IN_QUEUE
2026-10-10,10:30-11:00,Pedro Cruz Aguilar,Noel Villanueva,ONLINE,CONFIRMED
2026-10-10,11:00-11:30,Rosa Tan Mendoza,Noel Villanueva,ONLINE,PENDING
```

### Completed Patient Visits Report

The same columns as the appointments report, limited to consultations that reached the completed status.

**Table D-9: Sample Completed Patient Visits Report**

| Date | Time | Patient | Doctor | Source | Status |
| --- | --- | --- | --- | --- | --- |
| 2026-10-09 | 08:00-08:30 | Maria Santos Dela Cruz | Elena Reyes | ONLINE | COMPLETED |
| 2026-10-09 | 08:30-09:00 | Jose Platon Mercado Jr. | Elena Reyes | WALK_IN | COMPLETED |
| 2026-10-09 | 09:30-10:00 | Luis Ramos Gatchalian | Noel Villanueva | ONLINE | COMPLETED |

As the generated file is written:

```text
Date,Time,Patient,Doctor,Source,Status
2026-10-09,08:00-08:30,Maria Santos Dela Cruz,Elena Reyes,ONLINE,COMPLETED
2026-10-09,08:30-09:00,Jose Platon Mercado Jr.,Elena Reyes,WALK_IN,COMPLETED
2026-10-09,09:30-10:00,Luis Ramos Gatchalian,Noel Villanueva,ONLINE,COMPLETED
```

### Queue Report

Every queue entry whose session falls inside the chosen range, ordered by the time the patient was checked in.

**Table D-10: Sample Queue Report**

| Date | Doctor | Queue Number | Patient | Status | Priority Category | Priority Verification |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-10-10 | Elena Reyes | 1 | Ana Lim Bautista | COMPLETED |  |  |
| 2026-10-10 | Elena Reyes | 2 | Jose Platon Mercado Jr. | COMPLETED |  |  |
| 2026-10-10 | Elena Reyes | 3 | Maria Santos Dela Cruz | SERVING | SENIOR_CITIZEN | APPROVED |
| 2026-10-10 | Elena Reyes | 4 | Rosa Tan Mendoza | WAITING | PREGNANT | PENDING |
| 2026-10-10 | Noel Villanueva | 1 | Pedro Cruz Aguilar | WAITING | PERSON_WITH_DISABILITY | REJECTED |

As the generated file is written:

```text
Date,Doctor,Queue Number,Patient,Status,Priority Category,Priority Verification
2026-10-10,Elena Reyes,1,Ana Lim Bautista,COMPLETED,,
2026-10-10,Elena Reyes,2,Jose Platon Mercado Jr.,COMPLETED,,
2026-10-10,Elena Reyes,3,Maria Santos Dela Cruz,SERVING,SENIOR_CITIZEN,APPROVED
2026-10-10,Elena Reyes,4,Rosa Tan Mendoza,WAITING,PREGNANT,PENDING
2026-10-10,Noel Villanueva,1,Pedro Cruz Aguilar,WAITING,PERSON_WITH_DISABILITY,REJECTED
```

### Payments Report

Every payment record attached to an appointment inside the chosen range, ordered by the time the record was created.

**Table D-11: Sample Payments Report**

| Date | Patient | Doctor | Amount Due | Amount Paid | Method | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-10-09 | Maria Santos Dela Cruz | Elena Reyes | 560.00 | 560.00 | CASH | VERIFIED |
| 2026-10-09 | Jose Platon Mercado Jr. | Elena Reyes | 500.00 | 500.00 | E_WALLET | VERIFIED |
| 2026-10-09 | Luis Ramos Gatchalian | Noel Villanueva | 0.00 | 0.00 | FULL_DISCOUNT | VERIFIED |
| 2026-10-10 | Ana Lim Bautista | Elena Reyes | 500.00 | 0.00 | CASH | UNPAID |
| 2026-10-10 | Pedro Cruz Aguilar | Noel Villanueva | 750.00 | 500.00 | ONLINE | PENDING_VERIFICATION |

As the generated file is written:

```text
Date,Patient,Doctor,Amount Due,Amount Paid,Method,Status
2026-10-09,Maria Santos Dela Cruz,Elena Reyes,560.00,560.00,CASH,VERIFIED
2026-10-09,Jose Platon Mercado Jr.,Elena Reyes,500.00,500.00,E_WALLET,VERIFIED
2026-10-09,Luis Ramos Gatchalian,Noel Villanueva,0.00,0.00,FULL_DISCOUNT,VERIFIED
2026-10-10,Ana Lim Bautista,Elena Reyes,500.00,0.00,CASH,UNPAID
2026-10-10,Pedro Cruz Aguilar,Noel Villanueva,750.00,500.00,ONLINE,PENDING_VERIFICATION
```

### Doctor Schedules Report

Every weekly clinic window on record, ordered by the doctor's last name and the day of the week. This report ignores the date range.

**Table D-12: Sample Doctor Schedules Report**

| Doctor | Day | Start Time | End Time | Slot Minutes | Patients Per Slot | Active |
| --- | --- | --- | --- | --- | --- | --- |
| Elena Reyes | MONDAY | 08:00 | 12:00 | 30 | 1 | Yes |
| Elena Reyes | WEDNESDAY | 08:00 | 12:00 | 30 | 2 | Yes |
| Elena Reyes | FRIDAY | 13:00 | 17:00 | 20 | 1 | No |
| Noel Villanueva | TUESDAY | 09:00 | 15:00 | 30 | 1 | Yes |
| Noel Villanueva | THURSDAY | 09:00 | 15:00 | 30 | 1 | Yes |

As the generated file is written:

```text
Doctor,Day,Start Time,End Time,Slot Minutes,Patients Per Slot,Active
Elena Reyes,MONDAY,08:00,12:00,30,1,Yes
Elena Reyes,WEDNESDAY,08:00,12:00,30,2,Yes
Elena Reyes,FRIDAY,13:00,17:00,20,1,No
Noel Villanueva,TUESDAY,09:00,15:00,30,1,Yes
Noel Villanueva,THURSDAY,09:00,15:00,30,1,Yes
```
