import { operationContext, operationNow } from "../config/operationContext.js";
import crypto from "node:crypto";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { restorePatient } from "./patientArchiveService.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { getDoctorAppointmentWindows, getDoctorScheduleWindows, toDatabaseDate } from "./doctorService.js";
import { assignQueueEntry } from "./queueService.js";
import { patientAccountUserId } from "./patientRecordAccessService.js";
import { canonicalPatientId } from "./patientDirectoryRecordsService.js";
import { assertPatientDailyVisitAvailable } from "./patientDailyVisitService.js";
import { fullAppointmentSlot, terminalAppointmentStatuses } from "./appointmentIntervals.js";
import { isSerializationConflict, runSerializableTransaction } from "../common/utils/transaction.js";
import { triggerSmsDispatch } from "./smsService.js";
import { notifyPriorityRequestSubmitted } from "./staffNotificationService.js";
import {
  normalizeContactNumber,
  patientContactFields,
} from "../common/utils/phone.js";
import { flagSuspectedDuplicates } from "./patientMatchService.js";
import { createRegistrationHandoff } from "../security/patientRegistrationHandoff.js";
import {
  attemptPatientInvitation,
  isInvitationEligibleUser,
} from "./patientInvitationService.js";
import { getPatientInvitationStates } from "./patientInvitationResendService.js";
import { resolveBookingConcern } from "./doctorConcernService.js";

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
export async function findWalkInDuplicateCandidates(transaction, input) {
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
      user: {
        select: {
          accountOrigin: true,
          firebaseUid: true,
          status: true,
          deletedAt: true,
          role: { select: { code: true } },
        },
      },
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
function maskForCounter(patient, invitationState) {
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
    isInvitationEligible: isInvitationEligibleUser(patient.user),
    hasEmailInvitation: invitationState?.hasEmailInvitation ?? false,
    canResendInvitation: invitationState?.canResendInvitation ?? false,
    canRestoreInvitationEmail: invitationState?.canRestoreInvitationEmail ?? false,
  };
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
    const invitationStates = await getPatientInvitationStates(candidates, transaction);
    throw new AppError(
      "A patient with matching details is already registered. Select the existing record, or confirm this is a different person.",
      409,
      {
        code: "WALK_IN_DUPLICATE_CANDIDATES",
        candidates: candidates.map((patient) => maskForCounter(patient, invitationStates.get(patient.id))),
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
        termsAcceptedAt: operationNow(),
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
  verifyPriorityInPerson = false,
}) {
  const bookingPath = input.bookingPath ?? "SCHEDULE";
  const today = getBusinessDateText();
  if (bookingPath === "SCHEDULE" && input.appointmentDate !== today) {
    throw new AppError("Walk-in visits must use today's date.", 400);
  }
  if (bookingPath === "APPOINTMENT" && input.appointmentDate < today) {
    throw new AppError("Appointments cannot be booked in the past.", 400);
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

  const register = async (transaction) => {
    let visitTimes;
    if (bookingPath === "APPOINTMENT") {
      if (!input.startTime || !input.endTime || input.endTime <= input.startTime) {
        throw new AppError("Choose a complete appointment time slot.", 400);
      }
      if (input.appointmentDate === today && input.startTime <= getBusinessTimeText()) {
        throw new AppError("Choose a future appointment time.", 400);
      }
      const windows = await getDoctorAppointmentWindows(
        doctor.id,
        input.appointmentDate,
        transaction,
      );
      const selectedSlot = windows
        .map((window) => fullAppointmentSlot(window, input.startTime))
        .find((slot) => slot?.endTime === input.endTime);
      if (!selectedSlot) {
        throw new AppError(
          "Choose a complete time slot in the doctor's appointment hours.",
          409,
        );
      }
      const unavailable = await transaction.scheduleException.count({
        where: {
          doctorId: doctor.id,
          exceptionDate: appointmentDate,
          type: "UNAVAILABLE",
          OR: [
            { startTime: null, endTime: null },
            { startTime: { lt: input.endTime }, endTime: { gt: input.startTime } },
          ],
        },
      });
      const occupied = await transaction.appointment.count({
        where: {
          doctorId: doctor.id,
          appointmentDate,
          NOT: { AND: [{ source: "WALK_IN" }, { bookingPath: "SCHEDULE" }] },
          startTime: { lt: input.endTime },
          endTime: { gt: input.startTime },
          status: { notIn: terminalAppointmentStatuses },
        },
      });
      if (unavailable || occupied) {
        throw new AppError("The selected appointment slot is no longer available.", 409);
      }
      visitTimes = { startTime: input.startTime, endTime: input.endTime };
    } else {
      const registrationTime = operationNow();
      if (input.appointmentDate !== getBusinessDateText(registrationTime)) {
        throw new AppError("Walk-in visits must use today's date.", 400);
      }
      const startTime = getBusinessTimeText(registrationTime);
      if (startTime === "23:59") {
        throw new AppError("Today's walk-in registration has ended.", 409);
      }
      const windows = await getDoctorScheduleWindows(
        doctor.id,
        input.appointmentDate,
        transaction,
      );
      if (!windows.length) {
        throw new AppError("The doctor has no by-schedule clinic hours available on this date.", 409);
      }
      const clinicEndTime = windows.map((window) => window.endTime)
        .filter((endTime) => endTime > startTime)
        .sort((left, right) => right.localeCompare(left))[0];
      if (!clinicEndTime) {
        throw new AppError("The doctor's clinic hours have ended for today.", 409);
      }
      // Staff admit directly to an OPEN queue, without reserving a time slot.
      // Keep the arrival and remaining clinic day as metadata; supplied times
      // from older clients must not carry a stale appointment slot into this path.
      visitTimes = {
        startTime,
        endTime: clinicEndTime,
      };
    }

    const existingPatientId = input.existingPatientId
      ? await canonicalPatientId(input.existingPatientId, transaction)
      : null;
    if (input.existingPatientId && !existingPatientId) {
      throw new AppError("Patient not found.", 404);
    }
    const patient = existingPatientId
      ? await transaction.patient.findUnique({
          where: { id: existingPatientId },
          include: { user: { include: { role: true } } },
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

    await assertPatientDailyVisitAvailable(transaction, {
      patientId: patient.id,
      userId: await patientAccountUserId(patient, transaction),
      appointmentDate,
      bookingPath,
    });

    let appointment;
    try {
      appointment = await transaction.appointment.create({
        data: {
          patientId: patient.id,
          doctorId: doctor.id,
          appointmentDate,
          ...visitTimes,
          reasonForVisit: (await resolveBookingConcern(transaction, input, doctor.id)) || null,
          patientInvitationEmail: input.invitePatient &&
            (!input.existingPatientId || isInvitationEligibleUser(patient.user))
            ? input.inviteEmail.trim().toLowerCase() : null,
          source: "WALK_IN",
          bookingPath,
          status: bookingPath === "APPOINTMENT" ? "CONFIRMED" : "CHECKED_IN",
          bookedById: actorUserId,
          confirmedAt: bookingPath === "APPOINTMENT" ? operationNow() : null,
          checkedInAt: bookingPath === "SCHEDULE" ? operationNow() : null,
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

    // Only the secretary registration service enables this trusted option.
    // Its explicit category selection records the in-person verification;
    // other registration paths still create a pending claim.
    const verifiedPriority = verifyPriorityInPerson && input.priorityCategory
      ? await transaction.priorityRequest.create({
          data: {
            patientId: patient.id,
            appointmentId: appointment.id,
            category: input.priorityCategory,
            status: "APPROVED",
            verifiedById: actorUserId,
            verifiedAt: operationNow(),
            verificationNote: "Verified in person during walk-in registration.",
          },
        })
      : null;
    const queue = bookingPath === "SCHEDULE"
      ? await assignQueueEntry(
          transaction,
          actorUserId,
          appointment,
          input.priorityCategory || null,
        )
      : null;
    if (bookingPath === "APPOINTMENT") {
      if (input.priorityCategory && !verifiedPriority) {
        const claim = await transaction.priorityRequest.create({
          data: {
            patientId: patient.id,
            appointmentId: appointment.id,
            category: input.priorityCategory,
          },
        });
        await notifyPriorityRequestSubmitted(transaction, claim.id);
      }
      const requestedAt = operationNow();
      await transaction.notification.create({
        data: {
          userId: await patientAccountUserId(patient, transaction),
          appointmentId: appointment.id,
          type: "APPOINTMENT_CONFIRMATION",
          channel: "IN_APP",
          status: "SENT",
          title: "Appointment booked",
          message: `Your appointment for ${input.appointmentDate} at ${input.startTime} is booked. Please let the OPD staff know when you're at the clinic.`,
          sentAt: requestedAt,
        },
      });
      const secretaries = await transaction.doctorSecretary.findMany({
        where: {
          assignedDoctorId: doctor.id,
          isActive: true,
          user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } },
        },
        select: { userId: true },
      });
      const recipientIds = [...new Set([doctor.userId, ...secretaries.map((secretary) => secretary.userId)])];
      await transaction.notification.createMany({
        data: recipientIds.map((recipientId) => ({
          userId: recipientId,
          appointmentId: appointment.id,
          type: "GENERAL",
          channel: "IN_APP",
          status: "SENT",
          title: "New appointment",
          message: `${patient.firstName} ${patient.lastName} booked an appointment for ${input.appointmentDate} at ${input.startTime}. View it on the Appointments page.`,
          sentAt: requestedAt,
        })),
      });
    }
    if (verifiedPriority) {
      await transaction.auditTrail.create({
        data: {
          actorUserId,
          action: "PRIORITY_REQUEST_VERIFIED",
          entityType: "PRIORITY_REQUEST",
          entityId: verifiedPriority.id,
          newValues: {
            category: verifiedPriority.category,
            status: "APPROVED",
            note: verifiedPriority.verificationNote,
            doctorId: doctor.id,
          },
        },
      });
      await transaction.notification.create({
        data: {
          userId: await patientAccountUserId(patient, transaction),
          appointmentId: appointment.id,
          queueEntryId: queue?.id ?? null,
          type: "QUEUE_UPDATE",
          channel: "IN_APP",
          status: "SENT",
          title: "Priority approved",
          message: "Your priority was verified for this visit.",
          sentAt: operationNow(),
        },
      });
    }
    await transaction.auditTrail.create({ data: { actorUserId, action: auditAction, entityType: "APPOINTMENT", entityId: appointment.id,
      newValues: { appointmentId: appointment.id, queueNumber: queue?.queueNumber ?? null, bookingPath, patientSource: input.existingPatientId ? "EXISTING" : "NEW", doctorId: doctor.id } } });
    if (!input.existingPatientId) await transaction.auditTrail.create({ data: { actorUserId, action: "PATIENT_REGISTERED", entityType: "PATIENT", entityId: patient.id,
      newValues: { source: "WALK_IN", appointmentId: appointment.id } } });
    return {
      appointmentId: appointment.id,
      registrationCreatedAt: appointment.createdAt,
      patientId: patient.id,
      queueNumber: queue?.queueNumber ?? null,
      patientSource: input.existingPatientId ? "EXISTING" : "NEW",
      invitationEligible: input.existingPatientId
        ? isInvitationEligibleUser(patient.user)
        : true,
    };
  };
  let result;
  const replayTransaction = operationContext.getStore()?.transaction;
  try {
    // Replay owns its outer transaction. Retrying here would reuse an aborted
    // transaction instead of letting that boundary return a safe retry response.
    result = replayTransaction
      ? await register(replayTransaction)
      : await runSerializableTransaction(prisma, register);
  } catch (error) {
    if (!replayTransaction && isSerializationConflict(error)) {
      throw new AppError("The appointment list changed. Please try again.", 409);
    }
    throw error;
  }
  void triggerSmsDispatch();

  const response = {
    appointmentId: result.appointmentId,
    queueNumber: result.queueNumber,
    bookingPath,
  };

  // The secretary schema has no invitation fields, so its response is unchanged.
  if (!Object.hasOwn(input, "invitePatient")) {
    return response;
  }

  const staffResponse = {
    ...response,
    patientId: result.patientId,
    accountConnectionEligible: result.invitationEligible,
  };
  if (result.patientSource === "NEW" && !input.invitePatient) {
    try {
      staffResponse.registrationHandoff = createRegistrationHandoff({
        appointmentId: result.appointmentId,
        patientId: result.patientId,
        staffUserId: actorUserId,
        createdAt: result.registrationCreatedAt,
      }, env.PATIENT_ACCOUNT_PAIRING_SECRET);
    } catch {
      // Registration already committed; fail this optional
      // handoff closed without inviting another registration attempt.
      staffResponse.registrationHandoffUnavailable = true;
    }
  }

  if (!input.invitePatient) {
    return { ...staffResponse, invitationSent: false };
  }

  return {
    ...staffResponse,
    ...(await attemptPatientInvitation({
      email: input.inviteEmail,
      clientOrigin,
      actorUserId,
      patientId: result.patientId,
      appointmentId: result.appointmentId,
      eligible: result.invitationEligible,
    })),
  };
}
