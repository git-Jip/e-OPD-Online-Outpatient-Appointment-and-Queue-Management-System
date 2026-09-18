import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";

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

export async function updatePatientProfile(userId, input) {
  const existingPatient = await prisma.patient.findUnique({
    where: { userId },
  });

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: userId },
        data: { email: input.email },
      });

      const profileData = {
        firstName: input.firstName,
        middleName: input.middleName || null,
        lastName: input.lastName,
        suffix: input.suffix || null,
        contactNumber: input.contactNumber,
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
        ...(input.priorityCategory !== undefined && {
          priorityCategory: input.priorityCategory,
        }),
      };

      if (existingPatient) {
        await transaction.patient.update({
          where: { id: existingPatient.id },
          data: profileData,
        });
        return;
      }

      await transaction.patient.create({
        data: {
          userId,
          ...profileData,
        },
      });
    });

    const updatedPatient = await getPatientForUser(userId);
    return serializePatientProfile(updatedPatient);
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That email address or contact number is already in use.",
        409,
      );
    }

    throw error;
  }
}
