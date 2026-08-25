import { hash } from "bcryptjs";
import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { writeAuditTrail } from "./auditService.js";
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
    name: fullName(profile) ?? user.email,
    contactNumber: profile?.contactNumber ?? null,
    employeeNumber:
      user.doctorSecretary?.employeeNumber ??
      user.opdStaff?.employeeNumber ??
      user.administrator?.employeeNumber ??
      null,
    licenseNumber: user.doctor?.licenseNumber ?? null,
    bookingMode: user.doctor?.bookingMode ?? null,
    position:
      user.doctorSecretary?.position ??
      user.opdStaff?.position ??
      user.administrator?.position ??
      user.doctor?.specialization ??
      null,
    doctorProfileId: user.doctor?.id ?? null,
    assignedDoctor: user.doctorSecretary?.assignedDoctor
      ? {
          id: user.doctorSecretary.assignedDoctor.id,
          name: fullName(user.doctorSecretary.assignedDoctor),
          specialization: user.doctorSecretary.assignedDoctor.specialization,
        }
      : null,
    hasPatientProfile: Boolean(user.patient),
    hasDoctorProfile: Boolean(user.doctor),
    hasDoctorSecretaryProfile: Boolean(user.doctorSecretary),
    hasOPDStaffProfile: Boolean(user.opdStaff),
    hasAdministratorProfile: Boolean(user.administrator),
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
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
          department: input.department || "Outpatient Department",
          roomNumber: input.roomNumber || null,
          bookingMode: input.bookingMode || "BY_SCHEDULE",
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
          position: input.position || "Doctor Secretary",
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

function serializeServicePriceRule(rule) {
  return {
    id: rule.id,
    code: rule.code,
    name: rule.name,
    description: rule.description ?? "",
    amount: Number(rule.amount),
    isActive: rule.isActive,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}

export async function listManagedUsers(query) {
  const search = query.search?.trim();
  const users = await prisma.user.findMany({
    where: {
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
    },
    include: userInclude,
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  return users.map(serializeManagedUser);
}

export async function createManagedUser(actor, input) {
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

  const passwordHash = await hash(input.password, 12);
  let user;

  try {
    const createdUser = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        roleId: role.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        ...profileCreateData(input),
      },
    });
    user = await prisma.user.findUniqueOrThrow({
      where: { id: createdUser.id },
      include: userInclude,
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "The email, contact number, employee number, or license number is already in use.",
        409,
      );
    }
    throw error;
  }

  const serialized = serializeManagedUser(user);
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
        await transaction.doctor.create({
          data: {
            userId,
            ...commonProfileData,
            licenseNumber: input.licenseNumber,
            specialization: input.specialization,
            department: input.department || "Outpatient Department",
            roomNumber: input.roomNumber || null,
            bookingMode: input.bookingMode || "BY_SCHEDULE",
          },
        });
        profileCreated.doctor = true;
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
            employeeNumber: input.employeeNumber,
            position: input.position || "OPD Staff",
          },
        });
        profileCreated.opdStaff = true;
      }

      if (input.role === "DOCTOR_SECRETARY" && !existing.doctorSecretary) {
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
        requireAssignmentField(
          input,
          "assignedDoctorId",
          "Select the doctor this secretary supports.",
        );

        const doctor = await transaction.doctor.findFirst({
          where: {
            id: input.assignedDoctorId,
            user: { status: "ACTIVE" },
          },
          select: { id: true },
        });

        if (!doctor) {
          throw new AppError("Select an active doctor for this secretary.", 400);
        }

        await transaction.doctorSecretary.create({
          data: {
            userId,
            ...commonProfileData,
            employeeNumber: input.employeeNumber,
            position: input.position || "Doctor Secretary",
            assignedDoctorId: input.assignedDoctorId,
          },
        });
        profileCreated.doctorSecretary = true;
      }
    });
  } catch (error) {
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
    oldValues: { role: oldRole },
    newValues: {
      role: input.role,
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

export async function listServicePriceRules() {
  const rules = await prisma.servicePriceRule.findMany({
    orderBy: [
      { isActive: "desc" },
      { name: "asc" },
    ],
    take: 300,
  });

  return rules.map(serializeServicePriceRule);
}

export async function createServicePriceRule(actor, input) {
  let rule;

  try {
    rule = await prisma.servicePriceRule.create({
      data: {
        code: input.code,
        name: input.name,
        description: input.description || null,
        amount: input.amount,
        isActive: input.isActive,
        createdById: actor.actorUserId,
        updatedById: actor.actorUserId,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("That service price code is already in use.", 409);
    }
    throw error;
  }

  const serialized = serializeServicePriceRule(rule);
  await writeAuditTrail({
    ...actor,
    action: "SERVICE_PRICE_RULE_CREATED",
    entityType: "SERVICE_PRICE_RULE",
    entityId: rule.id,
    newValues: serialized,
  });

  return serialized;
}

export async function updateServicePriceRule(actor, ruleId, input) {
  const existing = await prisma.servicePriceRule.findUnique({
    where: { id: ruleId },
  });

  if (!existing) {
    throw new AppError("Service price rule not found.", 404);
  }

  const data = {
    updatedById: actor.actorUserId,
  };

  for (const field of ["code", "name", "amount", "isActive"]) {
    if (input[field] !== undefined) {
      data[field] = input[field];
    }
  }

  if (input.description !== undefined) {
    data.description = input.description || null;
  }
  let updated;
  try {
    updated = await prisma.servicePriceRule.update({
      where: { id: ruleId },
      data,
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("That service price code is already in use.", 409);
    }
    throw error;
  }

  const serialized = serializeServicePriceRule(updated);
  await writeAuditTrail({
    ...actor,
    action: "SERVICE_PRICE_RULE_UPDATED",
    entityType: "SERVICE_PRICE_RULE",
    entityId: ruleId,
    oldValues: serializeServicePriceRule(existing),
    newValues: serialized,
  });

  return serialized;
}

export async function listAuditTrails(query) {
  const logs = await prisma.auditTrail.findMany({
    where: {
      action: query.action
        ? { contains: query.action, mode: "insensitive" }
        : undefined,
      entityType: query.entityType
        ? { contains: query.entityType, mode: "insensitive" }
        : undefined,
    },
    include: {
      actor: { include: userInclude },
    },
    orderBy: { createdAt: "desc" },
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
    return transaction.archive.upsert({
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
  });

  await writeAuditTrail({
    ...actor,
    action: "USER_ARCHIVED",
    entityType: "USER",
    entityId: userId,
    oldValues: { status: user.status },
    newValues: { status: "ARCHIVED", reason },
  });

  return {
    id: archive.id,
    user: snapshot,
  };
}

export async function listArchives() {
  const archives = await prisma.archive.findMany({
    where: { entityType: "USER" },
    include: {
      archivedBy: { include: userInclude },
      restoredBy: { include: userInclude },
    },
    orderBy: { archivedAt: "desc" },
    take: 200,
  });

  return archives.map((archive) => ({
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
}

export async function restoreArchive(actor, archiveId) {
  const archive = await prisma.archive.findUnique({
    where: { id: archiveId },
  });
  if (!archive || archive.entityType !== "USER") {
    throw new AppError("User archive not found.", 404);
  }
  if (archive.restoredAt) {
    throw new AppError("This archive has already been restored.", 409);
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
  });

  await writeAuditTrail({
    ...actor,
    action: "USER_RESTORED",
    entityType: "USER",
    entityId: archive.entityId,
    oldValues: { status: "ARCHIVED" },
    newValues: { status: originalStatus },
  });

  return { status: originalStatus };
}
