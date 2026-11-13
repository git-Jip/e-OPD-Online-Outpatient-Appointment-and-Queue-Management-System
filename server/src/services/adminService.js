import { hash } from "bcryptjs";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { identityClient as clerkClient } from "../security/supabaseIdentity.js";
import { AppError } from "../common/utils/AppError.js";
import {
  supabaseAuthEnv as clerkEnv,
  env,
  isLegacyPasswordAuthEnabled,
} from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { isApplicationMfaAuthorizationEnabled } from "../middleware/auth.js";
import { writeAuditTrail } from "./auditService.js";
import { resetApplicationMfaFactor } from "./applicationMfaService.js";
import { restorePatient } from "./patientArchiveService.js";
import { patientMailboxArchiveType } from "./patientMailboxService.js";
import { copySharedPricesToDoctor } from "./doctorPriceRuleService.js";
import { resolveDoctorSpecialization, resolveDoctorSubSpecialization } from "./doctorSpecializationService.js";
import { employeeNumberInUseError, isEmployeeNumberUniqueError, reserveEmployeeNumber } from "./employeeNumberService.js";
import {
  requiredAdminPermissions,
} from "./roleService.js";

const userInclude = {
  role: true,
  patient: true,
  doctor: true,
  doctorSecretary: { include: { assignedDoctor: true } },
  opdStaff: true,
  administrator: true,
};

const clerkIdentityPrefix = "supabase:";

export function getLinkedClerkUserId(firebaseUid) {
  if (
    typeof firebaseUid !== "string" ||
    !firebaseUid.startsWith(clerkIdentityPrefix)
  ) {
    return null;
  }

  return firebaseUid.slice(clerkIdentityPrefix.length) || null;
}

function fullName(profile) {
  if (!profile) {
    return null;
  }

  return [
    profile.firstName,
    profile.middleName,
    profile.lastName,
    profile.suffix,
  ]
    .filter(Boolean)
    .join(" ");
}

function getRoleProfile(user) {
  if (user.role.code === "DOCTOR") {
    return user.doctor;
  }

  if (user.role.code === "DOCTOR_SECRETARY") {
    return user.doctorSecretary;
  }

  if (user.role.code === "OPD_STAFF") {
    return user.opdStaff;
  }

  if (user.role.code === "ADMIN") {
    return user.administrator;
  }

  return user.patient;
}

function serializeManagedUser(user) {
  const profile =
    getRoleProfile(user) ??
    user.patient ??
    user.doctor ??
    user.doctorSecretary ??
    user.opdStaff ??
    user.administrator;

  return {
    id: user.id,
    email: user.email,
    role: user.role.code,
    status: user.status,
    name: (user.role.code === "DOCTOR" ? formatDoctorName(profile) : fullName(profile)) || user.email,
    firstName: profile?.firstName ?? "",
    middleName: profile?.middleName ?? "",
    lastName: profile?.lastName ?? "",
    suffix: profile?.suffix ?? "",
    contactNumber: profile?.contactNumber ?? null,
    employeeNumber:
      user.doctorSecretary?.employeeNumber ??
      user.opdStaff?.employeeNumber ??
      user.administrator?.employeeNumber ??
      null,
    licenseNumber: user.doctor?.licenseNumber ?? null,
    specialization: user.doctor?.specialization ?? null,
    subSpecialization: user.doctor?.subSpecialization ?? null,
    roomNumber: user.doctor?.roomNumber ?? null,
    position:
      (user.doctorSecretary?.position === "Doctor Secretary" ? "Secretary" : user.doctorSecretary?.position) ??
      user.opdStaff?.position ??
      user.administrator?.position ??
      user.doctor?.specialization ??
      null,
    doctorProfileId: user.doctor?.id ?? null,
    assignedDoctor: user.doctorSecretary?.assignedDoctor
      ? {
          id: user.doctorSecretary.assignedDoctor.id,
          name: formatDoctorName(user.doctorSecretary.assignedDoctor),
          specialization: user.doctorSecretary.assignedDoctor.specialization,
          subSpecialization: user.doctorSecretary.assignedDoctor.subSpecialization ?? null,
        }
      : null,
    hasPatientProfile: Boolean(user.patient),
    hasDoctorProfile: Boolean(user.doctor),
    hasDoctorSecretaryProfile: Boolean(user.doctorSecretary),
    hasOPDStaffProfile: Boolean(user.opdStaff),
    hasAdministratorProfile: Boolean(user.administrator),
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    clerkLinked: Boolean(getLinkedClerkUserId(user.firebaseUid)),
  };
}

