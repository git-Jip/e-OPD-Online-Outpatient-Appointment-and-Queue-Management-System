import { formatLongDate } from "./date.js";
import { formatAddress, formatPatientType } from "./patientDirectory.js";

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/gu, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
const text = value => escapeHtml(value || "Not recorded");

export function renderPatientPrintHtml({ title, subtitle, sections, table, total, landscape = false }) {
  const body = sections ? sections.map(section => `<section><h2>${escapeHtml(section.title)}</h2>${section.subtitle ? `<p class="section-subtitle">${escapeHtml(section.subtitle)}</p>` : ""}<dl>${section.rows.map(([label, value]) =>
    `<div class="detail"><dt>${escapeHtml(label)}</dt><dd>${text(value)}</dd></div>`).join("")}</dl></section>`).join("")
    : `<table><thead><tr>${table.headers.map(header => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead>
      <tbody>${table.rows.length ? table.rows.map(row => `<tr>${row.map(value => `<td>${text(value)}</td>`).join("")}</tr>`).join("")
        : `<tr><td colspan="${table.headers.length}">No patients match these filters.</td></tr>`}</tbody></table><p class="total">${escapeHtml(total)}</p>`;
  const logo = new URL("../assets/brand/logo-full.webp", import.meta.url).href;
  const generated = new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila", dateStyle: "long", timeStyle: "short",
  }).format(new Date());
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>${escapeHtml(title)}</title><style>
    @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #111; background: white; font: 11pt/1.5 Arial, sans-serif; }
    .letterhead { display: flex; align-items: center; gap: 24px; border-bottom: 1.5pt solid #333; padding-bottom: 16px; margin-bottom: 22px; }
    .letterhead img { width: 140px; height: auto; flex-shrink: 0; }
    .department { font-size: 9pt; letter-spacing: 1px; text-transform: uppercase; margin: 0 0 4px; }
    h1 { margin: 0; font-size: 20pt; line-height: 1.25; }
    .subtitle { margin: 6px 0 0; color: #444; overflow-wrap: anywhere; }
    .generated { margin: 0 0 20px; font-size: 9pt; color: #444; }
    h2 { font-size: 12pt; margin: 24px 0 8px; padding-bottom: 5px; border-bottom: 1pt solid #bbb; break-after: avoid; }
    .section-subtitle { margin: 0 0 6px; font-size: 10pt; font-weight: bold; break-after: avoid; }
    dl { margin: 0; }
    .detail { display: grid; grid-template-columns: 42% 58%; padding: 9px 0; border-bottom: 1pt solid #ddd; break-inside: avoid; }
    dt { color: #444; padding-right: 18px; }
    dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; white-space: pre-wrap; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9pt; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th, td { border-bottom: 1pt solid #ccc; padding: 9px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { font-size: 8pt; border-bottom-color: #333; }
    th:first-child { width: 5%; }
    th:nth-child(2) { width: 29%; }
    th:nth-child(3) { width: 15%; }
    th:nth-child(4) { width: 15%; }
    th:nth-child(5) { width: 9%; }
    th:nth-child(6) { width: 27%; }
    td { white-space: pre-wrap; }
    .total { border-top: 1pt solid #333; margin-top: 18px; padding-top: 10px; font-weight: bold; }
    </style></head><body>
    <header class="letterhead"><img src="${escapeHtml(logo)}" alt="Balayan Bayview Hospital and Medical Center">
    <div><p class="department">Outpatient Department</p><h1>${escapeHtml(title)}</h1>
    <p class="subtitle">${escapeHtml(subtitle)}</p></div></header>
    <p class="generated">Printed: ${escapeHtml(generated)} (Philippine time)</p>${body}
    </body></html>`;
}

export function patientInformationDocument(patient) {
  // History is already scoped by the authorized patient API. Older responses
  // omit its status; explicitly unfinished visits must still never be printed.
  const completed = (patient.visitHistory ?? []).filter(visit => visit.status == null || visit.status === "COMPLETED");
  const history = completed.length ? completed.map(visit => ({
    title: "Completed consultation history",
    subtitle: [visit.appointmentDate ? formatLongDate(visit.appointmentDate) : "Date not recorded",
      visit.bookingPath === "SCHEDULE" ? "By schedule" : [visit.startTime, visit.endTime].filter(Boolean).join(" - ")]
      .filter(Boolean).join(" | "),
    rows: [
      ...(visit.doctor?.name ? [["Doctor", [visit.doctor.name, visit.doctor.specialization].filter(Boolean).join(" | ")]] : []),
      ["Checkup concern", visit.reasonForVisit], ["Diagnosis", visit.diagnosis],
    ],
  })) : [{ title: "Completed consultation history", rows: [["Completed consultations", "No completed consultation history recorded yet."]] }];
  // Explicit fields keep the latest-visit summary, queue data, and account
  // controls out of both outputs while including the completed history above.
  return {
    title: "Patient information", subtitle: patient.name,
    sections: [{ title: "Personal details", rows: [
      ["Full name", patient.name], ["Contact number", patient.contactNumber],
      ["Email address", patient.email], ["Gender", patient.gender],
      ["Date of birth", patient.dateOfBirth ? formatLongDate(patient.dateOfBirth) : null],
      ["Address", formatAddress(patient)],
    ] }, { title: "Hospital details", rows: [
      ["Patient type", formatPatientType(patient)], ["Hospital patient number", patient.hospitalPatientNumber],
      ["Total OPD visits", String(patient.appointmentCount ?? 0)],
      ["Last hospital visit", patient.lastHospitalVisitDate ? formatLongDate(patient.lastHospitalVisitDate) : null],
      ["Previous doctor", patient.previousHospitalDoctor],
    ] }, ...history],
  };
}

export function patientListDocument(patients, { scope, view = "ACTIVE", search = "" }) {
  return {
    title: "Patient list", landscape: true,
    subtitle: `${scope} | ${view === "ARCHIVED" ? "Archived patients" : "Active patients"}${search ? ` | Search: ${search}` : ""}`,
    table: { headers: ["No.", "Patient name", "Hospital no.", "Date of birth", "Gender", "Contact"],
      rows: patients.map((patient, index) => [String(index + 1), patient.name, patient.hospitalPatientNumber,
        patient.dateOfBirth ? formatLongDate(patient.dateOfBirth) : null, patient.gender,
        [patient.contactNumber, patient.email].filter(Boolean).join("\n")]) },
    total: `Total patients: ${patients.length}`,
  };
}

export async function collectPatientList(loadPatients, filters, { signal } = {}) {
  const patients = new Map();
  const cursors = new Set();
  let cursor;
  do {
    signal?.throwIfAborted();
    const page = await loadPatients({ ...filters, pageSize: 50, ...(cursor ? { cursor } : {}) }, { signal, pwaBypass: true });
    signal?.throwIfAborted();
    if (!Array.isArray(page?.patients) || !page.pageInfo ||
        (page.pageInfo.nextCursor !== null && typeof page.pageInfo.nextCursor !== "string")) {
      throw new Error("The complete patient list could not be loaded. Refresh and try again.");
    }
    for (const patient of page.patients) patients.set(patient.id, patient);
    cursor = page.pageInfo.nextCursor;
    if (cursor && (cursors.has(cursor) || !page.patients.length)) {
      throw new Error("The patient list changed while preparing to print. Refresh and try again.");
    }
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return [...patients.values()];
}
