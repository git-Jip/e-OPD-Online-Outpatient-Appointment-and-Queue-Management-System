import { hash } from "bcryptjs";
import { prisma } from "../src/config/prisma.js";
import { getBusinessDateText } from "../src/common/utils/date.js";
import { patientContactFields } from "../src/common/utils/phone.js";
import { ensureSystemRoles } from "../src/services/roleService.js";

const demoPassword = process.env.EOPD_DEMO_PASSWORD ?? "Demo1234!";
const terms = {
  termsAcceptedAt: new Date(),
  termsVersion: "1.0",
};

const patients = [
  {
    email: "juan.delacruz@demo.eopd.test",
    firstName: "Juan",
    lastName: "Dela Cruz",
    contactNumber: "09170010001",
    gender: "Male",
    addressLine: "Poblacion, Balayan, Batangas",
    dateOfBirth: new Date("1994-04-12T00:00:00.000Z"),
  },
  {
    email: "maria.santos@demo.eopd.test",
    firstName: "Maria",
    lastName: "Santos",
    contactNumber: "09170010002",
    gender: "Female",
    addressLine: "Calzada, Balayan, Batangas",
    dateOfBirth: new Date("1988-09-21T00:00:00.000Z"),
  },
  {
    email: "angelo.reyes@demo.eopd.test",
    firstName: "Angelo",
    lastName: "Reyes",
    contactNumber: "09170010003",
    gender: "Male",
    addressLine: "Sambat, Balayan, Batangas",
    dateOfBirth: new Date("1999-01-18T00:00:00.000Z"),
  },
  {
    email: "camille.garcia@demo.eopd.test",
    firstName: "Camille",
    lastName: "Garcia",
    contactNumber: "09170010004",
    gender: "Female",
    addressLine: "Dao, Balayan, Batangas",
    dateOfBirth: new Date("1996-06-07T00:00:00.000Z"),
  },
  {
    email: "roberto.mendoza@demo.eopd.test",
    firstName: "Roberto",
    lastName: "Mendoza",
    contactNumber: "09170010005",
    gender: "Male",
    addressLine: "Canda, Balayan, Batangas",
    dateOfBirth: new Date("1979-11-30T00:00:00.000Z"),
  },
  {
    email: "sofia.ramos@demo.eopd.test",
    firstName: "Sofia",
    lastName: "Ramos",
    contactNumber: "09170010006",
    gender: "Female",
    addressLine: "Lanatan, Balayan, Batangas",
    dateOfBirth: new Date("1991-03-16T00:00:00.000Z"),
  },
  {
    email: "miguel.torres@demo.eopd.test",
    firstName: "Miguel",
    lastName: "Torres",
    contactNumber: "09170010007",
    gender: "Male",
    addressLine: "San Piro, Balayan, Batangas",
    dateOfBirth: new Date("1985-12-05T00:00:00.000Z"),
  },
  {
    email: "isabella.cruz@demo.eopd.test",
    firstName: "Isabella",
    lastName: "Cruz",
    contactNumber: "09170010008",
    gender: "Female",
    addressLine: "Caloocan, Balayan, Batangas",
    dateOfBirth: new Date("2001-07-28T00:00:00.000Z"),
  },
  {
    email: "daniel.bautista@demo.eopd.test",
    firstName: "Daniel",
    lastName: "Bautista",
    contactNumber: "09170010009",
    gender: "Male",
    addressLine: "Sukol, Balayan, Batangas",
    dateOfBirth: new Date("1998-10-09T00:00:00.000Z"),
  },
  {
    email: "teresa.aquino@demo.eopd.test",
    firstName: "Teresa",
    lastName: "Aquino",
    contactNumber: "09170010010",
    gender: "Female",
    addressLine: "Patugo, Balayan, Batangas",
    dateOfBirth: new Date("1976-02-14T00:00:00.000Z"),
  },
];