function profileCreateData(input) {
  const common = {
    firstName: input.firstName,
    middleName: input.middleName || null,
    lastName: input.lastName,
    suffix: input.suffix || null,
    contactNumber: input.contactNumber,
  };

  if (input.role === "DOCTOR") {
    return {
      doctor: {
        create: {
          ...common,
          licenseNumber: input.licenseNumber,
          specialization: input.specialization,
          subSpecialization: input.subSpecialization ?? null,
          roomNumber: input.roomNumber || null,
        },
      },
    };
  }

  if (input.role === "OPD_STAFF") {
    return {
      opdStaff: {
        create: {
          ...common,
          employeeNumber: input.employeeNumber,
          position: input.position || "OPD Staff",
        },
      },
    };
  }

  if (input.role === "DOCTOR_SECRETARY") {
    return {
      doctorSecretary: {
        create: {
          ...common,
          employeeNumber: input.employeeNumber,
          position: input.position || "Secretary",
          assignedDoctorId: input.assignedDoctorId,
        },
      },
    };
  }

  return {
    administrator: {
      create: {
        ...common,
        employeeNumber: input.employeeNumber,
        position: input.position || "System Administrator",
      },
    },
  };
}

function requireAssignmentField(input, field, message) {
  if (!input[field]) {
    throw new AppError(message, 400);
  }
}

export async function listManagedUsers(query) {
  const search = query.search?.trim();
  const where = {
      role: query.role ? { code: query.role } : undefined,
      status: query.status || undefined,
      OR: search
        ? [
            { email: { contains: search, mode: "insensitive" } },
            {
              patient: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              doctor: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              doctorSecretary: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              opdStaff: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              administrator: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
          ]
        : undefined,
    };
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 10;
  const [users, total] = await Promise.all([
    prisma.user.findMany({
    where,
    include: userInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(query.page ? { skip: (page - 1) * pageSize, take: pageSize } : { take: 500 }),
    }),
    query.page ? prisma.user.count({ where }) : Promise.resolve(0),
  ]);

  const serialized = users.map(serializeManagedUser);
  return query.page
    ? { users: serialized, pageInfo: { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) } }
    : serialized;
}

export async function resolveRecoveryVerifier(database, actorUserId, userId, verifierEmail) {
  if (typeof verifierEmail !== "string" || !verifierEmail.trim()) {
    throw new AppError("Name the staff member who verified identity offline.", 409);
  }
  const verifier = await database.user.findUnique({
    where: { email: verifierEmail.trim().toLowerCase() },
    select: { id: true, status: true, deletedAt: true,
      role: { select: { code: true, isActive: true } } },
  });
  if (!verifier || verifier.id === actorUserId || verifier.id === userId ||
      verifier.status !== "ACTIVE" || verifier.deletedAt ||
      !verifier.role?.isActive || verifier.role.code === "PATIENT") {
    throw new AppError("Choose a different active staff verifier.", 409);
  }
  return { verifierUserId: verifier.id, verifierRole: verifier.role.code };
}

