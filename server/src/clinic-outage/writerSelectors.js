// Candidate reservation set only. SQL row fences recheck OLD/NEW ownership in
// the actual mutation transaction; stale/missing lookup data never grants access.
const models = {
  appointment: ["appointment", "Appointment"], queue: ["queue", "QueueEntry"], session: ["queueSession", "QueueSession"],
  priority: ["priorityRequest", "PriorityRequest"], payment: ["paymentRecord", "Payment"], medical: ["medicalRequest", "MedicalRequest"],
  patient: ["patient", "PatientProfile"], user: ["user", "User"], absence: ["scheduleException", "ScheduleException"],
  rate: ["doctorServicePriceRule", "DoctorServicePriceRule"], checkout: ["paymentCheckoutSession", "PaymentCheckoutSession"], archive: ["archive", "ArchiveRecord"],
};
const normalize = value => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? String(item) : item));
export async function resolveWriterScopes(database, selector, args) {
  const parts = selector.split(":"), [kind] = parts, found = new Set();
  const argument = part => {
    if (!/^\d+$/.test(part ?? "")) throw new Error("Invalid writer selector argument.");
    return args[Number(part)];
  };
  async function fact(table, row) {
    if (!row) return;
    const payload = JSON.stringify(normalize(row));
    for (const result of await database.$queryRaw`SELECT id FROM public."LanAffectedScopes"(${table}::text,${payload}::jsonb)`) found.add(result.id);
  }
  async function byId(name, id) {
    if (!id) return;
    const [model, table] = models[name];
    await fact(table, await database[model].findUnique({ where: { id } }));
  }
  async function actorDoctor(userId) {
    if (userId && typeof userId === "object") userId = userId.actorUserId;
    if (!userId) return null;
    const user = await database.user.findUnique({ where: { id: userId }, select: {
      doctor: { select: { id: true } }, doctorSecretary: { select: { assignedDoctorId: true } },
    } });
    return user?.doctor?.id ?? user?.doctorSecretary?.assignedDoctorId ?? null;
  }
  async function booking(doctorId, input) {
    if (doctorId && input?.appointmentDate) await fact("Appointment", { doctorId, appointmentDate: input.appointmentDate });
    if (input?.existingPatientId) await byId("patient", input.existingPatientId);
  }
  if (Object.hasOwn(models, kind)) {
    await byId(kind, argument(parts[1]));
  } else if (kind === "priorityCreate") {
    const input = argument(parts[1]); await byId("queue", input?.queueEntryId); await byId("appointment", input?.appointmentId);
  } else if (kind === "medicalCreate") {
    await byId("appointment", argument(parts[1])?.appointmentId);
  } else if (kind === "contextUser" || kind === "mfa") {
    const input = argument(parts[1]); await byId("user", kind === "contextUser" ? input?.actorUserId : input?.userId);
  } else if (kind === "actorDoctor") {
    const doctorId = await actorDoctor(argument(parts[1])); if (doctorId) await fact("DoctorProfile", { id: doctorId });
  } else if (kind === "actorDay") {
    const doctorId = await actorDoctor(argument(parts[1])), input = argument(parts[2]);
    if (!parts[3]) throw new Error("Writer clinic date field is required.");
    if (doctorId && input?.[parts[3]]) await fact("Appointment", { doctorId, appointmentDate: input[parts[3]] });
    if (input?.existingPatientId) await byId("patient", input.existingPatientId);
  } else if (kind === "actorSchedule") {
    const doctorId = await actorDoctor(argument(parts[1])), input = argument(parts[2]);
    if (doctorId && input) await fact("DoctorSchedule", { ...input, doctorId });
  } else if (kind === "booking") {
    const input = argument(parts[1]); await booking(input?.doctorId, input);
  } else if (kind === "walkIn") {
    const input = argument(parts[1]); await booking(input?.doctorId, input?.input);
  } else if (kind === "role") {
    const code = argument(parts[1]); if (code) await fact("Role", await database.role.findUnique({ where: { code } }));
  } else if (kind === "schedule") {
    const id = argument(parts[1]), input = argument(parts[2]);
    const existing = id ? await database.doctorSchedule.findUnique({ where: { id } }) : null;
    await fact("DoctorSchedule", existing);
    if (existing && input) await fact("DoctorSchedule", { ...existing, ...input });
  } else if (kind === "pairing") {
    const id = argument(parts[1]);
    const pairing = id ? await database.patientAccountPairing.findUnique({ where: { id }, select: { targetPatientId: true, claimantUserId: true } }) : null;
    if (pairing) { await byId("patient", pairing.targetPatientId); await byId("user", pairing.claimantUserId); }
  } else if (kind === "clerk") {
    const input = argument(parts[1]);
    const primary = input?.primaryEmailAddress ?? input?.emailAddresses?.find(row => row.id === input.primaryEmailAddressId);
    const email = primary?.verification?.status === "verified" && typeof primary.emailAddress === "string" ? primary.emailAddress.trim() : null;
    const clauses = [...(input?.id ? [{ firebaseUid: `clerk:${input.id}` }] : []), ...(email ? [{ email: { equals: email, mode: "insensitive" } }] : [])];
    if (clauses.length) for (const user of await database.user.findMany({ where: { OR: clauses } })) {
      // Existing Clerk sign-in only refreshes login metadata. Identity changes
      // still need admission, and SQL rechecks the actual fields under the write.
      if (user.firebaseUid === `clerk:${input.id}` && user.email === email?.toLowerCase() && user.passwordHash === null && user.emailVerifiedAt) continue;
      await fact("User", user);
    }
  } else if (kind === "all") {
    for (const row of await database.lanScopeFence.findMany({ select: { scopeId: true } })) found.add(row.scopeId);
  } else {
    throw new Error(`Unknown writer selector: ${selector}`);
  }
  return [...found].sort();
}
