import { hash } from "bcryptjs";
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { ZodError } from "zod";
import { createManagedUserSchema } from "../src/common/validators/adminSchemas.js";
import { prisma } from "../src/config/prisma.js";
import { ensureSystemRoles } from "../src/services/roleService.js";

const prompt = createInterface({ input, output });
let promptClosed = false;

async function ask(label) {
  return (await prompt.question(label)).trim();
}

async function askHidden(label) {
  if (process.env.EOPD_ADMIN_PASSWORD) {
    return process.env.EOPD_ADMIN_PASSWORD;
  }
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    throw new Error(
      "Set EOPD_ADMIN_PASSWORD when administrator creation is not interactive.",
    );
  }

  emitKeypressEvents(input);
  input.setRawMode(true);
  input.resume();
  output.write(label);

  return new Promise((resolve, reject) => {
    let value = "";

    const finish = (error) => {
      input.removeListener("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    };

    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === "\u0003") {
          finish(new Error("Administrator creation cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\b" || character === "\u007f") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            output.write("\b \b");
          }
          continue;
        }
        if (character >= " ") {
          value += character;
          output.write("*");
        }
      }
    };

    input.on("data", onData);
  });
}

try {
  console.log("Create the first e-OPD administrator account.");

  const answers = {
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
    licenseNumber: "",
    specialization: "",
    department: "",
    roomNumber: "",
  };
  prompt.close();
  promptClosed = true;
  const details = createManagedUserSchema.parse({
    ...answers,
    password: await askHidden("Password: "),
  });

  await ensureSystemRoles();
  const role = await prisma.role.findUniqueOrThrow({
    where: { code: "ADMIN" },
  });
  const passwordHash = await hash(details.password, 12);
  const user = await prisma.user.create({
    data: {
      email: details.email,
      passwordHash,
      roleId: role.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      administrator: {
        create: {
          employeeNumber: details.employeeNumber,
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
      },
    },
  });

  console.log(`Administrator account created for ${details.email}.`);
} catch (error) {
  if (error instanceof ZodError) {
    for (const issue of error.issues) {
      console.error(`${issue.path.join(".") || "Field"}: ${issue.message}`);
    }
    process.exitCode = 1;
  } else if (error.code === "P2002") {
    console.error(
      "That email, employee number, or contact number is already in use.",
    );
    process.exitCode = 1;
  } else {
    throw error;
  }
} finally {
  if (!promptClosed) {
    prompt.close();
  }
  await prisma.$disconnect();
}
