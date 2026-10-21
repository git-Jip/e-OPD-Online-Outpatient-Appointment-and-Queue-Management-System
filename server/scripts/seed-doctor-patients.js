// Fictional patients with realistic names for the clinic database.
// Run from server/: node --import tsx scripts/seed-doctor-patients.js --apply
// Production: set EOPD_PRODUCTION_DATABASE_URL privately and add --production.
// Without --apply, this only checks the target and reports the planned records.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { patientContactFields } from "../src/common/utils/phone.js";
import { ensureConsultationCharge } from "../src/services/consultationBillingService.js";

const production = process.argv.includes("--production");
const connectionString = production
  ? process.env.EOPD_PRODUCTION_DATABASE_URL
  : process.env.DATABASE_URL;
if (!connectionString) throw new Error(production ? "EOPD_PRODUCTION_DATABASE_URL is required." : "DATABASE_URL is required.");
const prisma = new PrismaClient({ adapter: new PrismaPg(connectionString) });

const patientRows = [
  ["Gabriel", "Santos", "Villanueva", "2017-03-14", "Male", "09178264101", "18 Mabini Street", "Balayan", "4213"],
  ["Sofia", "Reyes", "Mendoza", "2019-07-22", "Female", "09178264102", "42 Rizal Street", "Balayan", "4213"],
  ["Nathan", "Cruz", "Bautista", "2014-11-08", "Male", "09178264103", "7 Ilang-Ilang Street", "Calaca", "4212"],
  ["Isabella", "Garcia", "Ramos", "2016-05-19", "Female", "09178264104", "25 Bonifacio Street", "Balayan", "4213"],
  ["Lucas", "Torres", "Castillo", "2018-09-03", "Male", "09178264105", "11 Sampaguita Street", "Lian", "4216"],
  ["Amelia", "Flores", "Navarro", "2020-01-27", "Female", "09178264106", "36 Luna Street", "Balayan", "4213"],
  ["Ethan", "Aquino", "Fernandez", "2013-06-12", "Male", "09178264107", "9 Narra Street", "Calaca", "4212"],
  ["Chloe", "Dizon", "Mercado", "2015-10-30", "Female", "09178264108", "52 Acacia Street", "Nasugbu", "4231"],
  ["Liam", "Salazar", "Reyes", "2021-02-16", "Male", "09178264109", "14 Rosal Street", "Balayan", "4213"],
  ["Olivia", "Pascual", "Santiago", "2012-08-24", "Female", "09178264110", "31 Burgos Street", "Lian", "4216"],
  ["Jacob", "Ramos", "Cruz", "2016-12-05", "Male", "09178264111", "6 Camia Street", "Balayan", "4213"],
  ["Mia", "Bautista", "Del Rosario", "2018-04-11", "Female", "09178264112", "27 Molave Street", "Calaca", "4212"],
  ["Noah", "Mendoza", "Garcia", "2011-09-17", "Male", "09178264113", "44 Quezon Street", "Nasugbu", "4231"],
  ["Ava", "Villanueva", "Torres", "2019-11-29", "Female", "09178264114", "12 Dahlia Street", "Balayan", "4213"],
  ["Elijah", "Castillo", "Santos", "2015-02-09", "Male", "09178264115", "8 Laurel Street", "Lian", "4216"],
  ["Zoe", "Navarro", "Aquino", "2017-06-21", "Female", "09178264116", "35 Talisay Street", "Balayan", "4213"],
  ["Caleb", "Fernandez", "Dizon", "2022-03-02", "Male", "09178264117", "21 Gumamela Street", "Calaca", "4212"],
  ["Hannah", "Mercado", "Flores", "2010-07-15", "Female", "09178264118", "16 Aguinaldo Street", "Nasugbu", "4231"],
  ["Joshua", "Reyes", "Pascual", "2014-01-06", "Male", "09178264119", "49 Malvar Street", "Balayan", "4213"],
  ["Emma", "Santiago", "Salazar", "2018-08-13", "Female", "09178264120", "23 Yakal Street", "Lian", "4216"],
  ["Samuel", "Cruz", "Rivera", "2009-12-18", "Male", "09178264121", "10 Jacinto Street", "Balayan", "4213"],
  ["Abigail", "Del Rosario", "Domingo", "2020-05-26", "Female", "09178264122", "37 Banaba Street", "Calaca", "4212"],
  ["Daniel", "Garcia", "Soriano", "2013-10-04", "Male", "09178264123", "5 Palma Street", "Nasugbu", "4231"],
  ["Grace", "Torres", "Aguilar", "2016-09-28", "Female", "09178264124", "29 Azucena Street", "Balayan", "4213"],
  ["Benjamin", "Santos", "De Leon", "2021-06-10", "Male", "09178264125", "19 Del Pilar Street", "Lian", "4216"],
];