export async function recoverApplicationManagedUserMfa(actor, userId, clerkUserId, reason, verifierEmail, {
  clerk = clerkClient,
  database = prisma,
  audit = writeAuditTrail,
  resetFactor = resetApplicationMfaFactor,
} = {}) {
  if (!actor?.actorUserId || actor.actorUserId === userId ||
      !clerkUserId || typeof reason !== "string" || !reason.trim()) {
    throw new AppError("Authenticator recovery context is invalid.", 409);
  }
  const verifier = await resolveRecoveryVerifier(
    database, actor.actorUserId, userId, verifierEmail,
  );
  const activeSessionIds = new Set();
  const pageSize = 500;
  for (let offset = 0; offset < 10_000; offset += pageSize) {
    const page = await clerk.sessions.getSessionList({
      userId: clerkUserId, status: "active", limit: pageSize, offset,
    });
    for (const session of page.data) activeSessionIds.add(session.id);
    if (page.data.length < pageSize || offset + pageSize >= page.totalCount) break;
    if (offset + pageSize >= 10_000) {
      throw new AppError("Too many active sessions to reset safely.", 503);
    }
  }

  let revokedSessionCount = 0;
  let failedSessionCount = 0;
  const auditPartialRecovery = async (failureStage) => audit({
    ...actor,
    action: "USER_MFA_RECOVERY_PARTIAL",
    outcome: "FAILED",
    entityType: "USER",
    entityId: userId,
    newValues: {
      identityVerificationReason: reason,
      ...verifier,
      revokedSessionCount,
      failedSessionCount,
      failureStage,
    },
  });
  const ids = [...activeSessionIds];
  for (let offset = 0; offset < ids.length; offset += 10) {
    const results = await Promise.allSettled(ids.slice(offset, offset + 10)
      .map((id) => Promise.resolve().then(() => clerk.sessions.revokeSession(id))));
    revokedSessionCount += results.filter((result) => result.status === "fulfilled").length;
    failedSessionCount += results.filter((result) => result.status === "rejected").length;
  }
  if (failedSessionCount === 0) {
    let remaining;
    try {
      remaining = await clerk.sessions.getSessionList({
        userId: clerkUserId, status: "active", limit: 1, offset: 0,
      });
    } catch {
      await auditPartialRecovery("FINAL_SESSION_CHECK");
      throw new AppError(
        "Active sessions could not be verified. The authenticator remains active; retry recovery.",
        502,
      );
    }
    if (remaining.data.length > 0) {
      failedSessionCount = Number.isSafeInteger(remaining.totalCount)
        ? Math.max(1, remaining.totalCount) : 1;
    }
  }
  if (failedSessionCount > 0) {
    await auditPartialRecovery("SESSION_REVOCATION");
    throw new AppError(
      "Some sessions could not be revoked. The authenticator remains active; retry recovery.",
      502,
    );
  }

  try {
    await resetFactor({ userId, actor, reason, revokedSessionCount,
      verifierUserId: verifier.verifierUserId }, database);
  } catch {
    await auditPartialRecovery("LOCAL_RESET");
    throw new AppError(
      "The authenticator could not be reset after session revocation. Retry recovery.",
      503,
    );
  }
  return { userId, revokedSessionCount };
}

export async function recoverManagedUserMfa(actor, userId, reason, verifierEmail, {
  clerk = clerkClient,
  database = prisma,
  audit = writeAuditTrail,
  resetFactor = resetApplicationMfaFactor,
  clerkConfigured = clerkEnv.isAdminConfigured,
  applicationMfaEnabled = isApplicationMfaAuthorizationEnabled,
} = {}) {
  if (actor.actorUserId === userId) {
    throw new AppError("You cannot reset your own MFA methods.", 409);
  }

  if (applicationMfaEnabled() && !verifierEmail) {
    throw new AppError("Name the staff member who verified identity offline.", 409);
  }

  if (!clerkConfigured) {
    throw new AppError("Supabase authentication is not configured.", 503);
  }

  const user = await database.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      firebaseUid: true,
      status: true,
      role: { select: { code: true, isActive: true } },
    },
  });

  if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
    throw new AppError("The target account is unavailable.", 409);
  }
  if (user.role.code === "PATIENT") {
    throw new AppError("Authenticator recovery is available only for hospital personnel.", 409);
  }

  const clerkUserId = getLinkedClerkUserId(user.firebaseUid);
  if (!clerkUserId) {
    throw new AppError("The target account is not linked to Supabase.", 409);
  }

  if (applicationMfaEnabled()) {
    return recoverApplicationManagedUserMfa(
      actor, userId, clerkUserId, reason, verifierEmail,
      { clerk, database, audit, resetFactor },
    );
  }

  const verifier = verifierEmail
    ? await resolveRecoveryVerifier(database, actor.actorUserId, userId, verifierEmail)
    : null;

  const sessionPage = await clerk.sessions.getSessionList({
    userId: clerkUserId,
    status: "active",
    limit: 500,
  });

  await clerk.users.disableUserMFA(clerkUserId);

  const revocationResults = await Promise.allSettled(
    sessionPage.data.map((session) =>
      clerk.sessions.revokeSession(session.id),
    ),
  );
  const revokedSessionCount = revocationResults.filter(
    (result) => result.status === "fulfilled",
  ).length;
  const failedSessionCount = revocationResults.length - revokedSessionCount;

  await database.userSession.deleteMany({ where: { userId } });

  await audit({
    ...actor,
    action:
      failedSessionCount === 0
        ? "USER_MFA_RECOVERY_COMPLETED"
        : "USER_MFA_RECOVERY_PARTIAL",
    outcome: failedSessionCount === 0 ? "SUCCESS" : "FAILED",
    entityType: "USER",
    entityId: userId,
    newValues: {
      identityVerificationReason: reason,
      ...(verifier ?? {}),
      revokedSessionCount,
      failedSessionCount,
    },
  });

  if (failedSessionCount > 0) {
    throw new AppError(
      "MFA was reset, but one or more active sessions could not be revoked. Review the audit trail and revoke them in Supabase.",
      502,
    );
  }

  return { userId, revokedSessionCount };
}

