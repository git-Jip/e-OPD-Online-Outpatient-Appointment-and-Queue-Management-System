import assert from "node:assert/strict";
import test from "node:test";
import { collectPatientList, patientInformationDocument, patientListDocument, renderPatientPrintHtml } from "../../client/src/utils/patientPrint.js";

const patient = { id: "one", name: 'José Dela Cruz 李 <script>alert("name")</script>', email: "jose@example.test",
  gender: "Male", contactNumber: "09123456789", dateOfBirth: "1990-01-02", addressLine: '<img src=x onerror="alert(1)">',
  city: "Example City", hospitalPatientNumber: "OPD-123", appointmentCount: 0,
  latestAppointment: { diagnosis: "PRIVATE DIAGNOSIS", reasonForVisit: "PRIVATE CONCERN", status: "CANCELLED", queue: { queueNumber: 987 } },
  visitHistory: [{ status: "COMPLETED", appointmentDate: "2026-12-01", startTime: "09:00", endTime: "09:30",
    reasonForVisit: "Completed visit concern", diagnosis: '<script>completed diagnosis</script>', doctor: { name: "Attending Doctor, MD" } },
  { status: "CANCELLED", diagnosis: "PRIVATE CANCELLED HISTORY" }, { status: "PENDING", diagnosis: "PRIVATE PENDING HISTORY" }],
  archive: { reason: "PRIVATE ARCHIVE" },
};

test("patient information and list documents include only allowed details and escape HTML", () => {
  const models = [patientInformationDocument(patient), patientListDocument([patient], { scope: 'Doctor <script>scope</script>', search: 'a & "b"' })];
  for (const model of models) {
    assert.doesNotMatch(JSON.stringify(model), /PRIVATE|CANCELLED|987|latestAppointment|visitHistory/u);
    const html = renderPatientPrintHtml(model);
    assert.doesNotMatch(html, /<script>|<img src=x|Latest OPD visit|Queue/u);
    assert.match(html, /José Dela Cruz 李 &lt;script&gt;/u);
    assert.match(html, /09123456789/u);
    assert.match(html, /January 2, 1990/u);
    assert.match(html, /OPD-123/u);
  }
  const information = renderPatientPrintHtml(models[0]);
  assert.match(information, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/u);
  assert.match(information, /<dd>0<\/dd>/u);
  assert.match(information, /Not recorded/u);
  assert.match(information, /Completed consultation history/u);
  assert.match(information, /December 1, 2026 \| 09:00 - 09:30/u);
  assert.match(information, /Attending Doctor, MD/u);
  assert.match(information, /Completed visit concern/u);
  assert.match(information, /&lt;script&gt;completed diagnosis&lt;\/script&gt;/u);
  assert.doesNotMatch(renderPatientPrintHtml(models[1]), /Completed consultation history|Completed visit concern|completed diagnosis/u);
  assert.match(renderPatientPrintHtml(models[1]), /Total patients: 1/u);
  assert.match(renderPatientPrintHtml(patientListDocument([], { scope: "All OPD doctors" })), /Total patients: 0/u);
});

test("completed history supports older scoped responses, missing fields, and no consultations", () => {
  const model = patientInformationDocument({ ...patient, visitHistory: [{ appointmentDate: "2026-12-02", bookingPath: "SCHEDULE" }] });
  const history = model.sections.at(-1);
  assert.equal(history.subtitle, "December 2, 2026 | By schedule");
  assert.equal(history.rows.some(([label]) => label === "Doctor"), false, "Never infer the attending doctor from the hospital summary.");
  assert.match(renderPatientPrintHtml(model), /Not recorded/u);
  assert.match(renderPatientPrintHtml(patientInformationDocument({ ...patient, visitHistory: [] })), /No completed consultation history recorded yet\./u);
});

test("list printing loads every scoped page, preserves filters and uses memory-only authenticated requests", async () => {
  const calls = [];
  const filters = { doctorId: "doctor-one", view: "ARCHIVED", search: "Patient" };
  const controller = new AbortController();
  const patients = await collectPatientList(async (query, options) => {
    calls.push({ query, options });
    return query.cursor ? { patients: [{ id: "duplicate" }, { id: "last" }], pageInfo: { nextCursor: null } }
      : { patients: Array.from({ length: 50 }, (_, index) => ({ id: index === 49 ? "duplicate" : `patient-${index}` })), pageInfo: { nextCursor: "next-page" } };
  }, filters, { signal: controller.signal });
  assert.equal(patients.length, 51);
  assert.equal(patients.at(-1).id, "last");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => call.query), [{ ...filters, pageSize: 50 }, { ...filters, pageSize: 50, cursor: "next-page" }]);
  for (const { options } of calls) { assert.equal(options.signal, controller.signal); assert.equal(options.pwaBypass, true); }
  assert.deepEqual(filters, { doctorId: "doctor-one", view: "ARCHIVED", search: "Patient" });
});

test("failed, malformed, repeated, or cancelled pages never return a partial printable list", async () => {
  const row = [{ id: "one" }];
  await assert.rejects(collectPatientList(async query => {
    if (query.cursor) throw new Error("Connection failed");
    return { patients: row, pageInfo: { nextCursor: "next" } };
  }, {}), /Connection failed/u);
  await assert.rejects(collectPatientList(async () => ({ patients: row, pageInfo: { nextCursor: "repeat" } }), {}), /changed/u);
  await assert.rejects(collectPatientList(async () => ({ patients: row }), {}), /complete patient list/u);
  const controller = new AbortController();
  await assert.rejects(collectPatientList(async () => {
    controller.abort();
    return { patients: row, pageInfo: { nextCursor: null } };
  }, {}, { signal: controller.signal }), { name: "AbortError" });
});
