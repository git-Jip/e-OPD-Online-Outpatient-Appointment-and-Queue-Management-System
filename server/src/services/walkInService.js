import crypto from "node:crypto";
import { clerkClient } from "@clerk/express";
import { prisma } from "../config/prisma.js";
import { clerkEnv, env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { restorePatient } from "./patientArchiveService.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { toDatabaseDate } from "./doctorService.js";
import { assignQueueEntry } from "./queueService.js";
import { triggerSmsDispatch } from "./smsService.js";
import {
  normalizeContactNumber,
  patientContactFields,
} from "../common/utils/phone.js";
import { flagSuspectedDuplicates } from "./patientMatchService.js";

/* Shared walk-in visit registration.
 *
 * OPD staff may create or select a patient. A doctor secretary reaches this
 * service only after selecting an existing patient; that boundary is enforced
 * by the secretary validator and service before this shared transaction runs.
 * Both roles then create a same-day WALK_IN appointment, assign a queue number,
 * optionally raise a priority claim, and notify.
 *
 * `doctorId` is a NAMED PARAMETER, never a property of `input`. That is
 * deliberate: OPD staff choose any doctor, while a secretary is locked to the
 * one they are assigned. Keeping the doctor out of the caller-supplied object
 * means a caller cannot accidentally let a client pick it -- reintroducing
 * that hole would take an actual code change, not an omission.
 */
/* Same strong-match rule the online claim flow uses, minus the claimable-shell
   restriction. `findClaimCandidates` is not reused directly because it only
   ever returns unclaimed shells, and the record a clerk is about to duplicate
   is just as likely to belong to a patient who already signed up. */
async function findWalkInDuplicateCandidates(transaction, input) {
  const normalized = normalizeContactNumber(input.contactNumber);
  const clauses = [
    ...(normalized ? [{ contactNumberNormalized: normalized }] : []),
    {
      AND: [
        { firstName: { equals: input.firstName.trim(), mode: "insensitive" } },
        { lastName: { equals: input.lastName.trim(), mode: "insensitive" } },
        { dateOfBirth: toDatabaseDate(input.dateOfBirth) },
      ],
    },
  ];

  return transaction.patient.findMany({
    where: { user: { role: { code: "PATIENT" }, deletedAt: null }, OR: clauses },
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      suffix: true,
      contactNumber: true,
      dateOfBirth: true,
      user: { select: { firebaseUid: true } },
      appointments: {
        select: { appointmentDate: true },
        orderBy: { appointmentDate: "desc" },
        take: 1,
      },
    },
    take: 5,
  });
}

/* What the clerk needs to tell two people apart with one of them standing in
   front of them. Fuller than the mask a patient sees, because this is a
   decision about a record they are about to duplicate, not a disclosure to a
   stranger. */
function maskForCounter(patient) {
  return {
    patientId: patient.id,
    name: [patient.firstName, patient.middleName, patient.lastName, patient.suffix]
      .filter(Boolean)
      .join(" "),
    dateOfBirth: patient.dateOfBirth.toISOString().slice(0, 10),
    contactNumberSuffix: patient.contactNumber.slice(-4),
    lastVisitDate:
      patient.appointments[0]?.appointmentDate.toISOString().slice(0, 10) ?? null,
    isLinkedOnline: Boolean(patient.user.firebaseUid),
  };
}

export function classifyInvitationFailure(error) {
  const conflictCodes = new Set([
    "duplicate_record",
    "invitation_account_exists",
    "form_identifier_exists",
  ]);
  return error?.errors?.some((item) => conflictCodes.has(item.code))
    ? "address-already-registered-or-invited"
    : "delivery-failed";
}

async function sendPatientInvitation(email, clientOrigin) {
  // Integration tests can inherit real local Clerk keys. Never send test mail.
  if (env.NODE_ENV === "test" || !clerkEnv.isConfigured) {
    return { sent: false, reason: "not-configured" };
  }

  try {
    await clerkClient.invitations.createInvitation({
      emailAddress: email,
      notify: true,
      expiresInDays: 7,
      redirectUrl: new URL("/signup", clientOrigin || env.CLIENT_URL).toString(),
    });
    return { sent: true };
  } catch (error) {
    // A Clerk error must not reveal whether the address already has an account.
    return { sent: false, reason: classifyInvitationFailure(error) };
  }
}