const doctors = [
  {
    email: "rafael.mendoza@demo.eopd.test",
    firstName: "Rafael",
    lastName: "Mendoza",
    contactNumber: "09270010001",
    licenseNumber: "DEMO-MD-001",
    specialization: "General Medicine",
    roomNumber: "OPD-1",
    bookingMode: "BOTH",
    schedules: [
      { dayOfWeek: "MONDAY", startTime: "08:00", endTime: "12:00" },
      { dayOfWeek: "WEDNESDAY", startTime: "13:00", endTime: "17:00" },
    ],
  },
  {
    email: "elena.reyes@demo.eopd.test",
    firstName: "Elena",
    lastName: "Reyes",
    contactNumber: "09270010002",
    licenseNumber: "DEMO-MD-002",
    specialization: "Pedia",
    roomNumber: "OPD-2",
    bookingMode: "BOTH",
    schedules: [
      { dayOfWeek: "TUESDAY", startTime: "08:00", endTime: "12:00" },
      { dayOfWeek: "THURSDAY", startTime: "13:00", endTime: "17:00" },
    ],
  },
  {
    email: "marco.santos@demo.eopd.test",
    firstName: "Marco",
    lastName: "Santos",
    contactNumber: "09270010003",
    licenseNumber: "DEMO-MD-003",
    specialization: "Internal Medicine",
    roomNumber: "OPD-3",
    bookingMode: "BY_SCHEDULE",
    schedules: [
      { dayOfWeek: "MONDAY", startTime: "13:00", endTime: "17:00" },
      { dayOfWeek: "FRIDAY", startTime: "08:00", endTime: "12:00" },
    ],
  },
  {
    email: "patricia.villanueva@demo.eopd.test",
    firstName: "Patricia",
    lastName: "Villanueva",
    contactNumber: "09270010004",
    licenseNumber: "DEMO-MD-004",
    specialization: "Family Medicine",
    roomNumber: "OPD-4",
    bookingMode: "BY_APPOINTMENT",
    schedules: [
      { dayOfWeek: "WEDNESDAY", startTime: "08:00", endTime: "12:00" },
      { dayOfWeek: "SATURDAY", startTime: "08:00", endTime: "12:00" },
    ],
  },
  {
    email: "antonio.garcia@demo.eopd.test",
    firstName: "Antonio",
    lastName: "Garcia",
    contactNumber: "09270010005",
    licenseNumber: "DEMO-MD-005",
    specialization: "Dermatology",
    roomNumber: "OPD-5",
    bookingMode: "BY_SCHEDULE",
    schedules: [
      { dayOfWeek: "TUESDAY", startTime: "13:00", endTime: "17:00" },
      { dayOfWeek: "FRIDAY", startTime: "13:00", endTime: "17:00" },
    ],
  },
];

const secretaries = [
  {
    email: "ana.villanueva@demo.eopd.test",
    firstName: "Ana",
    lastName: "Villanueva",
    contactNumber: "09370010001",
    employeeNumber: "DEMO-SEC-001",
    assignedDoctorEmail: "rafael.mendoza@demo.eopd.test",
  },
  {
    email: "grace.bautista@demo.eopd.test",
    firstName: "Grace",
    lastName: "Bautista",
    contactNumber: "09370010002",
    employeeNumber: "DEMO-SEC-002",
    assignedDoctorEmail: "elena.reyes@demo.eopd.test",
  },
  {
    email: "carla.navarro@demo.eopd.test",
    firstName: "Carla",
    lastName: "Navarro",
    contactNumber: "09370010003",
    employeeNumber: "DEMO-SEC-003",
    assignedDoctorEmail: "marco.santos@demo.eopd.test",
  },
  {
    email: "nina.flores@demo.eopd.test",
    firstName: "Nina",
    lastName: "Flores",
    contactNumber: "09370010004",
    employeeNumber: "DEMO-SEC-004",
    assignedDoctorEmail: "patricia.villanueva@demo.eopd.test",
  },
  {
    email: "leah.aquino@demo.eopd.test",
    firstName: "Leah",
    lastName: "Aquino",
    contactNumber: "09370010005",
    employeeNumber: "DEMO-SEC-005",
    assignedDoctorEmail: "antonio.garcia@demo.eopd.test",
  },
];

const staff = [
  {
    email: "carlo.bautista@demo.eopd.test",
    firstName: "Carlo",
    lastName: "Bautista",
    contactNumber: "09470010001",
    employeeNumber: "DEMO-OPD-001",
    position: "OPD Staff",
  },
  {
    email: "denise.ramos@demo.eopd.test",
    firstName: "Denise",
    lastName: "Ramos",
    contactNumber: "09470010002",
    employeeNumber: "DEMO-OPD-002",
    position: "Front Desk Staff",
  },
  {
    email: "mark.castillo@demo.eopd.test",
    firstName: "Mark",
    lastName: "Castillo",
    contactNumber: "09470010003",
    employeeNumber: "DEMO-OPD-003",
    position: "Queue Coordinator",
  },
  {
    email: "liza.fernandez@demo.eopd.test",
    firstName: "Liza",
    lastName: "Fernandez",
    contactNumber: "09470010004",
    employeeNumber: "DEMO-OPD-004",
    position: "Billing Assistant",
  },
  {
    email: "paolo.torres@demo.eopd.test",
    firstName: "Paolo",
    lastName: "Torres",
    contactNumber: "09470010005",
    employeeNumber: "DEMO-OPD-005",
    position: "Records Assistant",
  },
];

