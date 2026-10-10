# Context diagram

The context diagram shows the whole system as a single process, numbered 0, and
the external entities that exchange data with it. No internal process, data
store, or screen appears at this level.

### Figure 1: Context Diagram for e-OPD: Online Outpatient Appointment and Queue Management System

![Context diagram of the e-OPD system showing its external entities and data flows.](./context-diagram.png)

[Open the editable vector version](./context-diagram.svg), or edit the diagram
itself in draw.io: [context-diagram.drawio](./context-diagram.drawio). The
draw.io file uses the same shapes as the figure — a plain rectangle for each
external entity and for Process 0 — with every data flow as a real connector,
so moving an entity keeps its arrows and labels attached.

The figure shows the context data flow diagram of the e-OPD system,
illustrating the system as a central process and its interaction with external
entities. The system is represented as Process 0 and serves as the core
component that manages all data exchanges among its users and the outside
services it depends on. The patient interacts with the system by providing
profile information, a counter account code, appointment booking
details, medical document requests, and a payment choice. In return, the system
provides account and booking confirmation, the queue number and position, the
posted bill and receipt, released documents, and notifications.

The personnel entities interact with the system in their own scopes. OPD staff
register walk-in patients, check in arrived patients, cancel appointments,
complete counter account checks, and generate reports, and receive the patient
directory, appointment and queue lists, payment monitoring, pending counter
connections, and generated reports. The doctor secretary maintains the assigned
doctor's schedule, approves or rejects appointment requests, runs the queue,
verifies priority claims, and posts bills, and receives pending requests, the
queue board, priority claims, request intake, and the payment worklist. The
doctor supplies clinic schedules, consultation diagnoses, prepared documents,
and releases, and receives the appointment worklist, patient records, approved
requests, payment state, and notifications. The administrator supplies account,
privilege, pricing, backup, and archive changes, and receives the user
directory, audit trail, price rules, backup register, and archived accounts.

Three external services complete the diagram. Clerk verifies sign-in identities,
manages sessions, and delivers patient account invitations. e-OPD receives a
verified identity and session from Clerk; patient passwords and authenticator
codes are handled by Clerk rather than by e-OPD. The payment gateway receives hosted
checkout and QR Ph code requests and returns payment confirmation webhooks and
reported payment status, which is what makes an online bill verified. The SMS
gateway receives queue and cancellation alerts and returns delivery status.

## Data flows by entity

| External entity | Into the system | Out of the system |
| --- | --- | --- |
| Patient | Profile data, counter account code, appointment booking details, medical document request, payment method selection | Account and booking confirmation, queue number and position, bill and payment receipt, released documents, notifications and SMS alerts |
| OPD Staff | Walk-in patient registration, patient check-in, appointment cancellation, counter account check, report request | Patient directory, appointment and queue lists, payment monitoring, pending counter connections, generated reports |
| Doctor Secretary | Schedule updates, appointment approval or rejection, check-in and queue actions, priority verification, bill posting and payment entry | Pending appointment requests, queue board and line order, priority claims, medical request intake, payment worklist |
| Doctor | Clinic schedule updates, consultation diagnosis, prepared document upload, document release, appointment cancellation | Appointment worklist, patient records, approved medical requests, payment verification state, notifications |
| Administrator | Account and role changes, privilege matrix updates, service price rules, backup and restore actions, archive actions | User directory, audit trail entries, price and discount rules, backup register, archived accounts |
| Clerk Identity | Verified identity and session | Sign-in and invitation requests |
| Payment Gateway | Payment confirmation webhook, reported payment status | Hosted checkout request, QR Ph code request |
| SMS Gateway | Delivery status | Queue and cancellation alerts |

## Differences from the proposal figure

The manuscript's context diagram shows four external entities. This figure
follows the system as it is now:

- **Doctor Secretary is a separate entity.** It is a distinct role with its own
  account, assigned to one doctor, and it owns appointment approval, queue
  operation, priority verification, request intake, and billing. Those flows do
  not belong to the doctor or to OPD staff.
- **Clerk is an external identity service.** It handles login credentials,
  authenticator codes, sessions, and patient invitations; e-OPD receives the
  verified identity for its own role and record checks.
- **The payment gateway and the SMS gateway are external entities.** Online
  payment is confirmed by PayMongo rather than by a person, and queue and
  cancellation alerts leave the system through PhilSMS, so both exchange data
  across the system boundary.
- **Appointment approval is not an OPD staff flow.** Staff monitor pending
  requests, but the approve or reject decision belongs to the assigned doctor's
  secretary.
- **Discount application is not a patient flow.** A discount is applied by the
  secretary to a posted bill, with the priority claim as its justification.

Sources: the module descriptions under [docs/modules](../modules) and the
[Prisma schema](../../server/prisma/schema.prisma).