// Keep the actual Clerk outcome off the staff response. Clerk can reject an
// address that already has an account, so a delivery flag would reveal it.
export async function processPatientInvitation({
  actorUserId,
  appointmentId,
  email,
  clientOrigin,
  eligible,
  send = sendPatientInvitation,
  writeAudit = (data) => prisma.auditTrail.create({ data }),
}) {
  let outcome = eligible
    ? { sent: false, reason: "delivery-failed" }
    : { sent: false, reason: "already-linked" };
  if (eligible) {
    try {
      outcome = await send(email, clientOrigin);
    } catch {
      // A transport or test double must not fail an already committed visit.
    }
  }

  const action = outcome.sent
    ? "PATIENT_INVITATION_SENT"
    : outcome.reason === "not-configured" || outcome.reason === "already-linked"
      ? "PATIENT_INVITATION_SKIPPED"
      : "PATIENT_INVITATION_FAILED";
  try {
    await writeAudit({
      actorUserId,
      action,
      entityType: "APPOINTMENT",
      entityId: appointmentId,
      newValues: { email, reason: outcome.sent ? null : outcome.reason },
    });
  } catch {
    // Care remains registered if the audit store fails after the attempt.
    console.error("Patient invitation outcome could not be audited.");
  }
  return { invitationRequested: true };
}

export async function createWalkInPatient(
  transaction,
  input,
  { confirmedNewPerson = false, actorUserId = null } = {},
) {
  const patientRole = await transaction.role.findUnique({
    where: { code: "PATIENT" },
  });
  if (!patientRole) {
    throw new AppError("Patient role is not configured.", 500);
  }

  /* This is the only thing standing between the counter and a duplicate record.
     The contact-number unique index used to catch some of these, but it also
     stopped a parent registering a second child on one mobile number, so it is
     gone. Matching on name and date of birth as well as the number catches more
     than the constraint ever did -- and, unlike a constraint, it can be
     overridden by a clerk who can see that these really are two people.

     Deliberately not restricted to claimable shells: duplicating a patient who
     already banks online is just as wrong. */
  const candidates = await findWalkInDuplicateCandidates(transaction, input);

  if (candidates.length > 0 && !confirmedNewPerson) {
    throw new AppError(
      "A patient with matching details is already registered. Select the existing record, or confirm this is a different person.",
      409,
      {
        code: "WALK_IN_DUPLICATE_CANDIDATES",
        candidates: candidates.map(maskForCounter),
      },
    );
  }

  const localId = crypto.randomUUID();
  try {
    const user = await transaction.user.create({
      data: {
        email: `walkin.${localId}@local.eopd`,
        roleId: patientRole.id,
        /* Marks the row as a claimable shell. Until a verified patient is
           linked to it, nobody can sign into it: there is no identity and no
           password, and the email above is a placeholder that reaches no
           mailbox. */
        accountOrigin: "STAFF_REGISTERED",
        termsAcceptedAt: new Date(),
        termsVersion: "staff-registration-1.0",
        patient: {
          create: {
            firstName: input.firstName,
            middleName: input.middleName || null,
            lastName: input.lastName,
            suffix: input.suffix || null,
            ...patientContactFields(input.contactNumber),
            gender: input.gender || null,
            addressLine: input.addressLine,
            city: input.city || null,
            province: input.province || null,
            postalCode: input.postalCode || null,
            dateOfBirth: toDatabaseDate(input.dateOfBirth),
          },
        },
      },
    });
    const patient = await transaction.patient.findUniqueOrThrow({
      where: { userId: user.id },
    });

    /* An override is the one case where the system is told to create something
       it believes is a duplicate. If that judgement turns out to be wrong,
       whoever reconciles the two records needs to know it was a decision rather
       than an accident, and who made it. */
    if (candidates.length > 0) {
      // Written on the transaction, not through writeAuditTrail: that helper
      // holds the top-level client, so a later failure in this registration
      // would leave the row pointing at a patient that was rolled back.
      await transaction.auditTrail.create({
        data: {
          actorUserId,
          action: "WALK_IN_DUPLICATE_OVERRIDDEN",
          entityType: "PATIENT",
          entityId: patient.id,
          newValues: {
            candidatePatientIds: candidates.map((candidate) => candidate.id),
          },
        },
      });

      await flagSuspectedDuplicates(
        { actorUserId },
        {
          patientId: patient.id,
          suspects: candidates,
          source: "WALK_IN_OVERRIDE",
        },
        transaction,
      );
    }

    return patient;
  } catch (error) {
    if (error.code === "P2002") {
      // The contact-number index is gone, so the only unique column left on
      // this path is the synthetic email, which is generated per registration.
      throw new AppError(
        "The patient record could not be created because it conflicts with an existing account. Search for the existing patient instead.",
        409,
      );
    }
    throw error;
  }
}