const appointmentDoctors = [
  {
    label: "Dr. Jeff",
    email: "tproto128@gmail.com",
    appointments: [
      {
        patientEmail: "juan.delacruz@demo.eopd.test",
        dayOffset: -1,
        startTime: "08:00",
        endTime: "08:30",
        reasonForVisit: "Headache and dizziness during follow-up",
        diagnosis: "Tension headache",
        status: "COMPLETED",
      },
      {
        patientEmail: "maria.santos@demo.eopd.test",
        dayOffset: -1,
        startTime: "08:30",
        endTime: "09:00",
        reasonForVisit: "Fever and body pain",
        diagnosis: "Acute viral syndrome",
        status: "COMPLETED",
      },
      {
        patientEmail: "angelo.reyes@demo.eopd.test",
        dayOffset: 0,
        startTime: "09:00",
        endTime: "09:30",
        reasonForVisit: "Cough, colds, and sore throat",
        status: "CONFIRMED",
      },
      {
        patientEmail: "camille.garcia@demo.eopd.test",
        dayOffset: 0,
        startTime: "09:30",
        endTime: "10:00",
        reasonForVisit: "General checkup with mild fatigue",
        status: "PENDING",
      },
      {
        patientEmail: "roberto.mendoza@demo.eopd.test",
        dayOffset: 1,
        startTime: "10:00",
        endTime: "10:30",
        reasonForVisit: "Blood pressure monitoring and maintenance medicine review",
        status: "PENDING",
      },
    ],
  },
  {
    label: "Dr. Rafael",
    email: "rafael.mendoza@demo.eopd.test",
    appointments: [
      {
        patientEmail: "sofia.ramos@demo.eopd.test",
        dayOffset: -1,
        startTime: "13:00",
        endTime: "13:30",
        reasonForVisit: "Stomach pain and nausea",
        diagnosis: "Acute gastritis",
        status: "COMPLETED",
      },
      {
        patientEmail: "miguel.torres@demo.eopd.test",
        dayOffset: -1,
        startTime: "13:30",
        endTime: "14:00",
        reasonForVisit: "Follow-up for elevated blood pressure",
        diagnosis: "Hypertension follow-up",
        status: "COMPLETED",
      },
      {
        patientEmail: "isabella.cruz@demo.eopd.test",
        dayOffset: 0,
        startTime: "14:00",
        endTime: "14:30",
        reasonForVisit: "Skin rashes and itchiness",
        status: "CONFIRMED",
      },
      {
        patientEmail: "daniel.bautista@demo.eopd.test",
        dayOffset: 0,
        startTime: "14:30",
        endTime: "15:00",
        reasonForVisit: "Lower back pain after lifting",
        status: "PENDING",
      },
      {
        patientEmail: "teresa.aquino@demo.eopd.test",
        dayOffset: 1,
        startTime: "15:00",
        endTime: "15:30",
        reasonForVisit: "Blood sugar monitoring and medication review",
        status: "PENDING",
      },
    ],
  },
];

function profileName(profile) {
  return [profile.firstName, profile.lastName].join(" ");
}

