import { protectClinicService } from "../clinic-outage/writerContext.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { patientContactFields } from "../common/utils/phone.js";
import {
  lockUserForUpdate,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import {
  auditMatchSurfaced,
  findClaimCandidates,
  findDuplicateRecordSuspects,
  flagSuspectedDuplicates,
  maskCandidate,
} from "./patientMatchService.js";

/* Stands between a patient completing their profile and a second record being
   created for someone the hospital already has on file.
 *
 * Refuses rather than warns, because there is no merge: once both records
 * exist, nothing in the system can join them. The patient is never stuck --
 * they can say the record is not theirs and continue immediately -- but that
 * has to be a decision they make, not a default they walk past. */
async function guardAgainstExistingRecord(database, userId, input) {
  const pending = await database.patientRecordClaim.findFirst({
    where: { claimantUserId: userId, status: "PENDING" },
    select: { id: true },
  });

  if (pending) {
    throw new AppError(
      "Your request to link an existing hospital record is still being verified at the OPD counter.",
      409,
      { code: "PATIENT_RECORD_CLAIM_PENDING", claimId: pending.id },
    );
  }

  const candidates = await findClaimCandidates(database, {
    firstName: input.firstName,
    lastName: input.lastName,
    dateOfBirth: input.dateOfBirth,
    contactNumber: input.contactNumber,
    excludeForClaimantUserId: userId,
  });

  if (candidates.length === 0) {
    return;
  }

  throw new AppError(
    "We found a hospital record that may already be yours. Confirm it at the OPD counter, or tell us it is not you.",
    409,
    {
      code: "PATIENT_RECORD_MATCH_FOUND",
      candidates: candidates.map((candidate) => maskCandidate(candidate, input)),
    },
  );
}

export async function getPatientForUser(userId) {
  const patient = await prisma.patient.findUnique({
    where: { userId },
    include: {
      user: {
        select: { email: true, status: true },
      },
    },
  });

  if (!patient) {
    throw new AppError("Patient profile not found.", 404);
  }

  return patient;
}

export async function getPatientProfileForUser(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      patient: true,
    },
  });

  if (!user) {
    throw new AppError("Patient account not found.", 404);
  }

  if (user.patient) {
    return serializePatientProfile({
      ...user.patient,
      user: {
        email: user.email,
        status: user.status,
      },
    });
  }

  return {
    id: "",
    email: user.email,
    firstName: "",
    middleName: "",
    lastName: "",
    suffix: "",
    contactNumber: "",
    gender: "",
    addressLine: "",
    city: "",
    province: "",
    postalCode: "",
    dateOfBirth: "",
    isExistingHospitalPatient: false,
    hospitalPatientNumber: "",
    lastHospitalVisitDate: "",
    previousHospitalDoctor: "",
    priorityCategory: "",
    needsCompletion: true,
  };
}

export function serializePatientProfile(patient) {
  return {
    id: patient.id,
    email: patient.user.email,
    firstName: patient.firstName,
    middleName: patient.middleName ?? "",
    lastName: patient.lastName,
    suffix: patient.suffix ?? "",
    contactNumber: patient.contactNumber,
    gender: patient.gender ?? "",
    addressLine: patient.addressLine,
    city: patient.city ?? "",
    province: patient.province ?? "",
    postalCode: patient.postalCode ?? "",
    dateOfBirth: patient.dateOfBirth.toISOString().slice(0, 10),
    isExistingHospitalPatient: patient.isExistingHospitalPatient,
    hospitalPatientNumber: patient.hospitalPatientNumber ?? "",
    lastHospitalVisitDate:
      patient.lastHospitalVisitDate?.toISOString().slice(0, 10) ?? "",
    previousHospitalDoctor: patient.previousHospitalDoctor ?? "",
    priorityCategory: patient.priorityCategory ?? "",
  };
}

async function updatePatientProfileClinicImplementation(context, input) {
  const userId = context.actorUserId;

  try {
    const updatedPatient = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        /* Claim submission takes this same lock. Without it, a profile request
           can observe no pending claim, a claim can then be inserted, and the
           profile request can create the duplicate record that this feature is
           meant to prevent. */
        await lockUserForUpdate(transaction, userId);

        const existingPatient = await transaction.patient.findUnique({
          where: { userId },
        });

        if (input.needsCompletion) {
          if (existingPatient) {
            throw new AppError(
              "Your hospital record is now connected. Reload your profile before making changes.",
              409,
              { code: "PATIENT_PROFILE_SETUP_STALE" },
            );
          }
          const boundPairing = await transaction.patientAccountPairing.findFirst({
            where: {
              claimantUserId: userId,
              boundAt: { not: null },
              consumedAt: null,
              cancelledAt: null,
              expiresAt: { gt: new Date() },
            },
            select: { id: true },
          });
          if (boundPairing) {
            throw new AppError(
              "Your account is waiting for the OPD counter check. Cancel the code before setting up a new profile.",
              409,
              { code: "PATIENT_ACCOUNT_PAIRING_PENDING" },
            );
          }
        }

        /* Creating the first record is the one moment a duplicate can be born,
           so matching and creation stay in this transaction. An existing
           patient editing their number to a family member's passes through:
           sharing a mobile number is normal. */
        if (!existingPatient) {
          if (!/^[0-9]{11}$/.test(input.contactNumber)) {
            throw new AppError("Enter an 11-digit contact number.", 400);
          }
          await guardAgainstExistingRecord(transaction, userId, input);
        }

        const profileData = {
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
          dateOfBirth: input.dateOfBirth,
          isExistingHospitalPatient: Boolean(input.isExistingHospitalPatient),
          hospitalPatientNumber: input.isExistingHospitalPatient
            ? input.hospitalPatientNumber || null
            : null,
          lastHospitalVisitDate: input.isExistingHospitalPatient
            ? input.lastHospitalVisitDate || null
            : null,
          previousHospitalDoctor: input.isExistingHospitalPatient
            ? input.previousHospitalDoctor || null
            : null,
        };

        const patient = existingPatient
          ? await transaction.patient.update({
              where: { id: existingPatient.id },
              data: profileData,
              include: { user: { select: { email: true, status: true } } },
            })
          : await transaction.patient.create({
              data: {
                userId,
                ...profileData,
              },
              include: { user: { select: { email: true, status: true } } },
            });

        /* These matches point at records that already belong to someone, so
           there is nothing the patient can claim and no reason to hold them up.
           The follow-up flag commits with the new record so neither can exist
           without the other. */
        if (!existingPatient) {
          const suspects = await findDuplicateRecordSuspects(transaction, input, {
            excludePatientId: patient.id,
          });

          if (suspects.length > 0) {
            await flagSuspectedDuplicates(
              context,
              {
                patientId: patient.id,
                suspects,
                source: "PROFILE_COMPLETION",
              },
              transaction,
            );
          }
        }

        return patient;
      },
    );

    return serializePatientProfile(updatedPatient);
  } catch (error) {
    if (error.details?.code === "PATIENT_RECORD_MATCH_FOUND") {
      /* The profile transaction is intentionally rolled back on a match. The
         disclosure audit must therefore be written after rollback, before the
         masked candidates are returned to the patient. */
      await auditMatchSurfaced(context, error.details.candidates.length);
      throw error;
    }

    if (error.code === "P2002") {
      throw new AppError(
        "Your patient profile was created by another request. Reload and try again.",
        409,
      );
    }

    throw error;
  }
}

export const updatePatientProfile = protectClinicService(updatePatientProfileClinicImplementation, "contextUser:0");
