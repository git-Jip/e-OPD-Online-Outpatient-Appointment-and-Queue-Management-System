import { identityClient } from "../src/security/supabaseIdentity.js";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { ZodError } from "zod";
import { createManagedUserSchema } from "../src/common/validators/adminSchemas.js";
import { supabaseAuthEnv, env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.js";
import { ensureSystemRoles } from "../src/services/roleService.js";
import { employeeNumberInUseError, isEmployeeNumberUniqueError, reserveEmployeeNumber } from "../src/services/employeeNumberService.js";

const prompt = createInterface({ input, output });

async function ask(label) {
  return (await prompt.question(label)).trim();
}

try {
  if (!supabaseAuthEnv.isAdminConfigured) {
    throw new Error(
      "Configure Supabase Auth before creating the first administrator account.",
    );
  }

  console.log("Create the first e-OPD administrator account.");

  const details = createManagedUserSchema.parse({
    role: "ADMIN",
    firstName: await ask("First name: "),
    middleName: await ask("Middle name (optional): "),
    lastName: await ask("Last name: "),
    suffix: await ask("Suffix (optional): "),
    contactNumber: await ask("Contact number: "),
    employeeNumber: await ask("Employee number: "),
    position:
      (await ask("Position (press Enter for System Administrator): ")) ||
      "System Administrator",
    email: await ask("Email address: "),
    password: "",
    licenseNumber: "",
    specialization: "",
    roomNumber: "",
  });

  await ensureSystemRoles();
  const role = await prisma.role.findUniqueOrThrow({
    where: { code: "ADMIN" },
  });
  let user = await prisma.$transaction(async (transaction) => {
    const employeeNumber = await reserveEmployeeNumber(transaction, details.employeeNumber);
    return transaction.user.create({
      data: {
        email: details.email,
        passwordHash: null,
        roleId: role.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        administrator: {
          create: {
            employeeNumber,
            firstName: details.firstName,
            middleName: details.middleName || null,
            lastName: details.lastName,
            suffix: details.suffix || null,
            contactNumber: details.contactNumber,
            position: details.position,
          },
        },
      },
    });
  });

  let invitationSent = false;
  try {
    const authUsers = await identityClient.users.getUserList({
      emailAddress: [details.email],
      limit: 2,
    });
    const existing = authUsers.data.find((candidate) =>
      candidate.emailAddresses.some(
        (address) =>
          address.emailAddress.trim().toLowerCase() === details.email,
      ),
    );

    if (existing) {
      const verified = existing.emailAddresses.some(
        (address) =>
          address.emailAddress.trim().toLowerCase() === details.email &&
          address.verification?.status === "verified",
      );
      if (!verified) {
        throw new Error(
          "This email exists in Supabase but is not verified. Verify it first.",
        );
      }

      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          firebaseUid: `supabase:${existing.id}`,
          emailVerifiedAt: new Date(),
        },
      });
    } else {
      const invited = await identityClient.invitations.createInvitation({
        emailAddress: details.email,
        notify: true,
        redirectUrl: new URL("/auth/complete?mode=sign-in", env.CLIENT_URL).toString(),
        publicMetadata: { eopdRole: "ADMIN" },
      });
      user = await prisma.user.update({
        where: { id: user.id },
        data: { firebaseUid: `supabase:${invited.id}` },
      });
      invitationSent = true;
    }
  } catch (error) {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    throw error;
  }

  await prisma.auditTrail.create({
    data: {
      actorUserId: user.id,
      action: "INITIAL_ADMIN_CREATED",
      entityType: "USER",
      entityId: user.id,
      newValues: {
        email: details.email,
        role: "ADMIN",
        status: "ACTIVE",
        invitationSent,
      },
    },
  });

  console.log(
    invitationSent
      ? "Administrator account created and Supabase invitation sent."
      : "Administrator account created and linked to the existing Supabase user.",
  );
} catch (error) {
  if (error instanceof ZodError) {
    for (const issue of error.issues) {
      console.error(`${issue.path.join(".") || "Field"}: ${issue.message}`);
    }
    process.exitCode = 1;
  } else if (error.details?.code === "EMPLOYEE_NUMBER_IN_USE" || isEmployeeNumberUniqueError(error)) {
    console.error(`employeeNumber: ${employeeNumberInUseError().message}`);
    process.exitCode = 1;
  } else if (error.code === "P2002") {
    console.error(
      "That email, employee number, contact number, or Supabase identity is already in use.",
    );
    process.exitCode = 1;
  } else {
    throw error;
  }
} finally {
  prompt.close();
  await prisma.$disconnect();
}