export async function createManagedUser(
  actor,
  input,
  clientOrigin = env.CLIENT_URL,
) {
  const useLegacyPassword = isLegacyPasswordAuthEnabled();

  if (useLegacyPassword && !input.password) {
    throw new AppError("A temporary password is required in test mode.", 400);
  }

  if (!useLegacyPassword && !clerkEnv.isAdminConfigured) {
    throw new AppError(
      "Supabase Auth must be configured before personnel accounts can be created.",
      503,
    );
  }

  const role = await prisma.role.findUnique({
    where: { code: input.role },
  });

  if (!role?.isActive) {
    throw new AppError("The selected role is not available.", 409);
  }

  if (input.role === "DOCTOR_SECRETARY") {
    const doctor = await prisma.doctor.findFirst({
      where: {
        id: input.assignedDoctorId,
        user: { status: "ACTIVE" },
      },
      select: { id: true },
    });

    if (!doctor) {
      throw new AppError("Select an active doctor for this secretary.", 400);
    }
  }

  const passwordHash = useLegacyPassword ? await hash(input.password, 12) : null;
  let user;

  try {
    const createdUser = await prisma.$transaction(async (transaction) => {
      let managedInput;
      if (input.role === "DOCTOR") {
        const specialization = await resolveDoctorSpecialization(input.specialization, null, transaction);
        const subSpecialization = await resolveDoctorSubSpecialization(specialization, input.subSpecialization, null, transaction);
        managedInput = { ...input, specialization, subSpecialization };
      } else {
        managedInput = { ...input, employeeNumber: await reserveEmployeeNumber(transaction, input.employeeNumber) };
      }
      const created = await transaction.user.create({
        data: {
          email: input.email,
          passwordHash,
          personnelPasswordSetupRequired: !useLegacyPassword,
          roleId: role.id,
          termsAcceptedAt: new Date(),
          termsVersion: "1.0",
          ...profileCreateData(managedInput),
        },
        include: { doctor: { select: { id: true } } },
      });
      if (created.doctor) {
        await copySharedPricesToDoctor(transaction, created.doctor.id);
      }
      return created;
    });
    user = await prisma.user.findUniqueOrThrow({
      where: { id: createdUser.id },
      include: userInclude,
    });
  } catch (error) {
    if (isEmployeeNumberUniqueError(error)) throw employeeNumberInUseError();
    if (error.code === "P2002") {
      throw new AppError(
        "The email, contact number, employee number, or license number is already in use.",
        409,
      );
    }
    throw error;
  }

  let invitationSent = false;
  if (!useLegacyPassword) {
    try {
      const clerkUsers = await clerkClient.users.getUserList({
        emailAddress: [input.email],
        limit: 2,
      });
      const existingClerkUser = clerkUsers.data.find((candidate) =>
        candidate.emailAddresses.some(
          (address) =>
            address.emailAddress.trim().toLowerCase() === input.email,
        ),
      );

      if (existingClerkUser) {
        const verifiedEmail = existingClerkUser.emailAddresses.find(
          (address) =>
            address.emailAddress.trim().toLowerCase() === input.email &&
            address.verification?.status === "verified",
        );
        if (!verifiedEmail) {
          throw new AppError(
            "This email already exists in Supabase but is not verified. Ask the user to verify it before creating the personnel account.",
            409,
          );
        }

        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            firebaseUid: `${clerkIdentityPrefix}${existingClerkUser.id}`,
            emailVerifiedAt: new Date(),
            personnelPasswordSetupRequired: false,
          },
          include: userInclude,
        });
      } else {
        const invitedUser = await clerkClient.invitations.createInvitation({
          emailAddress: input.email,
          notify: true,
          /* Built from the request, not CLIENT_URL: this link is emailed and
             has to still work days later. CLIENT_URL is a snapshot the tunnel
             script rewrites, so an invitation sent while it held a tunnel
             hostname pointed at a host that stopped resolving the moment that
             tunnel went down. */
          redirectUrl: new URL(
            "/auth/complete?mode=personnel-invitation",
            clientOrigin || env.CLIENT_URL,
          ).toString(),
          publicMetadata: { eopdRole: input.role },
        });
        user = await prisma.user.update({
          where: { id: user.id },
          data: { firebaseUid: `${clerkIdentityPrefix}${invitedUser.id}` },
          include: userInclude,
        });
        invitationSent = true;
      }
    } catch (error) {
      await prisma.user.delete({ where: { id: user.id } }).catch(() => {});

      if (error instanceof AppError) {
        throw error;
      }

      throw new AppError(
        "Supabase could not create or link this personnel account. No local account was kept.",
        502,
      );
    }
  }

  const serialized = {
    ...serializeManagedUser(user),
    invitationSent,
  };
  await writeAuditTrail({
    ...actor,
    action: "USER_CREATED",
    entityType: "USER",
    entityId: user.id,
    newValues: serialized,
  });

  return serialized;
}

