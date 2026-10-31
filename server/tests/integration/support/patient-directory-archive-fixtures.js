import { hash } from "bcryptjs";
import { prisma } from "../../../src/config/prisma.js";

/* Fixture setup and teardown for the patient-directory archive suite.
 *
 * Lifted out of the suite so the scenarios stay readable and the file stays
 * under the 500-line limit in .agents/rules/project.md. Pure move: the
 * statements are unchanged, only their home and their inputs are.
 */

export async function seedPersonnel({
  stamp,
  password,
  doctorEmail,
  staffEmail,
  secretaryEmail,
  adminEmail,
}) {
  const createdUserIds = [];
  let doctorId;

  const [doctorRole, staffRole, secretaryRole, adminRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } }),
  ]);
  const passwordHash = await hash(password, 4);

  const doctorUser = await prisma.user.create({
    data: {
      email: doctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          licenseNumber: `ARCH-${stamp}`,
          firstName: "Archive",
          lastName: "Doctor",
          contactNumber: `0930${stamp}`,
          specialization: "General Medicine",
          isAcceptingAppointments: true,
        },
      },
    },
    include: { doctor: true },
  });
  createdUserIds.push(doctorUser.id);
  doctorId = doctorUser.doctor.id;

  const staffUser = await prisma.user.create({
    data: {
      email: staffEmail,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `ARCH-${stamp}`,
          firstName: "Front",
          lastName: "Desk",
          contactNumber: `0931${stamp}`,
          position: "OPD Clerk",
        },
      },
    },
  });
  createdUserIds.push(staffUser.id);

  const secretaryUser = await prisma.user.create({
    data: {
      email: secretaryEmail,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          employeeNumber: `ARCHSEC-${stamp}`,
          firstName: "Desk",
          lastName: "Secretary",
          contactNumber: `0932${stamp}`,
          position: "Doctor Secretary",
          assignedDoctorId: doctorId,
        },
      },
    },
  });
  createdUserIds.push(secretaryUser.id);

  const adminUser = await prisma.user.create({
    data: {
      email: adminEmail,
      passwordHash,
      roleId: adminRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      administrator: {
        create: {
          employeeNumber: `ARCHADM-${stamp}`,
          firstName: "System",
          lastName: "Administrator",
          contactNumber: `0933${stamp}`,
          position: "Administrator",
        },
      },
    },
  });
  createdUserIds.push(adminUser.id);

  return { createdUserIds, doctorId };
}

/* Explicit success fixture for counter registrations. Restrict it to this date
 * so suites that seed their own appointment windows keep their availability. */
export async function seedWalkInClinicSchedule({ doctorId, clinicDate, createdById }) {
  const date = new Date(`${clinicDate}T00:00:00.000Z`);
  const dayOfWeek = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][date.getUTCDay()];
  const creatorId = createdById ?? (await prisma.doctor.findUniqueOrThrow({
    where: { id: doctorId }, select: { userId: true },
  })).userId;
  return prisma.doctorSchedule.upsert({
    where: { doctorId_dayOfWeek_startTime_effectiveFrom: {
      doctorId, dayOfWeek, startTime: "00:00", effectiveFrom: date,
    } },
    create: {
      doctorId, createdById: creatorId, dayOfWeek,
      startTime: "00:00", endTime: "23:59", bookingMethod: "SCHEDULE",
      effectiveFrom: date, effectiveUntil: date,
    },
    update: {},
  });
}

export async function cleanUpFixtures({ prefix, createdUserIds, doctorId }) {
  /* Both clauses are scoped to the fixtures this suite made.
   *
     The walk-in clause used to match every email beginning "walkin." with no
     scope at all, sweeping up every counter record in the database. Harmless
     while the suites ran one after another, but two suites now share this
     function: run them at the same time and one deletes the patients the other
     is still using. Counter records carry no prefix in their email, so they are
     reached through the doctor they were registered against instead. */
  const fixtureUsers = await prisma.user.findMany({
    where: {
      OR: [
        { email: { startsWith: prefix } },
        ...(doctorId
          ? [
              {
                email: { startsWith: "walkin." },
                accountOrigin: "STAFF_REGISTERED",
                patient: { appointments: { some: { doctorId } } },
              },
            ]
          : []),
      ],
    },
    select: { id: true, patient: { select: { id: true } } },
  });
  const userIds = [
    ...new Set([...createdUserIds, ...fixtureUsers.map((user) => user.id)]),
  ];
  const patientIds = fixtureUsers
    .map((user) => user.patient?.id)
    .filter(Boolean);

  await prisma.archive.deleteMany({
    where: { entityType: "PATIENT", entityId: { in: patientIds } },
  });
  await prisma.auditTrail.deleteMany({
    where: { actorUserId: { in: userIds } },
  });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });

  if (doctorId) {
    await prisma.paymentRecord.deleteMany({
      where: { appointment: { doctorId } },
    });
    /* Schedules hold createdById with onDelete: Restrict, so they must go
       before the users that created them. */
    await prisma.doctorSchedule.deleteMany({ where: { doctorId } });
    await prisma.queue.deleteMany({ where: { queueSession: { doctorId } } });
    await prisma.queueSession.deleteMany({ where: { doctorId } });
    await prisma.appointment.deleteMany({ where: { doctorId } });
  }

  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}

/* The HTTP client the suites drive the API through. A factory because baseUrl
   is only known after app.listen(0) picks a port. */
export function createClient(baseUrl, password) {
  async function request(path, options = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
    });
    const body = await response.json();

    if (!response.ok) {
      const error = new Error(`${response.status}: ${body.message}`);
      error.status = response.status;
      error.details = body.details ?? null;
      throw error;
    }

    return body;
  }

  function expectRejection(promise) {
    return promise.then(
      () => null,
      (error) => error,
    );
  }

  async function authHeaders(email) {
    const { accessToken } = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    return { Authorization: `Bearer ${accessToken}` };
  }

  return { request, expectRejection, authHeaders };
}

/* Both suites drive the counter and read the directory the same way. Kept
   here so the two do not drift apart, and so neither file grows past the
   500-line limit. */
export function createDirectoryHelpers({ request, doctorId, today }) {
  let clinicSchedule;
  async function registerWalkIn(headers, firstName, lastName, contactNumber) {
    clinicSchedule ??= seedWalkInClinicSchedule({ doctorId, clinicDate: today });
    await clinicSchedule;
    const walkIn = await request("/staff/walk-ins", {
      method: "POST",
      headers,
      body: JSON.stringify({
        doctorId,
        newPatient: {
          firstName,
          lastName,
          contactNumber,
          addressLine: "Poblacion, Balayan, Batangas",
          dateOfBirth: "1975-05-05",
        },
        appointmentDate: today,
      }),
    });

    const appointment = await prisma.appointment.findUniqueOrThrow({
      where: { id: walkIn.appointmentId },
      select: { id: true, patientId: true },
    });

    return { appointmentId: appointment.id, patientId: appointment.patientId };
  }

    async function staffPatientIds(headers, view) {
    const { patients } = await request(
      `/staff/patients${view ? `?view=${view}` : ""}`,
      { headers },
    );
    return patients;
  }


  return { registerWalkIn, staffPatientIds };
}
