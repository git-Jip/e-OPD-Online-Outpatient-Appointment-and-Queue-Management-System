import { validatePatientDetails } from "../../../../shared/patientValidation.js";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { offlineDoctorCompletionTarget, orderQueueBoard, placeApprovedPriority, priorityIntervalOf } from "../../../../shared/queueOrder.js";
import { isPaymentEligibleForBilling } from "../../utils/payments.js";
import { offlineError, requestPath, requestParams, responseKey, roleOf } from "./policy.js";
import { concernText, normalizeConcernLabel } from "../../../../shared/patientConcerns.js";

const closed = new Set(["COMPLETED", "CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"]);
const days = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const name = person => person.name ?? [person.firstName, person.middleName, person.lastName, person.suffix].filter(Boolean).join(" ");
const date = value => String(value ?? "").slice(0, 10);
export function hospitalClock(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map(p => [p.type, p.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
const requireValue = (condition, message) => { if (!condition) throw offlineError(message); };
const dictionary = () => ({ appointments: {}, patients: {}, payments: {}, requests: {}, priorities: {}, certificates: {}, editors: {}, sessions: {}, concerns: {} });
export function ensureEntities(account) {
  const entities = account.entities ??= dictionary();
  entities.concerns ??= {};
  return entities;
}
function upsert(target, values) { for (const row of values ?? []) if (row?.id) target[row.id] = { ...target[row.id], ...row }; }
// Store session state separately from its rendered board. Keeping a board in
// every queue entry recursively grows the snapshot each time it is refreshed.
function sessionState(session) {
  if (!session) return session;
  const { entries: _entries, queues: _queues, currentPatient: _current, ...state } = session;
  return state;
}
export function ingestSessions(account, sessions) {
  upsert(ensureEntities(account).sessions, (sessions ?? []).map(sessionState));
}

export function ingestResponse(account, config, data) {
  const e = ensureEntities(account);
  const path = requestPath(config);
  if (path === "/doctor/managed-concerns") {
    e.concerns = Object.fromEntries((data.concerns ?? []).map(row => [row.id, { ...row, isActive: true }]));
  }
  if (path.endsWith("/appointments")) {
    if (path === "/doctor/appointments" && data.priorityInterval !== undefined) {
      account.doctors = (account.doctors ?? []).map(doctor => doctor.id === account.grant?.doctorId
        ? { ...doctor, priorityInterval: priorityIntervalOf(data.priorityInterval) } : doctor);
    }
    upsert(e.appointments, data.appointments);
    // The response carries fresh session state. Merge it before refreshing the
    // appointment references so older copies cannot win over the new status.
    const sessions = (data.appointments ?? []).flatMap(appointment => {
      const session = appointment.queue?.session;
      if (!session?.id) return [];
      const doctorId = appointment.doctor?.id ?? (path === "/doctor/appointments" ? account.grant?.doctorId : undefined);
      return [{
        ...(doctorId ? { doctorId } : {}),
        ...(appointment.appointmentDate ? { queueDate: appointment.appointmentDate } : {}),
        ...session,
      }];
    });
    if (data.queueSession) sessions.push(data.queueSession);
    ingestSessions(account, sessions);
  }
  if (/\/(patients|walk-in-patients)$/.test(path) && !path.includes("certificates")) upsert(e.patients, data.patients);
  if (/\/payments(?:\/history)?$/.test(path)) { upsert(e.payments, data.payments); upsert(e.appointments, data.unbilledAppointments); }
  if (path.endsWith("/medical-requests")) upsert(e.requests, data.requests);
  if (path.endsWith("/priority-requests")) upsert(e.priorities, data.requests);
  if (path === "/doctor/certificates") upsert(e.certificates, data.certificates);
  if (/^\/doctor\/certificates\/[^/]+$/.test(path) && data.context) e.editors[path.split("/")[3]] = data;
  if (path.endsWith("/visit-monitor/queues")) {
    ingestSessions(account, data.sessions);
    for (const session of data.sessions ?? []) for (const q of [...(session.entries ?? session.queues ?? []), ...(session.currentPatient ? [session.currentPatient] : [])]) {
      if (q.appointment?.id) e.appointments[q.appointment.id] = { ...e.appointments[q.appointment.id], ...q.appointment, patient: q.patient, doctor: session.doctor,
        appointmentDate: date(session.queueDate), queue: { ...e.appointments[q.appointment.id]?.queue, ...q, appointment: undefined,
          session: sessionState(session) } };
    }
  }
  for (const appointment of Object.values(e.appointments)) {
    if (!appointment.doctor && path.startsWith("/doctor/")) appointment.doctor = (account.doctors ?? []).find(d => d.id === account.grant?.doctorId);
    if (appointment.doctor) appointment.doctor = { ...appointment.doctor, name: formatDoctorName(appointment.doctor) };
    if (appointment.queue) {
      const session = e.sessions[appointment.queue.session?.id ?? appointment.queue.queueSessionId] ?? Object.values(e.sessions).find(s => (s.doctorId ?? s.doctor?.id) === appointment.doctor?.id && date(s.queueDate) === date(appointment.appointmentDate));
      if (session) appointment.queue.session = sessionState({ ...appointment.queue.session, ...session });
    }
    if (appointment.patient?.id) upsert(e.patients, [appointment.patient]);
  }
}

export function clinicAvailability(account, doctor, selectedDate) {
  const clock = hospitalClock();
  const weekday = days[new Date(`${selectedDate}T00:00:00Z`).getUTCDay()];
  const schedules = (doctor.schedules ?? []).filter(s => s.isActive !== false && s.dayOfWeek === weekday && date(s.effectiveFrom) <= selectedDate && (!s.effectiveUntil || date(s.effectiveUntil) >= selectedDate));
  const exceptions = (doctor.scheduleExceptions ?? []).filter(s => date(s.exceptionDate) === selectedDate);
  const unavailable = exceptions.filter(s => s.type === "UNAVAILABLE");
  const windows = unavailable.some(s => !s.startTime && !s.endTime) ? [] : [
    ...schedules,
    ...exceptions.filter(s => s.type === "AVAILABLE_OVERRIDE" && s.startTime && s.endTime).map(s => ({ ...s, bookingMethod: "BOTH", slotDurationMinutes: 30, maxPatients: 1 })),
  ];
  const subtract = window => unavailable.reduce((parts, block) => parts.flatMap(p => !block.startTime || !block.endTime || block.startTime >= p.endTime || block.endTime <= p.startTime ? [p] : [
    ...(block.startTime > p.startTime ? [{ ...p, endTime: block.startTime }] : []),
    ...(block.endTime < p.endTime ? [{ ...p, startTime: block.endTime }] : []),
  ]), [window]);
  const scheduleWindows = windows.filter(w => ["SCHEDULE", "BOTH"].includes(w.bookingMethod)).flatMap(subtract);
  const appointmentWindows = windows.filter(w => ["APPOINTMENT", "BOTH"].includes(w.bookingMethod)).flatMap(subtract);
  const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const time = n => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  const appointments = Object.values(ensureEntities(account).appointments).filter(a => a.doctor?.id === doctor.id && a.appointmentDate === selectedDate && !closed.has(a.status) && a.bookingPath !== "SCHEDULE");
  const appointmentTimes = appointmentWindows.flatMap(w => {
    const slots = [];
    const duration = Number(w.slotDurationMinutes) || 30;
    for (let start = minutes(w.startTime); start + duration <= minutes(w.endTime); start += duration) {
      const startTime = time(start), endTime = time(start + duration);
      if ((selectedDate > clock.date || selectedDate === clock.date && startTime > clock.time) && !appointments.some(a => a.startTime < endTime && a.endTime > startTime)) slots.push({ startTime, endTime });
    }
    return slots;
  });
  return { hasClinicSchedule: scheduleWindows.length > 0, scheduleWindows, appointmentWindows, appointmentTimes, appointmentSlots: appointmentTimes.map(s => ({ ...s, available: true })), methods: [scheduleWindows.length && "SCHEDULE", appointmentTimes.length && "APPOINTMENT"].filter(Boolean), slots: [], bookingStatus: scheduleWindows.length ? "OPEN" : "NO_SLOTS" };
}

function paginate(rows, params, property, extra = {}) {
  const pageSize = Math.min(100, Math.max(1, Number(params.pageSize ?? params.limit) || 20));
  const page = Math.max(1, Number(params.page) || 1);
  const start = params.cursor ? Math.max(0, rows.findIndex(r => r.id === params.cursor) + 1) : (page - 1) * pageSize;
  const selected = params.page || params.pageSize || params.limit || params.cursor ? rows.slice(start, start + pageSize) : rows;
  const hasNext = start + selected.length < rows.length;
  return { ...extra, [property]: selected, nextCursor: hasNext ? selected.at(-1)?.id ?? null : null,
    pageInfo: { page, pageSize, pageCount: Math.max(1, Math.ceil(rows.length / pageSize)), total: rows.length, hasNextPage: hasNext, hasPreviousPage: start > 0, nextCursor: hasNext ? selected.at(-1)?.id ?? null : null }, offlineSnapshot: true };
}
const latest = rows => rows.sort((a, b) => String(b.createdAt ?? b.requestedAt ?? b.updatedAt ?? b.appointmentDate ?? "").localeCompare(String(a.createdAt ?? a.requestedAt ?? a.updatedAt ?? a.appointmentDate ?? "")) || b.id.localeCompare(a.id));
const matches = (row, search) => !search || JSON.stringify(row).toLowerCase().includes(search.toLowerCase());

function matchesPatient(patient, search, { includeEmail }) {
  const terms = (search ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  // Search the same identity fields as the online lookup, never addresses,
  // doctor names, diagnoses, or other text nested in the saved record.
  const fields = [name(patient), patient.firstName, patient.middleName, patient.lastName, patient.contactNumber, patient.contactNumberSuffix,
    ...(includeEmail ? [patient.email, patient.user?.email] : [])].filter(value => typeof value === "string").map(value => value.toLowerCase());
  const contactDigits = String(patient.contactNumberNormalized ?? patient.contactNumber ?? "").replace(/\D/g, "");
  return terms.every(term => {
    const digits = term.replace(/\D/g, "");
    return fields.some(value => value.includes(term)) || digits.length >= 10 && contactDigits.length >= 10 && contactDigits.slice(-10) === digits.slice(-10);
  });
}

function patientDirectoryRows(account, path, params, visitPatientId) {
  const e = ensureEntities(account), patients = Object.values(e.patients);
  // Keep clinical records under their original IDs. Only the directory view
  // follows the server's verified aliases; names alone never join records.
  const canonicalById = new Map();
  for (const patient of patients) for (const id of patient.linkedPatientIds ?? []) {
    if (id !== patient.id) canonicalById.set(id, patient.id);
  }
  const assignedDoctorId = path === "/doctor/patients" ? account.grant?.doctorId : null;
  const completedOnly = params.records === "COMPLETED";
  const newestVisitFirst = (a, b) => String(b.appointmentDate ?? "").localeCompare(String(a.appointmentDate ?? "")) ||
    String(b.startTime ?? "").localeCompare(String(a.startTime ?? "")) || b.id.localeCompare(a.id);
  const inDoctorScope = visit => !assignedDoctorId || !(visit.doctor?.id ?? visit.doctorId) || (visit.doctor?.id ?? visit.doctorId) === assignedDoctorId;
  const canonicalVisitPatientId = canonicalById.get(visitPatientId) ?? visitPatientId;
  return patients.filter(patient => (canonicalById.get(patient.id) ?? patient.id) === patient.id).flatMap(patient => {
    if (canonicalVisitPatientId && patient.id !== canonicalVisitPatientId) return [];
    const ids = new Set([patient.id, ...(patient.linkedPatientIds ?? [])]);
    const records = [patient, ...(patient.linkedPatientIdentities ?? []).filter(record => ids.has(record.id)),
      ...[...ids].filter(id => id !== patient.id).map(id => e.patients[id]).filter(Boolean)];
    if (!records.some(record => matchesPatient(record, params.search, { includeEmail: !path.endsWith("/walk-in-patients") }))) return [];
    const archived = Boolean(patient.isArchived ?? patient.archivedAt ?? patient.archive);
    if (!visitPatientId && (params.view === "ARCHIVED") !== archived) return [];
    const visits = Object.values(e.appointments).filter(visit => ids.has(visit.patient?.id) && inDoctorScope(visit) && (!completedOnly || visit.status === "COMPLETED"));
    const history = new Map(records.flatMap(record => record.visitHistory ?? []).filter(inDoctorScope).map(visit => [visit.id, visit]));
    for (const visit of visits) {
      if (visit.status === "COMPLETED") history.set(visit.id, { ...history.get(visit.id), ...visit });
      else history.delete(visit.id);
    }
    const visitHistory = [...history.values()].sort(newestVisitFirst);
    const latestAppointments = [...records.map(record => record.latestAppointment).filter(Boolean), ...visits]
      .filter(visit => inDoctorScope(visit) && (!completedOnly || visit.status === "COMPLETED"));
    if (params.doctorId && ![...visits, ...visitHistory, ...latestAppointments].some(visit => (visit.doctor?.id ?? visit.doctorId) === params.doctorId)) return [];
    if (completedOnly && !visitHistory.length) return [];
    return [{ ...patient, visitHistory,
      appointmentCount: Math.max(patient.appointmentCount ?? 0, new Set([...visits, ...visitHistory].map(visit => visit.id)).size),
      latestAppointment: latestAppointments.sort(newestVisitFirst)[0] ?? null,
    }];
  });
}

export function localRead(account, config) {
  if (["/staff/patients", "/doctor/patients"].includes(requestPath(config)) && requestParams(config).summary === "true") {
    const saved = account.responses?.find(response => responseKey(response) === responseKey(config));
    requireValue(Number.isSafeInteger(saved?.data?.totalPatients), "The patient total has not been saved on this device. Reconnect to load it.");
    return { totalPatients: saved.data.totalPatients, offlineSnapshot: true };
  }
  const path = requestPath(config), p = requestParams(config), e = ensureEntities(account);
  const doctors = account.doctors ?? [];
  const patientVisitId = path.match(/^\/doctor\/appointments\/([^/]+)\/patient$/)?.[1];
  if (patientVisitId) {
    const visit = e.appointments[patientVisitId];
    const assignedDoctorId = account.grant?.doctorId;
    requireValue(assignedDoctorId && visit?.patient?.id && (visit.doctor?.id ?? visit.doctorId) === assignedDoctorId,
      "This visit is unavailable on this device. Reconnect to load patient information.");
    const [patient] = patientDirectoryRows(account, "/doctor/patients", {}, visit.patient.id);
    requireValue(patient?.dateOfBirth, "This patient information is unavailable on this device. Reconnect to load it.");
    return { patient: { ...patient, offlineSnapshot: true } };
  }
  if (path === "/auth/me") return { user: roleOf(account.user) === "DOCTOR" ? { ...account.user, displayName: formatDoctorName(account.user.displayName) } : account.user };
  if (path === "/doctor/managed-concerns") return {
    concerns: Object.values(e.concerns).filter(row => row.isActive !== false)
      .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id)),
    offlineSnapshot: true,
  };
  if (path === "/staff/doctors" || path === "/doctors") return { doctors: doctors.map(d => {
    const a = clinicAvailability(account, d, p.date ?? hospitalClock().date);
    const windows = a.scheduleWindows.filter(w => w.endTime > hospitalClock().time);
    const session = Object.values(e.sessions).find(s => (s.doctorId ?? s.doctor?.id) === d.id && date(s.queueDate) === p.date);
    const available = p.bookingPath === "APPOINTMENT" ? d.isAcceptingAppointments && a.appointmentTimes.length > 0 : p.date === hospitalClock().date && windows.length > 0 && !["CLOSED", "PAUSED"].includes(session?.status);
    return { ...d, name: formatDoctorName(d), acceptsAppointments: d.isAcceptingAppointments && (d.schedules ?? []).some(s => s.isActive !== false && ["APPOINTMENT", "BOTH"].includes(s.bookingMethod)), ...(p.date ? { walkInAvailability: { available: Boolean(available), reason: available ? null : "No saved clinic availability for this date. Check the clinic schedule or reconnect.", windows: p.bookingPath === "APPOINTMENT" ? a.appointmentWindows : windows, appointmentTimes: a.appointmentTimes } } : {}) };
  }) };
  const doctorId = path.match(/^\/doctors\/([^/]+)\/(?:availability|monthly-availability)$/)?.[1];
  if (doctorId) {
    const doctor = doctors.find(d => d.id === doctorId);
    requireValue(doctor, "This doctor's schedule is not saved on this device.");
    if (path.endsWith("/monthly-availability")) {
      const month = p.month ?? hospitalClock().date.slice(0, 7);
      const length = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
      const dates = Array.from({ length }, (_, i) => {
        const day = `${month}-${String(i + 1).padStart(2, "0")}`;
        const a = clinicAvailability(account, doctor, day);
        return { date: day, hasAppointments: a.appointmentWindows.length > 0, hasAvailableAppointments: a.appointmentTimes.length > 0, hasClinicSchedule: a.hasClinicSchedule, methods: a.methods, appointmentTimes: a.appointmentTimes, available: a.appointmentTimes.length > 0 };
      });
      return { month, days: dates, dates };
    }
    return clinicAvailability(account, doctor, p.date);
  }
  if (path === "/doctor/appointments" && ["QUEUE_HISTORY", "QUEUE_HISTORY_DAY"].includes(p.view)) {
    const today = hospitalClock().date, assignedDoctorId = account.grant?.doctorId;
    const byDay = p.view === "QUEUE_HISTORY_DAY";
    if (byDay) requireValue(!p.date || p.date <= today, "Select today or an earlier visit date for queue history.");
    const terms = (p.search ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const scoped = Object.values(e.appointments).filter(a =>
      a.bookingPath === "SCHEDULE" && closed.has(a.status) && date(a.appointmentDate) <= today &&
      (!assignedDoctorId || (a.doctor?.id ?? a.doctorId) === assignedDoctorId));
    const dates = byDay ? [...new Set(scoped.map(a => date(a.appointmentDate)))].sort().reverse() : [];
    const visitDate = p.date || dates[0] || null;
    const rows = scoped.filter(a => (!visitDate || date(a.appointmentDate) === visitDate) &&
      (!p.status || a.status === p.status) && terms.every(term => name(a.patient ?? {}).toLowerCase().includes(term)))
      .sort((a, b) => (byDay
        ? (a.queue?.queueNumber ?? Infinity) - (b.queue?.queueNumber ?? Infinity)
        : date(b.appointmentDate).localeCompare(date(a.appointmentDate))) ||
        String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")) || b.id.localeCompare(a.id));
    const page = Math.min(100000, Math.max(1, Math.trunc(Number(p.page) || 1)));
    const pageSize = Math.min(50, Math.max(1, Math.trunc(Number(p.pageSize) || 10)));
    const summary = rows.reduce((counts, row) => ({ ...counts, [row.status]: (counts[row.status] ?? 0) + 1 }), { total: rows.length });
    return {
      appointments: rows.slice((page - 1) * pageSize, page * pageSize).map(a => ({ ...a,
        queue: a.queue ? { ...a.queue, session: { ...a.queue.session, ...e.sessions[a.queue.session?.id] } } : null })),
      summary,
      pageInfo: { page, pageSize, total: rows.length, pageCount: Math.max(1, Math.ceil(rows.length / pageSize)) },
      ...(byDay ? {
        visitDate,
        previousVisitDate: dates.find(day => day < visitDate) ?? null,
        nextVisitDate: dates.findLast(day => day > visitDate) ?? null,
      } : {}),
      offlineSnapshot: true,
    };
  }
  if (/\/(appointments)$/.test(path)) {
    let rows = Object.values(e.appointments).filter(a => (!p.date || a.appointmentDate === p.date) && (!p.doctorId || a.doctor?.id === p.doctorId) && (!p.specialization || a.doctor?.specialization === p.specialization) && (!p.bookingPath || a.bookingPath === p.bookingPath) && (!p.status || a.status === p.status) && matches(a.patient, path === "/staff/appointments" ? p.patient : p.search));
    if (path === "/staff/appointments" && p.source) rows = rows.filter(a => a.source === p.source);
    if (p.view === "TODAY") rows = rows.filter(a => a.appointmentDate === hospitalClock().date);
    if (p.view === "HISTORY") rows = rows.filter(a => closed.has(a.status) || path !== "/staff/appointments" && a.appointmentDate < hospitalClock().date);
    if (p.scope === "ACTIVE" || p.view === "ACTIVE") rows = rows.filter(a => !closed.has(a.status));
    if (p.scope === "CLOSED") rows = rows.filter(a => closed.has(a.status));
    rows = rows.map(a => ({ ...a, queue: a.queue ? { ...a.queue, session: { ...a.queue.session, ...e.sessions[a.queue.session?.id] } } : null }));
    const sessions = new Set(rows.map(a => a.queue?.session?.id).filter(Boolean));
    for (const sessionId of sessions) {
      const group = rows.filter(a => a.queue?.session?.id === sessionId);
      const order = orderQueueBoard(group.map(a => ({ ...a.queue, priorityRequest: a.queue.priority, appointment: a })), e.sessions[sessionId]);
      for (const row of group) row.queue = { ...row.queue, boardPosition: order.find(q => q.id === row.queue.id)?.boardPosition };
    }
    const counts = rows.reduce((s, a) => ({ ...s, [a.status]: (s[a.status] ?? 0) + 1 }), {});
    const worklist = rows.filter(a => ["PENDING", "CONFIRMED", "CHECKED_IN"].includes(a.status))
      .sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.id.localeCompare(b.id)).slice(0, 8);
    const response = paginate(latest(rows), p, "appointments", { summary: { total: rows.length, counts, worklist } });
    if (path === "/doctor/appointments" && p.date) {
      const doctorId = account.grant?.doctorId;
      response.priorityInterval = priorityIntervalOf(doctors.find(doctor => doctor.id === doctorId)?.priorityInterval);
      const savedQueue = (account.responses ?? []).find(record => record.url === path &&
        record.params?.date === p.date && typeof record.data?.clinicDateCancelled === "boolean");
      response.clinicDateCancelled = savedQueue?.data.clinicDateCancelled ?? Boolean(doctors.find(doctor => doctor.id === doctorId)
        ?.scheduleExceptions?.some(exception => date(exception.exceptionDate) === p.date &&
          exception.type === "UNAVAILABLE" && !exception.startTime && !exception.endTime));
      let session = doctorId && Object.values(e.sessions).find(s => (s.doctorId ?? s.doctor?.id) === doctorId && date(s.queueDate) === p.date);
      if (doctorId && !session) {
        // Older saved snapshots may only have the session identity on the visit.
        const embedded = Object.values(e.appointments).find(a => a.doctor?.id === doctorId && date(a.appointmentDate) === p.date && a.queue?.session?.id)?.queue.session;
        if (embedded) session = e.sessions[embedded.id] ?? embedded;
      }
      response.queueSession = session ? {
        priorityInterval: priorityIntervalOf(session.priorityInterval),
        id: session.id,
        status: session.status,
        currentlyServingNumber: session.currentlyServingNumber ?? null,
        doctorId,
        queueDate: p.date,
      } : null;
    }
    return response;
  }
  if (/\/(patients|walk-in-patients)$/.test(path) && !path.includes("certificates")) {
    const rows = patientDirectoryRows(account, path, p);
    return paginate(latest(rows), p, "patients");
  }
  if (/\/payments(?:\/history)?$/.test(path)) {
    const secretaryBilling = path.startsWith("/doctor/") && roleOf(account.user) === "DOCTOR_SECRETARY";
    let rows = Object.values(e.payments).map(payment => secretaryBilling && payment.appointment
      ? { ...payment, appointment: { ...payment.appointment, ...e.appointments[payment.appointment.id] } }
      : payment).filter(r => (!secretaryBilling || isPaymentEligibleForBilling(r)) && matches(r.appointment?.patient ?? r.medicalRequest?.patient, p.search) && (!p.doctorId || (r.appointment?.doctor?.id ?? r.medicalRequest?.doctor?.id) === p.doctorId));
    if (path.endsWith("/history") || p.view === "HISTORY") rows = rows.filter(r => r.status === "VERIFIED");
    if (p.status && p.status !== "ALL") rows = rows.filter(r => r.status === p.status);
    if (p.channel && p.channel !== "ALL") rows = rows.filter(r => p.channel === "CASH" ? r.method === "CASH" : r.method !== "CASH");
    const unbilledAppointments = path === "/doctor/payments" && roleOf(account.user) === "DOCTOR_SECRETARY" && p.view !== "HISTORY" && p.type !== "MEDICAL_REQUEST" && (!p.status || p.status === "UNPAID") && p.channel !== "ONLINE"
      ? Object.values(e.appointments).filter(a => a.status === "COMPLETED" && a.doctor?.id === account.grant?.doctorId && (!p.date || a.appointmentDate === p.date) && (!["APPOINTMENT", "SCHEDULE"].includes(p.type) || a.bookingPath === p.type) && !Object.values(e.payments).some(payment => payment.appointment?.id === a.id))
      : [];
    return paginate(latest(rows), p, "payments", { unbilledAppointments, doctors: doctors.map(d => ({ id: d.id, name: formatDoctorName(d) })) });
  }
  if (path.endsWith("/priority-requests")) return { requests: latest(Object.values(e.priorities).filter(r => (!p.date || (r.appointment?.appointmentDate ?? r.queue?.queueDate) === p.date) && (!p.status || r.status === p.status))) };
  if (path.endsWith("/medical-requests")) return { requests: latest(Object.values(e.requests)) };
  if (path === "/staff/visit-monitor/dates") {
    if (p.view === "QUEUE") {
      const { sessions } = localRead(account, { url: "/staff/visit-monitor/queues", params: { doctorId: p.doctorId, specialization: p.specialization } });
      return { dates: [...new Set(sessions.filter(session =>
        (session.currentPatient && matches(session.currentPatient.patient, p.patient)) ||
        session.entries.some(entry => ["WAITING", "CALLED", "SERVING", "SKIPPED"].includes(entry.status) && matches(entry.patient, p.patient)))
        .map(session => date(session.queueDate)))].sort() };
    }
    const rows = Object.values(e.appointments).filter(a =>
      (p.view === "HISTORY" ? closed.has(a.status) : ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"].includes(a.status)) &&
      (p.view === "APPOINTMENTS" ? a.bookingPath === "APPOINTMENT" : !p.bookingPath || a.bookingPath === p.bookingPath) &&
      (!p.doctorId || a.doctor?.id === p.doctorId) && (!p.specialization || a.doctor?.specialization === p.specialization) &&
      (!p.status || a.status === p.status) && (!p.source || a.source === p.source) && matches(a.patient, p.patient));
    return { dates: [...new Set(rows.map(a => date(a.appointmentDate)))].sort() };
  }
  if (path.endsWith("/visit-monitor/queues")) {
    return { sessions: Object.values(e.sessions).filter(s => (!p.date || date(s.queueDate) === p.date) && (!p.doctorId || (s.doctorId ?? s.doctor?.id) === p.doctorId) && (!p.specialization || (s.doctor ?? doctors.find(d => d.id === s.doctorId))?.specialization === p.specialization)).map(s => {
      const ordered = orderQueueBoard(Object.values(e.appointments).filter(a => a.queue?.session?.id === s.id).map(a => ({ ...a.queue, priorityRequest: a.queue.priority, patient: a.patient, appointment: { ...a, queue: undefined } })), s);
      const entries = ordered.filter(q => q.appointment?.bookingPath === "SCHEDULE");
      const currentPatient = ordered.find(q => ["CALLED", "SERVING"].includes(q.status)) ?? null;
      return { ...s, doctor: s.doctor ?? doctors.find(d => d.id === s.doctorId), queues: ordered, entries, currentPatient };
    }) };
  }
  if (path === "/staff/reports") {
    const saved = account.responses.find(r => r.url === path)?.data?.reports ?? [];
    const rows = saved.filter(r => (p.view === "ARCHIVED" ? Boolean(r.archivedAt) : !r.archivedAt) && (!p.type || r.type === p.type) && (!p.format || r.format === p.format));
    return paginate(latest(rows), p, "reports", { summary: { readyCount: rows.filter(r => r.status === "READY").length } });
  }
  if (path === "/doctor/certificates") return { certificates: latest(Object.values(e.certificates).filter(r => (!p.status || r.status === p.status) && matches(r.patient, p.search))) };
  if (/^\/doctor\/certificates\/[^/]+$/.test(path) && e.editors[path.split("/")[3]]) return e.editors[path.split("/")[3]];
  return null;
}

export function reconcilePwaReceipt(account, action, result, mapping = {}) {
  const data = result?.response?.data ?? result?.data ?? result;
  if (!data || typeof data !== "object") return;
  const e = ensureEntities(account), mappings = { ...account.mappings, ...mapping };
  const resolve = id => mappings[id] ?? id;
  const position = account.outbox.findIndex(row => row.id === action.id);
  const later = account.outbox.slice(position + 1).filter(row => row.state !== "APPLIED");
  const touchedLater = (kind, id) => later.some(row => (row.changed ?? []).some(key => {
    const [type, target] = key.split(":"); return type === kind && resolve(target) === id;
  }));
  const merge = (collection, kind, row) => {
    if (row?.id && !touchedLater(kind, row.id)) collection[row.id] = { ...collection[row.id], ...row };
  };
  merge(e.appointments, "appointment", data.appointment);
  merge(e.payments, "payment", data.payment);
  if (action.url.includes("/priority-requests")) merge(e.priorities, "priorityRequest", data.request);
  else merge(e.requests, "medicalRequest", data.request);
  merge(e.certificates, "certificate", data.certificate);
  if (data.concern) merge(e.concerns, "concern", { ...data.concern, isActive: true, offlinePending: false });
  merge(e.sessions, "queueSession", sessionState(data.session));
  const appointmentId = data.appointmentId ?? data.appointment?.id ?? resolve(action.localIds?.appointmentId);
  const queues = [data.queue, data.appointment?.queue].filter(Boolean);
  if (data.queueNumber != null && appointmentId && e.appointments[appointmentId]?.queue) queues.push({ id: e.appointments[appointmentId].queue.id, queueNumber: data.queueNumber });
  for (const queue of queues) {
    const visit = Object.values(e.appointments).find(a => a.queue?.id === queue.id);
    if (!visit) continue;
    // The authoritative ticket can change when another device registered a
    // patient during the outage. Keep a later local status, but not a false number.
    if (!touchedLater("queue", queue.id)) visit.queue = { ...visit.queue, ...queue };
    if (queue.queueNumber != null) visit.queue.queueNumber = queue.queueNumber;
  }
  if (data.payment && !touchedLater("payment", data.payment.id)) {
    const row = e.appointments[data.payment.appointment?.id ?? appointmentId];
    if (row) row.payment = data.payment;
  }
  if (data.context && data.certificate?.id && !touchedLater("certificate", data.certificate.id)) e.editors[data.certificate.id] = data;
  if (action.url === "/doctor/profile/signature" && !touchedLater("signature", account.grant.doctorId)) account.signature = data.signature ? { ...data.signature, revision: data.revision ?? 0 } : null;
}

function walkInConcern(account, doctorId, body) {
  if (body.concernSelections === undefined && body.otherConcern === undefined) {
    requireValue(body.reasonForVisit === undefined || typeof body.reasonForVisit === "string" && body.reasonForVisit.trim().length <= 500,
      "Patient concern must fit within 500 characters.");
    return body.reasonForVisit?.trim() ?? "";
  }
  const selected = body.concernSelections ?? [];
  requireValue(Array.isArray(selected) && selected.length <= 100 && selected.every(option =>
    option && typeof option.id === "string" && typeof option.updatedAt === "string") &&
    new Set(selected.map(option => option.id)).size === selected.length, "Select each patient concern only once.");
  const saved = roleOf(account.user) === "OPD_STAFF"
    ? account.responses?.find(response => response.url === `/staff/doctors/${doctorId}/concerns`)?.data?.concerns ?? []
    : Object.values(ensureEntities(account).concerns);
  const options = selected.map(selection => saved.find(option => option.id === selection.id &&
    option.isActive !== false && option.updatedAt === selection.updatedAt));
  if (options.some(option => !option)) {
    throw offlineError("The concern choices changed. Review the saved choices and try again.", "EOPD_OFFLINE_CONCERNS", 409,
      { code: "CONCERN_OPTIONS_CHANGED" });
  }
  requireValue(body.otherConcern === undefined || typeof body.otherConcern === "string" && body.otherConcern.trim().length > 0,
    "Describe your other concern.");
  const text = concernText(options, body.otherConcern);
  requireValue(text.length > 0 && text.length <= 500, "Patient concern must fit within 500 characters.");
  return text;
}

export function projectCommand(account, config, kind, action) {
  const e = ensureEntities(account), b = config.data ?? {}, path = requestPath(config), id = path.split("/")[3], now = action.createdAt;
  const changed = [];
  const output = data => ({ data, changed });
  const mark = (entityKind, entityId) => changed.push(`${entityKind}:${entityId}`);
  const appointmentByQueue = queueId => Object.values(e.appointments).find(a => a.queue?.id === queueId);
  const appointment = e.appointments[id];
  if (["concernCreate", "concernUpdate", "concernRemove"].includes(kind)) {
    requireValue(roleOf(account.user) === "DOCTOR_SECRETARY" && account.grant?.doctorId, "Only the assigned secretary can manage patient concerns.");
    const existing = e.concerns[id];
    if (kind !== "concernCreate") requireValue(existing && existing.isActive !== false, "This concern is no longer available on this device.");
    if (kind === "concernRemove") {
      existing.isActive = false;
      mark("concern", existing.id);
      return output({ message: "Concern removed on this device." });
    }
    requireValue(typeof b.label === "string", "Enter a concern name.");
    const label = normalizeConcernLabel(b.label);
    requireValue(label.length > 0 && label.length <= 100, "Enter a concern name of up to 100 characters.");
    requireValue(label.toLowerCase() !== "other concern", "Other concern is already available to every patient.");
    requireValue(!Object.values(e.concerns).some(row => row.id !== existing?.id && row.isActive !== false && row.label.toLowerCase() === label.toLowerCase()),
      "A patient concern with this name already exists.");
    const concernId = existing?.id ?? crypto.randomUUID();
    const updatedAt = new Date(Math.max(new Date(now).getTime(), new Date(existing?.updatedAt ?? 0).getTime() + 1)).toISOString();
    const concern = { id: concernId, label, updatedAt, isActive: true, offlinePending: true };
    e.concerns[concernId] = concern;
    if (kind === "concernCreate") { action.localId = concernId; action.localIds.concernId = concernId; }
    mark("concern", concernId);
    return output({ concern, message: "Concern saved on this device." });
  }
  if (kind === "report") return output({ report: { id: action.id, offlinePending: true } });
  if (kind === "walkIn") {
    requireValue(!b.invitePatient && !b.inviteEmail, "Email invitations need a connection. Leave the optional email blank to register this visit offline.");
    // Match the online secretary endpoint: the assigned doctor is authoritative,
    // even though the shared form submits an empty (or different) doctorId.
    const doctorId = path === "/doctor/walk-ins" ? account.grant.doctorId : b.doctorId;
    const doctor = account.doctors.find(d => d.id === doctorId);
    requireValue(doctor, "Select a doctor saved on this device.");
    const reasonForVisit = walkInConcern(account, doctorId, b);
    const a = clinicAvailability(account, doctor, b.appointmentDate), clock = hospitalClock();
    const bookingPath = b.bookingPath ?? "SCHEDULE";
    requireValue(b.appointmentDate >= clock.date, "Choose today or a future appointment date.");
    let session = Object.values(e.sessions).find(s => (s.doctorId ?? s.doctor?.id) === doctorId && date(s.queueDate) === b.appointmentDate);
    if (bookingPath === "SCHEDULE") {
      requireValue(b.appointmentDate === clock.date && a.scheduleWindows.some(w => w.endTime > clock.time), "No saved clinic hours are available for this doctor today.");
      requireValue(!["CLOSED", "PAUSED"].includes(session?.status), "This clinic queue is closed or paused.");
    } else requireValue(doctor.isAcceptingAppointments && a.appointmentTimes.some(s => s.startTime === b.startTime && s.endTime === b.endTime), "Choose an available saved appointment time.");
    let patient = e.patients[b.existingPatientId];
    if (!b.existingPatientId) {
      requireValue(roleOf(account.user) === "OPD_STAFF", "Select an existing patient.");
      requireValue(b.newPatient && !Object.keys(validatePatientDetails(b.newPatient, clock.date)).length, "Check the new patient's name, contact number, birth date, and address.");
      const candidates = Object.values(e.patients).filter(p => p.contactNumber === b.newPatient.contactNumber || p.name?.toLowerCase() === name(b.newPatient).toLowerCase() && date(p.dateOfBirth) === b.newPatient.dateOfBirth);
      if (candidates.length && !b.confirmedNewPerson) throw offlineError("A saved patient has matching details. Select the existing record or confirm this is a different person.", "EOPD_OFFLINE_DUPLICATE", 409, { code: "WALK_IN_DUPLICATE_CANDIDATES", candidates: candidates.map(p => ({ patientId: p.id, name: p.name, dateOfBirth: p.dateOfBirth, contactNumberSuffix: p.contactNumber?.slice(-4) })) });
      const patientId = crypto.randomUUID();
      patient = { ...b.newPatient, id: patientId, name: name(b.newPatient), createdAt: now, hasOnlineAccount: false, isInvitationEligible: false, appointmentCount: 0 };
      e.patients[patientId] = patient;
      action.localIds.patientId = patientId;
    }
    requireValue(patient, "Select a patient saved on this device.");
    // Use the same daily rule as online registration: only cancelled/rejected
    // visits release the day; a completed appointment permits another appointment.
    const canonicalPatient = Object.values(e.patients).find(record => record.linkedPatientIds?.includes(patient.id) && record.id !== patient.id) ?? patient;
    const patientIds = new Set([patient.id, ...(canonicalPatient.linkedPatientIds ?? [])]);
    requireValue(!Object.values(e.appointments).some(a => patientIds.has(a.patient?.id) && a.appointmentDate === b.appointmentDate &&
      !["CANCELLED", "REJECTED"].includes(a.status) &&
      !(bookingPath === "APPOINTMENT" && a.bookingPath === "APPOINTMENT" && a.status === "COMPLETED")),
    "You already have a visit on this date. You can book another day.");
    const appointmentId = crypto.randomUUID(); action.localId = appointmentId; action.localIds.appointmentId = appointmentId;
    let queue = null;
    if (bookingPath === "SCHEDULE") {
      if (!session) {
        const sessionId = crypto.randomUUID(); action.localIds.queueSessionId = sessionId;
        session = { id: sessionId, doctorId, doctor: { id: doctorId, name: formatDoctorName(doctor), specialization: doctor.specialization }, status: "OPEN", queueDate: b.appointmentDate, scheduleQueueOrder: [], regularCallsSincePriority: 0, priorityInterval: priorityIntervalOf(doctor.priorityInterval) };
        e.sessions[sessionId] = session;
      }
      const queueId = crypto.randomUUID(); action.localIds.queueId = queueId;
      const entries = Object.values(e.appointments).filter(a => a.queue?.session?.id === session.id);
      session.lastIssuedNumber = Math.max(session.lastIssuedNumber ?? 0, ...entries.map(a => a.queue.queueNumber)) + 1;
      queue = { id: queueId, queueNumber: session.lastIssuedNumber, status: "WAITING", session: { ...session }, lane: "SCHEDULE", boardPosition: entries.filter(a => ["WAITING", "CALLED", "SERVING"].includes(a.queue.status)).length + 1 };
      // Older sessions may have no saved order (or only some waiting IDs).
      // Materialize their current order first so a new ticket stays at the end.
      session.scheduleQueueOrder = [...orderQueueBoard(entries.map(a => ({ ...a.queue, appointment: a })), session)
        .filter(q => q.status === "WAITING" && q.lane === "SCHEDULE").map(q => q.id), queueId];
    }
    const row = { id: appointmentId, createdAt: now, patient: { id: patient.id, name: patient.name, contactNumber: patient.contactNumber, email: patient.email }, doctor: { id: doctor.id, name: formatDoctorName(doctor), specialization: doctor.specialization, roomNumber: doctor.roomNumber }, appointmentDate: b.appointmentDate,
      startTime: bookingPath === "SCHEDULE" ? clock.time : b.startTime, endTime: bookingPath === "SCHEDULE" ? a.scheduleWindows.map(w => w.endTime).sort().at(-1) : b.endTime, bookingPath, source: "WALK_IN", status: queue ? "IN_QUEUE" : "CONFIRMED", reasonForVisit, queue, offlinePending: true };
    e.appointments[row.id] = row;
    mark("appointment", row.id); mark("patient", patient.id);
    if (queue) { mark("queue", queue.id); mark("queueSession", session.id); }
    if (b.priorityCategory) {
      const priorityId = crypto.randomUUID(); action.localIds.priorityRequestId = priorityId;
      const verifiedInPerson = path === "/doctor/walk-ins" && roleOf(account.user) === "DOCTOR_SECRETARY" ||
        path === "/staff/walk-ins" && roleOf(account.user) === "OPD_STAFF";
      const request = { id: priorityId, category: b.priorityCategory, status: verifiedInPerson ? "APPROVED" : "PENDING", patient: row.patient, appointment: { ...row, queue: undefined }, queue: queue ? { ...queue, queueDate: b.appointmentDate, doctor: row.doctor } : null, requestedAt: now, canReview: !verifiedInPerson,
        ...(verifiedInPerson ? { verifiedById: account.user.id, verifiedAt: now, verificationNote: "Verified in person during walk-in registration." } : {}) };
      e.priorities[priorityId] = request;
      if (queue) queue.priority = request; else row.priority = request;
      if (queue && verifiedInPerson) {
        const entries = Object.values(e.appointments).filter(a => a.queue?.session?.id === session.id)
          .map(a => ({ ...a.queue, priorityRequest: a.queue.priority, appointment: a }));
        const waiting = orderQueueBoard(entries, session).filter(q => q.status === "WAITING" && q.lane === "SCHEDULE");
        session.scheduleQueueOrder = placeApprovedPriority(waiting, queue.id, session).map(q => q.id);
      }
      mark("priorityRequest", priorityId);
    }
    return output({ appointmentId, patientId: patient.id, queueNumber: queue?.queueNumber ?? null, bookingPath, invitationSent: false, accountConnectionEligible: false, message: "Visit saved on this device. It will be checked when the connection returns." });
  }
  if (kind === "queue") {
    const row = appointmentByQueue(id), q = row?.queue;
    requireValue(q, "This queue entry is not saved on this device.");
    requireValue(row.appointmentDate === hospitalClock().date, "Past or future clinic queues cannot be changed.");
    const session = e.sessions[q.session?.id];
    if (b.confirmAbsence === true) {
      requireValue(b.status === "SKIPPED" && q.status === "CALLED" && q.calledAt &&
        new Date(q.calledAt) <= new Date(now) && !q.serviceStartedAt && row.source === "ONLINE" &&
        row.bookingPath === "SCHEDULE" && row.status === "IN_QUEUE" &&
        date(session?.queueDate) === hospitalClock(new Date(now)).date,
      "Only a called online clinic visit can be confirmed as a no-show on its visit date.");
    }
    const finishing = b.status === "COMPLETED";
    if (finishing) {
      requireValue(roleOf(account.user) === "DOCTOR_SECRETARY" && account.grant.doctorId && row.doctor?.id === account.grant.doctorId, "Only the assigned secretary can finish this visit.");
      requireValue(date(session?.queueDate) === hospitalClock().date, "Only today's clinic queue can be finished.");
      requireValue(row.status === "IN_CONSULTATION" && q.status === "SERVING", "Start this consultation before finishing the visit.");
    }
    requireValue(session?.status === "OPEN" || (finishing || b.status === "SKIPPED") && session?.status === "PAUSED", "The clinic queue must be open.");
    const transitions = { WAITING: ["CALLED", "SKIPPED", "CANCELLED"], CALLED: ["SERVING", "SKIPPED", "CANCELLED"], SERVING: ["COMPLETED", "CANCELLED"], SKIPPED: ["CALLED", "CANCELLED"] };
    requireValue(transitions[q.status]?.includes(b.status), "This queue action is not available for the patient's current status.");
    requireValue(!["CALLED", "SERVING"].includes(b.status) || !Object.values(e.appointments).some(a => a.id !== row.id && a.doctor?.id === row.doctor?.id && (a.status === "IN_CONSULTATION" || ["CALLED", "SERVING"].includes(a.queue?.status))), "Finish the current consultation before calling another patient.");
    const cancellationReason = typeof b.reason === "string" ? b.reason.trim() : "";
    if (b.status === "CANCELLED") requireValue(cancellationReason && cancellationReason.length <= 500, "Enter a cancellation reason of up to 500 characters.");
    q.status = b.status;
    if (b.status === "CALLED") { session.regularCallsSincePriority = q.priority?.status === "APPROVED" ? 0 : (session.regularCallsSincePriority ?? 0) + 1; session.currentlyServingNumber = q.queueNumber; row.status = "IN_QUEUE"; q.calledAt = now; }
    if (b.status === "SERVING") { row.status = "IN_CONSULTATION"; q.serviceStartedAt = now; session.currentlyServingNumber = q.queueNumber; }
    if (finishing) { row.status = "COMPLETED"; row.completedAt = now; q.completedAt = now; }
    if (b.status === "SKIPPED") row.status = "NO_SHOW";
    if (b.status === "CANCELLED") {
      row.status = "CANCELLED";
      row.cancellationReason = cancellationReason;
      row.cancelledAt = now;
    }
    if (["COMPLETED", "SKIPPED", "CANCELLED"].includes(b.status) && session.currentlyServingNumber === q.queueNumber) session.currentlyServingNumber = null;
    mark("queue", id); mark("queueSession", session.id); mark("appointment", row.id);
    return output({ queue: q, message: "Queue change saved on this device." });
  }
  if (kind === "session") {
    const session = e.sessions[id]; requireValue(session, "This queue session is not saved.");
    requireValue(date(session.queueDate) === hospitalClock().date, "Only today's clinic queue can be changed.");
    requireValue(session.status !== "CLOSED" && ["OPEN", "PAUSED"].includes(b.status), "Closed queues cannot be reopened.");
    session.status = b.status;
    if (b.status === "CLOSED") for (const row of Object.values(e.appointments).filter(a => a.queue?.session?.id === id && ["WAITING", "SKIPPED"].includes(a.queue.status))) { row.queue.status = "NO_SHOW"; row.status = "NO_SHOW"; mark("queue", row.queue.id); mark("appointment", row.id); }
    mark("queueSession", id); return output({ session });
  }
  if (["call", "cancel", "diagnosis", "offlineCompletion"].includes(kind)) {
    requireValue(appointment, "This appointment is not saved on this device.");
    if (kind === "call") {
      requireValue(appointment.appointmentDate === hospitalClock().date && appointment.bookingPath === "APPOINTMENT" && ["CONFIRMED", "CHECKED_IN", "IN_QUEUE"].includes(appointment.status), "Only today's booked patients can be called.");
      requireValue(!Object.values(e.appointments).some(a => a.id !== id && a.doctor?.id === appointment.doctor?.id && ["CALLED", "SERVING"].includes(a.queue?.status)), "Finish the current consultation first.");
      let session = Object.values(e.sessions).find(s => (s.doctorId ?? s.doctor?.id) === appointment.doctor?.id && date(s.queueDate) === appointment.appointmentDate);
      const doctor = account.doctors.find(d => d.id === appointment.doctor?.id);
      const availability = doctor && clinicAvailability(account, doctor, appointment.appointmentDate);
      requireValue(availability?.appointmentWindows.some(w => w.endTime > hospitalClock().time), "No saved appointment clinic hours remain today.");
      requireValue(!session || session.status === "OPEN", "The clinic queue must be open.");
      if (!session) {
        session = { id: crypto.randomUUID(), doctorId: doctor.id, doctor: appointment.doctor, queueDate: appointment.appointmentDate, status: "OPEN", scheduleQueueOrder: [], regularCallsSincePriority: 0, priorityInterval: priorityIntervalOf(doctor.priorityInterval) };
        e.sessions[session.id] = session; action.localIds.queueSessionId = session.id;
      }
      if (!appointment.queue) {
        const queueId = crypto.randomUUID(); action.localIds.queueId = queueId;
        appointment.queue = { id: queueId, queueNumber: Math.max(session.lastIssuedNumber ?? 0, ...Object.values(e.appointments).filter(a => a.queue?.session?.id === session.id).map(a => a.queue.queueNumber)) + 1, session: { ...session }, lane: "APPOINTMENT" };
      }
      appointment.queue.status = "CALLED"; appointment.queue.calledAt = now;
      session.currentlyServingNumber = appointment.queue.queueNumber;
      session.lastIssuedNumber = Math.max(session.lastIssuedNumber ?? 0, appointment.queue.queueNumber);
      appointment.status = "IN_QUEUE";
      mark("queue", appointment.queue.id); mark("queueSession", session.id);
    } else if (kind === "cancel") {
      requireValue(!closed.has(appointment.status) && appointment.status !== "IN_CONSULTATION", "This visit cannot be cancelled.");
      const reason = typeof b.reason === "string" ? b.reason.trim() : "";
      requireValue(reason && reason.length <= 500, "Enter a cancellation reason of up to 500 characters.");
      appointment.status = "CANCELLED"; appointment.cancellationReason = reason; appointment.cancelledAt = now;
      if (appointment.queue) {
        appointment.queue.status = "CANCELLED"; mark("queue", appointment.queue.id);
        const session = e.sessions[appointment.queue.session?.id];
        if (session?.currentlyServingNumber === appointment.queue.queueNumber) { session.currentlyServingNumber = null; mark("queueSession", session.id); }
      }
    }
    else {
      const updatesDiagnosis = b.diagnosis !== undefined;
      const finishConsultation = kind === "offlineCompletion" || b.finishConsultation;
      if (!finishConsultation || updatesDiagnosis) {
        requireValue(typeof b.diagnosis === "string" && b.diagnosis.trim().length >= 3 && b.diagnosis.trim().length <= 1000, "Enter a diagnosis between 3 and 1,000 characters.");
      }
      if (kind === "offlineCompletion") {
        const doctorId = account.grant?.doctorId;
        requireValue(roleOf(account.user) === "DOCTOR" && doctorId && appointment.doctor?.id === doctorId &&
          appointment.appointmentDate === hospitalClock().date, "Only today's arrived patients in your own saved clinic can be completed.");
        const session = e.sessions[appointment.queue?.session?.id];
        requireValue(session?.doctorId === doctorId && date(session.queueDate) === appointment.appointmentDate,
          "The saved queue does not match this doctor's current clinic date.");
        const entries = Object.values(e.appointments).filter(row => row.doctor?.id === doctorId &&
          row.appointmentDate === appointment.appointmentDate && row.queue?.session?.id === session?.id)
          .map(row => ({ ...row.queue, appointment: row, priorityRequest: row.queue.priority }));
        const target = offlineDoctorCompletionTarget(entries, session);
        requireValue(target?.appointment.id === id, "Finish the current or next eligible patient before another consultation.");
        if (appointment.queue.status !== "SERVING") {
          if (appointment.queue.status === "WAITING") {
            appointment.queue.calledAt = now;
            if (appointment.bookingPath === "SCHEDULE") session.regularCallsSincePriority = appointment.queue.priority?.status === "APPROVED"
              ? 0 : (session.regularCallsSincePriority ?? 0) + 1;
          }
          appointment.queue.serviceStartedAt = now;
          appointment.status = "IN_CONSULTATION";
          appointment.queue.status = "SERVING";
          session.currentlyServingNumber = appointment.queue.queueNumber;
        }
      }
      requireValue(appointment.status === "IN_CONSULTATION" && appointment.queue?.status === "SERVING", "Only the consultation currently in progress can be updated.");
      if (updatesDiagnosis) appointment.diagnosis = b.diagnosis.trim();
      if (finishConsultation) {
        appointment.status = "COMPLETED";
        appointment.completedAt = now;
        appointment.queue.status = "COMPLETED";
        appointment.queue.completedAt = now;
        mark("queue", appointment.queue.id);
        const session = e.sessions[appointment.queue.session?.id];
        if (session?.currentlyServingNumber === appointment.queue.queueNumber) { session.currentlyServingNumber = null; mark("queueSession", session.id); }
      }
    }
    mark("appointment", id); return output({ appointment, message: "Visit change saved on this device." });
  }
  if (kind === "priorityCreate" || kind === "priority") {
    let r = e.priorities[id];
    if (kind === "priorityCreate") {
      const row = appointmentByQueue(b.queueEntryId);
      requireValue(row && ["WAITING", "CALLED"].includes(row.queue.status) && !row.queue.priority, "Select an eligible queue entry without a priority claim.");
      requireValue(["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT"].includes(b.category), "Select a valid priority category.");
      r = { id: crypto.randomUUID(), category: b.category, status: "PENDING", patient: row.patient, appointment: { ...row, queue: undefined }, queue: { ...row.queue, queueDate: row.appointmentDate, doctor: row.doctor }, canReview: true, requestedAt: now };
      e.priorities[r.id] = r; row.queue.priority = r; action.localId = r.id; action.localIds.priorityRequestId = r.id;
    } else {
      requireValue(r?.status === "PENDING" && (r.appointment?.appointmentDate ?? r.queue?.queueDate) === hospitalClock().date, "Only a pending claim for today can be reviewed.");
      requireValue(["APPROVED", "REJECTED"].includes(b.status), "Select a review decision.");
      r.status = b.status; r.verifiedAt = now; r.verificationNote = b.verificationNote; r.canReview = false;
      const row = appointmentByQueue(r.queue?.id);
      if (row) {
        row.queue.priority = { id: r.id, category: r.category, status: r.status };
        const session = e.sessions[row.queue.session?.id];
        if (b.status === "APPROVED" && session) {
          const entries = Object.values(e.appointments).filter(a => a.queue?.session?.id === session.id).map(a => ({ ...a.queue, priorityRequest: a.queue.priority, appointment: a }));
          const waiting = orderQueueBoard(entries, session).filter(q => q.status === "WAITING");
          session.scheduleQueueOrder = placeApprovedPriority(waiting, row.queue.id, session).map(q => q.id);
          mark("queueSession", session.id);
        }
        mark("queue", row.queue.id); mark("appointment", row.id);
      }
    }
    mark("priorityRequest", r.id); return output({ request: r });
  }
  if (kind === "payment" || kind === "paymentVerify") {
    let payment = kind === "paymentVerify" ? e.payments[id] : Object.values(e.payments).find(r => path.includes("medical-requests") ? r.medicalRequest?.id === id : r.appointment?.id === id);
    requireValue(!payment?.paymongoPaymentIntentId && !payment?.paymentQr && !payment?.paymongoCheckoutSessionId && (!payment?.method || payment.method === "CASH"), "An online payment must be resolved after reconnecting.");
    requireValue(!["VERIFIED", "REFUNDED"].includes(payment?.status), "This payment is already final.");
    if (kind === "paymentVerify") {
      requireValue(payment && payment.method === "CASH" && Number(payment.amountPaid) >= Number(payment.amountDue), "Select a recorded cash payment.");
      requireValue(b.status === "VERIFIED", "Only cash verification is available offline.");
      payment.status = "VERIFIED"; payment.verifiedAt = now;
    } else {
      const request = e.requests[id];
      requireValue(path.includes("medical-requests") ? request : appointment?.status === "COMPLETED", "Finish the consultation before preparing its charges.");
      requireValue(b.method === "CASH", "Online payments need a connection.");
      requireValue(!["PENDING_VERIFICATION"].includes(payment?.status), "Resolve the pending payment before changing charges.");
      const rules = account.priceRules ?? [];
      const savedRule = payment?.servicePriceRule;
      const matchingSavedRule = savedRule?.id === b.servicePriceRuleId ? savedRule : null;
      const rule = matchingSavedRule ?? rules.find(r => r.id === b.servicePriceRuleId);
      requireValue(!b.servicePriceRuleId || rule, "Select a price rule saved on this device.");
      const services = (b.lineItems ?? []).map((r, index) => {
        const service = rules.find(s => s.id === r.servicePriceRuleId);
        requireValue(!r.servicePriceRuleId || service, "Select a saved service price.");
        const unit = Number(service?.amount ?? r.amount), quantity = Number(r.quantity ?? 1);
        requireValue(Number.isFinite(unit) && unit > 0 && Number.isInteger(quantity) && quantity > 0 && quantity <= 999 && (service?.name ?? r.label)?.trim(), "Enter a service name, valid amount, and quantity.");
        return { id: crypto.randomUUID(), label: service?.name ?? r.label.trim(), unitAmount: unit, quantity, amount: Math.round(unit * quantity * 100) / 100, sortOrder: index + 1 };
      });
      const additional = services.reduce((sum, service) => sum + service.amount, 0);
      const savedBase = matchingSavedRule ? payment.lineItems?.find(item => item.sortOrder === 0) : null;
      const base = rule ? Number(savedBase?.amount ?? rule.amount) : Number(b.subtotal) - additional;
      const subtotal = Math.round((base + additional) * 100) / 100, discount = Number(b.totalDiscount ?? 0), due = Math.round((subtotal - discount) * 100) / 100, paid = Number(b.amountPaid ?? 0);
      requireValue([base, subtotal, discount, due, paid].every(Number.isFinite) && base >= 0 && discount >= 0 && due >= 0 && subtotal <= 1_000_000 && paid >= 0 && (!paid || paid >= due), "Check the charge, discount, and cash amount.");
      payment = { ...payment, id: payment?.id ?? crypto.randomUUID(), servicePriceRule: rule ?? null, subtotal, totalDiscount: discount, amountDue: due, amountPaid: paid, method: "CASH", status: paid > 0 || subtotal > 0 && due === 0 ? "VERIFIED" : "UNPAID", isPosted: true, lineItems: [{ id: crypto.randomUUID(), label: rule?.name ?? "Manual charge", amount: base, unitAmount: base, quantity: 1, sortOrder: 0 }, ...services], appointment: appointment ?? null, medicalRequest: request ?? null, paidAt: paid ? now : null, verifiedAt: paid ? now : null, offlinePending: true };
      e.payments[payment.id] = payment; action.localIds.paymentId = payment.id;
    }
    mark("payment", payment.id); if (appointment) mark("appointment", appointment.id);
    return output({ payment, message: "Cash record saved on this device." });
  }
  return null;
}