export async function updateManagedUserStatus(actor, userId, status) {
  if (actor.actorUserId === userId) {
    throw new AppError("You cannot change your own account status.", 409);
  }

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    include: userInclude,
  });

  if (!existing) {
    throw new AppError("User account not found.", 404);
  }
  if (existing.status === "ARCHIVED") {
    throw new AppError("An archived account cannot be changed here.", 409);
  }

  if (
    existing.role.code === "ADMIN" &&
    existing.status === "ACTIVE" &&
    status !== "ACTIVE"
  ) {
    const activeAdministrators = await prisma.user.count({
      where: {
        role: { code: "ADMIN" },
        status: "ACTIVE",
        deletedAt: null,
      },
    });

    if (activeAdministrators <= 1) {
      throw new AppError(
        "At least one administrator account must remain active.",
        409,
      );
    }
  }

  if (existing.status !== status) {
    await prisma.user.update({
      where: { id: userId },
      data: { status },
    });
    if (status !== "ACTIVE") {
      await prisma.userSession.deleteMany({ where: { userId } });
    }
  }

  const updated = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: userInclude,
  });

  if (existing.status !== status) {
    await writeAuditTrail({
      ...actor,
      action: "USER_STATUS_CHANGED",
      entityType: "USER",
      entityId: userId,
      oldValues: { status: existing.status },
      newValues: { status },
    });
  }

  return serializeManagedUser(updated);
}

