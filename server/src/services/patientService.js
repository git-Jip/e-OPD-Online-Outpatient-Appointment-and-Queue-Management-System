import { prisma } from "../config/prisma.js";
import { auditRecordChange } from "./auditService.js";
import { Prisma } from "../generated/prisma/client.ts";
import { AppError } from "../common/utils/AppError.js";
import { updatePatientProfileSchema } from "../common/validators/patientSchemas.js";
import { patientContactFields } from "../common/utils/phone.js";
import { getPatientHospitalHistory } from "./patientHospitalHistoryService.js";
import {
  lockUserForUpdate,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import {
  auditMatchSurfaced,
  findClaimCandidates,
  findDuplicateRecordSuspects,
  flagSuspectedDuplicates,
} from "./patientMatchService.js";

export async function getPatientForUser(userId) {
  const patient = await prisma.patient.findUnique({
    where: { userId },
    include: {
      user: {
        select: { email: true, status: true, claimedAt: true },
      },
    },
  });

  if (!patient) {
    const account = await prisma.user.findUnique({ where: { id: userId } });
    const saved = updatePatientProfileSchema.safeParse(account?.pendingPatientProfile);
    if (saved.success) {
      try {
        await updatePatientProfile({ actorUserId: userId }, { ...saved.data, needsCompletion: true });
      } catch (error) {
        if (error.details?.code !== "PATIENT_PROFILE_SETUP_STALE") throw error;
      }
      return getPatientForUser(userId);
    }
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
    return patientProfileWithRecordMatch({
      ...user.patient,
      user: {
        email: user.email,
        status: user.status,
        claimedAt: user.claimedAt,
      },
    }, userId);
  }

  const savedProfile = updatePatientProfileSchema.safeParse(user.pendingPatientProfile);
  if (savedProfile.success) return patientProfileWithRecordMatch(await getPatientForUser(userId), userId);
  const saved = savedProfile.success ? savedProfile.data : null;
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
    isExistingHospitalPatient: false,
    hospitalPatientNumber: "",
    previousHospitalDoctor: "",
    priorityCategory: "",
    ...saved,
    dateOfBirth: saved?.dateOfBirth.toISOString().slice(0, 10) ?? "",
    lastHospitalVisitDate: saved?.lastHospitalVisitDate?.toISOString().slice(0, 10) ?? "",
    hasSavedSignupDetails: Boolean(saved),
    recordConnected: Boolean(user.claimedAt),
    hasMatchingPreviousRecord: false,
    needsCompletion: true,
  };
}

async function patientProfileWithRecordMatch(patient, userId, database = prisma) {
  const history = await getPatientHospitalHistory(patient.id, database);
  const profile = serializePatientProfile({ ...patient, ...history });
  const candidates = profile.recordConnected ? [] : await findClaimCandidates(database, {
    firstName: patient.firstName,
    lastName: patient.lastName,
    dateOfBirth: patient.dateOfBirth,
    // Require name and birth date in the query itself. A family phone number
    // must not fill the bounded candidate list before an exact match is found.
    excludeForClaimantUserId: userId,
  });
  return {
    ...profile,
    hospitalHistoryManaged: Boolean(history),
    // Shared family contact numbers alone must not prompt a record connection.
    hasMatchingPreviousRecord: candidates.some(({ matchReason }) =>
      matchReason === "NAME_DOB" || matchReason === "PHONE_AND_NAME_DOB"),
  };
}

export function serializePatientProfile(patient) {
  return {
    id: patient.id,
    recordConnected: Boolean(patient.user.claimedAt),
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

export async function updatePatientProfile(context, input) {
  const userId = context.actorUserId;

  try {
    const updatedProfile = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        // Profile setup and counter verification share the account lock. The
        // current profile is independent of access to an older hospital record.
        await lockUserForUpdate(transaction, userId);

        const existingPatient = await transaction.patient.findUnique({
          where: { userId },
        });

        if (input.needsCompletion) {
          if (existingPatient) {
            throw new AppError(
              "Your patient profile is already saved. Reload your profile before making changes.",
              409,
              { code: "PATIENT_PROFILE_SETUP_STALE" },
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
          // Signup creates only this account's current profile. Matching an old
          // record grants no access and must not block normal patient activity.
          const candidates = await findClaimCandidates(transaction, {
            ...input, excludeForClaimantUserId: userId,
          });
          if (candidates.length) await auditMatchSurfaced({ ...context, database: transaction }, candidates.length);
        }

        const history = existingPatient
          ? await getPatientHospitalHistory(existingPatient.id, transaction)
          : null;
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
          ...history,
        };

        const patient = existingPatient
          ? await transaction.patient.update({
              where: { id: existingPatient.id },
              data: profileData,
              include: { user: { select: { email: true, status: true, claimedAt: true } } },
            })
          : await transaction.patient.create({
              data: {
                userId,
                ...profileData,
              },
              include: { user: { select: { email: true, status: true, claimedAt: true } } },
            });

        await auditRecordChange({ database: transaction, actorUserId: userId,
          action: existingPatient ? "PATIENT_PROFILE_UPDATED" : "PATIENT_REGISTERED", entityType: "PATIENT", entityId: patient.id,
          before: existingPatient, after: patient, fields: Object.keys(profileData) });

        if (!existingPatient) {
          await transaction.user.update({
            where: { id: userId }, data: { pendingPatientProfile: Prisma.DbNull },
          });
        }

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

        return patientProfileWithRecordMatch(patient, userId, transaction);
      },
    );

    return updatedProfile;
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "Your patient profile was created by another request. Reload and try again.",
        409,
      );
    }

    throw error;
  }
}