// Historical fictional encounters make these profiles visible in Patient Records.
const visitDates = ["2026-10-01", "2026-10-07", "2026-10-08", "2026-10-14", "2026-10-15"];
const concerns = [
  ["Cough and runny nose for three days", "Acute upper respiratory tract infection"],
  ["Itchy patches over the arms", "Atopic dermatitis"],
  ["Sneezing and nasal congestion", "Allergic rhinitis"],
  ["Routine growth and development check", "Well-child examination"],
  ["Hard stools and occasional abdominal discomfort", "Functional constipation"],
];

try {
  const databaseUrl = new URL(connectionString);
  if (production) {
    // Match the production project in render.yaml and productionEmptyPreflight.js.
    const project = "khqovdlsgzjyfzmuckyy";
    const direct = databaseUrl.hostname === `db.${project}.supabase.co` && decodeURIComponent(databaseUrl.username) === "postgres";
    const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(databaseUrl.hostname) && decodeURIComponent(databaseUrl.username) === `postgres.${project}`;
    if (!["postgres:", "postgresql:"].includes(databaseUrl.protocol) || !(direct || pooler) || databaseUrl.pathname !== "/postgres") {
      throw new Error("The database must be the configured e-OPD production project.");
    }
  } else if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)) {
    throw new Error("Remote imports require --production and EOPD_PRODUCTION_DATABASE_URL.");
  }
  const apply = process.argv.includes("--apply");
  const result = await prisma.$transaction(async (transaction) => {
    const candidates = await transaction.doctor.findMany({
      where: { firstName: { equals: "Jeff", mode: "insensitive" } },
      include: { user: { include: { role: true } } },
    });
    const doctors = candidates.filter((doctor) =>
      [doctor.firstName, doctor.middleName, doctor.lastName, doctor.suffix]
        .filter(Boolean).join(" ").toLowerCase() === "jeff ortega lagan",
    );
    if (doctors.length !== 1) throw new Error("Expected exactly one doctor named Jeff Ortega Lagan.");
    const doctor = doctors[0];
    if (doctor.user.status !== "ACTIVE" || doctor.user.deletedAt || doctor.user.role.code !== "DOCTOR") {
      throw new Error("The target doctor account is unavailable.");
    }
    const patientRole = await transaction.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
    if (!patientRole.isActive) throw new Error("The Patient role is inactive.");
    let created = 0;
    let preserved = 0;
    let draftBills = 0;

    for (const [index, row] of patientRows.entries()) {
      const [firstName, middleName, lastName, birthDate, gender, contactNumber, addressLine, city, postalCode] = row;
      const email = `${firstName}.${lastName}`.toLowerCase().replaceAll(" ", "") + ".lagan@patients.eopd.invalid";
      const existing = await transaction.user.findUnique({ where: { email }, include: { patient: true } });
      if (existing) {
        if (!existing.isDemo || existing.firebaseUid || existing.passwordHash || existing.accountOrigin !== "STAFF_REGISTERED" || existing.roleId !== patientRole.id || !existing.patient) {
          throw new Error(`Refusing to modify an unrelated account: ${email}`);
        }
        const completed = await transaction.appointment.count({
          where: { patientId: existing.patient.id, doctorId: doctor.id, status: "COMPLETED" },
        });
        if (!completed) throw new Error(`Existing patient has no completed visit under Dr. Lagan: ${email}`);
        preserved += 1;
        continue;
      }

      const dateOfBirth = new Date(`${birthDate}T00:00:00.000Z`);
      const duplicate = await transaction.patient.findFirst({
        where: { OR: [
          { contactNumberNormalized: patientContactFields(contactNumber).contactNumberNormalized },
          { firstName: { equals: firstName, mode: "insensitive" }, lastName: { equals: lastName, mode: "insensitive" }, dateOfBirth },
        ] },
        select: { id: true },
      });
      if (duplicate) throw new Error(`Matching patient already exists for ${firstName} ${lastName}; no records were changed.`);

      const date = visitDates[Math.floor(index / 5)];
      const startMinutes = 8 * 60 + (index % 5) * 30;
      const time = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      const startTime = time(startMinutes);
      const endTime = time(startMinutes + 30);
      const appointmentDate = new Date(`${date}T00:00:00.000Z`);
      const overlaps = await transaction.appointment.count({ where: {
        doctorId: doctor.id, appointmentDate,
        status: { notIn: ["CANCELLED", "REJECTED", "EXPIRED", "NO_SHOW"] },
        startTime: { lt: endTime }, endTime: { gt: startTime },
      } });
      if (overlaps) throw new Error(`Dr. Lagan already has a visit on ${date} at ${startTime}; no records were changed.`);
      const checkedInAt = new Date(new Date(`${date}T${startTime}:00+08:00`).getTime() - 10 * 60_000);
      const completedAt = new Date(`${date}T${endTime}:00+08:00`);
      if (completedAt >= new Date()) throw new Error("Historical visits must be in the past.");
      if (!apply) { created += 1; continue; }

      const user = await transaction.user.create({ data: {
        roleId: patientRole.id, email,
        // Keep synthetic provenance internal; patient names have no fixture labels.
        isDemo: true, accountOrigin: "STAFF_REGISTERED",
        termsAcceptedAt: checkedInAt, termsVersion: "local-patient-records-1.0", createdAt: checkedInAt,
        patient: { create: {
          firstName, middleName, lastName, dateOfBirth, gender,
          ...patientContactFields(contactNumber), addressLine, city, province: "Batangas", postalCode,
          isExistingHospitalPatient: true, hospitalPatientNumber: `BBH-2026-${10401 + index}`,
          lastHospitalVisitDate: appointmentDate, previousHospitalDoctor: "Jeff Ortega Lagan", createdAt: checkedInAt,
        } },
      }, include: { patient: true } });
      const [reasonForVisit, diagnosis] = concerns[index % concerns.length];
      const appointment = await transaction.appointment.create({ data: {
        patientId: user.patient.id, doctorId: doctor.id, appointmentDate, startTime, endTime,
        source: "WALK_IN", bookingPath: "SCHEDULE", status: "COMPLETED", reasonForVisit, diagnosis,
        bookedById: doctor.userId, confirmedAt: checkedInAt, checkedInAt, completedAt, createdAt: checkedInAt,
      } });
      if (await ensureConsultationCharge(transaction, doctor.userId, appointment.id)) draftBills += 1;
      await transaction.auditTrail.create({ data: {
        action: production ? "PATIENT_RECORD_SEEDED" : "LOCAL_PATIENT_RECORD_CREATED", entityType: "PATIENT", entityId: user.patient.id,
        newValues: { synthetic: true, doctorId: doctor.id, appointmentId: appointment.id, script: "seed-doctor-patients" },
      } });
      created += 1;
    }
    return { mode: apply ? "applied" : "preview", target: production ? "production" : "local", doctor: "Jeff Ortega Lagan", created, preserved, draftBills };
  }, { isolationLevel: "Serializable", timeout: 30_000 });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await prisma.$disconnect();
}