export async function assignManagedUserRole(actor, userId, input) {
  if (actor.actorUserId === userId) {
    throw new AppError("You cannot change your own role.", 409);
  }

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    include: userInclude,
  });

  if (!existing) {
    throw new AppError("User account not found.", 404);
  }

  if (existing.status === "ARCHIVED") {
    throw new AppError("An archived account cannot be assigned a role.", 409);
  }

  const role = await prisma.role.findUnique({
    where: { code: input.role },
  });

  if (!role?.isActive) {
    throw new AppError("The selected role is not available.", 409);
  }

  const oldRole = existing.role.code;
  const commonProfileData = {
    firstName: input.firstName,
    middleName: input.middleName || null,
    lastName: input.lastName,
    suffix: input.suffix || null,
    contactNumber: input.contactNumber,
  };
  const profileCreated = {
    doctor: false,
    doctorSecretary: false,
    opdStaff: false,
  };

  try {
    await prisma.$transaction(async (transaction) => {
      const existingPersonnelProfile = input.role === "DOCTOR_SECRETARY" ? existing.doctorSecretary
        : input.role === "OPD_STAFF" ? existing.opdStaff : null;
      const employeeNumber = input.role === "DOCTOR" ? undefined
        : await reserveEmployeeNumber(transaction, existingPersonnelProfile?.employeeNumber ?? input.employeeNumber, userId);
      const specialization = input.role === "DOCTOR"
        ? (input.specialization
          ? await resolveDoctorSpecialization(input.specialization, existing.doctor?.specialization, transaction)
          : existing.doctor?.specialization)
        : input.specialization;
      const subSpecialization = input.role === "DOCTOR"
        ? await resolveDoctorSubSpecialization(specialization, input.subSpecialization, existing.doctor, transaction)
        : undefined;
      await transaction.user.update({
        where: { id: userId },
        data: { roleId: role.id },
      });

      if (input.role === "DOCTOR" && !existing.doctor) {
        requireAssignmentField(input, "firstName", "A first name is required.");
        requireAssignmentField(input, "lastName", "A last name is required.");
        requireAssignmentField(
          input,
          "contactNumber",
          "A contact number is required.",
        );
        requireAssignmentField(
          input,
          "licenseNumber",
          "A doctor license number is required.",
        );
        requireAssignmentField(
          input,
          "specialization",
          "A doctor specialization is required.",
        );
        const doctor = await transaction.doctor.create({
          data: {
            userId,
            ...commonProfileData,
            licenseNumber: input.licenseNumber,
            specialization,
            subSpecialization,
            roomNumber: input.roomNumber || null,
          },
        });
        await copySharedPricesToDoctor(transaction, doctor.id);
        profileCreated.doctor = true;
      }

      if (input.role === "DOCTOR" && existing.doctor && (input.specialization || input.subSpecialization !== undefined)) {
        await transaction.doctor.update({
          where: { id: existing.doctor.id },
          data: { specialization, subSpecialization },
        });
      }

      if (input.role === "OPD_STAFF" && !existing.opdStaff) {
        requireAssignmentField(input, "firstName", "A first name is required.");
        requireAssignmentField(input, "lastName", "A last name is required.");
        requireAssignmentField(
          input,
          "contactNumber",
          "A contact number is required.",
        );
        requireAssignmentField(
          input,
          "employeeNumber",
          "An employee number is required.",
        );
        await transaction.oPDStaff.create({
          data: {
            userId,
            ...commonProfileData,
            employeeNumber,
            position: input.position || "OPD Staff",
          },
        });
        profileCreated.opdStaff = true;
      }

      if (input.role === "DOCTOR_SECRETARY" &&
          (!existing.doctorSecretary || input.assignedDoctorId !== undefined)) {
        if (!existing.doctorSecretary) {
          requireAssignmentField(input, "firstName", "A first name is required.");
          requireAssignmentField(input, "lastName", "A last name is required.");
          requireAssignmentField(
            input,
            "contactNumber",
            "A contact number is required.",
          );
          requireAssignmentField(
            input,
            "employeeNumber",
            "An employee number is required.",
          );
        }
        requireAssignmentField(
          input,
          "assignedDoctorId",
          "Select the doctor this secretary supports.",
        );

        const doctor = await transaction.doctor.findFirst({
          where: {
            id: input.assignedDoctorId,
            user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } },
          },
          select: { id: true },
        });

        if (!doctor) {
          throw new AppError("Select an active doctor for this secretary.", 400);
        }

        if (existing.doctorSecretary) {
          await transaction.doctorSecretary.update({
            where: { id: existing.doctorSecretary.id },
            data: { assignedDoctorId: doctor.id },
          });
        } else {
          await transaction.doctorSecretary.create({
            data: {
              userId,
              ...commonProfileData,
              employeeNumber,
              position: input.position || "Secretary",
              assignedDoctorId: doctor.id,
            },
          });
          profileCreated.doctorSecretary = true;
        }
      }
    });
  } catch (error) {
    if (isEmployeeNumberUniqueError(error)) throw employeeNumberInUseError();
    if (error.code === "P2002") {
      throw new AppError(
        "The contact number, employee number, or license number is already in use.",
        409,
      );
    }
    throw error;
  }

  const updated = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: userInclude,
  });
  const serialized = serializeManagedUser(updated);

  await writeAuditTrail({
    ...actor,
    action: "USER_ROLE_ASSIGNED",
    entityType: "USER",
    entityId: userId,
    oldValues: {
      role: oldRole,
      assignedDoctorId: existing.doctorSecretary?.assignedDoctorId ?? null,
      specialization: existing.doctor?.specialization ?? null,
      subSpecialization: existing.doctor?.subSpecialization ?? null,
    },
    newValues: {
      role: input.role,
      assignedDoctorId: serialized.assignedDoctor?.id ?? null,
      specialization: serialized.specialization,
      subSpecialization: serialized.subSpecialization,
      doctorProfileCreated: profileCreated.doctor,
      doctorSecretaryProfileCreated: profileCreated.doctorSecretary,
      opdStaffProfileCreated: profileCreated.opdStaff,
    },
  });

  return serialized;
}