export async function registerWalkInVisit({
  actorUserId,
  doctorId,
  auditAction,
  input,
  clientOrigin,
}) {
  if (input.appointmentDate !== getBusinessDateText()) {
    throw new AppError("Walk-in visits must use today's date.", 400);
  }

  const appointmentDate = toDatabaseDate(input.appointmentDate);

  /* Also the only guard against a deactivated assigned doctor: the secretary
     resolver checks the secretary's own isActive flag but never the doctor's
     account status. */
  const doctor = await prisma.doctor.findFirst({
    where: { id: doctorId, user: { status: "ACTIVE" } },
  });
  if (!doctor) {
    throw new AppError("Selected doctor is unavailable.", 404);
  }

  const result = await prisma.$transaction(async (transaction) => {
    const patient = input.existingPatientId
      ? await transaction.patient.findUnique({
          where: { id: input.existingPatientId },
          include: { user: { select: { firebaseUid: true } } },
        })
      : await createWalkInPatient(transaction, input.newPatient, {
          confirmedNewPerson: input.confirmedNewPerson,
          actorUserId,
        });
    if (!patient) {
      throw new AppError("Patient not found.", 404);
    }

    await restorePatient({ actorUserId }, patient.id, {
      automatic: true,
      database: transaction,
      missingIsError: false,
    });

    let appointment;
    try {
      appointment = await transaction.appointment.create({
        data: {
          patientId: patient.id,
          doctorId: doctor.id,
          appointmentDate,
          startTime: input.startTime,
          endTime: input.endTime,
          reasonForVisit: input.reasonForVisit || null,
          source: "WALK_IN",
          status: "CHECKED_IN",
          bookedById: actorUserId,
          checkedInAt: new Date(),
        },
      });
    } catch (error) {
      if (error.code === "P2002") {
        throw new AppError(
          "This patient already has a visit with the doctor at that time.",
          409,
        );
      }
      throw error;
    }

    const queue = await assignQueueEntry(
      transaction,
      actorUserId,
      appointment,
      input.priorityCategory || null,
    );
    return {
      appointmentId: appointment.id,
      queueNumber: queue.queueNumber,
      patientSource: input.existingPatientId ? "EXISTING" : "NEW",
      invitationEligible: !input.existingPatientId || !patient.user.firebaseUid,
    };
  });
  void triggerSmsDispatch();

  const { invitationEligible, ...registration } = result;
  await prisma.auditTrail.create({
    data: {
      actorUserId,
      action: auditAction,
      entityType: "APPOINTMENT",
      entityId: result.appointmentId,
      // doctorId is recorded so the scoping is provable from the log alone.
      newValues: { ...registration, doctorId: doctor.id },
    },
  });

  if (input.invitePatient) {
    await processPatientInvitation({
      actorUserId,
      appointmentId: result.appointmentId,
      email: input.inviteEmail,
      clientOrigin,
      eligible: invitationEligible,
    });
  }

  return {
    appointmentId: result.appointmentId,
    queueNumber: result.queueNumber,
    invitationRequested: Boolean(input.invitePatient),
  };
}