function addDays(dateText, offset) {
  const date = new Date(`${dateText}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function toDatabaseDate(dateText) {
  return new Date(`${dateText}T00:00:00.000Z`);
}

async function roleByCode(code) {
  return prisma.role.findUniqueOrThrow({ where: { code } });
}

async function upsertDemoUser({ role, email, passwordHash, profileKey, profileData }) {
  const existing = await prisma.user.findUnique({
    where: { email },
    include: {
      patient: true,
      doctor: true,
      doctorSecretary: true,
      opdStaff: true,
    },
  });

  if (!existing) {
    return prisma.user.create({
      data: {
        email,
        passwordHash,
        roleId: role.id,
        status: "ACTIVE",
        isDemo: true,
        ...terms,
        [profileKey]: { create: profileData },
      },
      include: {
        patient: true,
        doctor: true,
        doctorSecretary: true,
        opdStaff: true,
      },
    });
  }

  const profileWrite =
    existing[profileKey] === null
      ? { create: profileData }
      : { update: profileData };

  return prisma.user.update({
    where: { email },
    data: {
      passwordHash,
      roleId: role.id,
      status: "ACTIVE",
      isDemo: true,
      deletedAt: null,
      [profileKey]: profileWrite,
    },
    include: {
      patient: true,
      doctor: true,
      doctorSecretary: true,
      opdStaff: true,
    },
  });
}

async function upsertDoctorSchedules(doctorUser, scheduleRows) {
  await prisma.doctorSchedule.updateMany({
    where: { doctorId: doctorUser.doctor.id, createdById: doctorUser.id },
    data: { isActive: false },
  });

  for (const schedule of scheduleRows) {
    await prisma.doctorSchedule.upsert({
      where: {
        doctorId_dayOfWeek_startTime_effectiveFrom: {
          doctorId: doctorUser.doctor.id,
          dayOfWeek: schedule.dayOfWeek,
          startTime: schedule.startTime,
          effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
        },
      },
      update: {
        endTime: schedule.endTime,
        patientBookingOpensAt: "06:00",
        slotDurationMinutes: 30,
        maxPatients: 1,
        effectiveUntil: null,
        isActive: true,
      },
      create: {
        doctorId: doctorUser.doctor.id,
        dayOfWeek: schedule.dayOfWeek,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        patientBookingOpensAt: "06:00",
        slotDurationMinutes: 30,
        maxPatients: 1,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
        createdById: doctorUser.id,
      },
    });
  }
}

async function findDoctorByEmail(email) {
  const user = await prisma.user.findUnique({
    where: { email },
    include: { doctor: true },
  });

  return user?.doctor ? { userId: user.id, doctor: user.doctor } : null;
}

async function upsertDemoAppointments() {
  const startDate = getBusinessDateText();
  const patientUsers = await prisma.user.findMany({
    where: { email: { in: patients.map((patient) => patient.email) } },
    include: { patient: true },
  });
  const patientByEmail = new Map(
    patientUsers
      .filter((user) => user.patient)
      .map((user) => [user.email, { userId: user.id, patient: user.patient }]),
  );
  const targetDoctors = [];

  for (const doctorTarget of appointmentDoctors) {
    const targetDoctor = await findDoctorByEmail(doctorTarget.email);
    if (targetDoctor) {
      targetDoctors.push({ ...doctorTarget, ...targetDoctor });
    } else {
      console.warn(`${doctorTarget.label} was not found. Demo appointments skipped.`);
    }
  }

  const patientIds = [...patientByEmail.values()].map(
    (patientUser) => patientUser.patient.id,
  );
  const doctorIds = targetDoctors.map((targetDoctor) => targetDoctor.doctor.id);

  if (patientIds.length > 0 && doctorIds.length > 0) {
    await prisma.appointment.deleteMany({
      where: {
        patientId: { in: patientIds },
        doctorId: { in: doctorIds },
      },
    });
  }

  let appointmentCount = 0;
  for (const targetDoctor of targetDoctors) {
    for (const appointment of targetDoctor.appointments) {
      const patientUser = patientByEmail.get(appointment.patientEmail);
      if (!patientUser) {
        continue;
      }

      const appointmentDate = toDatabaseDate(
        addDays(startDate, appointment.dayOffset),
      );
      const startTime = appointment.startTime;
      const endTime = appointment.endTime;
      const reviewedAt =
        appointment.status === "CONFIRMED" || appointment.status === "COMPLETED"
          ? new Date()
          : null;
      const completedAt =
        appointment.status === "COMPLETED" ? new Date() : null;

      await prisma.appointment.upsert({
        where: {
          patientId_doctorId_appointmentDate_startTime: {
            patientId: patientUser.patient.id,
            doctorId: targetDoctor.doctor.id,
            appointmentDate,
            startTime,
          },
        },
        update: {
          endTime,
          reasonForVisit: appointment.reasonForVisit,
          source: "ONLINE",
          bookingPath: "APPOINTMENT",
          status: appointment.status,
          diagnosis: appointment.diagnosis ?? null,
          bookedById: patientUser.userId,
          reviewedById:
            appointment.status === "CONFIRMED" ||
            appointment.status === "COMPLETED"
              ? targetDoctor.userId
              : null,
          reviewedAt,
          confirmedAt: reviewedAt,
          completedAt,
          cancellationReason: null,
          rejectionReason: null,
          cancelledAt: null,
        },
        create: {
          patientId: patientUser.patient.id,
          doctorId: targetDoctor.doctor.id,
          appointmentDate,
          startTime,
          endTime,
          reasonForVisit: appointment.reasonForVisit,
          source: "ONLINE",
          bookingPath: "APPOINTMENT",
          status: appointment.status,
          diagnosis: appointment.diagnosis ?? null,
          bookedById: patientUser.userId,
          reviewedById:
            appointment.status === "CONFIRMED" ||
            appointment.status === "COMPLETED"
              ? targetDoctor.userId
              : null,
          reviewedAt,
          confirmedAt: reviewedAt,
          completedAt,
        },
      });
      appointmentCount += 1;
    }
  }

  return appointmentCount;
}

try {
  await ensureSystemRoles();
  const passwordHash = await hash(demoPassword, 12);
  const patientRole = await roleByCode("PATIENT");
  const doctorRole = await roleByCode("DOCTOR");
  const secretaryRole = await roleByCode("DOCTOR_SECRETARY");
  const staffRole = await roleByCode("OPD_STAFF");

  for (const patient of patients) {
    await upsertDemoUser({
      role: patientRole,
      email: patient.email,
      passwordHash,
      profileKey: "patient",
      profileData: {
        firstName: patient.firstName,
        middleName: null,
        lastName: patient.lastName,
        suffix: null,
        ...patientContactFields(patient.contactNumber),
        gender: patient.gender,
        addressLine: patient.addressLine,
        city: "Balayan",
        province: "Batangas",
        postalCode: "4213",
        dateOfBirth: patient.dateOfBirth,
        isExistingHospitalPatient: false,
        hospitalPatientNumber: null,
        lastHospitalVisitDate: null,
        previousHospitalDoctor: null,
      },
    });
  }

  const demoDoctorsByEmail = new Map();
  for (const doctor of doctors) {
    const doctorUser = await upsertDemoUser({
      role: doctorRole,
      email: doctor.email,
      passwordHash,
      profileKey: "doctor",
      profileData: {
        firstName: doctor.firstName,
        middleName: null,
        lastName: doctor.lastName,
        suffix: null,
        contactNumber: doctor.contactNumber,
        licenseNumber: doctor.licenseNumber,
        specialization: doctor.specialization,
        department: "Outpatient Department",
        roomNumber: doctor.roomNumber,
        isAcceptingAppointments: true,
        bookingMode: doctor.bookingMode,
      },
    });
    await upsertDoctorSchedules(doctorUser, doctor.schedules);
    demoDoctorsByEmail.set(doctor.email, doctorUser.doctor.id);
  }

  for (const secretary of secretaries) {
    const assignedDoctorId = demoDoctorsByEmail.get(secretary.assignedDoctorEmail);
    await upsertDemoUser({
      role: secretaryRole,
      email: secretary.email,
      passwordHash,
      profileKey: "doctorSecretary",
      profileData: {
        firstName: secretary.firstName,
        middleName: null,
        lastName: secretary.lastName,
        suffix: null,
        contactNumber: secretary.contactNumber,
        employeeNumber: secretary.employeeNumber,
        position: "Doctor Secretary",
        assignedDoctorId,
        isActive: true,
      },
    });
  }

  for (const staffMember of staff) {
    await upsertDemoUser({
      role: staffRole,
      email: staffMember.email,
      passwordHash,
      profileKey: "opdStaff",
      profileData: {
        firstName: staffMember.firstName,
        middleName: null,
        lastName: staffMember.lastName,
        suffix: null,
        contactNumber: staffMember.contactNumber,
        employeeNumber: staffMember.employeeNumber,
        position: staffMember.position,
        isActive: true,
      },
    });
  }

  const appointmentCount = await upsertDemoAppointments();

  console.log("Demo users are ready.");
  console.log(`${appointmentCount} demo appointments are ready.`);
  console.log(`Password for every demo account: ${demoPassword}`);
  console.table(
    [...patients, ...doctors, ...secretaries, ...staff].map((user) => ({
      name: profileName(user),
      email: user.email,
    })),
  );
} finally {
  await prisma.$disconnect();
}