export async function getAccessMatrix() {
  const roles = await prisma.role.findMany({
    where: { isActive: true },
    include: {
      permissions: {
        include: { permission: true },
      },
    },
    orderBy: { name: "asc" },
  });
  const permissions = await prisma.permission.findMany({
    orderBy: { name: "asc" },
  });

  return {
    permissions: permissions.map((permission) => ({
      code: permission.code,
      name: permission.name,
      description: permission.description,
    })),
    roles: roles.map((role) => ({
      code: role.code,
      name: role.name,
      permissionCodes: role.permissions
        .map((entry) => entry.permission.code)
        .sort(),
    })),
    requiredAdminPermissions,
  };
}

export async function updateRoleAccess(actor, roleCode, permissionCodes) {
  const role = await prisma.role.findUnique({
    where: { code: roleCode },
    include: {
      permissions: {
        include: { permission: true },
      },
    },
  });
  if (!role) {
    throw new AppError("Role not found.", 404);
  }

  const requested = new Set(permissionCodes);
  if (roleCode !== "DOCTOR_SECRETARY" && requested.has("MANAGE_PRICE_RULES")) {
    throw new AppError("Only Secretaries may manage assigned-doctor prices.", 400);
  }
  if (roleCode === "DOCTOR_SECRETARY") requested.add("MANAGE_PRICE_RULES");
  if (roleCode === "ADMIN") {
    for (const code of requiredAdminPermissions) {
      requested.add(code);
    }
  }

  const permissions = await prisma.permission.findMany({
    where: { code: { in: [...requested] } },
  });
  if (permissions.length !== requested.size) {
    throw new AppError("One or more privileges are invalid.", 400);
  }

  const oldCodes = role.permissions
    .map((entry) => entry.permission.code)
    .sort();
  await prisma.$transaction(async (transaction) => {
    await transaction.rolePermission.deleteMany({
      where: { roleId: role.id },
    });
    if (permissions.length > 0) {
      await transaction.rolePermission.createMany({
        data: permissions.map((permission) => ({
          roleId: role.id,
          permissionId: permission.id,
          grantedById: actor.actorUserId,
        })),
      });
    }
  });

  const newCodes = permissions.map((permission) => permission.code).sort();
  await writeAuditTrail({
    ...actor,
    action: "ROLE_PERMISSIONS_UPDATED",
    entityType: "ROLE",
    entityId: role.id,
    oldValues: { permissionCodes: oldCodes },
    newValues: { permissionCodes: newCodes },
  });

  return newCodes;
}

/* Group each indexed column in the database so filter options do not require
   loading the entire audit trail into the application. */
export async function listAuditTrailFilters() {
  const [actions, entityTypes] = await Promise.all([
    prisma.auditTrail.groupBy({
      by: ["action"],
      where: { action: { not: "API_HEARTBEAT" } },
      orderBy: { action: "asc" },
    }),
    prisma.auditTrail.groupBy({
      by: ["entityType"],
      where: { action: { not: "API_HEARTBEAT" } },
      orderBy: { entityType: "asc" },
    }),
  ]);

  return {
    actions: actions.map((entry) => entry.action).filter(Boolean),
    entityTypes: entityTypes.map((entry) => entry.entityType).filter(Boolean),
  };
}

