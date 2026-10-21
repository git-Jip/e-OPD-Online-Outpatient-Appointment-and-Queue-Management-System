import crypto from "node:crypto";
import { createClerkClient } from "@clerk/backend";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";

// Transfer only the already-imported, active online accounts. Counter-created
// patient records must continue through the in-person account-linking flow.
const expectedCount = 13;
const allowedRoles = new Set([
  "PATIENT",
  "DOCTOR",
  "DOCTOR_SECRETARY",
  "OPD_STAFF",
  "ADMIN",
]);
const apply = process.argv.includes("--apply");
const fingerprintArg = process.argv.find((arg) =>
  arg.startsWith("--expected-fingerprint="),
);
const projectRefArg = process.argv.find((arg) =>
  arg.startsWith("--project-ref="),
);
const projectRef = projectRefArg?.split("=")[1];
const expectedFingerprint = fingerprintArg?.split("=")[1];

if (!process.env.DATABASE_URL || !process.env.CLERK_SECRET_KEY) {
  throw new Error("DATABASE_URL and CLERK_SECRET_KEY are required.");
}
if (!projectRef || !/^[a-z0-9]{20}$/.test(projectRef)) {
  throw new Error("Pass the production Supabase --project-ref.");
}
const databaseUrl = new URL(process.env.DATABASE_URL);
if (
  !databaseUrl.hostname.endsWith(".supabase.com") &&
  !databaseUrl.hostname.endsWith(".supabase.co")
) {
  throw new Error("Expected a Supabase production database URL.");
}
if (
  !databaseUrl.hostname.includes(projectRef) &&
  !decodeURIComponent(databaseUrl.username).endsWith(`.${projectRef}`)
) {
  throw new Error("The database URL does not match --project-ref.");
}
if (!process.env.CLERK_SECRET_KEY.startsWith("sk_live_")) {
  throw new Error("Expected a Clerk production secret key.");
}
if (apply && !/^[a-f0-9]{64}$/.test(expectedFingerprint ?? "")) {
  throw new Error("--apply requires the dry-run --expected-fingerprint value.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg(process.env.DATABASE_URL) });
const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });

function isRealEmail(email) {
  const domain = email.split("@")[1]?.toLowerCase();
  return Boolean(
    domain &&
      domain !== "example.com" &&
      !domain.endsWith(".local") &&
      !domain.endsWith(".test"),
  );
}

function profileFor(user) {
  return (
    user.patient ??
    user.doctor ??
    user.doctorSecretary ??
    user.opdStaff ??
    user.administrator
  );
}

async function createReservedClerkUser(user) {
  const profile = profileFor(user);
  const response = await fetch("https://api.clerk.com/v1/users", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email_address: [user.email],
      email_address_identification_status: ["reserved"],
      external_id: user.id,
      first_name: profile?.firstName || undefined,
      last_name: profile?.lastName || undefined,
      legal_accepted_at: user.termsAcceptedAt.toISOString(),
      created_at: user.createdAt.toISOString(),
      skip_password_requirement: true,
      private_metadata: {
        eopdUserId: user.id,
        eopdRole: user.role.code,
      },
    }),
  });
  if (!response.ok) {
    // Do not print the response body: Clerk can echo identifiers and metadata.
    throw new Error(`Clerk account creation failed (HTTP ${response.status}).`);
  }
  const created = await response.json();
  const address = created.email_addresses?.find(
    (entry) => entry.email_address?.toLowerCase() === user.email.toLowerCase(),
  );
  if (
    !created.id ||
    !address ||
    address.reserved !== true ||
    address.verification !== null ||
    created.external_id !== user.id
  ) {
    // A verified-on-create identity would bypass the mailbox proof required for
    // these historical patient and personnel records.
    if (created.id) await clerk.users.deleteUser(created.id);
    throw new Error("Clerk did not reserve the imported email address.");
  }
  return created.id;
}

async function getMatchingClerkUser(user) {
  const result = await clerk.users.getUserList({
    emailAddress: [user.email],
    limit: 2,
  });
  const matches = result.data.filter((candidate) =>
    candidate.emailAddresses.some(
      (address) => address.emailAddress.toLowerCase() === user.email,
    ),
  );
  if (matches.length > 1) {
    throw new Error("Multiple Clerk users match an imported email address.");
  }
  const match = matches[0];
  if (
    match &&
    (match.externalId !== user.id ||
      match.privateMetadata?.eopdUserId !== user.id ||
      match.privateMetadata?.eopdRole !== user.role.code)
  ) {
    throw new Error("A Clerk account conflicts with an imported account.");
  }
  return match;
}

try {
  const users = await prisma.user.findMany({
    where: {
      isDemo: false,
      status: "ACTIVE",
      accountOrigin: "SELF_SIGNUP",
      role: { code: { in: [...allowedRoles] } },
    },
    include: {
      role: true,
      patient: true,
      doctor: true,
      doctorSecretary: true,
      opdStaff: true,
      administrator: true,
    },
    orderBy: { id: "asc" },
  });
  if (
    users.length !== expectedCount ||
    users.some(
      (user) =>
        !isRealEmail(user.email) ||
        !allowedRoles.has(user.role.code) ||
        user.passwordHash !== null,
    )
  ) {
    throw new Error("The authorized 13-account production cohort changed.");
  }

  const fingerprint = crypto
    .createHash("sha256")
    .update(
      users
        .map((user) => `${user.id}:${user.email.toLowerCase()}:${user.role.code}`)
        .join("\n"),
    )
    .digest("hex");
  if (apply && fingerprint !== expectedFingerprint) {
    throw new Error("The production cohort differs from the reviewed dry run.");
  }

  let pending = 0;
  let linked = 0;
  for (const user of users) {
    const existing = await getMatchingClerkUser(user);
    if (user.firebaseUid) {
      if (user.firebaseUid !== `clerk:${existing?.id}`) {
        throw new Error("An imported account has an unexpected identity link.");
      }
      linked += 1;
      continue;
    }
    pending += 1;
    if (!apply) continue;

    const clerkId = existing?.id ?? (await createReservedClerkUser(user));
    const result = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.user.updateMany({
        where: { id: user.id, firebaseUid: null },
        data: { firebaseUid: `clerk:${clerkId}` },
      });
      if (updated.count !== 1) {
        throw new Error("The identity link changed during transfer.");
      }
      await transaction.auditTrail.create({
        data: {
          action: "PRODUCTION_IDENTITY_TRANSFER",
          entityType: "User",
          entityId: user.id,
          oldValues: { firebaseUid: null },
          newValues: { firebaseUid: `clerk:${clerkId}` },
        },
      });
      return updated;
    });
    if (result.count === 1) linked += 1;
  }
  console.log(
    JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      cohort: users.length,
      pending,
      linked,
      fingerprint,
    }),
  );
} finally {
  await prisma.$disconnect();
}