export async function listAuditTrails(query) {
  const logs = await prisma.auditTrail.findMany({
    where: {
      action: query.action
        ? query.exact === "true"
          ? query.action
          : { contains: query.action, mode: "insensitive" }
        : { not: "API_HEARTBEAT" },
      entityType: query.entityType
        ? query.exact === "true"
          ? query.entityType
          : { contains: query.entityType, mode: "insensitive" }
        : undefined,
    },
    include: {
      actor: { include: userInclude },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit,
  });

  return logs.map((log) => ({
    id: log.id,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId,
    oldValues: log.oldValues,
    newValues: log.newValues,
    ipAddress: log.ipAddress,
    actor: log.actor
      ? {
          id: log.actor.id,
          email: log.actor.email,
          name: serializeManagedUser(log.actor).name,
        }
      : null,
    createdAt: log.createdAt.toISOString(),
  }));
}

export async function archiveUser(actor, userId, reason) {
  if (actor.actorUserId === userId) {
    throw new AppError("You cannot archive your own account.", 409);
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: userInclude,
  });
  if (!user) {
    throw new AppError("User account not found.", 404);
  }
  if (user.status === "ARCHIVED") {
    throw new AppError("This user is already archived.", 409);
  }

  if (user.role.code === "ADMIN" && user.status === "ACTIVE") {
    const activeAdministrators = await prisma.user.count({
      where: {
        role: { code: "ADMIN" },
        status: "ACTIVE",
        deletedAt: null,
      },
    });
    if (activeAdministrators <= 1) {
      throw new AppError(
        "At least one administrator account must remain active.",
        409,
      );
    }
  }

  const snapshot = serializeManagedUser(user);
  const archive = await prisma.$transaction(async (transaction) => {
    await transaction.user.update({
      where: { id: userId },
      data: {
        status: "ARCHIVED",
        deletedAt: new Date(),
      },
    });
    await transaction.userSession.deleteMany({ where: { userId } });
    const savedArchive = await transaction.archive.upsert({
      where: {
        entityType_entityId: {
          entityType: "USER",
          entityId: userId,
        },
      },
      update: {
        snapshot,
        reason,
        archivedById: actor.actorUserId,
        archivedAt: new Date(),
        restoredById: null,
        restoredAt: null,
      },
      create: {
        entityType: "USER",
        entityId: userId,
        snapshot,
        reason,
        archivedById: actor.actorUserId,
      },
    });
    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "USER_ARCHIVED",
      entityType: "USER",
      entityId: userId,
      oldValues: { status: user.status },
      newValues: { status: "ARCHIVED", reason },
    });
    return savedArchive;
  });

  return {
    id: archive.id,
    user: snapshot,
  };
}

export async function listArchives({ cursor, limit = 50 } = {}) {
  // Include archived hospital entities. Private mailbox visibility markers
  // do not belong in the administrative restoration worklist.
  if (cursor && !await prisma.archive.findUnique({
    where: { id: cursor }, select: { id: true },
  })) {
    throw new AppError("Archive page cursor is invalid.", 400);
  }
  const rows = await prisma.archive.findMany({
    // Mailbox removals are private visibility preferences, not archived
    // hospital entities offered for administrative restoration.
    where: { entityType: { not: patientMailboxArchiveType } },
    include: {
      archivedBy: { include: userInclude },
      restoredBy: { include: userInclude },
    },
    orderBy: [{ archivedAt: "desc" }, { id: "desc" }],
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take: limit + 1,
  });

  const hasNext = rows.length > limit;
  const archives = rows.slice(0, limit).map((archive) => ({
    id: archive.id,
    entityType: archive.entityType,
    entityId: archive.entityId,
    snapshot: archive.snapshot,
    reason: archive.reason,
    archivedAt: archive.archivedAt.toISOString(),
    restoredAt: archive.restoredAt?.toISOString() ?? null,
    archivedBy: serializeManagedUser(archive.archivedBy).name,
    restoredBy: archive.restoredBy
      ? serializeManagedUser(archive.restoredBy).name
      : null,
  }));
  return {
    archives,
    nextCursor: hasNext ? archives.at(-1).id : null,
  };
}

export async function restoreArchive(actor, archiveId) {
  const archive = await prisma.archive.findUnique({
    where: { id: archiveId },
  });
  if (!archive) {
    throw new AppError("Archive not found.", 404);
  }
  if (archive.restoredAt) {
    throw new AppError("This archive has already been restored.", 409);
  }

  /* The Archives page lists every entity type, so it has to be able to
     restore every entity type it shows. A patient archive is a directory
     visibility state, not an account state, so it is handed back to the
     service that owns it rather than restored through User.status here. */
  if (archive.entityType === "PATIENT") {
    await restorePatient(actor, archive.entityId);
    return { status: "RESTORED" };
  }

  if (archive.entityType !== "USER") {
    throw new AppError("This archive cannot be restored.", 409);
  }

  const originalStatus = ["ACTIVE", "INACTIVE", "SUSPENDED"].includes(
    archive.snapshot?.status,
  )
    ? archive.snapshot.status
    : "ACTIVE";

  await prisma.$transaction(async (transaction) => {
    await transaction.user.update({
      where: { id: archive.entityId },
      data: {
        status: originalStatus,
        deletedAt: null,
      },
    });
    await transaction.archive.update({
      where: { id: archiveId },
      data: {
        restoredById: actor.actorUserId,
        restoredAt: new Date(),
      },
    });
    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "USER_RESTORED",
      entityType: "USER",
      entityId: archive.entityId,
      oldValues: { status: "ARCHIVED" },
      newValues: { status: originalStatus },
    });
  });

  return { status: originalStatus };
}
